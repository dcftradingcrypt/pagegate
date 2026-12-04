import { fetchUrl, normalizeHttpUrl, parseRobots } from './network.mjs';
import { extractPage } from './extract.mjs';
import { analyzeReport } from './analyze.mjs';
import { createSeoAudit, withResponseSeo } from './seo.mjs';
import { parseSitemap, robotsSitemaps, SITEMAP_LIMITS } from './sitemap.mjs';
import { createResponseCache, ROBOTS_TRACE_LIMITS } from './network-core.mjs';
import { SCAN_DEFAULTS, SCAN_LIMITS, RESPONSE_CACHE_LIMITS, BATCH_LIMITS } from './limits.mjs';
import { validateContinuation, newSessionId } from './continuation.mjs';
import { normalizeInspectionMode, createInspectionPolicy, classifyInspectionUrl, newInspectionGroup, updateInspectionGroup, selectInspectionGroup } from '../web/inspection-plan.js';

const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);
const INSPECTION_HISTORY_NOTICE = 'The earlier full-crawl checkpoint does not identify which pending URLs came from HTML links. Unselected URL patterns from that checkpoint remain individually unverified; only links observed during this diagnostic inspection receive response checks.';

function integer(value, fallback, min, max, name) {
  const number = value ?? fallback;
  if (!Number.isInteger(number) || number < min || number > max) throw new TypeError(`${name} must be an integer from ${min} to ${max}.`);
  return number;
}

function directory(pathname) {
  return pathname.endsWith('/') ? pathname : pathname.slice(0, pathname.lastIndexOf('/') + 1) || '/';
}

function basePath(value, startUrl) {
  if (value == null) return directory(new URL(startUrl).pathname);
  if (typeof value !== 'string' || !value.startsWith('/') || value.includes('?') || value.includes('#') || value.startsWith('//')) {
    throw new TypeError('basePath must be a path beginning with /, without a query or fragment.');
  }
  const path = new URL(value, startUrl).pathname;
  return path.endsWith('/') ? path : `${path}/`;
}

function relativeContractPath(value, name) {
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) throw new TypeError(`${name} must be a site-relative path beginning with one /.`);
  const path = value.split(/[?#]/, 1)[0];
  for (const segment of path.split('/')) {
    const decoded = segment.replace(/%2e/gi, '.');
    if (decoded === '.' || decoded === '..') throw new TypeError(`${name} must not contain dot-segment navigation.`);
  }
}

function remapSeed(value, previous, current) {
  const url = new URL(value);
  if (url.origin !== previous.origin) return value;
  let relative;
  if (previous.basePath === '/') relative = url.pathname;
  else if (url.pathname === previous.basePath.slice(0, -1)) relative = '';
  else if (url.pathname.startsWith(previous.basePath)) relative = `/${url.pathname.slice(previous.basePath.length)}`;
  else return value;
  const path = relative === '' ? current.basePath === '/' ? '/' : current.basePath.slice(0, -1) : `${current.basePath}${relative.slice(1)}`;
  return `${current.origin}${path}${url.search}${url.hash}`;
}

function normalizeConfig(input) {
  if (!input || typeof input !== 'object') throw new TypeError('A scan configuration is required.');
  const startUrl = normalizeHttpUrl(input.startUrl);
  const criticalLinks = input.criticalLinks ?? [];
  if (!Array.isArray(criticalLinks) || criticalLinks.length > 100) throw new TypeError('criticalLinks must be an array of at most 100 contracts.');
  const contractIds = new Set();
  for (const link of criticalLinks) {
    if (!link || typeof link.id !== 'string' || !link.id.trim() || typeof link.sourcePath !== 'string' || typeof link.destination !== 'string') {
      throw new TypeError('Each critical link needs id, sourcePath, and destination strings.');
    }
    if (contractIds.has(link.id)) throw new TypeError('Each critical link id must be unique.');
    contractIds.add(link.id);
    relativeContractPath(link.sourcePath, 'sourcePath');
    if (/^https?:\/\//i.test(link.destination)) normalizeHttpUrl(link.destination);
    else relativeContractPath(link.destination, 'destination');
    integer(link.minOccurrences, 1, 1, 10000, 'minOccurrences');
  }
  if (!Array.isArray(input.seedUrls ?? []) || (input.seedUrls ?? []).length > SCAN_LIMITS.seedUrls) throw new TypeError(`seedUrls must be an array of at most ${SCAN_LIMITS.seedUrls} URLs.`);
  for (const name of ['checkExternal', 'allowPrivate', 'respectRobots', 'discoverSitemaps']) {
    if (input[name] != null && typeof input[name] !== 'boolean') throw new TypeError(`${name} must be a boolean.`);
  }
  return {
    startUrl,
    inspectionMode: normalizeInspectionMode(input.inspectionMode),
    basePath: basePath(input.basePath, startUrl),
    maxPages: integer(input.maxPages, SCAN_DEFAULTS.maxPages, 1, SCAN_LIMITS.maxPages, 'maxPages'),
    maxChecks: integer(input.maxChecks, SCAN_DEFAULTS.maxChecks, 1, SCAN_LIMITS.maxChecks, 'maxChecks'),
    concurrency: integer(input.concurrency, 4, 1, 16, 'concurrency'),
    timeoutMs: integer(input.timeoutMs, 8000, 50, 60000, 'timeoutMs'),
    maxHtmlBytes: integer(input.maxHtmlBytes, 2000000, 128, 10000000, 'maxHtmlBytes'),
    maxRedirects: integer(input.maxRedirects, 8, 0, 16, 'maxRedirects'),
    checkExternal: input.checkExternal ?? false,
    allowPrivate: input.allowPrivate ?? false,
    respectRobots: input.respectRobots ?? true,
    discoverSitemaps: input.discoverSitemaps ?? true,
    seedUrls: [...new Set((input.seedUrls ?? []).map((value) => normalizeHttpUrl(value, startUrl)))],
    criticalLinks: criticalLinks.map((link) => ({ id: link.id, label: String(link.label ?? link.id), sourcePath: link.sourcePath, destination: link.destination, minOccurrences: link.minOccurrences ?? 1 })),
  };
}

// A live crawl retains its identity sets once. Only mutations made by the
// current batch are recorded; creating a journal entry never scans the full
// saved frontier or the growing list of completed pages.
class ChangingSet extends Set {
  constructor(values = []) {
    super(); this.added = new Set(); this.removed = new Set();
    for (const value of values) Set.prototype.add.call(this, value);
  }
  add(value) {
    if (!this.has(value)) {
      super.add(value);
      if (!this.removed.delete(value)) this.added.add(value);
    }
    return this;
  }
  delete(value) {
    if (!super.delete(value)) return false;
    if (!this.added.delete(value)) this.removed.add(value);
    return true;
  }
  reset() { this.added.clear(); this.removed.clear(); }
  rollback() {
    for (const value of this.added) Set.prototype.delete.call(this, value);
    for (const value of this.removed) Set.prototype.add.call(this, value);
    this.reset();
  }
}

class ChangingMap extends Map {
  constructor(values, onChange) {
    super(); this.changed = new Map(); this.onChange = onChange;
    for (const [key, value] of values) { Map.prototype.set.call(this, key, value); onChange(undefined, value); }
  }
  set(key, value) {
    if (!this.changed.has(key)) this.changed.set(key, this.get(key));
    const previous = this.get(key);
    super.set(key, value); this.onChange(previous, value);
    return this;
  }
  delete(key) {
    if (!this.has(key)) return false;
    const previous = this.get(key);
    if (!this.changed.has(key)) this.changed.set(key, previous);
    super.delete(key); this.onChange(previous, undefined);
    return true;
  }
  reset() { this.changed.clear(); }
  rollback() {
    for (const [key, previous] of this.changed) {
      const current = this.get(key);
      if (previous === undefined) Map.prototype.delete.call(this, key);
      else Map.prototype.set.call(this, key, previous);
      this.onChange(current, previous);
    }
    this.reset();
  }
}

const liveSessions = new WeakMap();
function clearDeferredResponses(state) { state.deferredResponses.clear(); state.deferredResponsesBytes = 0; }
function removeDeferredResponse(state, url) {
  const entry = state.deferredResponses.get(url);
  if (entry) { state.deferredResponses.delete(url); state.deferredResponsesBytes -= entry.bytes; }
  return entry;
}
function sessionState(session) {
  const state = liveSessions.get(session);
  if (!state) throw new TypeError('Unknown crawl session. Create a live session before continuing it.');
  return state;
}

/** Validate imported identities once and keep the mutable frontier private. */
function* initializeCrawlSession(input, continuation = null) {
  if (continuation && input?.basePath === undefined) input = { ...input, basePath: continuation.basePath };
  if (continuation?.inspectionPolicy && input?.inspectionMode === undefined) input = { ...input, inspectionMode: continuation.inspectionPolicy.mode };
  const config = normalizeConfig(input);
  const previous = continuation ? validateContinuation(continuation, config) : null;
  const entryPath = new URL(config.startUrl).pathname;
  const policyEntry = previous && !(entryPath.startsWith(config.basePath) || entryPath === config.basePath.slice(0, -1))
    ? `${previous.origin}${previous.basePath}` : config.startUrl;
  const state = {
    sessionId: previous?.sessionId ?? newSessionId(), batch: previous?.batch ?? 0,
    startUrl: config.startUrl, origin: previous?.origin ?? new URL(config.startUrl).origin, basePath: config.basePath,
    audited: new ChangingSet(previous?.audited), pending: new ChangingSet(previous?.pending),
    pendingResources: new ChangingSet(previous?.pendingResources), checkedResources: new ChangingSet(previous?.checkedResources),
    omitted: new ChangingSet(previous?.omitted), linkOnlyPending: new ChangingSet(previous?.linkOnlyPending), linkOnlyChecked: new ChangingSet(previous?.linkOnlyChecked),
    inspectionPolicy: config.inspectionMode === 'diagnostic' ? previous?.inspectionPolicy ?? createInspectionPolicy(policyEntry, config.basePath) : null,
    inspectionGroups: new ChangingMap((previous?.inspectionGroups ?? []).map(group => [group.key, group]), () => {}),
    openInspectionGroups: new Set((previous?.inspectionGroups ?? []).filter(group => !group.closed).map(group => group.key)),
    inspectionTransition: Boolean(previous && (config.inspectionMode === 'diagnostic') !== Boolean(previous.inspectionPolicy)),
    pendingSitemaps: new ChangingSet(previous?.pendingSitemaps), reviewedSitemaps: new ChangingSet(previous?.reviewedSitemaps),
    discoveryIssues: new ChangingSet(previous?.discoveryIssues), unavailable: 0, nonHtml: 0, busy: false,
    crawlRecovery: previous?.crawlRecovery ?? null,
    // Only completed responses deferred by a batch limit are carried forward.
    // Bodies are retained only for HTML still needing an audit. These bounded
    // responses are private runtime state, never checkpoint contents.
    deferredResponses: new Map(), deferredResponsesBytes: 0, deferredResponsesPolicy: null,
  };
  state.processedOther = new ChangingMap((previous?.processedOther ?? []).map(item => [item.url, item]), (before, after) => {
    state.unavailable += Number(after?.state === 'unavailable') - Number(before?.state === 'unavailable');
    state.nonHtml += Number(after?.state === 'not-html') - Number(before?.state === 'not-html');
  });
  if (!state.inspectionPolicy) {
    // Switching back to an explicit full inspection reuses every retained URL.
    // Response-only navigation is promoted; actual assets keep their role.
    for (const url of state.omitted) { state.pending.add(url); yield; }
    for (const url of state.linkOnlyChecked) { state.checkedResources.delete(url); state.pending.add(url); yield; }
    for (const url of state.linkOnlyPending) { state.pendingResources.delete(url); yield; }
    state.omitted = new ChangingSet(); state.linkOnlyPending = new ChangingSet(); state.linkOnlyChecked = new ChangingSet();
    state.inspectionGroups = new ChangingMap([], () => {});
    state.openInspectionGroups.clear();
    state.discoveryIssues.delete(INSPECTION_HISTORY_NOTICE);
  } else if (!previous?.inspectionPolicy) {
    // This happens once at an explicit resume boundary, not on each batch.
    if (previous?.pending.length) state.discoveryIssues.add(INSPECTION_HISTORY_NOTICE);
    for (const url of state.audited) { registerInspectionUrl(state, url); yield; }
    for (const url of state.processedOther.keys()) { registerInspectionUrl(state, url); yield; }
    for (const url of state.pending) {
      if (state.pendingResources.has(url)) { yield; continue; }
      const decision = registerInspectionUrl(state, url);
      if (decision.kind === 'resource') state.pendingResources.add(url);
      else if (decision.kind === 'pattern') { state.pending.delete(url); state.omitted.add(url); }
      yield;
    }
  }
  state.collections = [state.audited, state.processedOther, state.pending, state.pendingResources, state.checkedResources, state.omitted, state.linkOnlyPending, state.linkOnlyChecked, state.inspectionGroups, state.pendingSitemaps, state.reviewedSitemaps, state.discoveryIssues];
  const handle = Object.freeze({});
  liveSessions.set(handle, state);
  return handle;
}

/** The local API remains synchronous. Browser imports yield while classifying
 * a large existing frontier so controls and progress can keep rendering. */
export function createCrawlSession(input, continuation = null) {
  const initializing = initializeCrawlSession(input, continuation);
  let step;
  do { step = initializing.next(); } while (!step.done);
  return step.value;
}
export async function createCrawlSessionAsync(input, continuation = null) {
  const initializing = initializeCrawlSession(input, continuation);
  let step, work = 0;
  do {
    step = initializing.next();
    if (!step.done && ++work % 512 === 0) await new Promise(resolve => setTimeout(resolve, 0));
  } while (!step.done);
  return step.value;
}

function registerInspectionUrl(state, url) {
  const decision = classifyInspectionUrl(url, state.inspectionPolicy);
  if (decision.kind === 'pattern') {
    const previous = state.inspectionGroups.get(decision.groupKey);
    state.inspectionGroups.set(decision.groupKey, previous ? updateInspectionGroup(previous, url) : newInspectionGroup(decision, url));
    if (!previous?.closed) state.openInspectionGroups.add(decision.groupKey);
  }
  return decision;
}

function inspectionProgress(state) {
  return state.inspectionPolicy ? {
    version: 1, mode: 'diagnostic', focusPath: state.inspectionPolicy.focusPath,
    groupCount: state.inspectionGroups.size, omitted: state.omitted.size, linkChecks: state.linkOnlyChecked.size,
    activePending: state.pending.size, planComplete: state.batch > 0 && !state.pending.size && !state.pendingSitemaps.size,
  } : null;
}

function sessionProgress(state) {
  const counts = {
    audited: state.audited.size, processedOther: state.processedOther.size, pending: state.pending.size,
    ...(state.checkedResources.size ? { checkedResources: state.checkedResources.size } : {}),
    ...(state.omitted.size ? { omitted: state.omitted.size } : {}),
    known: state.audited.size + state.processedOther.size + state.pending.size + state.checkedResources.size + state.omitted.size,
  };
  return {
    version: 1, sessionId: state.sessionId, batch: state.batch, startUrl: state.startUrl, origin: state.origin, basePath: state.basePath,
    counts, canContinue: Boolean(state.pending.size || state.pendingSitemaps.size),
    discoveryComplete: state.batch > 0 && !state.pending.size && !state.pendingSitemaps.size && !state.omitted.size && !state.linkOnlyChecked.size && !state.discoveryIssues.size && !state.crawlRecovery,
    unavailable: state.unavailable, nonHtml: state.nonHtml, pendingSitemapCount: state.pendingSitemaps.size, reviewedSitemapCount: state.reviewedSitemaps.size,
    pendingResourceCount: state.pendingResources.size, checkedResourceCount: state.checkedResources.size,
    discoveryIssues: [...state.discoveryIssues],
    ...(state.crawlRecovery ? { crawlRecovery: state.crawlRecovery } : {}),
    ...(state.inspectionPolicy ? { inspectionPolicy: state.inspectionPolicy, inspection: inspectionProgress(state) } : {}),
  };
}

/** Compact status; no completed-page or remaining-frontier arrays are copied. */
export function getCrawlSessionProgress(session) { return sessionProgress(sessionState(session)); }

function fullCheckpoint(state) {
  const { unavailable, nonHtml, pendingSitemapCount, reviewedSitemapCount, pendingResourceCount, checkedResourceCount, ...summary } = sessionProgress(state);
  return {
    ...summary, audited: [...state.audited], processedOther: [...state.processedOther.values()].map(item => ({ ...item })), pending: [...state.pending],
    pendingResources: [...state.pendingResources], checkedResources: [...state.checkedResources],
    ...(state.inspectionPolicy ? { inspectionPolicy: state.inspectionPolicy, inspectionGroups: [...state.inspectionGroups.values()], omitted: [...state.omitted], linkOnlyPending: [...state.linkOnlyPending], linkOnlyChecked: [...state.linkOnlyChecked] } : {}),
    pendingSitemaps: [...state.pendingSitemaps], reviewedSitemaps: [...state.reviewedSitemaps],
  };
}

/** Materialize a portable checkpoint only at an explicit export boundary. */
export function exportCrawlCheckpoint(session) {
  const state = sessionState(session);
  if (state.busy) throw new Error('Wait for the running batch before exporting its checkpoint.');
  if (!state.batch) throw new Error('Run the first batch before exporting its checkpoint.');
  return fullCheckpoint(state);
}

function checkpointDelta(state, baseBatch) {
  const processedOtherAdded = [], processedOtherRemoved = [];
  for (const [url, before] of state.processedOther.changed) {
    const after = state.processedOther.get(url);
    if (after) processedOtherAdded.push({ ...after });
    if (before) processedOtherRemoved.push(url);
  }
  return {
    kind: 'crawl-checkpoint-delta', version: 1, sessionId: state.sessionId, baseBatch, batch: state.batch,
    startUrl: state.startUrl, origin: state.origin, basePath: state.basePath,
    auditedAdded: [...state.audited.added], processedOtherAdded, processedOtherRemoved,
    pendingAdded: [...state.pending.added], pendingRemoved: [...state.pending.removed],
    pendingResourcesAdded: [...state.pendingResources.added], pendingResourcesRemoved: [...state.pendingResources.removed],
    checkedResourcesAdded: [...state.checkedResources.added], checkedResourcesRemoved: [...state.checkedResources.removed],
    ...(state.inspectionPolicy ? {
      omittedAdded: [...state.omitted.added], omittedRemoved: [...state.omitted.removed],
      linkOnlyPendingAdded: [...state.linkOnlyPending.added], linkOnlyPendingRemoved: [...state.linkOnlyPending.removed],
      linkOnlyCheckedAdded: [...state.linkOnlyChecked.added], linkOnlyCheckedRemoved: [...state.linkOnlyChecked.removed],
      inspectionGroupsAdded: [...state.inspectionGroups.changed.keys()].map(key => state.inspectionGroups.get(key)).filter(Boolean), inspectionGroupsRemoved: [],
    } : {}),
    pendingSitemapsAdded: [...state.pendingSitemaps.added], pendingSitemapsRemoved: [...state.pendingSitemaps.removed],
    reviewedSitemapsAdded: [...state.reviewedSitemaps.added], discoveryIssuesAdded: [...state.discoveryIssues.added],
    summary: sessionProgress(state),
  };
}

function validateChangedIdentities(state, delta) {
  // Imported identities were already validated. Keep the same URL, scope and
  // string-size safeguards for newly discovered identities without walking
  // every old URL again. A resource-role addition may refer to an existing
  // pending identity, so include that tiny subset in this validation view.
  validateContinuation({
    version: 1, sessionId: state.sessionId, batch: state.batch, startUrl: state.startUrl, origin: state.origin, basePath: state.basePath,
    audited: delta.auditedAdded, processedOther: delta.processedOtherAdded,
    pending: [...delta.pendingAdded, ...delta.pendingResourcesAdded], pendingResources: delta.pendingResourcesAdded, checkedResources: delta.checkedResourcesAdded,
    pendingSitemaps: delta.pendingSitemapsAdded, reviewedSitemaps: delta.reviewedSitemapsAdded,
    discoveryIssues: delta.discoveryIssuesAdded, discoveryComplete: false, canContinue: delta.summary.canContinue,
    ...(state.inspectionPolicy ? {
      inspectionPolicy: state.inspectionPolicy, omitted: delta.omittedAdded,
      // Validate the complete role membership of changed link-only entries.
      pending: [...new Set([...delta.pendingAdded, ...delta.pendingResourcesAdded, ...delta.linkOnlyPendingAdded])],
      pendingResources: [...new Set([...delta.pendingResourcesAdded, ...delta.linkOnlyPendingAdded])],
      checkedResources: [...new Set([...delta.checkedResourcesAdded, ...delta.linkOnlyCheckedAdded])],
      linkOnlyPending: delta.linkOnlyPendingAdded, linkOnlyChecked: delta.linkOnlyCheckedAdded,
      inspectionGroups: delta.inspectionGroupsAdded,
    } : {}),
  });
}

function skippedCheck(url, reason, outcome = 'skipped') {
  return { check: { requestedUrl: url, finalUrl: null, status: null, contentType: null, outcome, reason, redirectChain: [], readMode: 'html', requestCount: 0, cacheHits: 0, robots: [], robotsOmitted: 0 }, body: '', truncated: false };
}

// Stop measuring as soon as a page cannot fit. Do not stringify one enormous
// metadata array merely to decide whether the batch can retain it.
function evidenceSize(value, budget) {
  const pending = [value];
  let bytes = 0;
  while (pending.length && bytes <= budget) {
    const item = pending.pop();
    if (Array.isArray(item)) {
      bytes += (2 + Math.max(0, item.length - 1)) * 2;
      for (const child of item) pending.push(child);
    } else if (item && typeof item === 'object') {
      const entries = Object.entries(item).filter(([, child]) => child !== undefined);
      bytes += (2 + Math.max(0, entries.length - 1)) * 2;
      for (const [key, child] of entries) { bytes += (JSON.stringify(key).length + 1) * 2; pending.push(child); }
    } else bytes += (JSON.stringify(item) ?? 'null').length * 2;
  }
  return bytes;
}

/** A bounded, HTTP-only crawl. No browser, user cookies, or remote analysis APIs. */
export async function scanSite(input, { signal, onProgress, continuation = null, session = null, checkpointMode = 'full' } = {}) {
  if (!['full', 'delta'].includes(checkpointMode)) throw new TypeError('checkpointMode must be full or delta.');
  if (session && continuation) throw new TypeError('Use a live session or an imported continuation, not both.');
  session ??= createCrawlSession(input, continuation);
  const state = sessionState(session);
  if (state.busy) throw new Error('This crawl session already has a running batch.');
  if (input?.basePath === undefined && state.batch) input = { ...input, basePath: state.basePath };
  if (input?.inspectionMode === undefined && state.inspectionPolicy) input = { ...input, inspectionMode: 'diagnostic' };
  const config = normalizeConfig(input);
  if (config.startUrl !== state.startUrl || config.basePath !== state.basePath) throw new Error('Continue with the same starting URL and crawl path, or start a new scan.');
  if ((config.inspectionMode === 'diagnostic') !== Boolean(state.inspectionPolicy)) throw new Error('Change the inspection method by resuming from the saved checkpoint.');
  const deferredPolicy = JSON.stringify([config.allowPrivate, config.respectRobots, config.checkExternal, config.maxHtmlBytes, config.maxRedirects]);
  if (state.deferredResponsesPolicy !== deferredPolicy || signal?.aborted) clearDeferredResponses(state);
  state.deferredResponsesPolicy = deferredPolicy;
  while (state.deferredResponses.size > config.concurrency) removeDeferredResponse(state, state.deferredResponses.keys().next().value);
  const before = { batch: state.batch, origin: state.origin, basePath: state.basePath, inspectionTransition: state.inspectionTransition, inspectionPolicy: state.inspectionPolicy };
  state.busy = true;
  for (const collection of state.collections) collection.reset();
  try {
    return await scanBatch(input, config, state, { signal, onProgress, checkpointMode });
  } catch (error) {
    // A failed batch is not a committed journal entry. Preserve every identity
    // so an explicit retry starts from the last completed checkpoint.
    for (const collection of state.collections) collection.rollback();
    state.openInspectionGroups = new Set([...state.inspectionGroups.values()].filter(group => !group.closed).map(group => group.key));
    clearDeferredResponses(state);
    Object.assign(state, before);
    throw error;
  } finally {
    if (signal?.aborted || !state.pending.size) clearDeferredResponses(state);
    state.busy = false;
  }
}

async function scanBatch(input, config, state, { signal, onProgress, checkpointMode }) {
  const previous = sessionProgress(state);
  const startedAt = new Date().toISOString();
  let effectiveOrigin = state.origin;
  const initialScope = { origin: effectiveOrigin, basePath: config.basePath };
  const checks = new Map();
  const pages = new Map();
  const references = new Map();
  const requests = new Map();
  const responseCache = createResponseCache(RESPONSE_CACHE_LIMITS);
  const releasedBodies = new WeakSet();
  const robotsCache = new Map();
  const crawlTrace = {
    version: 1, product: 'PageGate', userAgent: 'PageGate/0.6.13', robots: [], robotsOmitted: 0, decisionsOmitted: 0,
    limits: { ...ROBOTS_TRACE_LIMITS },
    crawlLimits: {
      references: SCAN_LIMITS.references, evidenceBytes: BATCH_LIMITS.evidenceBytes,
      sitemapDocuments: SITEMAP_LIMITS.documents, sitemapLocations: SITEMAP_LIMITS.locations, sitemapBytes: SITEMAP_LIMITS.bytes,
    },
  };
  let traceBytes = 0;
  const tasks = new Map();
  const auditedUrls = state.audited, processedOther = state.processedOther, pendingPageUrls = state.pending;
  const pendingResources = state.pendingResources, checkedResources = state.checkedResources;
  const omitted = state.omitted, linkOnlyPending = state.linkOnlyPending, linkOnlyChecked = state.linkOnlyChecked;
  const pendingSitemaps = state.pendingSitemaps, reviewedSitemaps = state.reviewedSitemaps, discoveryIssues = state.discoveryIssues;
  // Set iterators are lazy. A batch with a 300,000-URL saved queue creates
  // tasks only for URLs it attempts, not 300,000 temporary task objects.
  const previousFrontier = pendingPageUrls.values();
  let frontierDone = !pendingPageUrls.size;
  const queues = [[], [], []];
  const queueHeads = [0, 0, 0];
  let queuedTasks = 0;
  const candidates = new Map();
  const discovery = { version: 1, inventoryScope: 'batch', method: config.discoverSitemaps ? 'links+sitemaps' : 'links', status: 'complete', pages: [], resources: [], sitemaps: [], excluded: [], counts: {}, notes: [] };
  let discoveryLimited = false;
  const discoveryNote = (message) => { if (!discovery.notes.includes(message)) discovery.notes.push(message); };
  const discoveryIssue = message => {
    discoveryLimited = true;
    if (discoveryIssues.size >= 1000 && !discoveryIssues.has(message)) message = 'Additional discovery limitations were omitted from the bounded list of examples.';
    discoveryIssues.add(message); discoveryNote(message);
  };
  const exclude = item => {
    discovery.excludedCount = (discovery.excludedCount ?? 0) + 1;
    if (discovery.excluded.length < 1000) discovery.excluded.push(item);
    else discovery.exclusionsTruncated = true;
  };
  let stopReason = null, evidenceBytes = 0;
  let checksPerformed = 0;
  let auditedPages = 0, sitemapsRead = 0;
  const coverage = {
    complete: true, cancelled: false, pageLimitReached: false,
    checkLimitReached: false, pagesFetched: 0, checksPerformed: 0,
    skipped: 0, unverified: 0, notes: [],
  };
  const note = (value) => { if (!coverage.notes.includes(value)) coverage.notes.push(value); };
  const emit = (phase, extra = {}) => {
    if (typeof onProgress !== 'function') return;
    // Observer errors must not corrupt a scan or leave its requests running.
    try { onProgress({ phase, pages: pages.size, checks: checks.size, checksPerformed,
      auditedPages, discoveredPages: candidates.size, sitemapsRead,
      cumulativeAuditedPages: auditedUrls.size, cumulativeDiscoveredPages: auditedUrls.size + processedOther.size + pendingPageUrls.size + checkedResources.size + omitted.size, pendingPages: pendingPageUrls.size,
      ...(state.inspectionPolicy ? { inspection: inspectionProgress(state) } : {}),
      ...extra }); } catch { /* observational callback */ }
  };
  const withinScope = (value) => {
    const url = new URL(value);
    return url.origin === effectiveOrigin && (url.pathname.startsWith(config.basePath) || url.pathname === config.basePath.slice(0, -1));
  };

  function retainPolicy(record) {
    const bytes = JSON.stringify(record).length * 2;
    if (crawlTrace.robots.length < ROBOTS_TRACE_LIMITS.policies && traceBytes + bytes <= ROBOTS_TRACE_LIMITS.bytes) {
      crawlTrace.robots.push(record); traceBytes += bytes;
    } else crawlTrace.robotsOmitted++;
  }

  function withRobotsEvidence(policy, evidence) {
    const bytes = JSON.stringify(evidence).length * 2;
    if (traceBytes + bytes <= ROBOTS_TRACE_LIMITS.bytes) {
      traceBytes += bytes;
      return { ...policy, robots: evidence };
    }
    crawlTrace.decisionsOmitted++;
    return { ...policy, robotsEvidenceOmitted: true };
  }

  async function robotsData(origin) {
    if (!robotsCache.has(origin)) {
      robotsCache.set(origin, (async () => {
        const result = await fetchUrl(`${origin}/robots.txt`, {
          allowPrivate: config.allowPrivate, timeoutMs: config.timeoutMs,
          maxBytes: 512000, maxRedirects: 5, signal, readMode: 'text', responseCache,
        });
        const status = result.check.status;
        const common = {
          origin, url: `${origin}/robots.txt`, finalUrl: result.check.finalUrl,
          status, contentType: result.check.contentType, outcome: result.check.outcome, reason: result.check.reason,
          fetchedAt: new Date().toISOString(), product: 'PageGate',
          redirectChain: result.check.redirectChain,
          readMode: result.check.readMode, requestCount: result.check.requestCount, cacheHits: result.check.cacheHits,
          rawText: result.body.slice(0, ROBOTS_TRACE_LIMITS.rawTextCharacters),
          rawTextTruncated: result.body.length > ROBOTS_TRACE_LIMITS.rawTextCharacters || result.truncated,
          textCharacters: result.body.length, bodyTruncated: result.truncated,
          crawlDelaySupported: false,
        };
        if (status >= 400 && status < 500) {
          retainPolicy({ ...common, mode: 'http-4xx-allow', googlebot: null });
          return { test: () => true, sitemaps: [], mode: 'http-4xx-allow', policyUrl: common.url, googlebot: null };
        }
        if (result.check.outcome === 'ok') {
          const test = parseRobots(result.body), googlebot = parseRobots(result.body, 'Googlebot');
          retainPolicy({ ...common, ...test.describe(), mode: 'parsed', googlebot: googlebot.describe() });
          return { test, googlebot, sitemaps: robotsSitemaps(result.body), mode: 'parsed', policyUrl: common.url };
        }
        const reason = signal?.aborted ? 'cancelled' : `robots-unavailable:${result.check.reason ?? 'no-response'}`;
        retainPolicy({ ...common, mode: 'unavailable', googlebot: null });
        return { reason, mode: 'unavailable', policyUrl: common.url, googlebot: null };
      })());
    }
    return robotsCache.get(origin);
  }

  async function robotsPolicy(urlString) {
    if (!config.respectRobots) return withRobotsEvidence({ allowed: true }, { url: urlString, policyUrl: null, product: 'PageGate', allowed: true, reason: null, mode: 'disabled', googlebot: null });
    const policy = await robotsData(new URL(urlString).origin);
    if (policy.reason) return withRobotsEvidence({ allowed: false, reason: policy.reason }, { url: urlString, policyUrl: policy.policyUrl, product: 'PageGate', allowed: false, reason: policy.reason, mode: policy.mode, googlebot: null });
    const decision = policy.test.explain?.(urlString) ?? { product: 'PageGate', allowed: policy.test(urlString), matchedRule: null };
    const reason = decision.allowed ? null : 'robots-disallowed';
    return withRobotsEvidence({ allowed: decision.allowed, ...(reason ? { reason } : {}) }, { url: urlString, policyUrl: policy.policyUrl, ...decision, reason, mode: policy.mode, googlebot: policy.googlebot?.explain(urlString) ?? null });
  }

  function storeResult(url, result) {
    checks.set(url, result.check);
    emit('checking', { url });
    return result;
  }

  function releaseBody(result) {
    if (result.check.outcome === 'ok' && HTML_TYPES.has(result.check.contentType)) releasedBodies.add(result);
    result.body = '';
  }

  function deferResponse(url, result) {
    const check = result.check;
    // A concrete HTTP response can be reused as an observation. Cancellation,
    // check limits, denied requests and transport failures have no such status.
    if (signal?.aborted || !Number.isInteger(check.status) || check.status < 200 || check.status > 599 || !['ok', 'broken', 'unverified'].includes(check.outcome)) return;
    const needsBody = check.outcome === 'ok' && HTML_TYPES.has(check.contentType) && !result.truncated;
    if (needsBody && typeof result.body !== 'string') return;
    const body = needsBody ? result.body : '', bytes = body.length * 2;
    if (bytes > RESPONSE_CACHE_LIMITS.maxBytes) return;
    removeDeferredResponse(state, url);
    while (state.deferredResponses.size && (state.deferredResponses.size >= config.concurrency || state.deferredResponsesBytes + bytes > RESPONSE_CACHE_LIMITS.maxBytes)) removeDeferredResponse(state, state.deferredResponses.keys().next().value);
    state.deferredResponses.set(url, { bytes, batch: previous.batch + 1, check: { ...check }, body, truncated: !!result.truncated });
    state.deferredResponsesBytes += bytes;
  }

  function getCheck(url, { requireBody = false } = {}) {
    const existing = requests.get(url);
    if (existing) return existing.then((result) => {
      if (requireBody && (releasedBodies.has(result) || result.check.readMode === 'headers') && !pages.has(url)) {
        // A former asset can become a page candidate after another page links
        // to it. Fetch its HTML again under the normal budget and protections.
        if (requests.get(url) === existing) requests.delete(url);
        return getCheck(url, { requireBody });
      }
      return result;
    });
    let promise;
    if (signal?.aborted) promise = Promise.resolve(skippedCheck(url, 'cancelled', 'unverified'));
    else if (checksPerformed >= config.maxChecks) {
      coverage.checkLimitReached = true;
      promise = Promise.resolve(skippedCheck(url, 'check-limit'));
    } else {
      checksPerformed += 1;
      const deferred = requireBody ? removeDeferredResponse(state, url) : null;
      promise = deferred ? Promise.resolve({
        check: { ...deferred.check, requestCount: 0, cacheHits: 1, reusedFromBatch: deferred.check.reusedFromBatch ?? deferred.batch },
        body: deferred.body, truncated: deferred.truncated,
      }) : fetchUrl(url, {
        allowPrivate: config.allowPrivate, timeoutMs: config.timeoutMs,
        maxBytes: config.maxHtmlBytes, maxRedirects: config.maxRedirects,
        signal, readMode: requireBody ? 'html' : 'headers', responseCache, beforeRequest: robotsPolicy,
      });
    }
    promise = promise.then((result) => storeResult(url, result));
    requests.set(url, promise);
    return promise;
  }

  function recordExternal(url) {
    if (!requests.has(url)) {
      const result = skippedCheck(url, 'external-not-checked');
      requests.set(url, Promise.resolve(result));
      checks.set(url, result.check);
    }
  }

  function candidate(url, source) {
    if (!candidates.has(url)) candidates.set(url, new Set());
    candidates.get(url).add(source);
  }

  const wasProcessed = (url, asPage = true) => auditedUrls.has(url) || processedOther.has(url) || (!asPage && checkedResources.has(url));
  function removePending(url) { pendingPageUrls.delete(url); pendingResources.delete(url); linkOnlyPending.delete(url); removeDeferredResponse(state, url); }
  function finishOther(url, state, reason) {
    removePending(url); checkedResources.delete(url); linkOnlyChecked.delete(url); omitted.delete(url);
    if (!auditedUrls.has(url)) processedOther.set(url, { url, state, reason });
  }
  function finishResource(url) {
    const linkOnly = linkOnlyPending.has(url);
    removePending(url);
    if (!auditedUrls.has(url) && !processedOther.has(url)) { checkedResources.add(url); if (linkOnly) linkOnlyChecked.add(url); }
  }

  function enqueue(value, asPage = false, source = 'link', { forceHtml = false } = {}) {
    let url;
    try { url = normalizeHttpUrl(value); } catch { return; }
    const scoped = withinScope(url);
    // Producers already bound this batch's seeds, links and sitemap entries.
    // Completed history must not prevent any of those new identities from
    // reaching the saved frontier, including redirect destinations.
    if (new URL(url).origin !== effectiveOrigin && !config.checkExternal) { recordExternal(url); return; }
    asPage = scoped && (asPage || (pendingPageUrls.has(url) && !pendingResources.has(url)));
    if (wasProcessed(url, asPage)) return;
    if (state.inspectionPolicy && scoped && asPage) {
      const known = auditedUrls.has(url) || processedOther.has(url) || pendingPageUrls.has(url) || checkedResources.has(url) || omitted.has(url);
      const decision = known ? classifyInspectionUrl(url, state.inspectionPolicy) : registerInspectionUrl(state, url);
      const required = forceHtml || ['entry', 'baseline', 'contract', 'representative'].includes(source);
      if (!required && decision.kind === 'resource') asPage = false;
      else if (!required && decision.kind === 'pattern') {
        const group = state.inspectionGroups.get(decision.groupKey);
        if (!group?.selected.includes(url)) {
          if (linkOnlyChecked.has(url)) return;
          if (source === 'sitemap' || source === 'continuation') {
            // A sitemap cannot cancel a link or asset check already required
            // by actual HTML. Preserve that earlier, stronger request intent.
            if (pendingResources.has(url) || linkOnlyPending.has(url)) return;
            removePending(url); checkedResources.delete(url);
            omitted.add(url); candidate(url, source);
            return;
          }
          // Readers can follow this real link. Sitemap membership is not proof
          // of a successful response, even if the URL was previously omitted.
          // Check its response without expanding another catalog.
          asPage = false; linkOnlyPending.add(url);
        }
      }
    }
    if (asPage) {
      omitted.delete(url); checkedResources.delete(url); linkOnlyChecked.delete(url); pendingResources.delete(url); linkOnlyPending.delete(url); pendingPageUrls.add(url);
      if (source !== 'continuation') candidate(url, source);
    } else if (scoped && !pendingPageUrls.has(url)) {
      omitted.delete(url);
      pendingPageUrls.add(url); pendingResources.add(url);
    }
    if (pages.has(url) || (tasks.has(url) && (!asPage || tasks.get(url).page))) return;
    const existing = tasks.get(url);
    const priority = asPage ? ['baseline', 'contract', 'continuation'].includes(source) ? 0 : 1 : 2;
    if (existing && !existing.done) {
      existing.page ||= asPage;
      if (priority < existing.priority) {
        existing.priority = priority;
        if (!existing.started) queues[priority].push(existing);
      }
      return;
    }
    const task = { url, page: asPage, source, priority, done: false, started: false };
    tasks.set(url, task);
    queues[priority].push(task); queuedTasks++;
  }

  function takeTask() {
    for (let priority = 0; priority < queues.length; priority++) {
      const queue = queues[priority];
      while (queueHeads[priority] < queue.length) {
        const task = queue[queueHeads[priority]++];
        // Promotion leaves one stale entry in the old, lower-priority queue.
        if (task.started || task.done || task.priority !== priority) continue;
        if (omitted.has(task.url) && !pendingPageUrls.has(task.url)) { task.done = true; queuedTasks--; continue; }
        if (wasProcessed(task.url, task.page)) { task.done = true; queuedTasks--; if (!pages.has(task.url)) candidates.delete(task.url); continue; }
        task.started = true; queuedTasks--;
        if (queueHeads[priority] > 1024 && queueHeads[priority] * 2 > queue.length) {
          queue.splice(0, queueHeads[priority]); queueHeads[priority] = 0;
        }
        return task;
      }
      queues[priority] = []; queueHeads[priority] = 0;
      if (priority === 0 && !frontierDone) {
        for (;;) {
          const next = previousFrontier.next();
          if (next.done) { frontierDone = true; break; }
          const url = next.value;
          // New discoveries already have batch-local tasks. Existing seeds
          // can also have been queued or completed before this iterator gets
          // to them. Neither needs another task.
          if (pendingPageUrls.added.has(url) || tasks.has(url) || !pendingPageUrls.has(url)) continue;
          const page = !pendingResources.has(url);
          if (wasProcessed(url, page)) continue;
          const task = { url, page, source: 'continuation', priority: 0, started: true, done: false };
          tasks.set(url, task);
          return task;
        }
      }
    }
    return null;
  }

  async function processPage(url, result) {
    if (pages.has(url)) return;
    const check = result.check;
    const successful = check.status >= 200 && check.status < 300;
    const html = HTML_TYPES.has(check.contentType);
    // Following an internal redirect checks its destination, but another site
    // or an excluded directory must not become a new crawl frontier.
    if (successful && check.finalUrl && !withinScope(check.finalUrl)) {
      finishOther(url, 'unavailable', 'redirect-outside-scope'); return;
    }
    // An <a> can point to a video, image, PDF, or download. Charge the page
    // budget only after the response is known, rather than guessing by its URL.
    if (url !== config.startUrl && successful && !html) { finishOther(url, 'not-html', 'non-html'); return; }
    // An unrequested URL is retained in checks; it must not take a page slot
    // from an HTML response that is still arriving in another worker.
    if (['check-limit', 'cancelled'].includes(check.reason)) return;
    const finalUrl = check.finalUrl ?? url;
    if (successful && html && auditedUrls.has(finalUrl)) {
      removePending(url); candidates.delete(url);
      if (url !== finalUrl) finishOther(url, 'redirect-alias', `Audited as ${finalUrl}`);
      return;
    }
    // No await separates this guard from pages.set, so concurrent responses
    // cannot reserve more HTML/unavailable pages than the configured maximum.
    if (['reference-limit', 'report-size-limit'].includes(stopReason)) { deferResponse(url, result); return; }
    if (pages.size >= config.maxPages) { coverage.pageLimitReached = true; stopReason ||= 'page-limit'; deferResponse(url, result); return; }
    let parseState = successful && html ? (result.truncated ? 'truncated' : check.outcome === 'ok' ? 'complete' : 'unavailable') : successful ? 'not-html' : 'unavailable';
    let extracted = { title: '', ids: [], references: [] };
    if (parseState === 'complete') {
      try { extracted = extractPage(result.body, { url: check.finalUrl ?? url }); }
      catch { parseState = 'unavailable'; note(`HTML could not be parsed: ${url}`); }
    }
    const retainedReferences = extracted.references;
    const newReferences = retainedReferences.filter(reference => !references.has(reference.id));
    const page = {
      url, finalUrl, status: check.status,
      title: extracted.title, parseState, ids: extracted.ids,
      ...(extracted.seo ? { seo: withResponseSeo(extracted.seo, check) } : {}),
      referenceIds: retainedReferences.map((reference) => reference.id),
    };
    const classification = state.inspectionPolicy ? classifyInspectionUrl(url, state.inspectionPolicy) : null;
    const explicitPage = url === config.startUrl || config.seedUrls.includes(url) || config.criticalLinks.some(contract => new URL(contract.sourcePath.replace(/^\/+/, ''), `${effectiveOrigin}${config.basePath}`).href === url);
    const fragmentTarget = classification && !explicitPage && (classification.kind === 'resource' || classification.kind === 'pattern' && !state.inspectionGroups.get(classification.groupKey)?.selected.includes(url));
    if (fragmentTarget) page.inspectionRole = 'fragment-target';
    let addedBytes = 0;
    let overBudget = references.size + newReferences.length > SCAN_LIMITS.references ? 'reference-limit' : null;
    if (!overBudget) {
      addedBytes = evidenceSize(page, BATCH_LIMITS.evidenceBytes - evidenceBytes);
      for (const reference of newReferences) {
        if (evidenceBytes + addedBytes > BATCH_LIMITS.evidenceBytes) break;
        addedBytes += evidenceSize(reference, BATCH_LIMITS.evidenceBytes - evidenceBytes - addedBytes);
        if (evidenceBytes + addedBytes > BATCH_LIMITS.evidenceBytes) break;
      }
      if (evidenceBytes + addedBytes > BATCH_LIMITS.evidenceBytes) overBudget = 'report-size-limit';
    }
    if (overBudget) {
      coverage.referenceLimitReached ||= overBudget === 'reference-limit';
      coverage.reportSizeLimitReached ||= overBudget === 'report-size-limit';
      if (pages.size) { stopReason = overBudget; deferResponse(url, result); return; }
      // One oversized page cannot be retried forever without making progress.
      check.outcome = 'unverified'; check.reason = overBudget;
      pages.set(url, { url, finalUrl, status: check.status, title: '', parseState: 'unavailable', ids: [], referenceIds: [], evidenceTruncated: true, reason: overBudget });
      finishOther(url, 'unavailable', overBudget);
      discoveryIssue(`A page exceeded the per-batch evidence limit and could not be audited: ${url}`);
      emit('crawling', { url }); return;
    }
    evidenceBytes += addedBytes;
    pages.set(url, page);
    for (const reference of retainedReferences) references.set(reference.id, reference);
    removePending(url);
    if (parseState === 'complete' && extracted.seo?.version === 1) {
      auditedPages++; auditedUrls.add(finalUrl); removePending(finalUrl); checkedResources.delete(finalUrl); processedOther.delete(finalUrl);
      omitted.delete(finalUrl); linkOnlyChecked.delete(finalUrl);
      if (url !== finalUrl) finishOther(url, 'redirect-alias', `Audited as ${finalUrl}`);
    } else finishOther(url, parseState === 'not-html' ? 'not-html' : 'unavailable', check.reason ?? (parseState === 'not-html' ? 'non-html' : parseState === 'truncated' ? 'body-limit' : 'html-unavailable'));
    for (const reference of retainedReferences) enqueue(reference.targetUrl, reference.kind === 'link', 'link', {
      // A fragment cannot be checked using headers alone. Inspect the linked
      // document under the same origin/path and robots rules.
      forceHtml: !fragmentTarget && reference.kind === 'link' && Boolean(new URL(reference.targetUrl).hash),
    });
    emit('crawling', { url });
  }

  async function discoverSitemaps() {
    if (!config.discoverSitemaps || signal?.aborted) return;
    const pending = [], known = new Set(), mapRecords = new Map(), selectedMaps = new WeakSet();
    const priorMaps = pendingSitemaps.values();
    let priorMapsDone = !pendingSitemaps.size;
    const mapKnown = url => known.has(url) || reviewedSitemaps.has(url);
    let documents = 0, locations = 0, readDocuments = reviewedSitemaps.size;
    const mapStopReason = () => signal?.aborted ? 'cancelled' : documents >= SITEMAP_LIMITS.documents ? 'sitemap-document-limit' : locations >= SITEMAP_LIMITS.locations ? 'sitemap-url-limit' : checksPerformed >= config.maxChecks ? 'check-limit' : null;
    const add = (value, source, parentUrl = null) => {
      let url;
      try { url = normalizeHttpUrl(value); } catch {
        exclude({ url: String(value), kind: 'sitemap', sourceUrl: parentUrl, reason: 'invalid-url' });
        const parent = discovery.sitemaps.find((record) => record.url === parentUrl);
        if (parent) { parent.invalidEntries = (parent.invalidEntries ?? 0) + 1; parent.reason = 'invalid-sitemap-entries'; }
        discoveryIssue(`A Sitemap directive contains an invalid absolute HTTP(S) URL: ${String(value).slice(0, 300)}.`);
        return;
      }
      if (mapKnown(url)) return;
      known.add(url);
      const record = { url, source, ...(parentUrl ? { parentUrl } : {}), state: 'skipped', status: null, urlsFound: 0, reason: null };
      mapRecords.set(url, record);
      discovery.sitemaps.push(record);
      if (new URL(url).origin !== effectiveOrigin) {
        record.reason = 'outside-origin'; discoveryIssue(`A declared sitemap is outside the crawl origin: ${url}`);
        exclude({ url, kind: 'sitemap', sourceUrl: parentUrl, reason: 'outside-origin' });
      } else { pending.push(record); pendingSitemaps.add(url); }
    };
    const nextMap = () => {
      if (!priorMapsDone && mapStopReason()) {
        discoveryLimited ||= pendingSitemaps.size > 0;
        if (mapStopReason() === 'check-limit' && pendingSitemaps.size) coverage.checkLimitReached = true;
        priorMapsDone = true;
      }
      while (!priorMapsDone) {
        const next = priorMaps.next();
        if (next.done) { priorMapsDone = true; break; }
        if (pendingSitemaps.added.has(next.value) || reviewedSitemaps.has(next.value) || !pendingSitemaps.has(next.value)) continue;
        if (!mapRecords.has(next.value)) add(next.value, 'continuation');
        const record = mapRecords.get(next.value);
        if (record && !selectedMaps.has(record)) { selectedMaps.add(record); return record; }
      }
      while (pending.length) {
        const record = pending.shift();
        if (!selectedMaps.has(record)) { selectedMaps.add(record); return record; }
      }
      return null;
    };
    const policy = await robotsData(effectiveOrigin);
    for (const value of (policy.sitemaps ?? []).slice(0, SITEMAP_LIMITS.locations)) add(value, 'robots');
    if ((policy.sitemaps?.length ?? 0) > SITEMAP_LIMITS.locations) discoveryIssue('The sitemap URL discovery limit was reached while reading robots.txt.');
    if (!pending.length && !pendingSitemaps.size) add(`${effectiveOrigin}/sitemap.xml`, 'default');
    let record;
    while ((record = nextMap())) {
      if (mapStopReason()) {
        record.reason = mapStopReason();
        if (record.reason === 'check-limit') coverage.checkLimitReached = true;
        discoveryLimited = true; continue;
      }
      documents++; checksPerformed++;
      emit('discovering', { url: record.url, message: 'Reading sitemap URLs.' });
      const result = await fetchUrl(record.url, {
        allowPrivate: config.allowPrivate, timeoutMs: config.timeoutMs, maxBytes: SITEMAP_LIMITS.bytes,
        maxRedirects: config.maxRedirects, signal, readMode: 'sitemap', responseCache,
        beforeRequest: (url) => new URL(url).origin === effectiveOrigin ? robotsPolicy(url) : { allowed: false, reason: 'sitemap-redirect-outside-origin' },
      });
      record.status = result.check.status;
      record.finalUrl = result.check.finalUrl;
      record.robots = result.check.robots;
      record.robotsOmitted = result.check.robotsOmitted;
      record.readMode = result.check.readMode;
      record.requestCount = result.check.requestCount;
      record.cacheHits = result.check.cacheHits;
      if (record.source === 'default' && [404, 410].includes(result.check.status)) {
        record.state = 'missing'; record.reason = `http-${result.check.status}`;
        pendingSitemaps.delete(record.url); reviewedSitemaps.add(record.url);
      } else if (result.check.outcome !== 'ok') {
        record.state = result.check.reason === 'robots-disallowed' ? 'blocked' : 'unverified';
        record.reason = result.check.reason ?? 'no-response'; discoveryLimited = true;
        if (record.reason !== 'cancelled') {
          pendingSitemaps.delete(record.url);
          // Reviewed means this crawl has finished the attempt, not that the
          // sitemap was successfully read. Preserve the failure below while
          // preventing robots.txt from resurrecting it on every batch.
          reviewedSitemaps.add(record.url);
          discoveryIssue(`Sitemap discovery was limited at ${record.url}: ${record.reason}.`);
        }
      } else {
        try {
          let invalidUrls = 0;
          const parsed = parseSitemap(result.body, {
            maxLocations: SITEMAP_LIMITS.locations - locations,
            includeLocation(value, kind) {
              let url; try { url = normalizeHttpUrl(value); } catch {
                invalidUrls++;
                exclude({ url: value, kind: kind === 'sitemapindex' ? 'sitemap' : 'page', sourceUrl: record.url, reason: 'invalid-url' });
                return false;
              }
              const outsideOrigin = new URL(url).origin !== effectiveOrigin;
              if (outsideOrigin || (kind !== 'sitemapindex' && !withinScope(url))) {
                exclude({ url, kind: kind === 'sitemapindex' ? 'sitemap' : 'page', sourceUrl: record.url, reason: outsideOrigin ? 'outside-origin' : 'outside-path' });
                if (kind === 'sitemapindex') discoveryIssue(`A declared sitemap outside the crawl origin was listed in ${record.url}.`);
                return false;
              }
              return kind === 'sitemapindex' ? !mapKnown(url) : !wasProcessed(url) && !omitted.has(url) && (!pendingPageUrls.has(url) || pendingResources.has(url));
            },
          });
          record.kind = parsed.kind; record.state = 'read'; record.urlsFound = parsed.locationsFound; record.invalidEntries = parsed.invalidEntries + invalidUrls;
          record.newUrlsFound = parsed.locations.length;
          readDocuments++; sitemapsRead++; locations += parsed.locations.length;
          if (parsed.limitReached || record.invalidEntries) {
            discoveryLimited = true;
            record.reason = parsed.limitReached ? 'sitemap-url-limit' : 'invalid-sitemap-entries';
          }
          for (const value of parsed.locations) {
            if (parsed.kind === 'sitemapindex') { add(value, 'index', record.url); continue; }
            let url;
            try { url = normalizeHttpUrl(value); } catch {
              exclude({ url: value, kind: 'page', sourceUrl: record.url, reason: 'invalid-url' });
              record.invalidEntries = (record.invalidEntries ?? 0) + 1; record.reason = 'invalid-sitemap-entries';
              discoveryIssue(`A sitemap contains an invalid page URL at ${record.url}.`); continue;
            }
            if (!withinScope(url)) {
              exclude({ url, kind: 'page', sourceUrl: record.url, reason: new URL(url).origin !== effectiveOrigin ? 'outside-origin' : 'outside-path' });
              continue;
            }
            enqueue(url, true, 'sitemap');
          }
          if (!parsed.limitReached) { pendingSitemaps.delete(record.url); reviewedSitemaps.add(record.url); }
          if (record.invalidEntries) discoveryIssue(`Sitemap discovery was limited at ${record.url}: invalid-sitemap-entries.`);
        } catch (error) {
          record.state = record.source === 'default' && error.reason === 'not-sitemap' ? 'missing' : 'invalid';
          record.reason = error.reason ?? 'invalid-sitemap-xml';
          pendingSitemaps.delete(record.url);
          reviewedSitemaps.add(record.url);
          if (record.state !== 'missing') discoveryIssue(`Sitemap discovery was limited at ${record.url}: ${record.reason}.`);
        }
      }
      emit('discovering', { url: record.url, message: 'Sitemap discovery updated.' });
      if (!pending.length && !pendingSitemaps.size && !readDocuments && !mapKnown(`${effectiveOrigin}/sitemap.xml`)) add(`${effectiveOrigin}/sitemap.xml`, 'default');
    }
    for (const record of discovery.sitemaps) {
      if (!['read', 'missing'].includes(record.state) || record.reason === 'sitemap-url-limit' || record.reason === 'invalid-sitemap-entries') discoveryNote(`Sitemap discovery was limited at ${record.url}: ${record.reason ?? record.state}.`);
    }
  }

  emit('starting', { url: config.startUrl });
  let entry = null;
  const needsEntry = !state.batch || (!auditedUrls.size && !processedOther.size && !checkedResources.size && pendingPageUrls.size === 1 && pendingPageUrls.has(config.startUrl) && !pendingResources.has(config.startUrl) && !pendingSitemaps.size && !reviewedSitemaps.size);
  if (needsEntry) {
    pendingPageUrls.add(config.startUrl);
    entry = await getCheck(config.startUrl, { requireBody: true });
    if (entry.check.finalUrl && entry.check.status !== null && !['cancelled', 'check-limit'].includes(entry.check.reason)) {
      effectiveOrigin = new URL(entry.check.finalUrl).origin;
      if (input.basePath == null && initialScope.basePath !== '/') config.basePath = directory(new URL(entry.check.finalUrl).pathname);
      if (state.inspectionPolicy && withinScope(entry.check.finalUrl)) state.inspectionPolicy = createInspectionPolicy(entry.check.finalUrl, config.basePath);
    }
  }
  config.seedUrls = [...new Set(config.seedUrls.map((seed) => remapSeed(seed, initialScope, { origin: effectiveOrigin, basePath: config.basePath })))];
  config.criticalLinks = config.criticalLinks.map((contract) => /^https?:\/\//i.test(contract.destination)
    ? { ...contract, destination: remapSeed(contract.destination, initialScope, { origin: effectiveOrigin, basePath: config.basePath }) }
    : contract);
  // Prior routes and important source pages get a place in the queue before
  // newly discovered navigation. Removing a menu link cannot hide a lost route.
  for (const seed of config.seedUrls) {
    if (withinScope(seed)) enqueue(seed, true, 'baseline');
    else note(`A seed URL outside the crawl scope was not crawled: ${seed}`);
  }
  for (const contract of config.criticalLinks) {
    const source = new URL(contract.sourcePath.replace(/^\/+/, ''), `${effectiveOrigin}${config.basePath}`).href;
    if (withinScope(source)) enqueue(source, true, 'contract');
  }
  if (entry) {
    candidate(config.startUrl, 'entry');
    await processPage(config.startUrl, entry);
    releaseBody(entry);
  }
  await discoverSitemaps();

  function scheduleRepresentatives() {
    if (!state.inspectionPolicy || config.discoverSitemaps && pendingSitemaps.size) return;
    for (const key of state.openInspectionGroups) {
      const group = state.inspectionGroups.get(key);
      state.openInspectionGroups.delete(key);
      if (group.closed) continue;
      const selected = selectInspectionGroup(group);
      state.inspectionGroups.set(key, selected);
      for (const url of selected.selected) enqueue(url, true, 'representative');
    }
  }
  scheduleRepresentatives();

  await new Promise((resolve) => {
    let active = 0;
    const stopped = () => {
      if (signal?.aborted) { stopReason = 'cancelled'; return true; }
      if (stopReason) return true;
      if (pages.size >= config.maxPages && pendingPageUrls.size > pendingResources.size) { coverage.pageLimitReached = true; stopReason = 'page-limit'; return true; }
      if (checksPerformed >= config.maxChecks && (queuedTasks || !frontierDone)) { coverage.checkLimitReached = true; stopReason = 'check-limit'; return true; }
      return false;
    };
    const pump = () => {
      // Groups first encountered in HTML after sitemap discovery get a finite
      // representative selection too; later 'next' links never extend it.
      scheduleRepresentatives();
      if (!pendingPageUrls.size) frontierDone = true;
      while (active < config.concurrency && (queuedTasks || !frontierDone) && !stopped()) {
        const task = takeTask();
        if (!task) break;
        if (task.page) candidate(task.url, task.source);
        active += 1;
        (async () => {
          let result = await getCheck(task.url, { requireBody: task.page });
          try {
            // Another page can promote a running response-only request (for
            // example an anchor target). Never parse an unread body as HTML.
            if (task.page && result.check.readMode === 'headers') result = await getCheck(task.url, { requireBody: true });
            if (task.page) await processPage(task.url, result);
            else if (withinScope(task.url) && !['cancelled', 'check-limit'].includes(result.check.reason)) {
              if (result.check.outcome === 'ok') finishResource(task.url);
              else finishOther(task.url, 'unavailable', result.check.reason || result.check.outcome);
            }
          }
          finally { releaseBody(result); }
        })().catch(() => {
          storeResult(task.url, skippedCheck(task.url, 'internal-error', 'unverified'));
          if (withinScope(task.url)) finishOther(task.url, 'unavailable', 'internal-error');
          note(`A URL could not be processed: ${task.url}`);
        }).finally(() => { task.done = true; active -= 1; pump(); });
      }
      if (!active && ((!queuedTasks && frontierDone) || stopped())) resolve();
    };
    pump();
  });

  // Queue intent survives a pause. Receiving HTML for an image/script request
  // must not turn that resource into a source of navigation in the next batch.
  for (const task of tasks.values()) {
    const check = checks.get(task.url);
    if (task.done && !['cancelled', 'check-limit'].includes(check?.reason)) continue;
    if (omitted.has(task.url) && !pendingPageUrls.has(task.url)) continue;
    if (wasProcessed(task.url, task.page)) continue;
    if (withinScope(task.url)) {
      if (!pendingPageUrls.has(task.url)) {
        pendingPageUrls.add(task.url);
        if (!task.page) pendingResources.add(task.url);
      }
      if (task.page && task.source !== 'continuation') candidate(task.url, task.source);
    } else if (config.checkExternal) discoveryIssue('Some out-of-scope linked destinations were not checked before this batch stopped.');
  }

  // Save resource intent with this batch's HTTP evidence as well as in the
  // live checkpoint. Historical reports stay meaningful after their progress
  // delta is committed and removed from the immutable report body.
  for (const task of tasks.values()) {
    if (task.page || !withinScope(task.url) || auditedUrls.has(task.url)) continue;
    const check = checks.get(task.url), other = processedOther.get(task.url);
    const state = checkedResources.has(task.url) ? 'checked-resource' : other ? 'unavailable' : pendingResources.has(task.url) ? 'unvisited' : null;
    if (!state) continue;
    discovery.resources.push({
      url: task.url, role: linkOnlyPending.has(task.url) || linkOnlyChecked.has(task.url) ? 'link' : 'resource', state, sources: [task.source],
      reason: state === 'checked-resource' ? linkOnlyChecked.has(task.url) ? 'inspection-link-only' : null : other?.reason || check?.reason || stopReason || 'not-visited',
      ...(check?.finalUrl ? { finalUrl: check.finalUrl } : {}),
    });
  }
  discovery.resources.sort((a, b) => a.url.localeCompare(b.url));

  discovery.pages = [...candidates].map(([url, sources]) => {
    const page = pages.get(url), check = checks.get(url);
    let state = 'unvisited', reason = check?.reason ?? null;
    if (omitted.has(url)) { state = 'not-selected'; reason = 'inspection-not-selected'; }
    else if (page?.parseState === 'complete' && page.seo?.version === 1) { state = 'audited'; reason = null; }
    else if (['cancelled', 'check-limit'].includes(reason)) state = 'unvisited';
    else if (check?.finalUrl && check.status >= 200 && check.status < 300 && url !== config.startUrl && !withinScope(check.finalUrl)) { state = 'unavailable'; reason = 'redirect-outside-scope'; }
    else if (page?.parseState === 'not-html' || (check?.status >= 200 && check.status < 300 && !HTML_TYPES.has(check.contentType))) { state = 'not-html'; reason = 'non-html'; }
    else if (page && page.parseState !== 'complete') { state = 'unavailable'; reason ||= page.reason ?? (page.parseState === 'truncated' ? 'body-limit' : 'html-unavailable'); }
    else if (check?.outcome === 'ok') reason = stopReason ?? 'page-limit';
    else if (check && !['check-limit', 'cancelled'].includes(reason)) { state = 'unavailable'; reason ||= check.outcome; }
    else reason ||= signal?.aborted ? 'cancelled' : stopReason ?? 'not-visited';
    return { url, ...(check?.finalUrl ? { finalUrl: check.finalUrl } : {}), sources: [...sources], state, reason };
  }).sort((left, right) => left.url.localeCompare(right.url));
  discovery.counts = {
    pagesDiscovered: discovery.pages.length,
    pagesAudited: discovery.pages.filter((page) => page.state === 'audited').length,
    pagesUnvisited: discovery.pages.filter((page) => page.state === 'unvisited').length,
    pagesUnavailable: discovery.pages.filter((page) => page.state === 'unavailable').length,
    pagesNotHtml: discovery.pages.filter((page) => page.state === 'not-html').length,
    fromLinks: discovery.pages.filter((page) => page.sources.includes('link')).length,
    fromSitemaps: discovery.pages.filter((page) => page.sources.includes('sitemap')).length,
    fromBaseline: discovery.pages.filter((page) => page.sources.includes('baseline')).length,
    sitemapsRead: discovery.sitemaps.filter((map) => map.state === 'read').length,
    excluded: discovery.excludedCount ?? discovery.excluded.length,
  };
  discovery.counts.pagesRemaining = discovery.counts.pagesUnvisited + discovery.counts.pagesUnavailable;
  if (state.inspectionPolicy) discovery.counts.pagesNotSelected = discovery.pages.filter(page => page.state === 'not-selected').length;

  coverage.cancelled = Boolean(signal?.aborted);
  coverage.pagesFetched = pages.size;
  coverage.checksPerformed = checksPerformed;
  coverage.skipped = [...checks.values()].filter((check) => check.outcome === 'skipped').length;
  coverage.unverified = [...checks.values()].filter((check) => check.outcome === 'unverified').length;
  const meaningfulSkips = [...checks.values()].some((check) => check.outcome === 'skipped' && check.reason !== 'external-not-checked');
  coverage.complete = !omitted.size && !linkOnlyChecked.size && !discoveryLimited && !pendingPageUrls.size && !pendingSitemaps.size && !discoveryIssues.size && !coverage.cancelled && !coverage.pageLimitReached && !coverage.checkLimitReached && !coverage.unverified && !meaningfulSkips &&
    ![...pages.values()].some((page) => page.parseState === 'truncated' || (page.parseState === 'unavailable' && page.status >= 200 && page.status < 300));
  if (![...pages.values()].some((page) => page.parseState === 'complete') && !auditedUrls.size) {
    coverage.complete = false;
    note('No successful HTML page was completely read, so site navigation could not be inspected.');
  }
  if (coverage.cancelled) note('The scan was cancelled. Results include only checks completed before cancellation.');
  if (coverage.pageLimitReached) note('This batch reached its page limit. Uninspected URLs remain in the continuation checkpoint; new page requests stopped promptly.');
  if (coverage.checkLimitReached) note('The URL-check limit was reached. Some discovered destinations were not checked.');
  if (coverage.referenceLimitReached || coverage.reportSizeLimitReached) note('This batch reached its evidence-size limit. Deferred pages remain in the continuation checkpoint; an oversized single page is recorded as unavailable.');
  if (checks.size && [...checks.values()].some((check) => check.reason?.startsWith('robots-'))) note('Some URLs could not be checked under the site’s robots.txt policy.');
  if (!config.checkExternal) note('External destinations were listed but not checked.');
  if (state.inspectionPolicy) note(`This diagnostic inspection checks the entry section and representatives of other URL patterns. ${omitted.size} known URLs were retained without an individual request; ${linkOnlyChecked.size} linked destinations received response-only checks. Unrequested pages are not confirmed healthy.`);
  discoveryNote('Discovery follows served HTML links and same-origin XML sitemaps within the chosen path. Unlinked URLs absent from sitemaps and JavaScript-only navigation cannot be discovered by this HTTP scan.');
  discoveryNote('This inventory lists URLs attempted or newly discovered in this batch. The continuation checkpoint holds the complete remaining URL queue.');
  if (discovery.exclusionsTruncated) discoveryNote(`Sitemaps excluded ${discovery.excludedCount} entries outside the scope or with invalid URLs. The report retains the first 1000 examples.`);
  for (const issue of discoveryIssues) discoveryNote(issue);
  for (const message of discovery.notes) note(message);
  discovery.status = coverage.cancelled ? 'cancelled' : !coverage.complete || discovery.counts.pagesRemaining ? 'limited' : 'complete';
  note('Checks use server-delivered HTML and HTTP responses. JavaScript is not executed.');
  note('HTML/SEO findings and page-anchor checks apply only to pages read in this batch. Cross-batch duplicate metadata and anchors are not verified; earlier batch findings are not marked resolved by their absence here.');
  const progressed = processedOther.changed.size > 0 || state.inspectionGroups.changed.size > 0 || [auditedUrls, pendingPageUrls, pendingResources, checkedResources, omitted, linkOnlyPending, linkOnlyChecked, pendingSitemaps, reviewedSitemaps].some(collection => collection.added.size || collection.removed.size);
  const canContinue = Boolean(pendingPageUrls.size || pendingSitemaps.size);
  if (canContinue && !signal?.aborted && !progressed) {
    coverage.complete = false;
    const message = 'Automatic continuation paused because this batch made no progress. Review the limits and settings, then resume the saved queue.';
    discoveryNote(message); note(message);
  }
  state.batch = previous.batch + 1; state.origin = effectiveOrigin; state.basePath = config.basePath;
  // The only permitted live scope change after a saved batch is resolving an
  // otherwise untouched entry that was cancelled before its redirect. It is
  // an explicit, validated snapshot boundary, never a cross-scope delta.
  const scopeTransition = previous.batch > 0 && (previous.origin !== effectiveOrigin || previous.basePath !== config.basePath)
    ? { reason: 'entry-redirect', baseBatch: previous.batch, origin: previous.origin, basePath: previous.basePath }
    : null;
  const checkpoint = checkpointMode === 'full' || scopeTransition || state.inspectionTransition ? fullCheckpoint(state) : null;
  if (scopeTransition) validateContinuation(checkpoint, config);
  const delta = checkpointDelta(state, previous.batch);
  if (!scopeTransition) validateChangedIdentities(state, delta);
  const report = {
    schemaVersion: 1, kind: 'scan', toolVersion: '0.6.13',
    startUrl: config.startUrl, effectiveOrigin, startedAt, finishedAt: new Date().toISOString(), config,
    pages: [...pages.values()].sort((a, b) => a.url.localeCompare(b.url)),
    checks: [...checks.values()].sort((a, b) => a.requestedUrl.localeCompare(b.requestedUrl)),
    references: [...references.values()].sort((a, b) => a.id.localeCompare(b.id)), findings: [], coverage, discovery, crawlTrace,
    ...(state.inspectionPolicy ? { inspectionPolicy: state.inspectionPolicy, inspection: { ...inspectionProgress(state), groupScope: 'batch', groups: [...state.inspectionGroups.changed.keys()].map(key => state.inspectionGroups.get(key)).filter(Boolean) } } : {}),
    ...(checkpointMode === 'delta' ? { crawlProgress: sessionProgress(state) } : {}),
    ...(checkpoint ? { continuation: checkpoint } : { continuationDelta: delta }),
    ...(scopeTransition ? { scopeTransition } : {}),
  };
  report.seoAudit = createSeoAudit(report);
  report.findings = analyzeReport(report);
  state.inspectionTransition = false;
  emit('done', { findings: report.findings.length, message: coverage.complete ? 'Scan completed.' : 'Scan completed with limited coverage.' });
  return report;
}
