import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import {
  assertCrawlSessionAvailable, deleteCrawlSession, deleteLegacyReport, deleteSavedHistory,
  openCrawlDatabase, readCrawlRecord, storageTransaction,
} from '../web/session-store.js';

const rangeStores = ['crawlBatches', 'crawlBatchMetadata', 'crawlCheckpointBases', 'crawlCheckpointDeltas', 'crawlCheckpointChunks', 'crawlCheckpointStages'];
const scalarStores = ['crawlCheckpoints', 'crawlCheckpointHeads'];
const stores = ['crawlSessions', ...rangeStores, ...scalarStores, 'checks'];
const options = { keyRange: IDBKeyRange };
const selection = { sessionId: 'saved', expectedUpdatedAt: '2026-12-03T01:00:00Z', expectedLatestBatch: 3, expectedSavedBatchCount: 3 };

async function fixture(ids = ['saved', 'saved-extra']) {
  const db = await openCrawlDatabase(new IDBFactory());
  await storageTransaction(db, stores, 'readwrite', tx => {
    for (const id of ids) {
      tx.objectStore('crawlSessions').put({ id, updatedAt: selection.expectedUpdatedAt, latestBatch: 3, savedBatchCount: 3, startUrl: `https://example.test/${id}/` });
      for (const name of scalarStores) tx.objectStore(name).put({ id, payload: `${name}:${id}` });
      // Include a zero-number baseline and an orphan at the upper key boundary:
      // deletion must not depend on the latest batch or a ten-item UI window.
      for (const name of rangeStores) for (const batch of [0, 1, Number.MAX_SAFE_INTEGER]) {
        tx.objectStore(name).put({ sessionId: id, batch, id: 'prepared', index: 0, payload: `${name}:${id}:${batch}` });
      }
      tx.objectStore('checks').put({ id, createdAt: selection.expectedUpdatedAt, report: { findings: [`independent legacy report ${id}`] } });
    }
  });
  return db;
}

async function snapshot(db) {
  return storageTransaction(db, stores, 'readonly', (tx, { guard }) => {
    const result = {};
    for (const name of stores) {
      const request = tx.objectStore(name).getAll();
      request.onsuccess = guard(() => { result[name] = request.result; });
    }
    return result;
  });
}

test('one atomic crawl deletion removes every target range, preserves other histories, and hides its tiny tombstone', async () => {
  const db = await fixture(), before = await snapshot(db), reads = [], transactions = [];
  const tracked = {
    transaction(names, mode) {
      transactions.push({ names: [...names], mode });
      const tx = db.transaction(names, mode), objectStore = tx.objectStore.bind(tx), wrapped = new Map();
      tx.objectStore = name => {
        if (wrapped.has(name)) return wrapped.get(name);
        const store = objectStore(name);
        for (const method of ['get', 'getKey', 'getAll', 'openCursor', 'openKeyCursor']) {
          const original = store[method].bind(store);
          store[method] = (...args) => { reads.push({ name, method }); return original(...args); };
        }
        wrapped.set(name, store); return store;
      };
      return tx;
    },
  };
  assert.deepEqual(await deleteCrawlSession(tracked, selection, options), { deleted: true });
  assert.equal(transactions.length, 1);
  assert.equal(transactions[0].mode, 'readwrite');
  assert.deepEqual(new Set(transactions[0].names), new Set(stores.filter(name => name !== 'checks')));
  assert.deepEqual(reads, [{ name: 'crawlSessions', method: 'get' }], 'large report and checkpoint bodies are never read');

  const after = await snapshot(db), tombstone = after.crawlSessions.find(item => item.id === 'saved');
  assert.deepEqual(Object.keys(tombstone).sort(), ['deleted', 'deletedAt', 'id']);
  assert.equal(tombstone.deleted, true);
  assert.ok(Number.isFinite(Date.parse(tombstone.deletedAt)));
  for (const name of rangeStores) assert.deepEqual(after[name], before[name].filter(item => item.sessionId !== 'saved'));
  for (const name of scalarStores) assert.deepEqual(after[name], before[name].filter(item => item.id !== 'saved'));
  assert.deepEqual(after.checks, before.checks, 'a separate legacy snapshot with the same ID is outside this deletion');
  assert.deepEqual(after.crawlSessions.find(item => item.id === 'saved-extra'), before.crawlSessions.find(item => item.id === 'saved-extra'));
  const visible = await storageTransaction(db, 'crawlSessions', 'readonly', (tx, { setResult, guard }) => {
    const request = tx.objectStore('crawlSessions').index('updatedAt').getAllKeys();
    request.onsuccess = guard(() => setResult(request.result));
  });
  assert.deepEqual(visible, ['saved-extra']);
  assert.throws(() => assertCrawlSessionAvailable(tombstone), error => error.code === 'PAGEGATE_SESSION_DELETED');
  assert.equal(assertCrawlSessionAvailable(undefined), undefined);
  const other = after.crawlSessions.find(item => item.id === 'saved-extra');
  assert.equal(assertCrawlSessionAvailable(other), other);
  assert.deepEqual(await deleteCrawlSession(db, selection, options), { deleted: false });
  assert.deepEqual(await deleteCrawlSession(db, { sessionId: 'absent' }, options), { deleted: false });
  assert.deepEqual(await snapshot(db), after, 'repeat deletion does not recreate or change any record');
  db.close();
});

test('changed confirmation metadata prevents deletion without altering any stored result', async () => {
  const db = await fixture(), before = await snapshot(db);
  for (const changed of [
    { expectedUpdatedAt: '2026-12-02T01:00:00Z' },
    { expectedLatestBatch: 2 },
    { expectedSavedBatchCount: 2 },
  ]) {
    await assert.rejects(deleteCrawlSession(db, { ...selection, ...changed }, options), error => error.code === 'PAGEGATE_HISTORY_CHANGED');
    assert.deepEqual(await snapshot(db), before);
  }
  db.close();
});

test('legacy session metadata uses its saved batch list for the confirmation count', async () => {
  const db = await fixture();
  await storageTransaction(db, 'crawlSessions', 'readwrite', (tx, { guard }) => {
    const store = tx.objectStore('crawlSessions'), request = store.get('saved');
    request.onsuccess = guard(() => {
      const legacy = request.result;
      delete legacy.savedBatchCount;
      legacy.batches = [{ batch: 1 }, { batch: 2 }, { batch: 3 }];
      store.put(legacy);
    });
  });
  assert.deepEqual(await deleteCrawlSession(db, selection, options), { deleted: true });
  assert.equal((await readCrawlRecord(db, 'crawlSessions', 'saved')).deleted, true);
  db.close();
});

test('a request failure after range deletions rolls back the tombstone and every removed record', async () => {
  const db = await fixture(), before = await snapshot(db);
  const failing = {
    transaction(names, mode) {
      const tx = db.transaction(names, mode), objectStore = tx.objectStore.bind(tx);
      tx.objectStore = name => {
        const store = objectStore(name);
        if (name === 'crawlSessions') {
          const put = store.put.bind(store);
          store.put = value => {
            const request = put(value);
            // A distinct existing key triggers a real request failure after
            // the preceding range deletes and tombstone put have succeeded.
            if (value.deleted) {
              const failure = objectStore('crawlBatches').add({ sessionId: 'saved-extra', batch: 1 });
              // Let storageTransaction's bubbled error handler perform the
              // abort, rather than also asking the fixture to auto-abort twice.
              failure.onerror = event => event.preventDefault();
            }
            return request;
          };
        }
        return store;
      };
      return tx;
    },
  };
  await assert.rejects(deleteCrawlSession(failing, selection, options));
  assert.deepEqual(await snapshot(db), before);
  db.close();
});

test('cancelling a crawl deletion preserves the original history', async () => {
  const db = await fixture(), before = await snapshot(db), controller = new AbortController();
  const deletion = deleteCrawlSession(db, selection, { ...options, signal: controller.signal });
  controller.abort();
  await assert.rejects(deletion, error => error.name === 'AbortError');
  assert.deepEqual(await snapshot(db), before);
  db.close();
});

test('legacy deletion checks the selected timestamp and never changes another report or crawl', async () => {
  const db = await fixture(), before = await snapshot(db);
  await assert.rejects(deleteLegacyReport(db, { id: 'saved', expectedCreatedAt: 'changed' }), error => error.code === 'PAGEGATE_HISTORY_CHANGED');
  assert.deepEqual(await snapshot(db), before);
  const chosen = { id: 'saved', expectedCreatedAt: selection.expectedUpdatedAt };
  const deletion = deleteLegacyReport(db, chosen);
  chosen.id = 'saved-extra'; chosen.expectedCreatedAt = 'changed';
  assert.deepEqual(await deletion, { deleted: true }, 'the selected ID and confirmation values are captured before awaiting storage');
  const after = await snapshot(db);
  for (const name of stores.filter(name => name !== 'checks')) assert.deepEqual(after[name], before[name]);
  assert.deepEqual(after.checks, before.checks.filter(item => item.id !== 'saved'));
  assert.deepEqual(await deleteLegacyReport(db, { id: 'saved' }), { deleted: false });
  assert.deepEqual(await deleteLegacyReport(db, { id: 'absent' }), { deleted: false });
  db.close();
});

test('bulk deletion commits selected crawls and legacy entries together while preserving unselected histories', async () => {
  const db = await fixture(['saved', 'saved-extra', 'keep']), before = await snapshot(db), transactions = [], reads = [];
  const tracked = {
    transaction(names, mode) {
      transactions.push({ names: [...names], mode });
      const tx = db.transaction(names, mode), objectStore = tx.objectStore.bind(tx), wrapped = new Map();
      tx.objectStore = name => {
        if (wrapped.has(name)) return wrapped.get(name);
        const store = objectStore(name);
        for (const method of ['get', 'getKey', 'getAll', 'openCursor', 'openKeyCursor']) {
          const original = store[method].bind(store);
          store[method] = (...args) => { reads.push({ name, method }); return original(...args); };
        }
        wrapped.set(name, store); return store;
      };
      return tx;
    },
  };
  const result = await deleteSavedHistory(tracked, {
    sessions: [selection, { sessionId: 'saved-extra', expectedLatestBatch: 3 }, { ...selection }],
    legacy: [{ id: 'saved-extra', expectedCreatedAt: selection.expectedUpdatedAt }],
  }, options);
  assert.deepEqual(result, { deletedSessions: ['saved', 'saved-extra'], deletedLegacy: ['saved-extra'] });
  assert.equal(transactions.length, 1, 'the complete selection uses one transaction');
  assert.equal(transactions[0].mode, 'readwrite');
  assert.deepEqual(new Set(transactions[0].names), new Set(stores));
  assert.deepEqual(reads, [
    { name: 'crawlSessions', method: 'get' }, { name: 'crawlSessions', method: 'get' }, { name: 'checks', method: 'getKey' },
  ], 'only unique selected headers and legacy keys are read; no report body or URL ledger is loaded');

  const after = await snapshot(db);
  for (const name of rangeStores) assert.deepEqual(after[name], before[name].filter(item => item.sessionId === 'keep'));
  for (const name of scalarStores) assert.deepEqual(after[name], before[name].filter(item => item.id === 'keep'));
  assert.deepEqual(after.checks, before.checks.filter(item => item.id !== 'saved-extra'), 'the independently saved legacy result named saved remains');
  assert.deepEqual(after.crawlSessions.find(item => item.id === 'keep'), before.crawlSessions.find(item => item.id === 'keep'));
  for (const id of result.deletedSessions) assert.equal(after.crawlSessions.find(item => item.id === id).deleted, true);
  assert.deepEqual(await deleteSavedHistory(db, {
    sessions: [{ sessionId: 'saved' }, { sessionId: 'missing' }], legacy: [{ id: 'saved-extra' }, { id: 'missing' }],
  }, options), { deletedSessions: [], deletedLegacy: [] });
  assert.deepEqual(await snapshot(db), after);
  db.close();
});

test('one stale target prevents all selected deletions before any write is queued', async () => {
  for (const changedKind of ['session', 'legacy']) {
    const db = await fixture(), before = await snapshot(db), writes = [];
    const tracked = {
      transaction(names, mode) {
        const tx = db.transaction(names, mode), objectStore = tx.objectStore.bind(tx), wrapped = new Map();
        tx.objectStore = name => {
          if (wrapped.has(name)) return wrapped.get(name);
          const store = objectStore(name);
          for (const method of ['put', 'add', 'delete']) {
            const original = store[method].bind(store);
            store[method] = (...args) => { writes.push({ name, method }); return original(...args); };
          }
          wrapped.set(name, store); return store;
        };
        return tx;
      },
    };
    await assert.rejects(deleteSavedHistory(tracked, {
      sessions: [selection, { sessionId: 'saved-extra', expectedLatestBatch: changedKind === 'session' ? 2 : 3 }],
      legacy: [{ id: 'saved', expectedCreatedAt: changedKind === 'legacy' ? 'older' : selection.expectedUpdatedAt }],
    }, options), error => error.code === 'PAGEGATE_HISTORY_CHANGED', changedKind);
    assert.deepEqual(writes, [], 'every live target is checked before the first deletion request');
    assert.deepEqual(await snapshot(db), before);
    db.close();
  }
});

test('an IndexedDB abort after bulk delete requests rolls back all selected stores', async () => {
  const db = await fixture(['saved', 'saved-extra', 'keep']), before = await snapshot(db);
  let abortedAfterDelete = false;
  const failing = {
    transaction(names, mode) {
      const tx = db.transaction(names, mode), objectStore = tx.objectStore.bind(tx), wrapped = new Map();
      tx.objectStore = name => {
        if (wrapped.has(name)) return wrapped.get(name);
        const store = objectStore(name);
        if (name === 'checks') {
          const remove = store.delete.bind(store);
          store.delete = key => {
            const request = remove(key);
            request.onsuccess = () => { abortedAfterDelete = true; tx.abort(); };
            return request;
          };
        }
        wrapped.set(name, store); return store;
      };
      return tx;
    },
  };
  await assert.rejects(deleteSavedHistory(failing, {
    sessions: [selection, { sessionId: 'saved-extra' }], legacy: [{ id: 'saved' }],
  }, options), error => error.name === 'AbortError');
  assert.equal(abortedAfterDelete, true, 'the abort follows a successful delete request, not preflight');
  assert.deepEqual(await snapshot(db), before);
  db.close();
});

test('bulk target IDs, expectation fields and selection arrays are captured before IndexedDB yields', async () => {
  const db = await fixture(['saved', 'saved-extra', 'keep']), before = await snapshot(db);
  const session = { ...selection }, legacy = { id: 'saved-extra', expectedCreatedAt: selection.expectedUpdatedAt };
  const chosen = { sessions: [session], legacy: [legacy] };
  const deletion = deleteSavedHistory(db, chosen, options);
  session.sessionId = 'keep'; session.expectedUpdatedAt = 'changed';
  legacy.id = 'keep'; legacy.expectedCreatedAt = 'changed';
  chosen.sessions.push({ sessionId: 'saved-extra' }); chosen.legacy.length = 0;
  assert.deepEqual(await deletion, { deletedSessions: ['saved'], deletedLegacy: ['saved-extra'] });
  const after = await snapshot(db);
  for (const name of rangeStores) assert.deepEqual(after[name], before[name].filter(item => item.sessionId !== 'saved'));
  for (const name of scalarStores) assert.deepEqual(after[name], before[name].filter(item => item.id !== 'saved'));
  assert.deepEqual(after.checks, before.checks.filter(item => item.id !== 'saved-extra'));
  assert.deepEqual(after.crawlSessions.find(item => item.id === 'keep'), before.crawlSessions.find(item => item.id === 'keep'));
  assert.deepEqual(after.crawlSessions.find(item => item.id === 'saved-extra'), before.crawlSessions.find(item => item.id === 'saved-extra'));
  db.close();
});

test('deduplication never drops an expectation and an empty selection opens no transaction', async () => {
  const db = await fixture(), before = await snapshot(db);
  await assert.rejects(deleteSavedHistory(db, {
    sessions: [{ sessionId: 'saved' }, { ...selection, expectedLatestBatch: 2 }],
  }, options), error => error.code === 'PAGEGATE_HISTORY_CHANGED');
  await assert.rejects(deleteSavedHistory(db, {
    sessions: [selection, { ...selection, expectedLatestBatch: 2 }],
  }, options), /Conflicting expectations/);
  await assert.rejects(deleteSavedHistory(db, { legacy: [{ id: 'saved' }, { id: '' }] }), /history ID/);
  assert.deepEqual(await snapshot(db), before);
  assert.deepEqual(await deleteSavedHistory({ transaction() { throw new Error('Unexpected empty transaction'); } }), { deletedSessions: [], deletedLegacy: [] });
  db.close();
});
