import { readCrawlRecord, storageTransaction } from './session-store.js';
import { LEGACY_URL_LIMIT_WARNING, validateCrawlRecovery } from './crawl-recovery.js';
import { validateInspectionPolicy, validateInspectionGroup, validateInspectionSummary } from './inspection-plan.js';
import { INSPECTION_RESOURCE_HISTORY_WARNING, validateInspectionResourceRecovery } from './inspection-recovery.js';
import { matchUrlGrowthCause, validateUrlGrowthState } from './url-growth-state.js';
import { CHECKPOINT_CHUNK_STORES, stageCheckpointPayloads, discardStagedCheckpointPayloads, queueCheckpointPayload, readCheckpointPayload, chunkedPayloadHeader, cleanupUnpublishedCheckpointStages, preparedCheckpointPayload } from './checkpoint-chunks.js';

export const CHECKPOINT_JOURNAL_STORES = Object.freeze([
  'crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas',
  ...CHECKPOINT_CHUNK_STORES,
]);
// Large batches of discovered identities are split into storage records;
// neither a journal batch nor its cumulative baseline has a URL-count cap.
const URL_FIELDS = [
  'auditedAdded', 'auditedRemoved', 'processedOtherRemoved',
  'pendingAdded', 'pendingRemoved', 'pendingResourcesAdded', 'pendingResourcesRemoved',
  'heldPageUrlsAdded', 'heldPageUrlsRemoved',
  'growthExemptPageUrlsAdded', 'growthExemptPageUrlsRemoved',
  'checkedResourcesAdded', 'checkedResourcesRemoved',
  'omittedAdded', 'omittedRemoved', 'linkOnlyPendingAdded', 'linkOnlyPendingRemoved', 'linkOnlyCheckedAdded', 'linkOnlyCheckedRemoved',
  'pendingSitemapsAdded', 'pendingSitemapsRemoved', 'reviewedSitemapsAdded', 'reviewedSitemapsRemoved',
];
const OTHER_STATES = new Set(['unavailable', 'not-html', 'redirect-alias']);
const SET_FIELDS = ['audited', 'pending', 'pendingResources', 'heldPageUrls', 'growthExemptPageUrls', 'checkedResources', 'omitted', 'linkOnlyPending', 'linkOnlyChecked', 'pendingSitemaps', 'reviewedSitemaps', 'discoveryIssues'];
const fail = message => { throw new Error(`Saved crawl progress: ${message}`); };
const list = value => Array.isArray(value) ? value : [];
const sameScope = (a, b) => a?.sessionId === b?.sessionId && a?.startUrl === b?.startUrl && a?.origin === b?.origin && a?.basePath === b?.basePath;
const identity = value => ({ sessionId: value.sessionId, startUrl: value.startUrl, origin: value.origin, basePath: value.basePath });
const stagedHeads = new WeakMap();
const pause = () => new Promise(resolve => setTimeout(resolve, 0));
const checkAbort = signal => { if (signal?.aborted) throw Object.assign(new Error('Opening saved progress was cancelled.'), { name: 'AbortError' }); };

async function completeSteps(steps, options = {}) {
  const clock = () => globalThis.performance?.now?.() ?? Date.now();
  let deadline = clock() + 8, count = 0;
  checkAbort(options.signal);
  for (let step = steps.next();; step = steps.next()) {
    if (step.done) return step.value;
    if (++count % 256 === 0 && clock() >= deadline) {
      checkAbort(options.signal);
      await pause();
      checkAbort(options.signal);
      deadline = clock() + 8;
    }
  }
}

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
  const omitted = value.counts.omitted ?? 0;
  if (!Number.isSafeInteger(omitted) || omitted < 0) fail('invalid progress counts.');
  if (value.counts.omitted !== undefined || omitted) counts.omitted = omitted;
  if (counts.known !== counts.audited + counts.processedOther + counts.pending + counts.checkedResources + omitted) fail('progress totals do not match.');
  const summary = { version: 1, ...identity(source), batch: source.batch, counts, canContinue: value.canContinue, discoveryComplete: value.discoveryComplete };
  const inspection = validateInspectionSummary(value.inspection);
  const inspectionPolicy = validateInspectionPolicy(value.inspectionPolicy);
  if (inspectionPolicy && (!inspection || inspectionPolicy.focusPath !== inspection.focusPath)) fail('inspection policy and progress do not match.');
  if (inspectionPolicy) summary.inspectionPolicy = inspectionPolicy;
  if (inspection) {
    if (inspection.omitted !== omitted || inspection.activePending !== counts.pending || inspection.linkChecks > counts.checkedResources) fail('inspection totals do not match the crawl totals.');
    if (!Number.isSafeInteger(value.pendingSitemapCount) || value.pendingSitemapCount < 0) fail('inspection progress requires the remaining sitemap count.');
    const planComplete = !counts.pending && !value.pendingSitemapCount;
    if (inspection.planComplete !== planComplete || value.canContinue === planComplete) fail('inspection completion does not match the remaining work.');
    summary.inspection = inspection;
  } else if (omitted) fail('individually uninspected URLs require an inspection policy.');
  if ((omitted || inspection?.linkChecks) && value.discoveryComplete) fail('individually uninspected URLs or response-only checks cannot establish complete discovery.');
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
  // A hold is a pending page role, not a completed result. Older summaries
  // have no hold fields and keep their historical shape and interpretation.
  if (value.heldPageCount !== undefined || value.runnablePendingCount !== undefined || value.urlGrowth !== undefined) {
    const held = value.heldPageCount === undefined ? 0 : value.heldPageCount;
    const runnable = value.runnablePendingCount === undefined ? counts.pending - held : value.runnablePendingCount;
    if (!Number.isSafeInteger(held) || held < 0 || !Number.isSafeInteger(runnable) || runnable < 0 ||
        held + runnable !== counts.pending || held > counts.pending - (summary.pendingResourceCount ?? 0)) fail('invalid held-page progress counts.');
    if (held && value.discoveryComplete) fail('held URLs are uninspected and cannot establish complete discovery.');
    if (summary.pendingSitemapCount !== undefined && value.canContinue !== Boolean(runnable || summary.pendingSitemapCount)) fail('continuation does not match runnable work.');
    summary.heldPageCount = held;
    summary.runnablePendingCount = runnable;
  }
  if (value.urlGrowth !== undefined) summary.urlGrowth = validateUrlGrowthState(value.urlGrowth, source);
  if (summary.heldPageCount && !summary.urlGrowth?.causes?.length) fail('held URLs require saved URL-growth evidence.');
  if (value.growthExemptPageCount !== undefined) {
    if (!Number.isSafeInteger(value.growthExemptPageCount) || value.growthExemptPageCount < 0 || value.growthExemptPageCount > counts.pending - (summary.pendingResourceCount ?? 0) - (summary.heldPageCount ?? 0)) fail('invalid independent page count.');
    summary.growthExemptPageCount = value.growthExemptPageCount;
  }
  return summary;
}

function validateBaseline(checkpoint) {
  validHeader(checkpoint);
  if (checkpoint.version !== 1 || !['audited', 'processedOther', 'pending', 'pendingSitemaps', 'reviewedSitemaps', 'discoveryIssues'].every(key => Array.isArray(checkpoint[key])) ||
      ['pendingResources', 'heldPageUrls', 'growthExemptPageUrls', 'checkedResources', 'omitted', 'linkOnlyPending', 'linkOnlyChecked', 'inspectionGroups'].some(key => checkpoint[key] != null && !Array.isArray(checkpoint[key]))) fail('a full baseline checkpoint is required.');
  const policy = validateInspectionPolicy(checkpoint.inspectionPolicy), summary = progressSummary(checkpoint);
  const resourceRecovery = validateInspectionResourceRecovery(checkpoint.inspectionResourceRecovery, checkpoint);
  if (resourceRecovery?.unresolvedResources && (checkpoint.discoveryComplete || !checkpoint.discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING))) fail('unresolved resource history must remain visible.');
  if (!policy && (summary.inspection || list(checkpoint.omitted).length || list(checkpoint.linkOnlyPending).length || list(checkpoint.linkOnlyChecked).length || list(checkpoint.inspectionGroups).length)) fail('inspection classification requires its saved policy.');
  if (policy && (!summary.inspection || summary.inspection.focusPath !== policy.focusPath)) fail('inspection policy and progress do not match.');
  if ((checkpoint.counts.omitted ?? 0) !== list(checkpoint.omitted).length) fail('individually uninspected totals do not match the saved queue.');
  if ((summary.heldPageCount ?? 0) !== list(checkpoint.heldPageUrls).length) fail('held-page totals do not match the saved queue.');
  if ((summary.growthExemptPageCount ?? 0) !== list(checkpoint.growthExemptPageUrls).length) fail('independent page totals do not match the saved queue.');
  if (checkpoint.heldPageUrls?.length || checkpoint.growthExemptPageUrls?.length) {
    // Index only the additional held role; never duplicate the much larger
    // pending ledger just to validate a deliberately imported baseline.
    const unmatched = new Set(list(checkpoint.heldPageUrls));
    if (unmatched.size !== list(checkpoint.heldPageUrls).length) fail('duplicate held page URL.');
    for (const url of unmatched) if (!matchUrlGrowthCause(url, summary.urlGrowth, checkpoint)) fail('a held URL does not match its saved growth evidence.');
    for (const url of list(checkpoint.growthExemptPageUrls)) {
      if (unmatched.has(url)) fail('independent page URLs must be unique and cannot be held.');
      unmatched.add(url);
    }
    for (const url of unmatched) checkUrl(url, checkpoint);
    for (const url of list(checkpoint.pendingResources)) if (unmatched.has(url)) fail('a held or independent page URL cannot be a resource.');
    for (const url of checkpoint.pending) { unmatched.delete(url); if (!unmatched.size) break; }
    if (unmatched.size) fail('held and independent page URLs must remain in the pending queue.');
  }
  if (summary.inspection && (summary.inspection.groupCount !== list(checkpoint.inspectionGroups).length || summary.inspection.linkChecks !== list(checkpoint.linkOnlyChecked).length)) fail('inspection records do not match their summary.');
  const keys = new Set();
  for (const group of list(checkpoint.inspectionGroups)) {
    checkedGroup(group, checkpoint);
    if (keys.has(group.key)) fail('duplicate inspection group.');
    keys.add(group.key);
  }
}

function checkedGroup(value, source) {
  const group = validateInspectionGroup(value);
  if (!group) fail('invalid inspection group.');
  for (const url of [group.first, group.second, group.last, ...group.selected]) if (url != null) checkUrl(url, source);
  return group;
}

const policyFromSummary = summary => summary?.inspection ? validateInspectionPolicy({ version: 1, mode: 'diagnostic', focusPath: summary.inspection.focusPath, strategy: 'section-and-url-patterns' }) : null;

/** Validate changed entries only; never walk the entire historical URL set. */
function* validateCheckpointDeltaSteps(delta) {
  validHeader(delta);
  if (delta.version !== 1 || delta.kind !== 'crawl-checkpoint-delta' || !Number.isSafeInteger(delta.baseBatch) || delta.baseBatch < 0 || delta.batch !== delta.baseBatch + 1) fail('invalid journal sequence.');
  const result = { kind: delta.kind, version: 1, ...identity(delta), baseBatch: delta.baseBatch, batch: delta.batch };
  for (const field of URL_FIELDS) {
    if (delta[field] != null && !Array.isArray(delta[field])) fail(`invalid ${field}.`);
    const seen = new Set();
    for (const value of list(delta[field])) {
      if (seen.has(value)) fail(`duplicate ${field}.`);
      seen.add(value);
      checkUrl(value, delta, { sitemap: field.includes('Sitemaps'), originalEntry: field === 'processedOtherRemoved' });
      yield;
    }
    if (delta[field] !== undefined) result[field] = delta[field];
  }
  if (delta.processedOtherAdded != null && !Array.isArray(delta.processedOtherAdded)) fail('invalid processed URL changes.');
  const processed = new Set();
  for (const item of list(delta.processedOtherAdded)) {
    if (!item || !OTHER_STATES.has(item.state) || typeof item.reason !== 'string' || item.reason.length > 32768) fail('invalid processed URL change.');
    checkUrl(item.url, delta, { originalEntry: true });
    if (processed.has(item.url)) fail('duplicate processed URL changes.');
    processed.add(item.url); yield;
  }
  if (delta.processedOtherAdded !== undefined) result.processedOtherAdded = delta.processedOtherAdded;
  for (const field of ['discoveryIssuesAdded', 'discoveryIssuesRemoved']) {
    if (delta[field] != null && (!Array.isArray(delta[field]) || delta[field].length > 10000 || delta[field].some(value => typeof value !== 'string' || value.length > 32768))) fail(`invalid ${field}.`);
    if (delta[field] !== undefined) result[field] = delta[field];
  }
  result.summary = checkedSummary(delta.summary, delta);
  if ((list(delta.heldPageUrlsAdded).length || list(delta.heldPageUrlsRemoved).length) && result.summary.heldPageCount === undefined) fail('held-page changes require their progress counts.');
  if ((list(delta.growthExemptPageUrlsAdded).length || list(delta.growthExemptPageUrlsRemoved).length) && result.summary.growthExemptPageCount === undefined) fail('independent page changes require their progress counts.');
  for (const url of list(result.heldPageUrlsAdded)) {
    if (!matchUrlGrowthCause(url, result.summary.urlGrowth, delta)) fail('a held URL does not match its saved growth evidence.');
    yield;
  }
  if (delta.inspectionGroupsAdded !== undefined) {
    if (!Array.isArray(delta.inspectionGroupsAdded)) fail('invalid inspection group changes.');
    result.inspectionGroupsAdded = delta.inspectionGroupsAdded.map(group => checkedGroup(group, delta));
    if (new Set(result.inspectionGroupsAdded.map(group => group.key)).size !== result.inspectionGroupsAdded.length) fail('duplicate inspection group changes.');
  }
  if (delta.inspectionGroupsRemoved !== undefined) {
    if (!Array.isArray(delta.inspectionGroupsRemoved) || delta.inspectionGroupsRemoved.some(key => typeof key !== 'string' || !key) || new Set(delta.inspectionGroupsRemoved).size !== delta.inspectionGroupsRemoved.length) fail('invalid removed inspection groups.');
    result.inspectionGroupsRemoved = delta.inspectionGroupsRemoved;
  }
  if (!result.summary.inspection && ['omittedAdded', 'linkOnlyPendingAdded', 'linkOnlyCheckedAdded', 'inspectionGroupsAdded'].some(field => list(result[field]).length)) fail('inspection changes require an inspection policy.');
  for (const field of SET_FIELDS) {
    const added = new Set();
    for (const value of list(delta[`${field}Added`])) { added.add(value); yield; }
    for (const value of list(delta[`${field}Removed`])) {
      if (added.has(value)) fail('a URL cannot be both added and removed from the same set.');
      yield;
    }
  }
  return result;
}

export function validateCheckpointDelta(delta) {
  const steps = validateCheckpointDeltaSteps(delta);
  for (let step = steps.next();; step = steps.next()) if (step.done) return step.value;
}

function progressSummary(checkpoint) {
  return checkedSummary({
    version: 1, ...identity(checkpoint), batch: checkpoint.batch,
    counts: { ...checkpoint.counts }, canContinue: checkpoint.canContinue,
    discoveryComplete: checkpoint.discoveryComplete,
    ...(checkpoint.discoveryIssues ? { discoveryIssues: checkpoint.discoveryIssues } : {}),
    ...(checkpoint.crawlRecovery ? { crawlRecovery: checkpoint.crawlRecovery } : {}),
    ...(checkpoint.inspection ? { inspection: checkpoint.inspection } : {}),
    ...(checkpoint.inspectionPolicy ? { inspectionPolicy: checkpoint.inspectionPolicy } : {}),
    ...(checkpoint.urlGrowth !== undefined ? { urlGrowth: checkpoint.urlGrowth } : {}),
    ...(checkpoint.heldPageUrls !== undefined || checkpoint.heldPageCount !== undefined ? { heldPageCount: checkpoint.heldPageCount ?? list(checkpoint.heldPageUrls).length } : {}),
    ...(checkpoint.runnablePendingCount !== undefined ? { runnablePendingCount: checkpoint.runnablePendingCount } : {}),
    ...(checkpoint.growthExemptPageUrls !== undefined || checkpoint.growthExemptPageCount !== undefined ? { growthExemptPageCount: checkpoint.growthExemptPageCount ?? list(checkpoint.growthExemptPageUrls).length } : {}),
    unavailable: checkpoint.unavailable ?? list(checkpoint.processedOther).filter(item => item.state === 'unavailable').length,
    nonHtml: checkpoint.nonHtml ?? list(checkpoint.processedOther).filter(item => item.state === 'not-html').length,
    pendingSitemapCount: list(checkpoint.pendingSitemaps).length,
    reviewedSitemapCount: list(checkpoint.reviewedSitemaps).length,
    pendingResourceCount: list(checkpoint.pendingResources).length,
    checkedResourceCount: list(checkpoint.checkedResources).length,
  }, checkpoint);
}

function verifyTransition(previous, delta) {
  const next = delta.summary;
  verifyRecovery(previous, next);
  verifyInspection(previous, next, { initial: delta.baseBatch === 0 });
  verifyHoldProgress(previous, next);
  // The live crawler emits net Set additions/removals. Replacing an existing
  // processed result emits both its removal and its replacement. Counts can
  // therefore be checked using this small header without rereading URL sets.
  for (const field of ['audited', 'processedOther', 'pending', 'checkedResources', 'omitted']) {
    const expected = (previous.counts[field] ?? 0) + list(delta[`${field}Added`]).length - list(delta[`${field}Removed`]).length;
    if ((next.counts[field] ?? 0) !== expected) fail('a journal entry does not match the preceding progress totals.');
  }
  for (const [field, key] of [['pendingSitemaps', 'pendingSitemapCount'], ['reviewedSitemaps', 'reviewedSitemapCount'], ['pendingResources', 'pendingResourceCount'], ['heldPageUrls', 'heldPageCount'], ['growthExemptPageUrls', 'growthExemptPageCount']]) {
    if ((previous[key] === undefined && !['heldPageCount', 'growthExemptPageCount'].includes(key)) || next[key] === undefined) continue;
    const expected = (previous[key] ?? 0) + list(delta[`${field}Added`]).length - list(delta[`${field}Removed`]).length;
    if (next[key] !== expected) fail('a journal entry does not match the preceding queue totals.');
  }
  if (next.inspection) {
    const expected = (previous.inspection?.linkChecks ?? 0) + list(delta.linkOnlyCheckedAdded).length - list(delta.linkOnlyCheckedRemoved).length;
    if (next.inspection.linkChecks !== expected) fail('link-check changes do not match their progress totals.');
  }
}

function verifyInspection(previous, next, { initial = false } = {}) {
  const before = policyFromSummary(previous), after = policyFromSummary(next);
  if (JSON.stringify(before) !== JSON.stringify(after) && !(initial && !before)) fail('changing the inspection policy requires its full checkpoint.');
}

function verifyRecovery(previous, next, { snapshot = false } = {}) {
  if (previous?.crawlRecovery && JSON.stringify(previous.crawlRecovery) !== JSON.stringify(next.crawlRecovery)) fail('the saved recovery record cannot be removed or changed.');
  if (!snapshot && !previous?.crawlRecovery && next.crawlRecovery) fail('URL recovery requires its full restored checkpoint before delta saves.');
}

function verifyGrowthEvidence(previous, next) {
  if (!previous?.urlGrowth) return;
  if (!next?.urlGrowth) fail('saved URL-growth evidence cannot be removed.');
  const nextCauses = new Map((next.urlGrowth.causes ?? []).map(cause => [cause.id, cause]));
  for (const cause of previous.urlGrowth.causes ?? []) {
    if (JSON.stringify(nextCauses.get(cause.id)) !== JSON.stringify(cause)) fail('a reproduced URL-growth cause cannot be removed or changed.');
  }
  const limit = previous.urlGrowth.limitation, after = next.urlGrowth.limitation;
  if (limit && (!after || after.reason !== limit.reason || after.byteBudget !== limit.byteBudget || after.unretainedEdges < limit.unretainedEdges)) fail('the saved URL-growth evidence limitation cannot be removed or reduced.');
}

function verifyHoldProgress(previous, next) {
  verifyGrowthEvidence(previous, next);
  if (previous.heldPageCount !== undefined && next.heldPageCount === undefined) fail('saved hold progress cannot be removed.');
  if (previous.growthExemptPageCount !== undefined && next.growthExemptPageCount === undefined) fail('saved independent page progress cannot be removed.');
}

function verifyEntryScopeTransition(previous, checkpoint, transition, baseline) {
  if (!transition || transition.reason !== 'entry-redirect' || !baseline) fail('the crawl scope changed without its saved entry checkpoint.');
  validateBaseline(baseline);
  if (transition.baseBatch !== baseline.batch || checkpoint.batch !== baseline.batch + 1 || transition.origin !== baseline.origin || transition.basePath !== baseline.basePath ||
      checkpoint.sessionId !== baseline.sessionId || checkpoint.startUrl !== baseline.startUrl || sameScope(checkpoint, baseline)) fail('invalid entry redirect transition.');
  if (previous && (previous.batch !== baseline.batch || !sameScope(previous, baseline))) fail('the entry redirect baseline is no longer current.');
  const counts = previous?.summary?.counts ?? baseline.counts;
  if (baseline.pending.length !== 1 || baseline.pending[0] !== baseline.startUrl || baseline.audited.length || baseline.processedOther.length || list(baseline.checkedResources).length || list(baseline.pendingResources).length || list(baseline.heldPageUrls).length || list(baseline.growthExemptPageUrls).length || list(baseline.omitted).length || list(baseline.linkOnlyPending).length || list(baseline.linkOnlyChecked).length || list(baseline.inspectionGroups).length || baseline.pendingSitemaps.length || baseline.reviewedSitemaps.length ||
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
export async function stageCheckpointWrite(db, { checkpoint = null, delta = null, baseCheckpoint = null } = {}, options = {}) {
  if (checkpoint) validateBaseline(checkpoint);
  const validatedDelta = delta ? await completeSteps(validateCheckpointDeltaSteps(delta), options) : null;
  const source = validatedDelta || checkpoint;
  const head = source ? await readCheckpointHead(db, source.sessionId, options) : undefined;
  // A supplied resume input is not necessarily a new baseline. The current
  // journal already owns it, so ordinary resumes must stage only their changes.
  let requiredBase = null;
  if (validatedDelta && baseCheckpoint) {
    if (head ? head.batch < validatedDelta.baseBatch : validatedDelta.baseBatch > 0) {
      requiredBase = baseCheckpoint;
      if (!head) {
        const legacy = (await readCrawlRecord(db, 'crawlCheckpoints', validatedDelta.sessionId, options))?.checkpoint;
        if (legacy?.batch === validatedDelta.baseBatch && sameScope(legacy, validatedDelta)) requiredBase = null;
      }
    }
  }
  if (requiredBase) validateBaseline(requiredBase);
  const staged = await stageCheckpointPayloads(db, {
    checkpoint: { source: checkpoint, property: 'checkpoint' },
    delta: { source: validatedDelta, input: delta, property: 'delta' },
    baseCheckpoint: { source: requiredBase, property: 'checkpoint' },
  }, options);
  if (source) stagedHeads.set(staged, { sessionId: source.sessionId, batch: source.batch, head: JSON.stringify(head ?? null) });
  return staged;
}

export async function discardStagedCheckpointWrite(db, staged, options = {}) {
  await discardStagedCheckpointPayloads(db, staged, options);
  stagedHeads.delete(staged);
}
export { cleanupUnpublishedCheckpointStages };

export function prepareCheckpointWrite(tx, controls, { checkpoint = null, delta = null, baseCheckpoint = null, scopeTransition = null, transitionBase = null, staged = null, onStored } = {}) {
  const { guard } = controls;
  const submittedDelta = delta;
  if (delta && scopeTransition) fail('a scope transition requires a full checkpoint.');
  if (delta) delta = preparedCheckpointPayload(staged, 'delta', delta) || validateCheckpointDelta(delta);
  else validateBaseline(checkpoint);
  const source = delta || checkpoint;
  const heads = tx.objectStore('crawlCheckpointHeads');
  const request = heads.get(source.sessionId);
  request.onsuccess = guard(() => {
    const previous = request.result;
    const expected = stagedHeads.get(staged);
    if (expected && (expected.sessionId !== source.sessionId || expected.batch !== source.batch || expected.head !== JSON.stringify(previous ?? null))) {
      throw Object.assign(new Error('The saved crawl advanced while preparing this checkpoint. Resume its latest saved progress.'), { code: 'PAGEGATE_CRAWL_CONFLICT' });
    }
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
        verifyGrowthEvidence(previous?.summary, checkpoint);
        const base = { kind: 'snapshot', batch: checkpoint.batch };
        const head = headFor(checkpoint, base);
        queueCheckpointPayload(tx, controls, { store: 'crawlCheckpointBases', property: 'checkpoint', source: checkpoint, staged, slot: 'checkpoint', onStored: () => {
          heads.put(head); onStored?.(head);
        } });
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
      queueCheckpointPayload(tx, controls, { store: 'crawlCheckpointDeltas', property: 'delta', source: delta, input: submittedDelta, staged, slot: 'delta', onStored: () => {
        const head = headFor(delta, base); heads.put(head); onStored?.(head);
      } });
    };
    if (previous) {
      if (previous.batch !== delta.baseBatch) {
        // An explicit import can supersede an older journal. The supplied
        // baseline must be exactly the input of this continued batch.
        if (!baseCheckpoint || baseCheckpoint.batch !== delta.baseBatch || baseCheckpoint.batch <= previous.batch || !sameScope(baseCheckpoint, delta)) fail('the preceding batch has not been committed.');
        validateBaseline(baseCheckpoint);
        queueCheckpointPayload(tx, controls, { store: 'crawlCheckpointBases', property: 'checkpoint', source: baseCheckpoint, staged, slot: 'baseCheckpoint', onStored: () => {
          writeDelta({ kind: 'snapshot', batch: baseCheckpoint.batch }, progressSummary(baseCheckpoint));
        } }); return;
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
      queueCheckpointPayload(tx, controls, { store: 'crawlCheckpointBases', property: 'checkpoint', source: baseCheckpoint, staged, slot: 'baseCheckpoint', onStored: () => {
        writeDelta({ kind: 'snapshot', batch: baseCheckpoint.batch }, progressSummary(baseCheckpoint));
      } });
    });
  });
}

/** Read progress for ordinary UI updates without decoding a saved URL queue. */
export function readCheckpointHead(db, sessionId, options = {}) {
  return readCrawlRecord(db, 'crawlCheckpointHeads', sessionId, options);
}

function stateFrom(checkpoint) {
  const inspectionPolicy = validateInspectionPolicy(checkpoint.inspectionPolicy);
  return {
    // Keep only the small header after building Sets. Retaining the baseline
    // arrays as well would double the long-lived queue while replaying.
    checkpoint: { version: 1, ...identity(checkpoint), batch: checkpoint.batch, counts: checkpoint.counts, canContinue: checkpoint.canContinue, discoveryComplete: checkpoint.discoveryComplete,
      ...(checkpoint.unavailable !== undefined ? { unavailable: checkpoint.unavailable } : {}), ...(checkpoint.nonHtml !== undefined ? { nonHtml: checkpoint.nonHtml } : {}),
      ...(checkpoint.crawlRecovery ? { crawlRecovery: checkpoint.crawlRecovery } : {}), ...(checkpoint.inspection ? { inspection: checkpoint.inspection } : {}), ...(checkpoint.inspectionResourceRecovery ? { inspectionResourceRecovery: checkpoint.inspectionResourceRecovery } : {}),
      ...(checkpoint.urlGrowth !== undefined ? { urlGrowth: checkpoint.urlGrowth } : {}),
      ...(checkpoint.heldPageCount !== undefined || Array.isArray(checkpoint.heldPageUrls) ? { heldPageCount: checkpoint.heldPageCount ?? checkpoint.heldPageUrls.length } : {}), ...(checkpoint.runnablePendingCount !== undefined ? { runnablePendingCount: checkpoint.runnablePendingCount } : {}),
      ...(checkpoint.growthExemptPageCount !== undefined || Array.isArray(checkpoint.growthExemptPageUrls) ? { growthExemptPageCount: checkpoint.growthExemptPageCount ?? checkpoint.growthExemptPageUrls.length } : {}) },
    audited: new Set(), processedOther: new Map(), pending: new Set(), pendingResources: new Set(), heldPageUrls: new Set(), growthExemptPageUrls: new Set(), checkedResources: new Set(),
    omitted: new Set(), linkOnlyPending: new Set(), linkOnlyChecked: new Set(), inspectionPolicy, inspectionGroups: new Map(),
    pendingSitemaps: new Set(), reviewedSitemaps: new Set(), discoveryIssues: new Set(),
  };
}

function* applyDeltaSteps(state, delta) {
  delta = yield* validateCheckpointDeltaSteps(delta);
  verifyRecovery(state.checkpoint, delta.summary);
  verifyInspection(state.checkpoint, delta.summary, { initial: delta.baseBatch === 0 });
  verifyHoldProgress(state.checkpoint, delta.summary);
  if (!sameScope(state.checkpoint, delta) || state.checkpoint.batch !== delta.baseBatch) fail('journal batches do not form a continuous saved crawl.');
  for (const field of SET_FIELDS) {
    for (const value of list(delta[`${field}Removed`])) { state[field].delete(value); yield; }
    for (const value of list(delta[`${field}Added`])) { state[field].add(value); yield; }
  }
  for (const value of list(delta.processedOtherRemoved)) { state.processedOther.delete(value); yield; }
  for (const value of list(delta.processedOtherAdded)) { state.processedOther.set(value.url, value); yield; }
  for (const key of list(delta.inspectionGroupsRemoved)) { state.inspectionGroups.delete(key); yield; }
  for (const group of list(delta.inspectionGroupsAdded)) { state.inspectionGroups.set(group.key, group); yield; }
  state.inspectionPolicy = policyFromSummary(delta.summary);
  const counts = delta.summary.counts;
  if (counts.audited !== state.audited.size || counts.processedOther !== state.processedOther.size || counts.pending !== state.pending.size || counts.checkedResources !== state.checkedResources.size || (counts.omitted ?? 0) !== state.omitted.size ||
      (delta.summary.pendingResourceCount !== undefined && delta.summary.pendingResourceCount !== state.pendingResources.size) ||
      (delta.summary.heldPageCount ?? 0) !== state.heldPageUrls.size ||
      (delta.summary.growthExemptPageCount ?? 0) !== state.growthExemptPageUrls.size ||
      (delta.summary.pendingSitemapCount !== undefined && delta.summary.pendingSitemapCount !== state.pendingSitemaps.size)) fail('a journal entry does not match its progress totals.');
  if (delta.summary.inspection && (delta.summary.inspection.groupCount !== state.inspectionGroups.size || delta.summary.inspection.linkChecks !== state.linkOnlyChecked.size)) fail('inspection groups or link-check roles do not match their progress totals.');
  const changedUrls = new Set();
  for (const field of URL_FIELDS) if (!field.includes('Sitemaps')) for (const url of list(delta[field])) { changedUrls.add(url); yield; }
  for (const item of list(delta.processedOtherAdded)) { changedUrls.add(item.url); yield; }
  for (const url of changedUrls) {
    const states = Number(state.audited.has(url)) + Number(state.processedOther.has(url)) + Number(state.pending.has(url)) + Number(state.checkedResources.has(url)) + Number(state.omitted.has(url));
    if (states > 1 || (state.pendingResources.has(url) && !state.pending.has(url)) ||
        (state.heldPageUrls.has(url) && (!state.pending.has(url) || state.pendingResources.has(url))) ||
        (state.growthExemptPageUrls.has(url) && (!state.pending.has(url) || state.pendingResources.has(url) || state.heldPageUrls.has(url))) ||
        (state.linkOnlyPending.has(url) && !state.pendingResources.has(url)) || (state.linkOnlyChecked.has(url) && !state.checkedResources.has(url))) fail('a changed URL has conflicting crawl roles.');
    yield;
  }
  state.checkpoint = delta.summary;
}

function* restoreFieldSteps(state, field, values) {
  if (!SET_FIELDS.includes(field) && field !== 'processedOther' && field !== 'inspectionGroups') return;
  for (const value of values) {
    if (field === 'processedOther') state.processedOther.set(value.url, value);
    else if (field === 'inspectionGroups') state.inspectionGroups.set(value.key, value);
    else state[field].add(value);
    yield;
  }
}

function* verifyRestoredHoldRoles(state) {
  const checkpoint = state.checkpoint;
  if (checkpoint.heldPageCount !== undefined || checkpoint.growthExemptPageCount !== undefined || checkpoint.urlGrowth !== undefined) {
    checkedSummary({ ...checkpoint, pendingResourceCount: state.pendingResources.size, pendingSitemapCount: state.pendingSitemaps.size }, checkpoint);
    if ((checkpoint.heldPageCount ?? 0) !== state.heldPageUrls.size || (checkpoint.growthExemptPageCount ?? 0) !== state.growthExemptPageUrls.size) fail('saved page roles do not match their progress totals.');
    for (const url of state.heldPageUrls) {
      checkUrl(url, checkpoint);
      if (!state.pending.has(url) || state.pendingResources.has(url) || state.growthExemptPageUrls.has(url)) fail('a held URL has conflicting crawl roles.');
      if (!matchUrlGrowthCause(url, checkpoint.urlGrowth, checkpoint)) fail('a held URL does not match its saved growth evidence.');
      yield;
    }
    for (const url of state.growthExemptPageUrls) {
      checkUrl(url, checkpoint);
      if (!state.pending.has(url) || state.pendingResources.has(url)) fail('an independent page URL has conflicting crawl roles.');
      yield;
    }
  }
}

function* fullCheckpointSteps(state) {
  const result = { ...state.checkpoint, version: 1 };
  const fields = ['audited', 'processedOther', 'pending', 'pendingResources', 'checkedResources', 'pendingSitemaps', 'reviewedSitemaps', 'discoveryIssues'];
  if (state.checkpoint.heldPageCount !== undefined || state.heldPageUrls.size) fields.push('heldPageUrls');
  if (state.checkpoint.growthExemptPageCount !== undefined || state.growthExemptPageUrls.size) fields.push('growthExemptPageUrls');
  if (state.inspectionPolicy) {
    result.inspectionPolicy = state.inspectionPolicy;
    fields.push('inspectionGroups', 'omitted', 'linkOnlyPending', 'linkOnlyChecked');
  }
  for (const field of fields) {
    result[field] = new Array(state[field].size);
    let index = 0;
    for (const value of state[field].values()) { result[field][index++] = value; yield; }
    state[field].clear();
  }
  return result;
}

function readLegacyCheckpointBatch(db, sessionId, options) {
  return storageTransaction(db, 'crawlCheckpoints', 'readonly', (tx, { guard, setResult }) => {
    const store = tx.objectStore('crawlCheckpoints');
    if (!store.indexNames.contains('checkpointBatch')) {
      const request = store.get(sessionId);
      request.onsuccess = guard(() => setResult(request.result?.checkpoint?.batch));
      return;
    }
    let latest;
    const ranges = options.keyRange ?? globalThis.IDBKeyRange;
    const range = ranges?.bound?.([sessionId, 0], [sessionId, Number.MAX_SAFE_INTEGER]);
    const request = store.index('checkpointBatch').openKeyCursor(range);
    request.onsuccess = guard(() => {
      const cursor = request.result;
      if (!cursor || cursor.key[0] > sessionId) { setResult(latest); return; }
      if (cursor.key[0] === sessionId) latest = cursor.key[1];
      cursor.continue();
    });
  }, options);
}

/** Reconstruct once for explicit resume/export; no earlier report bodies read. */
export async function readJournalCheckpoint(db, sessionId, options = {}) {
  checkAbort(options.signal);
  const head = await readCheckpointHead(db, sessionId, options);
  if (!head) return (await readCrawlRecord(db, 'crawlCheckpoints', sessionId, options))?.checkpoint;
  validHeader(head);
  if (head.version !== 1 || !head.base || !['legacy', 'snapshot', 'empty'].includes(head.base.kind) || !Number.isSafeInteger(head.base.batch) || head.base.batch < 0 || head.base.batch > head.batch || (head.base.kind === 'empty' && head.base.batch !== 0)) fail('invalid journal header.');
  // Existing mixed-version databases may have a newer legacy import. Read its
  // indexed batch number first, not its entire potentially million-URL body.
  let legacy;
  const legacyBatch = await readLegacyCheckpointBatch(db, sessionId, options);
  if (legacyBatch > head.batch || head.base.kind === 'legacy') legacy = (await readCrawlRecord(db, 'crawlCheckpoints', sessionId, options))?.checkpoint;
  if (legacy?.batch > head.batch) {
    if (!sameScope(legacy, head)) fail('the imported checkpoint belongs to a different crawl scope.');
    return legacy;
  }
  let baseline, baselineRecord;
  if (head.base.kind === 'legacy') baseline = legacy;
  else if (head.base.kind === 'snapshot') {
    baselineRecord = await readCrawlRecord(db, 'crawlCheckpointBases', [sessionId, head.base.batch], options);
    baseline = baselineRecord?.checkpoint ?? (baselineRecord?.checkpointChunks ? chunkedPayloadHeader(baselineRecord, 'checkpoint') : null);
  }
  else if (head.base.kind === 'empty') baseline = { version: 1, ...identity(head), batch: 0, audited: [], processedOther: [], pending: [], pendingResources: [], checkedResources: [], pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [], counts: { audited: 0, processedOther: 0, pending: 0, checkedResources: 0, known: 0 }, canContinue: false, discoveryComplete: false };
  if (!baseline || baseline.batch !== head.base.batch || !sameScope(baseline, head)) fail('the saved journal baseline is missing or changed.');
  const state = stateFrom(baseline);
  if (baselineRecord?.checkpointChunks) {
    await readCheckpointPayload(db, baselineRecord, 'checkpoint', { ...options, consume: (field, values) => completeSteps(restoreFieldSteps(state, field, values), options) });
  } else {
    for (const field of [...SET_FIELDS, 'processedOther', 'inspectionGroups']) await completeSteps(restoreFieldSteps(state, field, list(baseline[field])), options);
  }
  await completeSteps(verifyRestoredHoldRoles(state), options);
  baseline = null;
  baselineRecord = null;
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
      if (!record?.delta && !record?.deltaChunks) fail('a committed progress record is missing.');
      const delta = await readCheckpointPayload(db, record, 'delta', options);
      await completeSteps(applyDeltaSteps(state, delta), options);
    }
    options.onProgress?.({ batch: last, latestBatch: head.batch });
    checkAbort(options.signal);
    await pause();
  }
  if (state.checkpoint.batch !== head.batch || !sameScope(state.checkpoint, head)) fail('the saved journal head does not match its entries.');
  return completeSteps(fullCheckpointSteps(state), options);
}
