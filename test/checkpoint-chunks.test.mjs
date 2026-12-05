import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { assertCrawlSessionAvailable, deleteCrawlSession, openCrawlDatabase, readCrawlRecord, storageTransaction } from '../web/session-store.js';
import { CHECKPOINT_JOURNAL_STORES, cleanupUnpublishedCheckpointStages, discardStagedCheckpointWrite, prepareCheckpointWrite, readCheckpointHead, readJournalCheckpoint, stageCheckpointWrite } from '../web/checkpoint-journal.js';

const origin = 'https://catalog.example';
const url = path => `${origin}/${path}`;
const options = { keyRange: IDBKeyRange };
const stores = ['crawlSessions', 'crawlBatches', ...CHECKPOINT_JOURNAL_STORES];
function checkpoint({ sessionId = 'chunks', batch = 1, pending = [], audited = [], checkedResources = [], pendingResources = [], processedOther = [] } = {}) {
  return { version: 1, sessionId, batch, startUrl: url(''), origin, basePath: '/', audited, processedOther, pending, pendingResources, checkedResources,
    pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [],
    counts: { audited: audited.length, processedOther: processedOther.length, pending: pending.length, checkedResources: checkedResources.length, known: audited.length + processedOther.length + pending.length + checkedResources.length },
    canContinue: Boolean(pending.length), discoveryComplete: !pending.length };
}
function delta(next, changes) {
  return { kind: 'crawl-checkpoint-delta', version: 1, sessionId: next.sessionId, startUrl: next.startUrl, origin, basePath: '/', baseBatch: next.batch - 1, batch: next.batch,
    summary: { counts: next.counts, canContinue: next.canContinue, discoveryComplete: next.discoveryComplete, pendingSitemapCount: 0, reviewedSitemapCount: 0, pendingResourceCount: next.pendingResources.length, checkedResourceCount: next.checkedResources.length, unavailable: 0, nonHtml: 0 }, ...changes };
}
function commit(db, input, { fail = false } = {}) {
  const source = input.delta || input.checkpoint;
  return storageTransaction(db, stores, 'readwrite', (tx, controls) => {
    const session = tx.objectStore('crawlSessions').get(source.sessionId);
    session.onsuccess = controls.guard(() => {
      assertCrawlSessionAvailable(session.result);
      tx.objectStore('crawlSessions').put({ id: source.sessionId, latestBatch: source.batch });
      tx.objectStore('crawlBatches').add({ sessionId: source.sessionId, batch: source.batch, report: `evidence ${source.batch}` });
      prepareCheckpointWrite(tx, controls, { ...input, onStored: () => { if (fail) throw new Error('Injected final commit failure'); } });
    });
  });
}
async function all(db, store) {
  return storageTransaction(db, store, 'readonly', (tx, { guard, setResult }) => {
    const request = tx.objectStore(store).getAll(); request.onsuccess = guard(() => setResult(request.result));
  });
}
function track(db, onWrite = () => {}) {
  const events = [], transaction = db.transaction.bind(db);
  db.transaction = (...args) => {
    const tx = transaction(...args), objectStore = tx.objectStore.bind(tx), cached = new Map();
    tx.objectStore = name => {
      if (cached.has(name)) return cached.get(name);
      const store = objectStore(name);
      for (const method of ['add', 'put', 'get']) {
        const original = store[method].bind(store);
        store[method] = (...values) => {
          const row = { store: name, method, bytes: method === 'get' ? 0 : Buffer.byteLength(JSON.stringify(values[0])) };
          events.push(row); if (method !== 'get') onWrite(row, values[0]);
          return original(...values);
        };
      }
      cached.set(name, store); return store;
    };
    return tx;
  };
  return events;
}
function same(actual, expected) { for (const key of Object.keys(expected)) assert.deepEqual(actual[key], expected[key], key); }

test('large snapshots are staged in bounded records and become visible with report and head atomically', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint({ pending: Array.from({ length: 12000 }, (_, i) => url(`long/catalog/${i}.html`)), audited: [url('old')], checkedResources: [url('logo.svg')] });
  const writes = track(db, row => assert.ok(row.bytes < 300000, `oversized ${row.store} record: ${row.bytes}`));
  const progress = [], staged = await stageCheckpointWrite(db, { checkpoint: cp }, { ...options, onProgress: value => progress.push(value) });
  assert.equal(await readCheckpointHead(db, cp.sessionId), undefined);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', [cp.sessionId, cp.batch]), undefined);
  assert.ok(progress.length > 2); assert.equal(progress.at(-1).processed, 12002); assert.equal(progress.at(-1).total, 12002);
  await commit(db, { checkpoint: cp, staged });
  await discardStagedCheckpointWrite(db, staged, options);
  same(await readJournalCheckpoint(db, cp.sessionId, options), cp);
  assert.equal((await readCrawlRecord(db, 'crawlBatches', [cp.sessionId, cp.batch])).report, 'evidence 1');
  assert.ok((await all(db, 'crawlCheckpointStages')).every(row => row.status === 'published'));
  assert.ok(writes.filter(row => row.store === 'crawlCheckpointChunks' && row.method === 'add').length > 2);
  assert.equal(writes.some(row => row.store === 'crawlCheckpoints' && row.method === 'get'), false, 'modern replay uses the legacy key index without cloning its body');
});

test('direct transactional callers also split snapshots and preserve all prior data on final failure', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ pending: [url('first')] }); await commit(db, { checkpoint: first });
  const cp = checkpoint({ batch: 2, pending: Array.from({ length: 18000 }, (_, i) => url(`item/${i}`)) });
  track(db, row => assert.ok(row.bytes < 300000, `direct caller cloned ${row.bytes} bytes`));
  await assert.rejects(commit(db, { checkpoint: cp }, { fail: true }), /Injected final commit failure/);
  same(await readJournalCheckpoint(db, 'chunks', options), first);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', ['chunks', 2]), undefined);
  assert.deepEqual(await all(db, 'crawlCheckpointChunks'), []);
  await commit(db, { checkpoint: cp });
  same(await readJournalCheckpoint(db, 'chunks', options), cp);
});

test('staging cancellation and a clone failure remove only unpublished chunks and leave the saved checkpoint intact', async t => {
  for (const mode of ['cancel', 'clone']) {
    const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
    const first = checkpoint({ pending: [url('first')] }); await commit(db, { checkpoint: first });
    const next = checkpoint({ batch: 2, pending: Array.from({ length: 16000 }, (_, i) => url(`next/${i}`)) });
    const controller = new AbortController(); let writes = 0;
    if (mode === 'clone') track(db, row => { if (row.store === 'crawlCheckpointChunks' && row.method === 'add' && ++writes === 3) throw new DOMException('Data cannot be cloned, out of memory', 'DataCloneError'); });
    await assert.rejects(stageCheckpointWrite(db, { checkpoint: next }, { ...options, signal: controller.signal, onProgress: progress => { if (mode === 'cancel' && progress.chunks === 2) controller.abort(); } }), error => error.name === (mode === 'cancel' ? 'AbortError' : 'DataCloneError'));
    same(await readJournalCheckpoint(db, 'chunks', options), first);
    assert.deepEqual(await all(db, 'crawlCheckpointChunks'), []);
    assert.deepEqual(await all(db, 'crawlCheckpointStages'), []);
    assert.equal(await readCrawlRecord(db, 'crawlBatches', ['chunks', 2]), undefined);
  }
});

test('large first deltas and imported baseline checkpoints both round-trip without a giant add', async t => {
  for (const imported of [false, true]) {
    const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
    const pending = Array.from({ length: 14000 }, (_, i) => url(`article/${i}`));
    const base = checkpoint({ batch: 7, pending });
    const next = imported ? checkpoint({ batch: 8, audited: pending.slice(0, 10), pending: pending.slice(10) }) : checkpoint({ pending });
    const change = delta(next, imported ? { auditedAdded: next.audited, pendingRemoved: next.audited } : { pendingAdded: pending });
    const input = { delta: change, ...(imported ? { baseCheckpoint: base } : {}) };
    track(db, row => assert.ok(row.bytes < 300000, `oversized ${row.store} write`));
    const staged = await stageCheckpointWrite(db, input, options);
    await commit(db, { ...input, staged });
    await discardStagedCheckpointWrite(db, staged, options);
    same(await readJournalCheckpoint(db, 'chunks', options), next);
    const head = await readCheckpointHead(db, 'chunks');
    assert.equal(head.base.kind, imported ? 'snapshot' : 'empty');
  }
});

test('a delta with more than one million valid URLs is preserved completely through chunked storage and replay', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const count = 1_000_001;
  const next = checkpoint({ pending: Array.from({ length: count }, (_, index) => url(`p/${index}`)) });
  const input = { delta: delta(next, { pendingAdded: next.pending }) };
  let maxBytes = 0;
  track(db, row => { maxBytes = Math.max(maxBytes, row.bytes); assert.ok(row.bytes < 300000, `oversized ${row.store} write`); });
  const staged = await stageCheckpointWrite(db, input, options);
  await commit(db, { ...input, staged });
  await discardStagedCheckpointWrite(db, staged, options);
  const restored = await readJournalCheckpoint(db, 'chunks', options);
  assert.equal(restored.pending.length, count);
  assert.deepEqual(restored.pending, next.pending);
  assert.deepEqual(restored.counts, next.counts);
  t.diagnostic(`${count} valid delta URLs retained; largest add/put payload ${maxBytes} bytes.`);
});

test('a future imported base cannot be applied to a different tab checkpoint that advanced during staging', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  await commit(db, { checkpoint: checkpoint({ batch: 7, pending: [url('original')] }) });
  const imported = checkpoint({ batch: 10, pending: Array.from({ length: 9000 }, (_, i) => url(`import/${i}`)) });
  const next = checkpoint({ batch: 11, audited: imported.pending.slice(0, 1), pending: imported.pending.slice(1) });
  const input = { delta: delta(next, { auditedAdded: next.audited, pendingRemoved: next.audited }), baseCheckpoint: imported };
  const staged = await stageCheckpointWrite(db, input, options);
  const competing = checkpoint({ batch: 10, pending: Array.from({ length: 9000 }, (_, i) => url(`other/${i}`)) });
  await commit(db, { checkpoint: competing });
  await assert.rejects(commit(db, { ...input, staged }), error => error.code === 'PAGEGATE_CRAWL_CONFLICT');
  await discardStagedCheckpointWrite(db, staged, options);
  same(await readJournalCheckpoint(db, 'chunks', options), competing);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', ['chunks', 11]), undefined);
  assert.ok((await all(db, 'crawlCheckpointStages')).every(row => row.status === 'published'));
});

test('changed source totals cannot publish a checkpoint with already staged URL records', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint({ pending: Array.from({ length: 8000 }, (_, i) => url(`item/${i}`)) });
  const staged = await stageCheckpointWrite(db, { checkpoint: cp }, options);
  cp.canContinue = false;
  await assert.rejects(commit(db, { checkpoint: cp, staged }), /prepared checkpoint changed/);
  await discardStagedCheckpointWrite(db, staged, options);
  assert.equal(await readCheckpointHead(db, 'chunks'), undefined);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', ['chunks', 1]), undefined);
  assert.deepEqual(await all(db, 'crawlCheckpointChunks'), []);
});

test('deleting a session removes published and prepared chunks and a late publisher cannot restore it', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ pending: Array.from({ length: 8000 }, (_, i) => url(`first/${i}`)) });
  await commit(db, { checkpoint: first });
  const next = checkpoint({ batch: 2, pending: first.pending });
  const staged = await stageCheckpointWrite(db, { checkpoint: next }, options);
  assert.ok((await all(db, 'crawlCheckpointChunks')).length > 2);
  await deleteCrawlSession(db, { sessionId: 'chunks', expectedLatestBatch: 1 }, options);
  await assert.rejects(commit(db, { checkpoint: next, staged }), error => error.code === 'PAGEGATE_SESSION_DELETED');
  await discardStagedCheckpointWrite(db, staged, options);
  assert.deepEqual(await all(db, 'crawlCheckpointChunks'), []);
  assert.deepEqual(await all(db, 'crawlCheckpointStages'), []);
  assert.equal((await readCrawlRecord(db, 'crawlSessions', 'chunks')).deleted, true);
});

test('crash cleanup removes only superseded unpublished preparations and retains other tabs eligible stages', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const pending = Array.from({ length: 7000 }, (_, i) => url(`item/${i}`));
  const stale = await stageCheckpointWrite(db, { checkpoint: checkpoint({ batch: 2, pending }) }, options);
  const future = await stageCheckpointWrite(db, { checkpoint: checkpoint({ batch: 3, pending }) }, options);
  const other = await stageCheckpointWrite(db, { checkpoint: checkpoint({ sessionId: 'other', batch: 1, pending }) }, options);
  const current = checkpoint({ batch: 2, pending: [url('current')] });
  const small = await stageCheckpointWrite(db, { checkpoint: current }, options);
  await commit(db, { checkpoint: current, staged: small });
  await discardStagedCheckpointWrite(db, small, options);
  const stages = await all(db, 'crawlCheckpointStages');
  assert.deepEqual(stages.map(row => [row.sessionId, row.batch]), [['chunks', 3], ['other', 1]]);
  assert.ok((await all(db, 'crawlCheckpointChunks')).every(row => row.sessionId !== 'chunks' || row.batch === 3));
  for (const receipt of [stale, future, other]) await discardStagedCheckpointWrite(db, receipt, options);
});

test('chunk replay cancellation and missing committed chunks fail explicitly without returning a shortened queue', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint({ pending: Array.from({ length: 16000 }, (_, i) => url(`item/${i}`)) });
  await commit(db, { checkpoint: cp });
  const controller = new AbortController();
  await assert.rejects(readJournalCheckpoint(db, 'chunks', { ...options, signal: controller.signal, onProgress: () => controller.abort() }), error => error.name === 'AbortError');
  same(await readJournalCheckpoint(db, 'chunks', options), cp);
  const record = await readCrawlRecord(db, 'crawlCheckpointBases', ['chunks', 1]);
  await storageTransaction(db, 'crawlCheckpointChunks', 'readwrite', tx => tx.objectStore('crawlCheckpointChunks').delete(['chunks', 1, record.checkpointChunks.id, 1]));
  await assert.rejects(readJournalCheckpoint(db, 'chunks', options), /chunk is missing or changed/);
  assert.equal((await readCheckpointHead(db, 'chunks')).batch, 1);
});
