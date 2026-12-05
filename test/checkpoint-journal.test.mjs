import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { once } from 'node:events';
import { IDBFactory } from 'fake-indexeddb';
import { validateContinuation } from '../src/continuation.mjs';
import { createCrawlSession, exportCrawlCheckpoint, scanSite } from '../src/crawler.mjs';
import { openCrawlDatabase, readCrawlRecord, storageTransaction } from '../web/session-store.js';
import { CHECKPOINT_JOURNAL_STORES, prepareCheckpointWrite, readCheckpointHead, readJournalCheckpoint, validateCheckpointDelta } from '../web/checkpoint-journal.js';

const origin = 'https://catalog.example';
const url = path => `${origin}/${path}`;
const stores = ['crawlSessions', 'crawlBatches', ...CHECKPOINT_JOURNAL_STORES];

function checkpoint({ sessionId = 'journal', batch = 1, audited = [], processedOther = [], pending = [], pendingResources = [], checkedResources = [], pendingSitemaps = [], reviewedSitemaps = [], discoveryIssues = [], ...extra } = {}) {
  const canContinue = Boolean(pending.length || pendingSitemaps.length);
  return {
    version: 1, sessionId, batch, startUrl: url(''), origin, basePath: '/',
    audited, processedOther, pending, pendingResources, checkedResources, pendingSitemaps, reviewedSitemaps, discoveryIssues,
    counts: { audited: audited.length, processedOther: processedOther.length, pending: pending.length, checkedResources: checkedResources.length, known: audited.length + processedOther.length + pending.length + checkedResources.length },
    canContinue, discoveryComplete: !canContinue && !discoveryIssues.length, ...extra,
  };
}

function delta(next, changes) {
  const { sessionId, batch, startUrl, origin, basePath, counts, canContinue, discoveryComplete } = next;
  return {
    kind: 'crawl-checkpoint-delta', version: 1, sessionId, baseBatch: batch - 1, batch, startUrl, origin, basePath,
    summary: { counts, canContinue, discoveryComplete, unavailable: next.processedOther.filter(item => item.state === 'unavailable').length, nonHtml: next.processedOther.filter(item => item.state === 'not-html').length, pendingSitemapCount: next.pendingSitemaps.length, pendingResourceCount: next.pendingResources.length, checkedResourceCount: next.checkedResources.length },
    ...changes,
  };
}

function commit(db, input, { report = 'exact report evidence', afterStored } = {}) {
  const source = input.delta || input.checkpoint;
  return storageTransaction(db, stores, 'readwrite', (tx, controls) => {
    tx.objectStore('crawlSessions').put({ id: source.sessionId, latestBatch: source.batch });
    tx.objectStore('crawlBatches').add({ sessionId: source.sessionId, batch: source.batch, report });
    prepareCheckpointWrite(tx, controls, { ...input, onStored: head => { afterStored?.(tx, head); controls.setResult(head); } });
  });
}

async function legacy(db, cp) {
  await storageTransaction(db, ['crawlCheckpoints', 'crawlSessions', 'crawlBatches'], 'readwrite', tx => {
    tx.objectStore('crawlCheckpoints').put({ id: cp.sessionId, checkpoint: cp });
    tx.objectStore('crawlSessions').put({ id: cp.sessionId, latestBatch: cp.batch });
    tx.objectStore('crawlBatches').add({ sessionId: cp.sessionId, batch: cp.batch, report: 'original legacy evidence' });
  });
}

function instrument(db) {
  const events = [], transaction = db.transaction.bind(db);
  db.transaction = (...args) => {
    const tx = transaction(...args), objectStore = tx.objectStore.bind(tx), wrapped = new Map();
    tx.objectStore = name => {
      if (wrapped.has(name)) return wrapped.get(name);
      const store = objectStore(name);
      for (const method of ['get', 'getAll', 'openCursor', 'put', 'add']) {
        const original = store[method].bind(store);
        store[method] = (...values) => {
          events.push({ store: name, method, key: method === 'get' ? values[0] : undefined, bytes: ['put', 'add'].includes(method) ? Buffer.byteLength(JSON.stringify(values[0])) : 0 });
          return original(...values);
        };
      }
      wrapped.set(name, store); return store;
    };
    return tx;
  };
  return events;
}

function equalCheckpoint(actual, expected) {
  for (const key of Object.keys(expected)) assert.deepEqual(actual[key], expected[key], `checkpoint field ${key}`);
}

test('new crawl journals replay resource completion and genuine later page promotion exactly', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const asset = url('static/logo.svg'), page = url('article/1'), map = url('sitemap.xml');
  const first = checkpoint({ audited: [url('')], pending: [page, asset], pendingResources: [asset], pendingSitemaps: [map] });
  await commit(db, { delta: delta(first, { auditedAdded: first.audited, pendingAdded: first.pending, pendingResourcesAdded: [asset], pendingSitemapsAdded: [map] }) });
  const second = checkpoint({ batch: 2, audited: [url(''), page], checkedResources: [asset], reviewedSitemaps: [map] });
  await commit(db, { delta: delta(second, { auditedAdded: [page], pendingRemoved: [page, asset], pendingResourcesRemoved: [asset], checkedResourcesAdded: [asset], pendingSitemapsRemoved: [map], reviewedSitemapsAdded: [map] }) });
  equalCheckpoint(await readJournalCheckpoint(db, 'journal'), second);
  const promoted = checkpoint({ batch: 3, audited: second.audited, pending: [asset], reviewedSitemaps: [map] });
  await commit(db, { delta: delta(promoted, { checkedResourcesRemoved: [asset], pendingAdded: [asset] }) });
  equalCheckpoint(await readJournalCheckpoint(db, 'journal'), promoted);
  const fourth = checkpoint({ batch: 4, audited: [...second.audited, asset], reviewedSitemaps: [map] });
  await commit(db, { delta: delta(fourth, { auditedAdded: [asset], pendingRemoved: [asset] }) });
  equalCheckpoint(await readJournalCheckpoint(db, 'journal'), fourth);
  assert.equal((await readCheckpointHead(db, 'journal')).base.kind, 'empty');
  assert.equal(await readCrawlRecord(db, 'crawlCheckpoints', 'journal'), undefined);
  assert.equal(await readCrawlRecord(db, 'crawlCheckpointBases', ['journal', 1]), undefined);
  assert.equal((await readCrawlRecord(db, 'crawlBatches', ['journal', 1])).report, 'exact report evidence');
});

test('100000 queued URLs migrate once; subsequent 250-page saves serialize only changes and a small head', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const initial = checkpoint({ batch: 7, audited: Array.from({ length: 1013 }, (_, index) => url(`old/${index}`)), pending: Array.from({ length: 100000 }, (_, index) => url(`catalog/article/${index}`)) });
  // The real v2 format did not yet distinguish resources.
  delete initial.pendingResources; delete initial.checkedResources; delete initial.counts.checkedResources;
  await legacy(db, initial);
  const events = instrument(db), batchSize = 250;
  const firstPages = initial.pending.slice(0, batchSize);
  const first = checkpoint({ batch: 8, audited: [...initial.audited, ...firstPages], pending: initial.pending.slice(batchSize) });
  await commit(db, { delta: delta(first, { auditedAdded: firstPages, pendingRemoved: firstPages }) });
  assert.equal(events.filter(item => item.store === 'crawlCheckpoints' && item.method === 'get').length, 1, 'the old queue is read once to attach its immutable baseline');
  assert.equal(events.filter(item => item.store === 'crawlCheckpoints' && ['put', 'add'].includes(item.method)).length, 0, 'migration must never rewrite the old checkpoint');
  assert.equal(events.filter(item => item.store === 'crawlCheckpointBases' && ['put', 'add'].includes(item.method)).length, 0, 'migration references the old record without copying it');
  events.length = 0;
  const nextPages = initial.pending.slice(batchSize, 2 * batchSize);
  const next = checkpoint({ batch: 9, audited: [...first.audited, ...nextPages], pending: initial.pending.slice(2 * batchSize) });
  await commit(db, { delta: delta(next, { auditedAdded: nextPages, pendingRemoved: nextPages }), baseCheckpoint: initial });
  assert.deepEqual(events.filter(item => item.method === 'get').map(item => item.store), ['crawlCheckpointHeads']);
  assert.ok(events.every(item => !['getAll', 'openCursor'].includes(item.method)), 'ordinary saving cannot enumerate history');
  const progressWrites = events.filter(item => item.store.startsWith('crawlCheckpoint') && ['put', 'add'].includes(item.method));
  assert.equal(progressWrites.length, 2, 'one immutable delta and one small committed header');
  const bytesWritten = progressWrites.reduce((sum, item) => sum + item.bytes, 0), fullBytes = Buffer.byteLength(JSON.stringify(next));
  assert.ok(bytesWritten < 40000, `250 page changes wrote ${bytesWritten} bytes`);
  assert.ok(bytesWritten < fullBytes / 100, 'work scales with changed URLs, not the 100000-entry backlog');
  events.length = 0;
  assert.equal((await readCheckpointHead(db, 'journal')).batch, 9);
  assert.deepEqual(events.map(item => item.store), ['crawlCheckpointHeads'], 'ordinary progress reads never load URL queues');
  events.length = 0;
  const resumed = await readJournalCheckpoint(db, 'journal');
  equalCheckpoint(resumed, next);
  assert.equal(events.filter(item => item.store === 'crawlBatches').length, 0, 'resuming reads progress only, never historical report bodies');
  assert.deepEqual(validateContinuation(resumed).audited, next.audited);
  assert.deepEqual(validateContinuation(resumed).pending, next.pending);
  assert.deepEqual((await readCrawlRecord(db, 'crawlCheckpoints', 'journal')).checkpoint, initial);
  assert.equal((await readCrawlRecord(db, 'crawlBatches', ['journal', 7])).report, 'original legacy evidence');
  t.diagnostic(`100000-URL fixture: ${fullBytes} full checkpoint bytes versus ${bytesWritten} committed delta/head bytes for 250 changes.`);
});

test('a legacy crawl with over one million checked resources retains every URL and saves only each new batch', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const asset = url('asset/new.svg');
  const initial = checkpoint({
    batch: 7, audited: [url('old')],
    pending: [...Array.from({ length: 500 }, (_, index) => url(`next/${index}`)), asset],
    pendingResources: [asset],
    checkedResources: Array.from({ length: 1_000_001 }, (_, index) => url(`asset/${index}`)),
  });
  await legacy(db, initial);
  const events = instrument(db), firstPages = initial.pending.slice(0, 250);
  const first = checkpoint({
    batch: 8, audited: [...initial.audited, ...firstPages], pending: initial.pending.slice(250),
    pendingResources: [asset], checkedResources: initial.checkedResources,
  });
  await commit(db, { delta: delta(first, { auditedAdded: firstPages, pendingRemoved: firstPages }) });
  assert.equal(events.filter(item => item.store === 'crawlCheckpoints' && item.method === 'get').length, 1, 'migration reads the full legacy baseline once');
  assert.ok(events.every(item => !['crawlCheckpoints', 'crawlCheckpointBases'].includes(item.store) || !['put', 'add'].includes(item.method)), 'migration must not copy or rewrite the million stored identities');

  events.length = 0;
  const nextPages = first.pending.slice(0, 250);
  const next = checkpoint({
    batch: 9, audited: [...first.audited, ...nextPages],
    checkedResources: [...initial.checkedResources, asset],
  });
  await commit(db, { delta: delta(next, { auditedAdded: nextPages, pendingRemoved: first.pending, pendingResourcesRemoved: [asset], checkedResourcesAdded: [asset] }) });
  assert.deepEqual(events.filter(item => item.method === 'get').map(item => item.store), ['crawlCheckpointHeads'], 'subsequent saves do not read cumulative URL arrays');
  const writes = events.filter(item => item.store.startsWith('crawlCheckpoint') && ['put', 'add'].includes(item.method));
  assert.equal(writes.length, 2);
  const bytes = writes.reduce((total, item) => total + item.bytes, 0);
  assert.ok(bytes < 40000, `a 250-page save wrote ${bytes} bytes despite a million-resource history`);
  const resumed = await readJournalCheckpoint(db, 'journal');
  equalCheckpoint(resumed, next);
  assert.equal(resumed.checkedResources.length, 1_000_002);
  assert.equal(resumed.counts.known, 1_000_503);
  assert.equal((await readCrawlRecord(db, 'crawlBatches', ['journal', 7])).report, 'original legacy evidence');
  t.diagnostic(`1,000,001-resource legacy fixture: ${bytes} committed delta/head bytes for the next 250 pages and one resource.`);
});

test('journal summaries reject unsafe or malformed counts without limiting valid cumulative totals', () => {
  const complete = checkpoint({ audited: [url('page')] });
  const changes = delta(complete, { auditedAdded: complete.audited });
  for (const count of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => validateCheckpointDelta({ ...changes, summary: { ...changes.summary, counts: { ...changes.summary.counts, audited: count, known: count } } }), /invalid progress counts/);
    assert.throws(() => validateCheckpointDelta({ ...changes, summary: { ...changes.summary, pendingResourceCount: count } }), /invalid pendingResourceCount/);
  }
  const overMillion = { ...changes, summary: { ...changes.summary, counts: { ...changes.summary.counts, checkedResources: 1_000_001, known: 1_000_002 }, checkedResourceCount: 1_000_001 } };
  assert.deepEqual(validateCheckpointDelta(overMillion).summary.counts, overMillion.summary.counts);
  assert.throws(() => validateCheckpointDelta({ ...changes, auditedAdded: new Array(1_000_001) }), /invalid changed URL/, 'sparse invalid identities are rejected regardless of the array length');
});

test('failed first migration rolls back report, metadata, head, and delta while retaining the legacy checkpoint', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ batch: 7, pending: [url('next')] }); await legacy(db, first);
  const next = checkpoint({ batch: 8, audited: [url('next')] });
  await assert.rejects(commit(db, { delta: delta(next, { auditedAdded: next.audited, pendingRemoved: first.pending }) }, {
    afterStored(tx) { tx.objectStore('crawlBatches').add({ sessionId: 'journal', batch: 7, report: 'cannot overwrite legacy evidence' }); },
  }));
  assert.equal(await readCheckpointHead(db, 'journal'), undefined);
  assert.equal(await readCrawlRecord(db, 'crawlCheckpointDeltas', ['journal', 8]), undefined);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', ['journal', 8]), undefined);
  assert.equal((await readCrawlRecord(db, 'crawlSessions', 'journal')).latestBatch, 7);
  assert.deepEqual(await readJournalCheckpoint(db, 'journal'), first);
  assert.equal((await readCrawlRecord(db, 'crawlBatches', ['journal', 7])).report, 'original legacy evidence');
});

test('an aborted later batch cannot advance a previously committed journal head', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ batch: 7, pending: [url('next')] }); await commit(db, { checkpoint: first });
  const next = checkpoint({ batch: 8, audited: [url('next')] });
  await assert.rejects(commit(db, { delta: delta(next, { auditedAdded: next.audited, pendingRemoved: first.pending }) }, {
    afterStored() { throw new Error('Interrupted before commit'); },
  }), /Interrupted before commit/);
  assert.equal((await readCheckpointHead(db, 'journal')).batch, 7);
  assert.equal(await readCrawlRecord(db, 'crawlCheckpointDeltas', ['journal', 8]), undefined);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', ['journal', 8]), undefined);
  equalCheckpoint(await readJournalCheckpoint(db, 'journal'), first);
});

test('skipped, stale, and out-of-scope deltas reject atomically without replacing saved evidence', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ batch: 7, pending: [url('next')] }); await commit(db, { checkpoint: first });
  const complete = checkpoint({ batch: 9, audited: [url('next')] });
  await assert.rejects(commit(db, { delta: delta(complete, { auditedAdded: complete.audited, pendingRemoved: first.pending }) }), /preceding batch/);
  await assert.rejects(commit(db, { delta: delta({ ...complete, batch: 6 }, {}) }), /newer checkpoint/);
  await assert.rejects(commit(db, { delta: delta({ ...complete, batch: 8 }, { auditedAdded: ['https://outside.example/'] }) }), /outside the saved crawl scope/);
  assert.equal((await readCheckpointHead(db, 'journal')).batch, 7);
  assert.equal((await readCrawlRecord(db, 'crawlSessions', 'journal')).latestBatch, 7);
  for (const batch of [6, 8, 9]) assert.equal(await readCrawlRecord(db, 'crawlBatches', ['journal', batch]), undefined);
});

test('full checkpoint imports replace only the current baseline, retaining earlier reports and progress records', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ pending: [url('old')] });
  await commit(db, { delta: delta(first, { pendingAdded: first.pending }) });
  const imported = checkpoint({ batch: 10, audited: [url('old')], pending: [url('imported')] });
  await commit(db, { checkpoint: imported });
  equalCheckpoint(await readJournalCheckpoint(db, 'journal'), imported);
  assert.equal((await readCheckpointHead(db, 'journal')).base.kind, 'snapshot');
  assert.ok(await readCrawlRecord(db, 'crawlCheckpointDeltas', ['journal', 1]));
  assert.equal((await readCrawlRecord(db, 'crawlBatches', ['journal', 1])).report, 'exact report evidence');
  const next = checkpoint({ batch: 11, audited: [...imported.audited, ...imported.pending] });
  await commit(db, { delta: delta(next, { pendingRemoved: imported.pending, auditedAdded: imported.pending }) });
  equalCheckpoint(await readJournalCheckpoint(db, 'journal'), next);
  // Reopening a portable bundle may restore missing earlier report bodies
  // while leaving its same-batch checkpoint untouched.
  await storageTransaction(db, stores, 'readwrite', (tx, controls) => {
    tx.objectStore('crawlBatches').add({ sessionId: 'journal', batch: 9, report: 'restored earlier evidence' });
    prepareCheckpointWrite(tx, controls, { checkpoint: next });
  });
  assert.equal((await readCheckpointHead(db, 'journal')).base.batch, 10);
  assert.equal((await readCrawlRecord(db, 'crawlBatches', ['journal', 9])).report, 'restored earlier evidence');
});

test('a newer legacy import is respected on resume and becomes the next exact journal baseline', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ pending: [url('old')] }); await commit(db, { delta: delta(first, { pendingAdded: first.pending }) });
  const imported = checkpoint({ batch: 10, audited: [url('old')], pending: [url('imported')] });
  await storageTransaction(db, 'crawlCheckpoints', 'readwrite', tx => tx.objectStore('crawlCheckpoints').put({ id: 'journal', checkpoint: imported }));
  equalCheckpoint(await readJournalCheckpoint(db, 'journal'), imported);
  const next = checkpoint({ batch: 11, audited: [...imported.audited, ...imported.pending] });
  await commit(db, { delta: delta(next, { pendingRemoved: imported.pending, auditedAdded: imported.pending }), baseCheckpoint: imported });
  assert.deepEqual((await readCheckpointHead(db, 'journal')).base, { kind: 'snapshot', batch: 10 });
  equalCheckpoint(await readJournalCheckpoint(db, 'journal'), next);
  assert.deepEqual((await readCrawlRecord(db, 'crawlCheckpoints', 'journal')).checkpoint, imported);
});

test('an imported checkpoint without browser history is snapshotted only once before continuation', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const imported = checkpoint({ batch: 20, pending: [url('next')] });
  const next = checkpoint({ batch: 21, audited: imported.pending });
  await commit(db, { delta: delta(next, { auditedAdded: imported.pending, pendingRemoved: imported.pending }), baseCheckpoint: imported });
  assert.deepEqual((await readCheckpointHead(db, 'journal')).base, { kind: 'snapshot', batch: 20 });
  equalCheckpoint(await readJournalCheckpoint(db, 'journal'), next);
});

test('an entry-only cancelled crawl can save one explicit redirect scope snapshot without discarding its old progress', async t => {
  for (const legacyOnly of [false, true]) {
    const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
    const first = checkpoint({ batch: 7, pending: [url('')] });
    if (legacyOnly) await legacy(db, first); else await commit(db, { checkpoint: first });
    const next = checkpoint({ batch: 8, origin: 'https://redirected.example', audited: ['https://redirected.example/'], processedOther: [{ url: url(''), state: 'redirect-alias', reason: 'Audited as https://redirected.example/' }] });
    const scopeTransition = { reason: 'entry-redirect', baseBatch: 7, origin: first.origin, basePath: first.basePath };
    await commit(db, { checkpoint: next, scopeTransition, transitionBase: await readJournalCheckpoint(db, 'journal') });
    assert.equal((await readCheckpointHead(db, 'journal')).origin, 'https://redirected.example');
    equalCheckpoint(await readJournalCheckpoint(db, 'journal'), next);
    if (legacyOnly) assert.deepEqual((await readCrawlRecord(db, 'crawlCheckpoints', 'journal')).checkpoint, first);
    else assert.deepEqual((await readCrawlRecord(db, 'crawlCheckpointBases', ['journal', 7])).checkpoint, first);
    assert.ok(await readCrawlRecord(db, 'crawlBatches', ['journal', 7]));
  }
});

test('scope transition cannot rebase a populated queue, bypass the parent batch, or weaken ordinary scope checks', async t => {
  for (const initial of [
    checkpoint({ batch: 7, pending: [url(''), url('second')] }),
    checkpoint({ batch: 7, pending: [url('')], audited: [url('old')] }),
    checkpoint({ batch: 7, pending: [url('')], pendingResources: [url('')] }),
    checkpoint({ batch: 7, pending: [url('')], pendingSitemaps: [url('map.xml')] }),
    checkpoint({ batch: 7, pending: [url('')], reviewedSitemaps: [url('map.xml')] }),
  ]) {
    const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
    await commit(db, { checkpoint: initial });
    const next = checkpoint({ batch: 8, origin: 'https://redirected.example', audited: ['https://redirected.example/'] });
    const scopeTransition = { reason: 'entry-redirect', baseBatch: 7, origin: initial.origin, basePath: initial.basePath };
    await assert.rejects(commit(db, { checkpoint: next, scopeTransition, transitionBase: initial }), /only an untouched saved entry/);
    assert.equal((await readCheckpointHead(db, 'journal')).batch, 7);
    assert.equal(await readCrawlRecord(db, 'crawlBatches', ['journal', 8]), undefined);
  }
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ batch: 7, pending: [url('')] }); await commit(db, { checkpoint: first });
  const next = checkpoint({ batch: 8, origin: 'https://redirected.example', audited: ['https://redirected.example/'] });
  const scopeTransition = { reason: 'entry-redirect', baseBatch: 7, origin: first.origin, basePath: first.basePath };
  await assert.rejects(commit(db, { checkpoint: next }), /different crawl scope/);
  await assert.rejects(commit(db, { checkpoint: next, scopeTransition }), /without its saved entry checkpoint/);
  await assert.rejects(commit(db, { checkpoint: next, scopeTransition: { ...scopeTransition, baseBatch: 6 }, transitionBase: first }), /invalid entry redirect/);
  await assert.rejects(commit(db, { checkpoint: { ...next, batch: 9 }, scopeTransition, transitionBase: first }), /invalid entry redirect/);
  await assert.rejects(commit(db, { delta: delta(next, { auditedAdded: next.audited }), scopeTransition, transitionBase: first }), /requires a full checkpoint/);
  assert.equal((await readCheckpointHead(db, 'journal')).batch, 7);
});

test('missing journal entries are reported as corruption, never resumed with a shortened queue', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ pending: [url('next')] }); await commit(db, { delta: delta(first, { pendingAdded: first.pending }) });
  await storageTransaction(db, 'crawlCheckpointDeltas', 'readwrite', tx => tx.objectStore('crawlCheckpointDeltas').delete(['journal', 1]));
  await assert.rejects(readJournalCheckpoint(db, 'journal'), /committed progress record is missing/);
  assert.equal((await readCheckpointHead(db, 'journal')).batch, 1);
});

test('invalid count transitions cannot commit, and replay also detects corrupted stored entries', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ audited: [url('page')] });
  await commit(db, { delta: delta(first, { auditedAdded: first.audited }) });
  const falseCounts = checkpoint({ batch: 2, audited: [url('page'), url('missing')] });
  await assert.rejects(commit(db, { delta: delta(falseCounts, {}) }), /preceding progress totals/);
  assert.equal((await readCheckpointHead(db, 'journal')).batch, 1);
  const validSecond = delta(falseCounts, { auditedAdded: [url('missing')] });
  await commit(db, { delta: validSecond });
  await storageTransaction(db, 'crawlCheckpointDeltas', 'readwrite', tx => {
    tx.objectStore('crawlCheckpointDeltas').put({ sessionId: 'journal', batch: 2, delta: { ...validSecond, auditedAdded: [] } });
  });
  await assert.rejects(readJournalCheckpoint(db, 'journal'), /does not match its progress totals/);
  const db2 = await openCrawlDatabase(new IDBFactory()); t.after(() => db2.close());
  const duplicate = checkpoint({ audited: [url('page')], checkedResources: [url('page')] });
  await commit(db2, { delta: delta(duplicate, { auditedAdded: duplicate.audited, checkedResourcesAdded: duplicate.checkedResources }) });
  await assert.rejects(readJournalCheckpoint(db2, 'journal'), /conflicting crawl roles/);
});

test('large journal replay yields progress and can be cancelled without touching any saved record', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  for (let batch = 1; batch <= 18; batch++) {
    const next = checkpoint({ batch, audited: Array.from({ length: batch }, (_, index) => url(`page/${index + 1}`)) });
    await commit(db, { delta: delta(next, { auditedAdded: [url(`page/${batch}`)] }) });
  }
  const controller = new AbortController(), progress = [];
  await assert.rejects(readJournalCheckpoint(db, 'journal', { signal: controller.signal, onProgress(value) { progress.push(value); controller.abort(); } }), error => error.name === 'AbortError');
  assert.deepEqual(progress, [{ batch: 8, latestBatch: 18 }]);
  assert.equal((await readCheckpointHead(db, 'journal')).batch, 18);
  assert.equal((await readJournalCheckpoint(db, 'journal')).audited.length, 18);
});

test('actual live crawler deltas round-trip through storage without full checkpoint exports between batches', async t => {
  const hits = new Map();
  const server = http.createServer((request, response) => {
    hits.set(request.url, (hits.get(request.url) || 0) + 1);
    const body = request.url === '/' ? '<a href="/article/one">One</a><a href="/article/two">Two</a><img src="/asset/banner.svg">' : request.url === '/asset/banner.svg' ? '<a href="/must-not-crawl">HTML fallback link</a>' : '';
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(`<!doctype html><html lang="en"><head><title>Fixture</title><meta name="description" content="Fixture"></head><body><h1>Fixture</h1>${body}</body></html>`);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const config = { startUrl: `http://127.0.0.1:${server.address().port}/`, basePath: '/', allowPrivate: true, discoverSitemaps: false, respectRobots: false, maxPages: 1, maxChecks: 1, concurrency: 1 };
  const session = createCrawlSession(config), db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  let latest;
  for (let batch = 1; batch <= 6; batch++) {
    latest = await scanSite(config, { session, checkpointMode: 'delta' });
    assert.equal(latest.continuation, undefined, 'the running path never serializes all known URLs');
    await commit(db, { delta: latest.continuationDelta });
    if (!latest.crawlProgress.canContinue) break;
  }
  assert.equal(latest.crawlProgress.canContinue, false, 'finite page and resource queues finish');
  equalCheckpoint(await readJournalCheckpoint(db, latest.crawlProgress.sessionId), exportCrawlCheckpoint(session));
  assert.equal(hits.get('/asset/banner.svg'), 1, 'a resource is checked once across batch boundaries');
  assert.equal(hits.get('/must-not-crawl'), undefined, 'HTML returned for an image never creates page discovery work');
});
