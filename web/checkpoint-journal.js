import { readCrawlRecord, storageTransaction } from './session-store.js';
import { LEGACY_URL_LIMIT_WARNING, validateCrawlRecovery } from './crawl-recovery.js';

export const CHECKPOINT_JOURNAL_STORES = Object.freeze([
  'crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas',
]);
// A journal entry contains one bounded batch of changes. Its cumulative
// summary and immutable baseline may describe a much larger saved crawl.
const DELTA_URL_LIMIT = 1_000_000;
const URL_FIELDS = [
  'auditedAdded', 'auditedRemoved', 'processedOtherRemoved',
  'pendingAdded', 'pendingRemoved', 'pendingResourcesAdded', 'pendingResourcesRemoved',
  'checkedResourcesAdded', 'checkedResourcesRemoved',
  'pendingSitemapsAdded', 'pendingSitemapsRemoved', 'reviewedSitemapsAdded', 'reviewedSitemapsRemoved',
];
const OTHER_STATES = new Set(['unavailable', 'not-html', 'redirect-alias']);
const fail = message => { throw new Error(`Saved crawl progress: ${message}`); };
const list = value => Array.isArray(value) ? value : [];
const sameScope = (a, b) => a?.sessionId === b?.sessionId && a?.startUrl === b?.startUrl && a?.origin === b?.origin && a?.basePath === b?.basePath;
const identity = value => ({ sessionId: value.sessionId, startUrl: value.startUrl, origin: value.origin, basePath: value.basePath });

function validHeader(value, { zero = false } = {}) {
  if (!value || typeof value !== 'object' || typeof value.sessionId !== 'string' || !/^[A-Za-z\d_-]{1,100}$/u.test(value.sessionId) ||
      !Number.isSafeInteger(value.batch) || value.batch < (zero ? 0 : 1) || typeof value.startUrl !== 'string' || typeof value.origin !== 'string' || typeof value.basePath !== 'string') fail('invalid checkpoint identity.');
  const url = new URL(value.startUrl), origin = new URL(value.origin);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !['http:', 'https:'].includes(origin.protocol) || origin.origin !== value.origin ||
      !value.basePath.startsWith('/') || value.basePath.startsWith('//') || /[?#\\]/u.test(value.basePath)) fail('invalid checkpoint scope.');
}

function checkUrl(value, checkpoint, { sitemap = false, originalEntry = false } = {}) {
  if (typeof value !== 'string' || value.length > 32768) fail('invalid changed URL.');
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hash || url.href !== value) fail('changed URLs must be normalized HTTP URLs.');
  const inScope = url.origin === checkpoint.origin && (sitemap || url.pathname.startsWith(checkpoint.basePath) || url.pathname === checkpoint.basePath.slice(0, -1));
  if (!inScope && !(originalEntry && value === checkpoint.startUrl)) fail('a changed URL is outside the saved crawl scope.');
}

function checkedSummary(value, source) {
  if (!value || typeof value.canContinue !== 'boolean' || typeof value.discoveryComplete !== 'boolean' || !value.counts) fail('invalid progress summary.');
  const counts = {};
  for (const key of ['audited', 'processedOther', 'pending', 'checkedResources', 'known']) {
    const count = key === 'checkedResources' ? value.counts[key] ?? 0 : value.counts[key];
    if (!Number.isSafeInteger(count) || count < 0) fail('invalid progress counts.');
    counts[key] = count;
  }
  if (counts.known !== counts.audited + counts.processedOther + counts.pending + counts.checkedResources) fail('progress totals do not match.');
  const summary = { version: 1, ...identity(source), batch: source.batch, counts, canContinue: value.canContinue, discoveryComplete: value.discoveryComplete };
  if (value.discoveryIssues !== undefined) {
    if (!Array.isArray(value.discoveryIssues) || value.discoveryIssues.some(issue => typeof issue !== 'string')) fail('invalid discovery issues.');
    summary.discoveryIssues = [...value.discoveryIssues];
  }
  const crawlRecovery = validateCrawlRecovery(value.crawlRecovery, source);
  if (crawlRecovery) {
    if (value.discoveryComplete) fail('recovery of recorded candidates does not prove complete discovery.');
    summary.crawlRecovery = crawlRecovery;
    summary.discoveryIssues ??= [];
    if (!summary.discoveryIssues.includes(LEGACY_URL_LIMIT_WARNING)) summary.discoveryIssues.push(LEGACY_URL_LIMIT_WARNING);
  }
  for (const key of ['unavailable', 'nonHtml', 'pendingSitemapCount', 'reviewedSitemapCount', 'pendingResourceCount', 'checkedResourceCount']) {
    if (value[key] === undefined) continue;
    if (!Number.isSafeInteger(value[key]) || value[key] < 0) fail(`invalid ${key}.`);
    summary[key] = value[key];
  }
  return summary;
}

function validateBaseline(checkpoint) {
  validHeader(checkpoint);
  if (checkpoint.version !== 1 || !['audited', 'processedOther', 'pending', 'pendingSitemaps', 'reviewedSitemaps', 'discoveryIssues'].every(key => Array.isArray(checkpoint[key])) ||
      ['pendingResources', 'checkedResources'].some(key => checkpoint[key] != null && !Array.isArray(checkpoint[key]))) fail('a full baseline checkpoint is required.');
  checkedSummary(checkpoint, checkpoint);
}

/** Validate changed entries only; never walk the entire historical URL set. */
export function validateCheckpointDelta(delta) {
  validHeader(delta);
  if (delta.version !== 1 || delta.kind !== 'crawl-checkpoint-delta' || !Number.isSafeInteger(delta.baseBatch) || delta.baseBatch < 0 || delta.batch !== delta.baseBatch + 1) fail('invalid journal sequence.');
  const result = { kind: delta.kind, version: 1, ...identity(delta), baseBatch: delta.baseBatch, batch: delta.batch };
  for (const field of URL_FIELDS) {
    if (delta[field] != null && (!Array.isArray(delta[field]) || delta[field].length > DELTA_URL_LIMIT)) fail(`invalid ${field}.`);
    if (new Set(list(delta[field])).size !== list(delta[field]).length) fail(`duplicate ${field}.`);
    for (const value of list(delta[field])) checkUrl(value, delta, { sitemap: field.includes('Sitemaps'), originalEntry: field === 'processedOtherRemoved' });
    if (delta[field] !== undefined) result[field] = delta[field];
  }
  if (delta.processedOtherAdded != null && (!Array.isArray(delta.processedOtherAdded) || delta.processedOtherAdded.length > DELTA_URL_LIMIT)) fail('invalid processed URL changes.');
  for (const item of list(delta.processedOtherAdded)) {
    if (!item || !OTHER_STATES.has(item.state) || typeof item.reason !== 'string' || item.reason.length > 32768) fail('invalid processed URL change.');
    checkUrl(item.url, delta, { originalEntry: true });
  }
  if (new Set(list(delta.processedOtherAdded).map(item => item.url)).size !== list(delta.processedOtherAdded).length) fail('duplicate processed URL changes.');
  if (delta.processedOtherAdded !== undefined) result.processedOtherAdded = delta.processedOtherAdded;
  for (const field of ['discoveryIssuesAdded', 'discoveryIssuesRemoved']) {
    if (delta[field] != null && (!Array.isArray(delta[field]) || delta[field].length > 10000 || delta[field].some(value => typeof value !== 'string' || value.length > 32768))) fail(`invalid ${field}.`);
    if (delta[field] !== undefined) result[field] = delta[field];
  }
  result.summary = checkedSummary(delta.summary, delta);
  for (const field of ['audited', 'pending', 'pendingResources', 'checkedResources', 'pendingSitemaps', 'reviewedSitemaps', 'discoveryIssues']) {
    const added = new Set(list(delta[`${field}Added`]));
    if (list(delta[`${field}Removed`]).some(value => added.has(value))) fail('a URL cannot be both added and removed from the same set.');
  }
  return result;
}

function progressSummary(checkpoint) {
  return checkedSummary({
    version: 1, ...identity(checkpoint), batch: checkpoint.batch,
    counts: { ...checkpoint.counts }, canContinue: checkpoint.canContinue,
    discoveryComplete: checkpoint.discoveryComplete,
    ...(checkpoint.discoveryIssues ? { discoveryIssues: checkpoint.discoveryIssues } : {}),
    ...(checkpoint.crawlRecovery ? { crawlRecovery: checkpoint.crawlRecovery } : {}),
    unavailable: checkpoint.unavailable ?? list(checkpoint.processedOther).filter(item => item.state === 'unavailable').length,
    nonHtml: checkpoint.nonHtml ?? list(checkpoint.processedOther).filter(item => item.state === 'not-html').length,
    pendingSitemapCount: checkpoint.pendingSitemapCount ?? list(checkpoint.pendingSitemaps).length,
    reviewedSitemapCount: checkpoint.reviewedSitemapCount ?? list(checkpoint.reviewedSitemaps).length,
    pendingResourceCount: checkpoint.pendingResourceCount ?? list(checkpoint.pendingResources).length,
    checkedResourceCount: checkpoint.checkedResourceCount ?? list(checkpoint.checkedResources).length,
  }, checkpoint);
}

function verifyTransition(previous, delta) {
  const next = delta.summary;
  verifyRecovery(previous, next);
  // The live crawler emits net Set additions/removals. Replacing an existing
  // processed result emits both its removal and its replacement. Counts can
  // therefore be checked using this small header without rereading URL sets.
  for (const field of ['audited', 'processedOther', 'pending', 'checkedResources']) {
    const expected = (previous.counts[field] ?? 0) + list(delta[`${field}Added`]).length - list(delta[`${field}Removed`]).length;
    if (next.counts[field] !== expected) fail('a journal entry does not match the preceding progress totals.');
  }
  for (const [field, key] of [['pendingSitemaps', 'pendingSitemapCount'], ['reviewedSitemaps', 'reviewedSitemapCount'], ['pendingResources', 'pendingResourceCount']]) {
    if (previous[key] === undefined || next[key] === undefined) continue;
    const expected = previous[key] + list(delta[`${field}Added`]).length - list(delta[`${field}Removed`]).length;
    if (next[key] !== expected) fail('a journal entry does not match the preceding queue totals.');
  }
}

function verifyRecovery(previous, next, { snapshot = false } = {}) {
  if (previous?.crawlRecovery && JSON.stringify(previous.crawlRecovery) !== JSON.stringify(next.crawlRecovery)) fail('the saved recovery record cannot be removed or changed.');
  if (!snapshot && !previous?.crawlRecovery && next.crawlRecovery) fail('URL recovery requires its full restored checkpoint before delta saves.');
}

function verifyEntryScopeTransition(previous, checkpoint, transition, baseline) {
  if (!transition || transition.reason !== 'entry-redirect' || !baseline) fail('the crawl scope changed without its saved entry checkpoint.');
  validateBaseline(baseline);
  if (transition.baseBatch !== baseline.batch || checkpoint.batch !== baseline.batch + 1 || transition.origin !== baseline.origin || transition.basePath !== baseline.basePath ||
      checkpoint.sessionId !== baseline.sessionId || checkpoint.startUrl !== baseline.startUrl || sameScope(checkpoint, baseline)) fail('invalid entry redirect transition.');
  if (previous && (previous.batch !== baseline.batch || !sameScope(previous, baseline))) fail('the entry redirect baseline is no longer current.');
  const counts = previous?.summary?.counts ?? baseline.counts;
  if (baseline.pending.length !== 1 || baseline.pending[0] !== baseline.startUrl || baseline.audited.length || baseline.processedOther.length || list(baseline.checkedResources).length || list(baseline.pendingResources).length || baseline.pendingSitemaps.length || baseline.reviewedSitemaps.length ||
      counts.audited !== 0 || counts.processedOther !== 0 || (counts.checkedResources ?? 0) !== 0 || counts.pending !== 1 || counts.known !== 1 ||
      (previous?.summary?.pendingSitemapCount ?? 0) !== 0 || (previous?.summary?.reviewedSitemapCount ?? 0) !== 0 || (previous?.summary?.pendingResourceCount ?? 0) !== 0) fail('only an untouched saved entry can change crawl scope.');
}

function headFor(source, base) {
  const summary = source.kind === 'crawl-checkpoint-delta' ? checkedSummary(source.summary, source) : progressSummary(source);
  // Large URL lists live only in the immutable base/delta records. This record
  // is replaced atomically for each committed batch and stays constant-sized.
  return { id: source.sessionId, version: 1, ...identity(source), batch: source.batch, base, summary };
}

/**
 * Queue a checkpoint journal write INSIDE the caller's report/metadata write
 * transaction. Request callbacks are guarded by the same abort mechanism.
 * Legacy crawlCheckpoints records are read at first migration only and never
 * modified. A full checkpoint is accepted for a deliberate import/snapshot;
 * normal batches must supply their changes from the live crawler session.
 */
export function prepareCheckpointWrite(tx, controls, { checkpoint = null, delta = null, baseCheckpoint = null, scopeTransition = null, transitionBase = null, onStored } = {}) {
  const { guard } = controls;
  if (delta && scopeTransition) fail('a scope transition requires a full checkpoint.');
  if (delta) delta = validateCheckpointDelta(delta);
  else validateBaseline(checkpoint);
  const source = delta || checkpoint;
  const heads = tx.objectStore('crawlCheckpointHeads'), bases = tx.objectStore('crawlCheckpointBases'), changes = tx.objectStore('crawlCheckpointDeltas');
  const request = heads.get(source.sessionId);
  request.onsuccess = guard(() => {
    const previous = request.result;
    if (previous && !sameScope(previous, source) && !scopeTransition) fail('the journal belongs to a different crawl scope.');
    if (scopeTransition) verifyEntryScopeTransition(previous, checkpoint, scopeTransition, transitionBase);
    if (previous?.batch > source.batch) fail('a newer checkpoint is already committed.');
    if (previous?.batch === source.batch) {
      if (delta) fail('this batch is already committed.');
      // Re-importing evidence from a saved batch may add report records while
      // keeping the current checkpoint unchanged.
      onStored?.(previous); return;
    }
    if (!delta) {
      const writeSnapshot = () => {
        verifyRecovery(previous?.summary, checkpoint, { snapshot: true });
        const base = { kind: 'snapshot', batch: checkpoint.batch };
        const head = headFor(checkpoint, base);
        bases.add({ sessionId: checkpoint.sessionId, batch: checkpoint.batch, checkpoint });
        heads.put(head); onStored?.(head);
      };
      if (scopeTransition) {
        if (!previous) {
          // A legacy entry-only checkpoint is small. Recheck it atomically so
          // another tab cannot advance it between resume and this first save.
          const legacy = tx.objectStore('crawlCheckpoints').get(checkpoint.sessionId);
          legacy.onsuccess = guard(() => {
            const saved = legacy.result?.checkpoint;
            if (saved) {
              verifyEntryScopeTransition(saved, checkpoint, scopeTransition, transitionBase);
              verifyEntryScopeTransition(null, checkpoint, scopeTransition, saved);
            }
            writeSnapshot();
          });
          return;
        }
      }
      writeSnapshot(); return;
    }
    const writeDelta = (base, previousSummary) => {
      verifyTransition(previousSummary, delta);
      changes.add({ sessionId: delta.sessionId, batch: delta.batch, delta });
      const head = headFor(delta, base); heads.put(head); onStored?.(head);
    };
    if (previous) {
      if (previous.batch !== delta.baseBatch) {
        // An explicit import can supersede an older journal. The supplied
        // baseline must be exactly the input of this continued batch.
        if (!baseCheckpoint || baseCheckpoint.batch !== delta.baseBatch || baseCheckpoint.batch <= previous.batch || !sameScope(baseCheckpoint, delta)) fail('the preceding batch has not been committed.');
        validateBaseline(baseCheckpoint);
        bases.add({ sessionId: delta.sessionId, batch: baseCheckpoint.batch, checkpoint: baseCheckpoint });
        writeDelta({ kind: 'snapshot', batch: baseCheckpoint.batch }, progressSummary(baseCheckpoint)); return;
      }
      writeDelta(previous.base, previous.summary); return;
    }
    if (delta.baseBatch === 0) { writeDelta({ kind: 'empty', batch: 0 }, { counts: { audited: 0, processedOther: 0, pending: 0, checkedResources: 0 }, pendingSitemapCount: 0, reviewedSitemapCount: 0, pendingResourceCount: 0 }); return; }
    const legacy = tx.objectStore('crawlCheckpoints').get(delta.sessionId);
    legacy.onsuccess = guard(() => {
      const saved = legacy.result?.checkpoint;
      if (saved?.batch === delta.baseBatch && sameScope(saved, delta)) { validateBaseline(saved); writeDelta({ kind: 'legacy', batch: saved.batch }, progressSummary(saved)); return; }
      if (!baseCheckpoint || baseCheckpoint.batch !== delta.baseBatch || !sameScope(baseCheckpoint, delta)) fail('the baseline for this continued crawl is unavailable.');
      validateBaseline(baseCheckpoint);
      bases.add({ sessionId: delta.sessionId, batch: baseCheckpoint.batch, checkpoint: baseCheckpoint });
      writeDelta({ kind: 'snapshot', batch: baseCheckpoint.batch }, progressSummary(baseCheckpoint));
    });
  });
}

/** Read progress for ordinary UI updates without decoding a saved URL queue. */
export function readCheckpointHead(db, sessionId, options = {}) {
  return readCrawlRecord(db, 'crawlCheckpointHeads', sessionId, options);
}

function stateFrom(checkpoint) {
  return {
    // Keep only the small header after building Sets. Retaining the baseline
    // arrays as well would double the long-lived queue while replaying.
    checkpoint: { version: 1, ...identity(checkpoint), batch: checkpoint.batch, counts: checkpoint.counts, canContinue: checkpoint.canContinue, discoveryComplete: checkpoint.discoveryComplete, ...(checkpoint.crawlRecovery ? { crawlRecovery: checkpoint.crawlRecovery } : {}) },
    audited: new Set(list(checkpoint.audited)), processedOther: new Map(list(checkpoint.processedOther).map(item => [item.url, item])),
    pending: new Set(list(checkpoint.pending)), pendingResources: new Set(list(checkpoint.pendingResources)), checkedResources: new Set(list(checkpoint.checkedResources)),
    pendingSitemaps: new Set(list(checkpoint.pendingSitemaps)), reviewedSitemaps: new Set(list(checkpoint.reviewedSitemaps)), discoveryIssues: new Set(list(checkpoint.discoveryIssues)),
  };
}

function applyDelta(state, delta) {
  delta = validateCheckpointDelta(delta);
  verifyRecovery(state.checkpoint, delta.summary);
  if (!sameScope(state.checkpoint, delta) || state.checkpoint.batch !== delta.baseBatch) fail('journal batches do not form a continuous saved crawl.');
  for (const field of ['audited', 'pending', 'pendingResources', 'checkedResources', 'pendingSitemaps', 'reviewedSitemaps', 'discoveryIssues']) {
    for (const value of list(delta[`${field}Removed`])) state[field].delete(value);
    for (const value of list(delta[`${field}Added`])) state[field].add(value);
  }
  for (const value of list(delta.processedOtherRemoved)) state.processedOther.delete(value);
  for (const value of list(delta.processedOtherAdded)) state.processedOther.set(value.url, value);
  const counts = delta.summary.counts;
  if (counts.audited !== state.audited.size || counts.processedOther !== state.processedOther.size || counts.pending !== state.pending.size || counts.checkedResources !== state.checkedResources.size ||
      (delta.summary.pendingResourceCount !== undefined && delta.summary.pendingResourceCount !== state.pendingResources.size) ||
      (delta.summary.pendingSitemapCount !== undefined && delta.summary.pendingSitemapCount !== state.pendingSitemaps.size)) fail('a journal entry does not match its progress totals.');
  const changedUrls = new Set();
  for (const field of URL_FIELDS) if (!field.includes('Sitemaps')) for (const url of list(delta[field])) changedUrls.add(url);
  for (const item of list(delta.processedOtherAdded)) changedUrls.add(item.url);
  for (const url of changedUrls) {
    const states = Number(state.audited.has(url)) + Number(state.processedOther.has(url)) + Number(state.pending.has(url)) + Number(state.checkedResources.has(url));
    if (states > 1 || (state.pendingResources.has(url) && !state.pending.has(url))) fail('a changed URL has conflicting crawl roles.');
  }
  state.checkpoint = delta.summary;
}

function fullCheckpoint(state) {
  return {
    ...state.checkpoint, version: 1, audited: [...state.audited], processedOther: [...state.processedOther.values()], pending: [...state.pending],
    pendingResources: [...state.pendingResources], checkedResources: [...state.checkedResources],
    pendingSitemaps: [...state.pendingSitemaps], reviewedSitemaps: [...state.reviewedSitemaps], discoveryIssues: [...state.discoveryIssues],
  };
}

/** Reconstruct once for explicit resume/export; no earlier report bodies read. */
export async function readJournalCheckpoint(db, sessionId, options = {}) {
  const head = await readCheckpointHead(db, sessionId, options);
  // Reading a complete queue is confined to explicit resume/export. This also
  // respects a newer checkpoint imported by an older client. Ordinary writes
  // never reread the legacy queue once the journal head exists.
  let legacy = (await readCrawlRecord(db, 'crawlCheckpoints', sessionId, options))?.checkpoint;
  if (!head) return legacy;
  validHeader(head);
  if (head.version !== 1 || !head.base || !['legacy', 'snapshot', 'empty'].includes(head.base.kind) || !Number.isSafeInteger(head.base.batch) || head.base.batch < 0 || head.base.batch > head.batch || (head.base.kind === 'empty' && head.base.batch !== 0)) fail('invalid journal header.');
  if (legacy?.batch > head.batch) {
    if (!sameScope(legacy, head)) fail('the imported checkpoint belongs to a different crawl scope.');
    return legacy;
  }
  let baseline;
  if (head.base.kind === 'legacy') baseline = legacy;
  else if (head.base.kind === 'snapshot') baseline = (await readCrawlRecord(db, 'crawlCheckpointBases', [sessionId, head.base.batch], options))?.checkpoint;
  else if (head.base.kind === 'empty') baseline = { version: 1, ...identity(head), batch: 0, audited: [], processedOther: [], pending: [], pendingResources: [], checkedResources: [], pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [], counts: { audited: 0, processedOther: 0, pending: 0, checkedResources: 0, known: 0 }, canContinue: false, discoveryComplete: false };
  if (!baseline || baseline.batch !== head.base.batch || !sameScope(baseline, head)) fail('the saved journal baseline is missing or changed.');
  const state = stateFrom(baseline);
  baseline = null;
  legacy = null;
  for (let first = head.base.batch + 1; first <= head.batch; first += 8) {
    const last = Math.min(head.batch, first + 7);
    const records = await storageTransaction(db, 'crawlCheckpointDeltas', 'readonly', (tx, { guard }) => {
      const values = [];
      for (let batch = first; batch <= last; batch++) {
        const index = batch - first, request = tx.objectStore('crawlCheckpointDeltas').get([sessionId, batch]);
        request.onsuccess = guard(() => { values[index] = request.result; });
      }
      return values;
    }, options);
    for (const record of records) {
      if (!record?.delta) fail('a committed progress record is missing.');
      applyDelta(state, record.delta);
    }
    options.onProgress?.({ batch: last, latestBatch: head.batch });
    if (options.signal?.aborted) { const error = new Error('Opening saved progress was cancelled.'); error.name = 'AbortError'; throw error; }
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  if (state.checkpoint.batch !== head.batch || !sameScope(state.checkpoint, head)) fail('the saved journal head does not match its entries.');
  return fullCheckpoint(state);
}
