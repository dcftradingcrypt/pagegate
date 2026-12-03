// A stopped browser storage operation must never keep the scanner in "saving"
// forever. Keep the deadline around the transaction, not only its last request:
// IndexedDB reports a request's success before committing the transaction.
export const STORAGE_TIMEOUT_MS = 30_000;
export const HISTORY_DATABASE_VERSION = 3;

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
          if (!db.objectStoreNames.contains('checks')) db.createObjectStore('checks', { keyPath: 'id' });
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
