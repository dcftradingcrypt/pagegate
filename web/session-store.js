// A stopped browser storage operation must never keep the scanner in "saving"
// forever. Keep the deadline around the transaction, not only its last request:
// IndexedDB reports a request's success before committing the transaction.
export const STORAGE_TIMEOUT_MS = 30_000;
// A version boundary also closes older tabs whose writers do not understand
// deleted-session tombstones. They must reload before saving again.
export const HISTORY_DATABASE_VERSION = 4;

function storageError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function timeoutError() {
  return storageError('PAGEGATE_STORAGE_TIMEOUT', 'Saving or reading browser history took too long. The operation was stopped; the previous saved checkpoint is still available.');
}

function abortError() {
  const error = storageError('PAGEGATE_STORAGE_ABORTED', 'Browser history operation was cancelled.');
  error.name = 'AbortError';
  return error;
}

export function openCrawlDatabase(factory, { timeoutMs = STORAGE_TIMEOUT_MS, blockedMessage = 'Close other PageGate tabs before opening browser history.', onVersionChange } = {}) {
  return new Promise((resolve, reject) => {
    let request, settled = false;
    const timer = setTimeout(() => finish(timeoutError()), timeoutMs);
    const finish = (error, database) => {
      if (settled) { database?.close(); return; }
      settled = true;
      clearTimeout(timer);
      if (error) reject(error); else resolve(database);
    };
    try {
      if (!factory) throw storageError('PAGEGATE_STORAGE_UNAVAILABLE', 'History storage unavailable');
      request = factory.open('pagegate-history', HISTORY_DATABASE_VERSION);
      request.onupgradeneeded = () => {
        // An open request cannot be cancelled. If it reaches the queue only
        // after its deadline, prevent a late schema mutation before closing it.
        if (settled) { try { request.transaction.abort(); } catch {} return; }
        try {
          const db = request.result;
          const checks = db.objectStoreNames.contains('checks')
            ? request.transaction.objectStore('checks') : db.createObjectStore('checks', { keyPath: 'id' });
          if (!checks.indexNames.contains('createdAt')) checks.createIndex('createdAt', 'createdAt');
          if (!db.objectStoreNames.contains('crawlSessions')) {
            const store = db.createObjectStore('crawlSessions', { keyPath: 'id' });
            store.createIndex('updatedAt', 'updatedAt');
          }
          if (!db.objectStoreNames.contains('crawlCheckpoints')) db.createObjectStore('crawlCheckpoints', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('crawlBatches')) db.createObjectStore('crawlBatches', { keyPath: ['sessionId', 'batch'] });
          // Add journal stores without copying, rewriting or deleting legacy
          // checkpoints/reports during the upgrade transaction. Old progress
          // becomes an immutable baseline only when that session is resumed.
          if (!db.objectStoreNames.contains('crawlCheckpointHeads')) db.createObjectStore('crawlCheckpointHeads', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('crawlCheckpointBases')) db.createObjectStore('crawlCheckpointBases', { keyPath: ['sessionId', 'batch'] });
          if (!db.objectStoreNames.contains('crawlCheckpointDeltas')) db.createObjectStore('crawlCheckpointDeltas', { keyPath: ['sessionId', 'batch'] });
          if (!db.objectStoreNames.contains('crawlBatchMetadata')) {
            const store = db.createObjectStore('crawlBatchMetadata', { keyPath: ['sessionId', 'batch'] });
            store.createIndex('sessionId', 'sessionId');
          }
        } catch (error) {
          try { request.transaction.abort(); } catch {}
          finish(error);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        if (settled) { db.close(); return; }
        db.onversionchange = () => { db.close(); onVersionChange?.(); };
        finish(null, db);
      };
      request.onerror = () => finish(request.error || storageError('PAGEGATE_STORAGE_UNAVAILABLE', 'History storage unavailable'));
      request.onblocked = () => finish(storageError('PAGEGATE_STORAGE_BLOCKED', blockedMessage));
    } catch (error) { finish(error); }
  });
}

/**
 * work runs synchronously so all initial requests enter the same transaction.
 * Wrap asynchronous request handlers with guard; use setResult to return their
 * result only after every write commits. A timeout, AbortSignal or handler
 * exception aborts the whole transaction rather than leaving a checkpoint newer
 * than its report (or a report newer than its session metadata).
 */
export function storageTransaction(db, stores, mode, work, { timeoutMs = STORAGE_TIMEOUT_MS, signal } = {}) {
  return new Promise((resolve, reject) => {
    let tx, result, settled = false, timer;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onSignalAbort);
      if (error) reject(error); else resolve(result);
    };
    const fail = (error) => {
      if (settled) return;
      // Abort before rejecting so a caller cannot retry while the old write
      // transaction remains eligible to commit.
      try { tx?.abort(); } catch {}
      finish(error || storageError('PAGEGATE_STORAGE_FAILED', 'Browser history transaction failed.'));
    };
    const onSignalAbort = () => fail(abortError());
    const guard = callback => (...args) => {
      if (settled) return;
      try { return callback(...args); } catch (error) { fail(error); }
    };
    if (signal?.aborted) { finish(abortError()); return; }
    try {
      tx = db.transaction(stores, mode);
      tx.oncomplete = () => finish();
      tx.onerror = () => fail(tx.error || storageError('PAGEGATE_STORAGE_FAILED', 'Browser history transaction failed.'));
      tx.onabort = () => finish(tx.error || abortError());
      timer = setTimeout(() => fail(timeoutError()), timeoutMs);
      signal?.addEventListener('abort', onSignalAbort, { once: true });
      const returned = work(tx, { setResult(value) { result = value; }, guard, fail });
      if (returned && typeof returned.then === 'function') {
        // Awaiting arbitrary work allows IndexedDB to auto-commit. Reject such
        // callers explicitly rather than silently returning partial writes.
        returned.catch(() => {});
        fail(new TypeError('Browser history transaction work must be synchronous.'));
      } else if (returned !== undefined) result = returned;
    } catch (error) { fail(error); }
  });
}

export function readCrawlRecord(db, store, key, options) {
  return storageTransaction(db, store, 'readonly', (tx, { setResult, guard }) => {
    const request = tx.objectStore(store).get(key);
    request.onsuccess = guard(() => setResult(request.result));
  }, options);
}

export function assertCrawlSessionAvailable(record) {
  if (record?.deleted) throw storageError('PAGEGATE_SESSION_DELETED', 'This saved crawl was deleted. Start a new check to create new results.');
  return record;
}

const SESSION_DELETE_STORES = Object.freeze([
  'crawlSessions', 'crawlBatches', 'crawlBatchMetadata', 'crawlCheckpoints',
  'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas',
]);
const SESSION_RANGE_STORES = Object.freeze([
  'crawlBatches', 'crawlBatchMetadata', 'crawlCheckpointBases', 'crawlCheckpointDeltas',
]);

function requireHistoryId(value) {
  if (typeof value !== 'string' || !value.length) throw new TypeError('A saved history ID is required.');
}

function checkExpectation(selection, key, actual) {
  if (Object.hasOwn(selection, key) && selection[key] !== actual) {
    throw storageError('PAGEGATE_HISTORY_CHANGED', 'The saved results changed after you selected them. Review the latest results before deleting them.');
  }
}

function captureHistorySelections(selections, idKey, expectationKeys) {
  if (!Array.isArray(selections)) throw new TypeError('Saved history selections must be an array.');
  const byId = new Map();
  for (const selection of selections) {
    requireHistoryId(selection?.[idKey]);
    const id = selection[idKey], captured = byId.get(id) || { [idKey]: id };
    for (const key of expectationKeys) {
      if (!Object.hasOwn(selection, key)) continue;
      if (Object.hasOwn(captured, key) && captured[key] !== selection[key]) {
        throw new TypeError('Conflicting expectations for the same saved history entry.');
      }
      captured[key] = selection[key];
    }
    byId.set(id, captured);
  }
  return [...byId.values()];
}

/**
 * Delete a selected set as one atomic operation, without reading crawl report
 * bodies or URL ledgers. Snapshot the selection before awaiting IndexedDB, then
 * check every live target under the same write lock before issuing any delete.
 * A stale target, failed request, cancellation or timeout rolls back the whole
 * set. Tiny session tombstones prevent a late writer from restoring old data.
 */
export async function deleteSavedHistory(db, selection = {}, options = {}) {
  const sessions = captureHistorySelections(selection.sessions ?? [], 'sessionId', ['expectedUpdatedAt', 'expectedLatestBatch', 'expectedSavedBatchCount']);
  const legacy = captureHistorySelections(selection.legacy ?? [], 'id', ['expectedCreatedAt']);
  if (!sessions.length && !legacy.length) return { deletedSessions: [], deletedLegacy: [] };
  const keyRange = options.keyRange ?? globalThis.IDBKeyRange;
  if (sessions.length && typeof keyRange?.bound !== 'function') throw new TypeError('IndexedDB key ranges are unavailable.');
  const ranges = new Map(sessions.map(item => [item.sessionId, keyRange.bound([item.sessionId, 0], [item.sessionId, Number.MAX_SAFE_INTEGER])]));
  const stores = [...(sessions.length ? SESSION_DELETE_STORES : []), ...(legacy.length ? ['checks'] : [])];
  return storageTransaction(db, stores, 'readwrite', (tx, { setResult, guard }) => {
    const liveSessions = new Set(), liveLegacy = new Set();
    let remaining = sessions.length + legacy.length;
    const finishRead = () => {
      if (--remaining) return;
      const deletedAt = new Date().toISOString();
      for (const { sessionId } of sessions) {
        if (!liveSessions.has(sessionId)) continue;
        for (const store of SESSION_RANGE_STORES) tx.objectStore(store).delete(ranges.get(sessionId));
        for (const store of ['crawlCheckpoints', 'crawlCheckpointHeads']) tx.objectStore(store).delete(sessionId);
        // No updatedAt, URL or inventory remains in this marker. The recent
        // history index hides it, and late saves still recognize deletion.
        tx.objectStore('crawlSessions').put({ id: sessionId, deleted: true, deletedAt });
      }
      for (const { id } of legacy) if (liveLegacy.has(id)) tx.objectStore('checks').delete(id);
      setResult({
        deletedSessions: sessions.filter(item => liveSessions.has(item.sessionId)).map(item => item.sessionId),
        deletedLegacy: legacy.filter(item => liveLegacy.has(item.id)).map(item => item.id),
      });
    };
    for (const expected of sessions) {
      const request = tx.objectStore('crawlSessions').get(expected.sessionId);
      request.onsuccess = guard(() => {
        const current = request.result;
        if (current && !current.deleted) {
          checkExpectation(expected, 'expectedUpdatedAt', current.updatedAt);
          checkExpectation(expected, 'expectedLatestBatch', current.latestBatch);
          checkExpectation(expected, 'expectedSavedBatchCount', current.savedBatchCount ?? (Array.isArray(current.batches) ? current.batches.length : 0));
          liveSessions.add(expected.sessionId);
        }
        finishRead();
      });
    }
    for (const expected of legacy) {
      const request = tx.objectStore('checks').get(expected.id);
      request.onsuccess = guard(() => {
        const current = request.result;
        if (current) {
          checkExpectation(expected, 'expectedCreatedAt', current.createdAt);
          liveLegacy.add(expected.id);
        }
        finishRead();
      });
    }
  }, options);
}

/** Delete one crawl; the bulk operation provides the same atomic guarantees. */
export async function deleteCrawlSession(db, selection, options = {}) {
  const result = await deleteSavedHistory(db, { sessions: [selection] }, options);
  return { deleted: result.deletedSessions.length > 0 };
}

/** Delete one legacy standalone report; crawl sessions are a separate scope. */
export async function deleteLegacyReport(db, selection, options = {}) {
  const result = await deleteSavedHistory(db, { legacy: [selection] }, options);
  return { deleted: result.deletedLegacy.length > 0 };
}
