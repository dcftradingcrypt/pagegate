import { assertCrawlSessionAvailable, storageTransaction } from './session-store.js';

// These are storage/clone budgets, never crawl limits. Every array entry is
// retained, including entries that need a chunk of their own.
const CHUNK_ITEMS = 2048;
const CHUNK_BYTES = 256 * 1024;
export const CHECKPOINT_CHUNK_STORES = Object.freeze(['crawlCheckpointChunks', 'crawlCheckpointStages']);
const receipts = new WeakMap();
const estimate = value => typeof value === 'string' ? value.length * 2 + 8 : JSON.stringify(value).length * 2 + 16;
const cancelled = () => Object.assign(new Error('Preparing saved progress was cancelled.'), { name: 'AbortError' });
const checkAbort = signal => { if (signal?.aborted) throw cancelled(); };
const pause = () => new Promise(resolve => setTimeout(resolve, 0));
const failure = message => { throw new Error(`Saved crawl progress: ${message}`); };

function needsChunks(value) {
  let bytes = 0, entries = 0;
  for (const items of Object.values(value)) if (Array.isArray(items)) {
    if (items.length > CHUNK_ITEMS) return true;
    for (const item of items) {
      bytes += estimate(item); entries++;
      if (bytes > CHUNK_BYTES || entries > CHUNK_ITEMS) return true;
    }
  }
  return false;
}

function headerOf(source) { return Object.fromEntries(Object.entries(source).filter(([, value]) => !Array.isArray(value))); }

function planFor(source, property) {
  const id = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const header = {}, fields = [];
  for (const [key, value] of Object.entries(source)) {
    if (Array.isArray(value)) fields.push({ name: key, length: value.length });
    else header[key] = value;
  }
  const layout = { version: 1, id, chunks: 0, fields };
  const record = { sessionId: source.sessionId, batch: source.batch, [`${property}Header`]: structuredClone(header), [`${property}Chunks`]: layout };
  function* chunks() {
    for (const field of fields) {
      const values = source[field.name];
      for (let offset = 0; offset < values.length;) {
        let end = offset, bytes = 0;
        while (end < values.length && end - offset < CHUNK_ITEMS) {
          const size = estimate(values[end]);
          if (end > offset && bytes + size > CHUNK_BYTES) break;
          bytes += size; end++;
        }
        yield { sessionId: source.sessionId, batch: source.batch, id, index: layout.chunks++, field: field.name, offset, values: values.slice(offset, end) };
        offset = end;
      }
    }
  }
  return { source, property, record, layout, chunks };
}

function stageKey(plan) { return [plan.source.sessionId, plan.source.batch, plan.layout.id]; }
function chunkKey(plan, index) { return [...stageKey(plan), index]; }
function stageRecord(plan, status) {
  return { sessionId: plan.source.sessionId, batch: plan.source.batch, id: plan.layout.id, status, chunks: plan.layout.chunks };
}

function assertSameInput(plan, source, input) {
  const header = plan.record[`${plan.property}Header`];
  if (plan.input !== input || JSON.stringify(headerOf(input)) !== plan.inputHeader || source.sessionId !== header.sessionId || source.batch !== header.batch || source.startUrl !== header.startUrl || source.origin !== header.origin || source.basePath !== header.basePath ||
      [...plan.inputArrays].some(([key, saved]) => input[key] !== saved.value || input[key].length !== saved.length) ||
      plan.layout.fields.some(field => !Array.isArray(source[field.name]) || source[field.name].length !== field.length)) failure('the prepared checkpoint changed before saving.');
}

async function stageOne(db, plan, options) {
  // Each short transaction checks the deletion tombstone under the same lock.
  // A deleted crawl therefore cannot acquire new orphan chunks from a late tab.
  const write = work => storageTransaction(db, ['crawlSessions', ...CHECKPOINT_CHUNK_STORES], 'readwrite', (tx, { guard }) => {
    const session = tx.objectStore('crawlSessions').get(plan.source.sessionId);
    session.onsuccess = guard(() => { assertCrawlSessionAvailable(session.result); work(tx); });
  }, options);
  await write(tx => tx.objectStore('crawlCheckpointStages').add(stageRecord(plan, 'writing')));
  let processed = 0;
  const total = plan.layout.fields.reduce((count, field) => count + field.length, 0);
  for (const chunk of plan.chunks()) {
    checkAbort(options.signal);
    await write(tx => tx.objectStore('crawlCheckpointChunks').add(chunk));
    processed += chunk.values.length;
    options.onProgress?.({ phase: 'checkpoint-staging', chunks: plan.layout.chunks, field: chunk.field, completed: chunk.offset + chunk.values.length, processed, total });
    await pause();
  }
  checkAbort(options.signal);
  await write(tx => tx.objectStore('crawlCheckpointStages').put(stageRecord(plan, 'ready')));
}

/** Prepare large immutable records; nothing becomes resumable until publication. */
export async function stageCheckpointPayloads(db, values, options = {}) {
  const receipt = {}, plans = new Map();
  const sessionIds = new Set(Object.values(values).map(value => value.source?.sessionId).filter(Boolean));
  receipts.set(receipt, { db, plans, sessionIds });
  try {
    for (const [slot, { source, property, input = source }] of Object.entries(values)) {
      if (!source || !needsChunks(source)) continue;
      checkAbort(options.signal);
      const plan = planFor(source, property); plan.input = input;
      plan.inputHeader = JSON.stringify(headerOf(input));
      plan.inputArrays = new Map(Object.entries(input).filter(([, value]) => Array.isArray(value)).map(([key, value]) => [key, { value, length: value.length }]));
      plans.set(slot, plan);
      await stageOne(db, plan, options);
    }
    return receipt;
  } catch (error) {
    // Cancellation must not cancel cleanup of this call's unpublished chunks.
    await discardStagedCheckpointPayloads(db, receipt, { ...options, signal: undefined }).catch(() => {});
    throw error;
  }
}

/** Remove only this preparation's unpublished data. A committed head is safe. */
export async function discardStagedCheckpointPayloads(db, receipt, options = {}) {
  const saved = receipts.get(receipt);
  if (!saved || saved.db !== db) return;
  for (const plan of saved.plans.values()) {
    await storageTransaction(db, CHECKPOINT_CHUNK_STORES, 'readwrite', (tx, { guard }) => {
      const stages = tx.objectStore('crawlCheckpointStages'), request = stages.get(stageKey(plan));
      request.onsuccess = guard(() => {
        if (request.result?.status === 'published') return;
        // Known keys also clean a failed write whose manifest never committed.
        for (let index = 0; index < plan.layout.chunks; index++) tx.objectStore('crawlCheckpointChunks').delete(chunkKey(plan, index));
        stages.delete(stageKey(plan));
      });
    }, { ...options, signal: undefined });
  }
  receipts.delete(receipt);
  for (const sessionId of saved.sessionIds) {
    await cleanupUnpublishedCheckpointStages(db, sessionId, { ...options, signal: undefined });
  }
}

export function preparedCheckpointPayload(staged, slot, input) {
  const plan = receipts.get(staged)?.plans.get(slot);
  if (!plan) return null;
  assertSameInput(plan, plan.source, input);
  return plan.source;
}

/**
 * Publish the immutable record in the caller's report/head transaction. The
 * synchronous compatibility path also chains small writes one at a time, so
 * even callers without a separate preparation phase never clone a giant array.
 */
export function queueCheckpointPayload(tx, controls, { store, property, source, input = source, staged, slot, onStored }) {
  const saved = receipts.get(staged), prepared = saved?.plans.get(slot);
  const target = tx.objectStore(store), { guard } = controls;
  if (prepared) {
    if (saved.db !== tx.db) failure('the prepared checkpoint belongs to another database.');
    assertSameInput(prepared, source, input);
    const stages = tx.objectStore('crawlCheckpointStages'), request = stages.get(stageKey(prepared));
    request.onsuccess = guard(() => {
      const row = request.result;
      if (!row || row.status !== 'ready' || row.chunks !== prepared.layout.chunks) failure('the prepared checkpoint is incomplete or no longer available.');
      target.add(prepared.record);
      stages.put(stageRecord(prepared, 'published'));
      onStored?.();
    });
    return;
  }
  if (!needsChunks(source)) {
    target.add({ sessionId: source.sessionId, batch: source.batch, [property]: source });
    onStored?.(); return;
  }
  const plan = planFor(source, property), iterator = plan.chunks();
  const next = () => {
    const item = iterator.next();
    if (item.done) {
      target.add(plan.record);
      tx.objectStore('crawlCheckpointStages').add(stageRecord(plan, 'published'));
      onStored?.(); return;
    }
    const request = tx.objectStore('crawlCheckpointChunks').add(item.value);
    request.onsuccess = guard(next);
  };
  next();
}

export function chunkedPayloadHeader(record, property) {
  const layout = record?.[`${property}Chunks`], header = record?.[`${property}Header`];
  if (!layout || !header || layout.version !== 1 || typeof layout.id !== 'string' || !Number.isSafeInteger(layout.chunks) || layout.chunks < 0 || !Array.isArray(layout.fields)) failure('invalid checkpoint chunk manifest.');
  const names = new Set();
  for (const field of layout.fields) {
    if (!field || typeof field.name !== 'string' || !field.name || ['__proto__', 'constructor', 'prototype'].includes(field.name) || names.has(field.name) || !Number.isSafeInteger(field.length) || field.length < 0 || Object.hasOwn(header, field.name)) failure('invalid checkpoint chunk field.');
    names.add(field.name);
  }
  if (record.sessionId !== header.sessionId || record.batch !== header.batch) failure('checkpoint chunks belong to another saved batch.');
  return { ...header, ...Object.fromEntries(layout.fields.map(field => [field.name, []])) };
}

/** Read a bounded group at a time. consume avoids a second full baseline array. */
export async function readCheckpointPayload(db, record, property, options = {}) {
  if (record?.[property]) return record[property];
  const result = chunkedPayloadHeader(record, property), layout = record[`${property}Chunks`];
  const offsets = new Map(layout.fields.map(field => [field.name, 0]));
  let processed = 0;
  const total = layout.fields.reduce((count, field) => count + field.length, 0);
  for (let first = 0; first < layout.chunks; first += 4) {
    checkAbort(options.signal);
    const last = Math.min(first + 4, layout.chunks);
    const chunks = await storageTransaction(db, 'crawlCheckpointChunks', 'readonly', (tx, { guard }) => {
      const records = [];
      for (let index = first; index < last; index++) {
        const request = tx.objectStore('crawlCheckpointChunks').get([record.sessionId, record.batch, layout.id, index]);
        request.onsuccess = guard(() => { records[index - first] = request.result; });
      }
      return records;
    }, options);
    for (let index = 0; index < chunks.length; index++) {
      const chunk = chunks[index];
      if (!chunk || chunk.sessionId !== record.sessionId || chunk.batch !== record.batch || chunk.id !== layout.id || chunk.index !== first + index || !offsets.has(chunk.field) || chunk.offset !== offsets.get(chunk.field) || !Array.isArray(chunk.values) || !chunk.values.length) failure('a committed checkpoint chunk is missing or changed.');
      offsets.set(chunk.field, chunk.offset + chunk.values.length);
      processed += chunk.values.length;
      if (options.consume) await options.consume(chunk.field, chunk.values);
      else for (const value of chunk.values) result[chunk.field].push(value);
    }
    options.onProgress?.({ phase: 'checkpoint-reading', batch: record.batch, chunks: last, totalChunks: layout.chunks, processed, total });
    await pause();
  }
  for (const field of layout.fields) if (offsets.get(field.name) !== field.length) failure('a committed checkpoint field is incomplete.');
  return result;
}

/**
 * A later committed batch proves an older unpublished preparation cannot win.
 * This cleans crash remnants without clocks, expiry guesses or deleting a
 * different tab's still-eligible preparation.
 */
export async function cleanupUnpublishedCheckpointStages(db, sessionId, options = {}) {
  const ranges = options.keyRange ?? globalThis.IDBKeyRange;
  if (typeof ranges?.bound !== 'function') return;
  return storageTransaction(db, ['crawlSessions', ...CHECKPOINT_CHUNK_STORES], 'readwrite', (tx, { guard }) => {
    const session = tx.objectStore('crawlSessions').get(sessionId);
    session.onsuccess = guard(() => {
      const current = session.result;
      if (!current?.deleted && !Number.isSafeInteger(current?.latestBatch)) return;
      const upper = current.deleted ? Number.MAX_SAFE_INTEGER : current.latestBatch;
      // Index only unpublished states. Ordinary tiny delta saves therefore
      // never walk the growing set of published manifests or earlier reports.
      for (const status of ['writing', 'ready']) {
        const request = tx.objectStore('crawlCheckpointStages').index('sessionStatusBatch').openCursor(ranges.bound([sessionId, status, 0], [sessionId, status, upper]));
        request.onsuccess = guard(() => {
          const cursor = request.result; if (!cursor) return;
          const row = cursor.value;
          tx.objectStore('crawlCheckpointChunks').delete(ranges.bound([sessionId, row.batch, row.id, 0], [sessionId, row.batch, row.id, Number.MAX_SAFE_INTEGER]));
          cursor.delete(); cursor.continue();
        });
      }
    });
  }, options);
}
