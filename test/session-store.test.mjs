import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { HISTORY_DATABASE_VERSION, openCrawlDatabase, readCrawlRecord, readLegacyHistory, readLegacyHistoryIdentity, storageTransaction } from '../web/session-store.js';

const deadline = { timeoutMs: 20 };

test('a stalled database open rejects instead of leaving saving forever; a late connection closes', async () => {
  const request = {};
  let closed = 0;
  const opened = openCrawlDatabase({ open: () => request }, deadline);
  await assert.rejects(opened, error => error.code === 'PAGEGATE_STORAGE_TIMEOUT');
  request.result = { close() { closed++; } };
  request.onsuccess();
  assert.equal(closed, 1);
});

test('a timed-out open aborts a late upgrade without creating stores', async () => {
  const request = {};
  let aborted = 0;
  const opened = openCrawlDatabase({ open: () => request }, deadline);
  await assert.rejects(opened, error => error.code === 'PAGEGATE_STORAGE_TIMEOUT');
  request.transaction = { abort() { aborted++; } };
  request.result = { createObjectStore() { throw new Error('Late upgrade must not mutate the schema'); } };
  request.onupgradeneeded();
  assert.equal(aborted, 1);
});

test('blocked opens reject clearly and close their late connection', async () => {
  const request = {};
  let closed = 0;
  const opened = openCrawlDatabase({ open: () => request }, { blockedMessage: 'Close another PageGate tab.' });
  request.onblocked();
  await assert.rejects(opened, error => error.code === 'PAGEGATE_STORAGE_BLOCKED' && error.message === 'Close another PageGate tab.');
  request.result = { close() { closed++; } };
  request.onsuccess();
  assert.equal(closed, 1);
});

test('the current upgrade adds journal stores and the history index without rewriting v2 records', async () => {
  const factory = new IDBFactory();
  const first = await new Promise((resolve, reject) => {
    const request = factory.open('pagegate-history', 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('checks', { keyPath: 'id' });
      db.createObjectStore('crawlSessions', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
      db.createObjectStore('crawlCheckpoints', { keyPath: 'id' });
      db.createObjectStore('crawlBatches', { keyPath: ['sessionId', 'batch'] });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await storageTransaction(first, ['checks', 'crawlCheckpoints', 'crawlSessions', 'crawlBatches'], 'readwrite', tx => {
    tx.objectStore('checks').put({ id: 'legacy', createdAt: '2026-12-02', report: { findings: ['original evidence'] } });
    tx.objectStore('crawlCheckpoints').put({ id: 'existing', checkpoint: { batch: 2567 } });
    tx.objectStore('crawlSessions').put({ id: 'existing', latestBatch: 2567, updatedAt: '2026-12-03' });
    tx.objectStore('crawlBatches').put({ sessionId: 'existing', batch: 1, report: { findings: ['first batch evidence'] } });
  });
  first.close();
  const reopened = await openCrawlDatabase(factory);
  assert.equal(reopened.version, HISTORY_DATABASE_VERSION);
  assert.equal(reopened.version, 5);
  assert.deepEqual(Array.from(reopened.objectStoreNames), ['checks', 'crawlBatchMetadata', 'crawlBatches', 'crawlCheckpointBases', 'crawlCheckpointChunks', 'crawlCheckpointDeltas', 'crawlCheckpointHeads', 'crawlCheckpointStages', 'crawlCheckpoints', 'crawlSessions']);
  assert.deepEqual(Array.from(reopened.transaction('crawlCheckpoints').objectStore('crawlCheckpoints').indexNames), ['checkpointBatch']);
  assert.deepEqual(Array.from(reopened.transaction('crawlBatchMetadata').objectStore('crawlBatchMetadata').indexNames), ['sessionId']);
  assert.deepEqual(Array.from(reopened.transaction('checks').objectStore('checks').indexNames), ['createdAt']);
  assert.deepEqual((await readCrawlRecord(reopened, 'checks', 'legacy')).report.findings, ['original evidence']);
  assert.equal((await readCrawlRecord(reopened, 'crawlCheckpoints', 'existing')).checkpoint.batch, 2567);
  assert.equal((await readCrawlRecord(reopened, 'crawlSessions', 'existing')).latestBatch, 2567);
  assert.deepEqual((await readCrawlRecord(reopened, 'crawlBatches', ['existing', 1])).report.findings, ['first batch evidence']);
  assert.equal(await readCrawlRecord(reopened, 'crawlCheckpointHeads', 'existing'), undefined);
  reopened.close();
});

test('v5 indexes existing legacy reports and makes older v3 writers reload', async () => {
  const factory = new IDBFactory();
  const old = await new Promise((resolve, reject) => {
    const request = factory.open('pagegate-history', 3);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('checks', { keyPath: 'id' });
      db.createObjectStore('crawlSessions', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
      for (const name of ['crawlCheckpoints', 'crawlCheckpointHeads']) db.createObjectStore(name, { keyPath: 'id' });
      for (const name of ['crawlBatches', 'crawlCheckpointBases', 'crawlCheckpointDeltas']) db.createObjectStore(name, { keyPath: ['sessionId', 'batch'] });
      db.createObjectStore('crawlBatchMetadata', { keyPath: ['sessionId', 'batch'] }).createIndex('sessionId', 'sessionId');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const entries = [
    { id: 'first', createdAt: '2026-12-01', report: { findings: ['first original evidence'] } },
    { id: 'second', createdAt: '2026-12-02', report: { findings: ['second original evidence'] } },
  ];
  const head = { id: 'existing', batch: 2567, summary: { counts: { audited: 543814 } } };
  await storageTransaction(old, ['checks', 'crawlCheckpointHeads'], 'readwrite', tx => {
    for (const entry of entries) tx.objectStore('checks').put(entry);
    tx.objectStore('crawlCheckpointHeads').put(head);
  });
  let versionChanges = 0;
  old.onversionchange = () => { versionChanges++; old.close(); };
  const current = await openCrawlDatabase(factory);
  assert.equal(current.version, 5);
  assert.equal(versionChanges, 1);
  assert.throws(() => old.transaction('checks', 'readwrite'), { name: 'InvalidStateError' });
  await assert.rejects(new Promise((resolve, reject) => {
    const request = factory.open('pagegate-history', 3);
    request.onsuccess = () => { request.result.close(); resolve(); };
    request.onerror = () => reject(request.error);
  }), { name: 'VersionError' });
  const indexed = await storageTransaction(current, 'checks', 'readonly', (tx, { setResult, guard }) => {
    const request = tx.objectStore('checks').index('createdAt').getAll();
    request.onsuccess = guard(() => setResult(request.result));
  });
  assert.deepEqual(indexed, entries, 'index creation preserves and indexes the existing report bodies');
  assert.deepEqual(await readCrawlRecord(current, 'crawlCheckpointHeads', 'existing'), head);
  current.close();
});

test('a failed report write rolls back checkpoint and session metadata atomically', async () => {
  const db = await openCrawlDatabase(new IDBFactory());
  await storageTransaction(db, ['crawlCheckpoints', 'crawlSessions', 'crawlBatches'], 'readwrite', tx => {
    tx.objectStore('crawlCheckpoints').put({ id: 'saved', batch: 2567 });
    tx.objectStore('crawlSessions').put({ id: 'saved', latestBatch: 2567 });
    tx.objectStore('crawlBatches').add({ sessionId: 'saved', batch: 2567, report: 'saved evidence' });
  });
  await assert.rejects(storageTransaction(db, ['crawlCheckpoints', 'crawlSessions', 'crawlBatches'], 'readwrite', tx => {
    tx.objectStore('crawlCheckpoints').put({ id: 'saved', batch: 2568 });
    tx.objectStore('crawlSessions').put({ id: 'saved', latestBatch: 2568 });
    // The report cannot be inserted, simulating an IDB request failure after
    // the other writes succeeded but before the transaction committed.
    tx.objectStore('crawlBatches').add({ sessionId: 'saved', batch: 2567, report: 'duplicate' });
  }));
  assert.equal((await readCrawlRecord(db, 'crawlCheckpoints', 'saved')).batch, 2567);
  assert.equal((await readCrawlRecord(db, 'crawlSessions', 'saved')).latestBatch, 2567);
  assert.equal((await readCrawlRecord(db, 'crawlBatches', ['saved', 2567])).report, 'saved evidence');
  db.close();
});

test('exceptions in a storage request callback abort every pending write', async () => {
  const db = await openCrawlDatabase(new IDBFactory());
  await assert.rejects(storageTransaction(db, ['crawlCheckpoints', 'crawlSessions'], 'readwrite', (tx, { guard }) => {
    tx.objectStore('crawlCheckpoints').put({ id: 'partial', batch: 2568 });
    const request = tx.objectStore('crawlSessions').get('partial');
    request.onsuccess = guard(() => { throw new Error('Could not prepare session metadata'); });
  }), /Could not prepare session metadata/);
  assert.equal(await readCrawlRecord(db, 'crawlCheckpoints', 'partial'), undefined);
  db.close();
});

test('a stalled transaction aborts before rejecting and ignores late work', async () => {
  let aborted = 0, lateWork = 0, handler;
  const tx = { abort() { aborted++; } };
  const saved = storageTransaction({ transaction: () => tx }, 'crawlBatches', 'readwrite', (transaction, { guard }) => {
    handler = guard(() => { lateWork++; });
  }, deadline);
  await assert.rejects(saved, error => error.code === 'PAGEGATE_STORAGE_TIMEOUT');
  assert.equal(aborted, 1, 'retry cannot leave the previous transaction eligible to commit');
  handler();
  tx.oncomplete();
  assert.equal(lateWork, 0);
});

test('cancel while saving aborts all writes and leaves the earlier checkpoint available', async () => {
  const db = await openCrawlDatabase(new IDBFactory());
  await storageTransaction(db, 'crawlCheckpoints', 'readwrite', tx => {
    tx.objectStore('crawlCheckpoints').put({ id: 'resume', batch: 2567 });
  });
  const controller = new AbortController();
  const saved = storageTransaction(db, 'crawlCheckpoints', 'readwrite', tx => {
    tx.objectStore('crawlCheckpoints').put({ id: 'resume', batch: 2568 });
  }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(saved, error => error.name === 'AbortError');
  assert.equal((await readCrawlRecord(db, 'crawlCheckpoints', 'resume')).batch, 2567);
  db.close();
});

test('an already cancelled save never creates a write transaction', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(storageTransaction({ transaction() { assert.fail('Already cancelled'); } }, 'crawlBatches', 'readwrite', () => {}, { signal: controller.signal }), error => error.name === 'AbortError');
});

test('save only resolves after the complete transaction commits, not request success', async () => {
  let controls, resolved = false;
  const tx = { abort() {} };
  const saved = storageTransaction({ transaction: () => tx }, 'crawlBatches', 'readwrite', (transaction, work) => { controls = work; });
  saved.then(() => { resolved = true; });
  controls.setResult({ batch: 2567 });
  await Promise.resolve();
  assert.equal(resolved, false);
  tx.oncomplete();
  assert.deepEqual(await saved, { batch: 2567 });
});

test('a cancelled read never hangs waiting for a successful request', async () => {
  const controller = new AbortController();
  let aborted = 0;
  const tx = { abort() { aborted++; }, objectStore: () => ({ get: () => ({}) }) };
  const read = readCrawlRecord({ transaction: () => tx }, 'crawlCheckpoints', 'resume', { signal: controller.signal });
  controller.abort();
  await assert.rejects(read, error => error.name === 'AbortError');
  assert.equal(aborted, 1);
});

function trackLegacyReads(db, reads) {
  return { transaction(names, mode) {
    const tx = db.transaction(names, mode), objectStore = tx.objectStore.bind(tx);
    tx.objectStore = name => {
      const store = objectStore(name), get = store.get.bind(store), index = store.index.bind(store);
      store.get = key => { reads.push(key); return get(key); };
      store.index = indexName => {
        const indexed = index(indexName);
        indexed.openCursor = () => assert.fail('history lists use index keys, never value cursors');
        return indexed;
      };
      return store;
    };
    return tx;
  } };
}

function legacy(id, createdAt, startUrl = `https://example.test/${id}`, pages = 250) {
  return { id, createdAt, report: { kind: 'scan', startUrl, coverage: { pagesFetched: pages }, findings: ['x'.repeat(100000)] } };
}

test('reopening legacy history reads only live date/id keys after caching small metadata', async () => {
  const db = await openCrawlDatabase(new IDBFactory()), cache = new Map(), reads = [];
  const saved = [legacy('a', '2026-12-01'), legacy('b', '2026-12-02'), legacy('c', '2026-12-03')];
  await storageTransaction(db, 'checks', 'readwrite', tx => { for (const entry of saved) tx.objectStore('checks').put(entry); });
  const tracked = trackLegacyReads(db, reads);
  const first = await readLegacyHistory(tracked, { limit: 2, cache });
  assert.deepEqual(first.map(item => item.id), ['c', 'b']);
  assert.deepEqual(reads, ['c', 'b'], 'only visible uncached report bodies are decoded');
  assert.ok(JSON.stringify([...cache]).length < 1000, 'metadata cache has no saved finding/report payloads');
  reads.length = 0;
  assert.deepEqual(await readLegacyHistory(tracked, { limit: 2, cache }), first);
  assert.deepEqual(reads, [], 'history reopening does not clone either 100 KB report body again');
  reads.length = 0;
  const more = await readLegacyHistory(tracked, { limit: 3, cache });
  assert.deepEqual(more.map(item => item.id), ['c', 'b', 'a']);
  assert.deepEqual(reads, ['a'], 'show more reads only newly visible reports');
  db.close();
});

test('legacy metadata cache follows live deletes, updates, excluded IDs, invalid reports, and comparison snapshots', async () => {
  const db = await openCrawlDatabase(new IDBFactory()), cache = new Map(), reads = [], tracked = trackLegacyReads(db, reads);
  await storageTransaction(db, 'checks', 'readwrite', tx => {
    const store = tx.objectStore('checks');
    store.put(legacy('a', '2026-12-01'));
    store.put(legacy('b', '2026-12-02'));
    store.put({ id: 'invalid', createdAt: '2026-12-04', report: { kind: 'scan' } });
    store.put({ id: 'comparison', createdAt: '2026-12-03', report: { kind: 'comparison', current: legacy('current', 'unused').report } });
  });
  const first = await readLegacyHistory(tracked, { limit: 3, cache });
  assert.deepEqual(first.map(item => item.id), ['comparison', 'b', 'a']);
  assert.equal(first[0].startUrl, 'https://example.test/current');
  await storageTransaction(db, 'checks', 'readwrite', tx => {
    const store = tx.objectStore('checks');
    store.delete('b'); store.put(legacy('a', '2026-12-05', 'https://example.test/new', 13));
  });
  reads.length = 0;
  const next = await readLegacyHistory(tracked, { limit: 3, cache, excludeIds: new Set(['comparison']) });
  assert.deepEqual(next, [{ id: 'a', createdAt: '2026-12-05', startUrl: 'https://example.test/new', pages: 13 }]);
  assert.deepEqual(reads, ['a'], 'changed date invalidates metadata; invalid/excluded/deleted entries need no body read');
  db.close();
});

test('legacy deletion preflight finds fresh identities by keys even when the timestamp hint is stale', async () => {
  const db = await openCrawlDatabase(new IDBFactory()), reads = [], tracked = trackLegacyReads(db, reads);
  await storageTransaction(db, 'checks', 'readwrite', tx => {
    const store = tx.objectStore('checks');
    store.put(legacy('a', '2026-12-01')); store.put(legacy('b', '2026-12-01')); store.put(legacy('c', '2026-12-03'));
    store.put({ id: 'undated', report: legacy('undated', '').report });
  });
  assert.deepEqual(await readLegacyHistoryIdentity(tracked, 'a', { createdAtHint: '2026-12-01' }), { id: 'a', createdAt: '2026-12-01' });
  assert.deepEqual(await readLegacyHistoryIdentity(tracked, 'c', { createdAtHint: '2026-12-01' }), { id: 'c', createdAt: '2026-12-03' });
  assert.deepEqual(await readLegacyHistoryIdentity(tracked, 'b'), { id: 'b', createdAt: '2026-12-01' });
  assert.equal(await readLegacyHistoryIdentity(tracked, 'missing'), undefined);
  assert.deepEqual(await readLegacyHistoryIdentity(tracked, 'undated'), { id: 'undated', createdAt: undefined });
  assert.deepEqual(reads, [], 'preflight never reads a report body, including changed/missing entries');
  db.close();
});

test('cancelled legacy metadata loading publishes no partial cache or result', async () => {
  const db = await openCrawlDatabase(new IDBFactory()), cache = new Map(), controller = new AbortController();
  await storageTransaction(db, 'checks', 'readwrite', tx => tx.objectStore('checks').put(legacy('a', '2026-12-01')));
  const reading = readLegacyHistory(db, { cache }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(reading, { name: 'AbortError' });
  assert.equal(cache.size, 0);
  db.close();
});
