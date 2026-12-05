// A stopped browser storage operation must never keep the scanner in "saving"
// forever. Keep the deadline around the transaction, not only its last request:
// IndexedDB reports a request's success before committing the transaction.
export const STORAGE_TIMEOUT_MS = 30_000;
// A version boundary also closes older tabs whose writers do not understand
// deleted-session tombstones. They must reload before saving again.
export const HISTORY_DATABASE_VERSION = 5;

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
          const checkpoints = db.objectStoreNames.contains('crawlCheckpoints')
            ? request.transaction.objectStore('crawlCheckpoints') : db.createObjectStore('crawlCheckpoints', { keyPath: 'id' });
          // The index exposes only the old checkpoint's batch number, avoiding
          // a full legacy URL clone just to compare it with a modern journal.
          if (!checkpoints.indexNames.contains('checkpointBatch')) checkpoints.createIndex('checkpointBatch', ['id', 'checkpoint.batch']);
          if (!db.objectStoreNames.contains('crawlBatches')) db.createObjectStore('crawlBatches', { keyPath: ['sessionId', 'batch'] });
          // Add journal stores without copying, rewriting or deleting legacy
          // checkpoints/reports during the upgrade transaction. Old progress
          // becomes an immutable baseline only when that session is resumed.
          if (!db.objectStoreNames.contains('crawlCheckpointHeads')) db.createObjectStore('crawlCheckpointHeads', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('crawlCheckpointBases')) db.createObjectStore('crawlCheckpointBases', { keyPath: ['sessionId', 'batch'] });
          if (!db.objectStoreNames.contains('crawlCheckpointDeltas')) db.createObjectStore('crawlCheckpointDeltas', { keyPath: ['sessionId', 'batch'] });
          if (!db.objectStoreNames.contains('crawlCheckpointChunks')) db.createObjectStore('crawlCheckpointChunks', { keyPath: ['sessionId', 'batch', 'id', 'index'] });
          const stages = db.objectStoreNames.contains('crawlCheckpointStages')
            ? request.transaction.objectStore('crawlCheckpointStages') : db.createObjectStore('crawlCheckpointStages', { keyPath: ['sessionId', 'batch', 'id'] });
          if (!stages.indexNames.contains('sessionStatusBatch')) stages.createIndex('sessionStatusBatch', ['sessionId', 'status', 'batch']);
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

const LEGACY_METADATA_CACHE_LIMIT = 512;

function legacyHistoryMetadata(entry) {
  const report = entry?.report, scan = report?.kind === 'comparison' ? report.current : report;
  if (typeof scan?.startUrl !== 'string' || !scan.startUrl) return null;
  return { id: entry.id, createdAt: entry.createdAt, startUrl: scan.startUrl, pages: scan.coverage?.pagesFetched || 0 };
}

/**
 * Visit history keys first. Reopening the history panel should not clone all
 * visible legacy report bodies again merely to display their URL and count.
 * The optional per-tab cache stores only those small display fields, and is
 * checked against the live date/id index on every read. Old uncached records
 * are decoded lazily; no database upgrade or whole-history migration is needed.
 */
export async function readLegacyHistory(db, { limit = 11, cache, excludeIds } = {}, options) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid legacy history limit.');
  if (cache != null && (typeof cache.get !== 'function' || typeof cache.set !== 'function' || typeof cache.delete !== 'function' || typeof cache.keys !== 'function')) throw new TypeError('Invalid legacy history metadata cache.');
  const learned = new Map();
  const items = await storageTransaction(db, 'checks', 'readonly', (tx, { setResult, guard }) => {
    const store = tx.objectStore('checks'), result = [], request = store.index('createdAt').openKeyCursor(null, 'prev');
    request.onsuccess = guard(() => {
      const cursor = request.result;
      if (!cursor || result.length >= limit) { setResult(result); return; }
      const id = cursor.primaryKey, createdAt = cursor.key;
      if (excludeIds?.has(id)) { cursor.continue(); return; }
      const known = cache?.get(id);
      if (known?.id === id && known.createdAt === createdAt) {
        if (!known.invalid) result.push({ id, createdAt, startUrl: known.startUrl, pages: known.pages });
        cursor.continue(); return;
      }
      const read = store.get(id);
      read.onsuccess = guard(() => {
        const metadata = legacyHistoryMetadata(read.result);
        learned.set(id, metadata || { id, createdAt, invalid: true });
        if (metadata) result.push(metadata);
        cursor.continue();
      });
    });
  }, options);
  if (cache) {
    for (const [id, metadata] of learned) { cache.delete(id); cache.set(id, metadata); }
    while (cache.size > LEGACY_METADATA_CACHE_LIMIT) cache.delete(cache.keys().next().value);
  }
  return items;
}

// `checks` has no separate date record, but both primary keys and the date
// index can be read without decoding the report. A known timestamp restricts
// the common lookup to that date; callers may request a full key search when
// their displayed metadata might have changed in another tab.
function queueLegacyIdentity(store, id, guard, onRead, { createdAtHint, stopAfterHint = false } = {}) {
  const exists = store.getKey(id);
  exists.onsuccess = guard(() => {
    if (exists.result === undefined) { onRead(undefined); return; }
    const visit = (hinted) => {
      const request = store.index('createdAt').openKeyCursor(hinted ? createdAtHint : null, 'prev');
      request.onsuccess = guard(() => {
        const cursor = request.result;
        if (!cursor) {
          if (hinted && !stopAfterHint) { visit(false); return; }
          onRead({ id, createdAt: undefined }); return;
        }
        if (cursor.primaryKey === id) { onRead({ id, createdAt: cursor.key }); return; }
        cursor.continue();
      });
    };
    visit(typeof createdAtHint === 'string');
  });
}

/** Read the fresh deletion identity without reading a potentially huge report. */
export function readLegacyHistoryIdentity(db, id, options = {}) {
  requireHistoryId(id);
  return storageTransaction(db, 'checks', 'readonly', (tx, { setResult, guard }) => {
    queueLegacyIdentity(tx.objectStore('checks'), id, guard, setResult, options);
  }, options);
}

export function assertCrawlSessionAvailable(record) {
  if (record?.deleted) throw storageError('PAGEGATE_SESSION_DELETED', 'This saved crawl was deleted. Start a new check to create new results.');
  return record;
}

const SESSION_DELETE_STORES = Object.freeze([
  'crawlSessions', 'crawlBatches', 'crawlBatchMetadata', 'crawlCheckpoints',
  'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas',
  'crawlCheckpointChunks', 'crawlCheckpointStages',
]);
const SESSION_RANGE_STORES = Object.freeze([
  'crawlBatches', 'crawlBatchMetadata', 'crawlCheckpointBases', 'crawlCheckpointDeltas',
  'crawlCheckpointChunks', 'crawlCheckpointStages',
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
  const ranges = new Map(sessions.map(item => [item.sessionId, keyRange.bound([item.sessionId, 0], [item.sessionId, Number.MAX_SAFE_INTEGER, []])]));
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
      const store = tx.objectStore('checks');
      const onRead = current => {
        if (current) {
          checkExpectation(expected, 'expectedCreatedAt', current.createdAt);
          liveLegacy.add(expected.id);
        }
        finishRead();
      };
      if (typeof expected.expectedCreatedAt === 'string') {
        queueLegacyIdentity(store, expected.id, guard, onRead, { createdAtHint: expected.expectedCreatedAt, stopAfterHint: true });
      } else if (!Object.hasOwn(expected, 'expectedCreatedAt')) {
        const request = store.getKey(expected.id);
        request.onsuccess = guard(() => onRead(request.result === undefined ? undefined : { id: expected.id }));
      } else {
        // Preserve exact expectations for malformed old date fields. Normal
        // records always use an ISO string and never take this compatibility
        // path or read their report body during deletion.
        const request = store.get(expected.id);
        request.onsuccess = guard(() => onRead(request.result));
      }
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
