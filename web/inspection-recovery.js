import { validateInspectionPolicy } from './inspection-plan.js';

export const INSPECTION_RESOURCE_HISTORY_WARNING = 'Some resource URLs from the retired representative inspection lack saved navigation or content-type evidence. Their HTML and SEO may remain uninspected; completing the remaining queue does not establish complete coverage.';
const list = value => Array.isArray(value) ? value : [];
const count = value => Number.isSafeInteger(value) && value >= 0;
const ASSET_KINDS = new Set(['image', 'media', 'script', 'stylesheet', 'iframe']);
const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);
const fail = message => { throw new Error(`Saved inspection recovery: ${message}`); };

export function hasRetiredInspectionPolicy(value) {
  return value?.inspectionPolicy?.version === 1 && value.inspectionPolicy.mode === 'diagnostic' && value.inspectionPolicy.strategy === 'section-and-url-patterns';
}

function resourceCandidates(checkpoint) {
  const result = new Set(list(checkpoint.pendingResources));
  for (const url of list(checkpoint.checkedResources)) result.add(url);
  for (const url of list(checkpoint.linkOnlyPending)) result.delete(url);
  for (const url of list(checkpoint.linkOnlyChecked)) result.delete(url);
  return result;
}

/** This small marker covers the exact old checkpoint being prepared, not HTTP evidence. */
export function validateInspectionResourceRecovery(value, checkpoint) {
  if (value == null) return null;
  if (!hasRetiredInspectionPolicy(checkpoint) || !value || value.version !== 1 || value.inspectedThroughBatch !== checkpoint.batch ||
      !Number.isSafeInteger(value.inspectedThroughBatch) || value.inspectedThroughBatch < 1 || typeof value.historyComplete !== 'boolean') fail('invalid resource recovery marker.');
  const result = { version: 1, inspectedThroughBatch: value.inspectedThroughBatch };
  for (const key of ['reviewedResources', 'promotedResources', 'retainedResources', 'unresolvedResources']) {
    if (!count(value[key])) fail('invalid resource recovery counts.');
    result[key] = value[key];
  }
  const resources = checkpoint.resourceCount ?? resourceCandidates(checkpoint).size;
  if (result.reviewedResources !== result.promotedResources + result.retainedResources + result.unresolvedResources ||
      resources !== result.retainedResources + result.unresolvedResources) fail('resource recovery totals do not match the checkpoint.');
  result.historyComplete = value.historyComplete;
  return result;
}

function normalizedUrl(value) {
  if (typeof value !== 'string' || value.length > 32768) return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    url.hash = ''; return url.href;
  } catch { return null; }
}

/** Read one saved report at a time; retain only role evidence for existing resources. */
export function createRetiredInspectionRecovery(checkpoint) {
  const required = hasRetiredInspectionPolicy(checkpoint);
  if (!required) return { required, addRecord() {}, addReport() {}, finish() { return { required, changed: false, checkpoint, promotedResources: 0, unresolvedResources: 0, historyComplete: true }; } };
  validateInspectionPolicy(checkpoint.inspectionPolicy);
  const marker = validateInspectionResourceRecovery(checkpoint.inspectionResourceRecovery, checkpoint);
  if (marker) {
    const issues = new Set(list(checkpoint.discoveryIssues));
    if (marker.unresolvedResources) issues.add(INSPECTION_RESOURCE_HISTORY_WARNING);
    const next = issues.size === list(checkpoint.discoveryIssues).length ? checkpoint : { ...checkpoint, discoveryIssues: [...issues], discoveryComplete: false };
    return { required: false, addRecord() {}, addReport() {}, finish() { return { required: false, changed: next !== checkpoint, checkpoint: next, ...marker }; } };
  }
  const candidates = resourceCandidates(checkpoint), evidence = new Map(), seen = new Set();
  let complete = true, finished = null;
  const rowFor = value => {
    const url = normalizedUrl(value);
    if (!url || !candidates.has(url)) return null;
    let row = evidence.get(url);
    if (!row) { row = { navigation: false, asset: false, mime: null, responseBatch: 0 }; evidence.set(url, row); }
    return row;
  };
  const response = (value, batch) => {
    const row = rowFor(value?.requestedUrl ?? value?.url);
    if (!row || !Number.isFinite(value.status) || value.status < 200 || value.status >= 300 || typeof value.contentType !== 'string') return;
    const mime = value.contentType.split(';', 1)[0].trim().toLowerCase();
    if (!/^[a-z\d!#$&^_.+-]+\/[a-z\d!#$&^_.+-]+$/u.test(mime) || batch < row.responseBatch) return;
    // Contradictory responses from one batch cannot establish a non-HTML type.
    const kind = HTML_TYPES.has(mime) ? 'html' : 'other';
    row.mime = batch === row.responseBatch && row.mime && row.mime !== kind ? 'unknown' : kind;
    row.responseBatch = batch;
  };
  const addRecord = record => {
    if (finished) fail('resource recovery has already been finalized.');
    if (record?.type === 'summary') return;
    if (record?.type === 'gap') { complete = false; return; }
    const batch = record?.batch;
    if (!Number.isSafeInteger(batch) || batch < 1 || batch > checkpoint.batch) fail('invalid evidence batch.');
    if (seen.has(batch)) return;
    seen.add(batch);
    const raw = record.report, scan = raw?.kind === 'comparison' ? raw.current : raw;
    const headers = [scan?.continuation, scan?.crawlProgress].filter(Boolean);
    if (record.evidenceState === 'invalid' || record.evidenceState === 'missing' || scan?.kind !== 'scan' || normalizedUrl(scan.startUrl) !== checkpoint.startUrl ||
        scan.effectiveOrigin != null && scan.effectiveOrigin !== checkpoint.origin || scan.config?.basePath != null && scan.config.basePath !== checkpoint.basePath ||
        headers.some(progress => progress.sessionId !== checkpoint.sessionId || progress.batch !== batch || progress.origin !== checkpoint.origin || progress.basePath !== checkpoint.basePath || progress.startUrl !== checkpoint.startUrl)) { complete = false; return; }
    if (scan.evidenceOnly || record.evidenceState === 'compact' || !Array.isArray(scan.references) || !Array.isArray(scan.checks)) complete = false;
    for (const reference of list(scan.references)) {
      const row = rowFor(reference?.targetUrl);
      if (!row) continue;
      if (reference.kind === 'link') row.navigation = true;
      else if (ASSET_KINDS.has(reference.kind)) row.asset = true;
    }
    for (const inventory of [scan.discovery, scan.crawlDiagnostics?.discovery]) {
      for (const item of list(inventory?.resources)) {
        const row = rowFor(item?.url);
        if (row && (list(item.sources).includes('sitemap') || item.source === 'sitemap')) row.navigation = true;
        response(item, batch);
      }
    }
    for (const check of list(scan.checks)) response(check, batch);
    for (const check of list(scan.crawlDiagnostics?.checks)) response(check, batch);
    for (const row of list(scan.coverageDiagnostics?.rows)) response(row, batch);
  };
  const finish = (summary = {}) => {
    if (finished) return finished;
    const historyComplete = complete && seen.size === checkpoint.batch && summary.historyComplete !== false;
    if (!evidence.size) {
      // A standalone checkpoint has no evidence to change these roles. Keep
      // its large URL arrays shared instead of copying them merely to warn.
      const issues = new Set(list(checkpoint.discoveryIssues));
      issues.delete(INSPECTION_RESOURCE_HISTORY_WARNING);
      if (candidates.size) issues.add(INSPECTION_RESOURCE_HISTORY_WARNING);
      const recovery = { version: 1, inspectedThroughBatch: checkpoint.batch, reviewedResources: candidates.size,
        promotedResources: 0, retainedResources: 0, unresolvedResources: candidates.size, historyComplete };
      const next = { ...checkpoint, inspectionResourceRecovery: recovery, discoveryIssues: [...issues], discoveryComplete: false };
      finished = { required, changed: true, checkpoint: next, promotedResources: 0, unresolvedResources: candidates.size, historyComplete };
      return finished;
    }
    const pending = new Set(checkpoint.pending), pendingResources = new Set(list(checkpoint.pendingResources)), checkedResources = new Set(list(checkpoint.checkedResources));
    let promotedResources = 0, retainedResources = 0, unresolvedResources = 0;
    for (const url of candidates) {
      const row = evidence.get(url);
      if (row?.mime === 'other') retainedResources++;
      else if (row?.navigation) { pendingResources.delete(url); checkedResources.delete(url); pending.add(url); promotedResources++; }
      // A missing/compact batch may contain the navigation use of a URL also
      // used as an asset. Only complete history can establish asset-only use
      // when a successful response did not prove a non-HTML type.
      else if (row?.asset && historyComplete) retainedResources++;
      else unresolvedResources++;
    }
    const issues = new Set(list(checkpoint.discoveryIssues));
    issues.delete(INSPECTION_RESOURCE_HISTORY_WARNING);
    if (unresolvedResources) issues.add(INSPECTION_RESOURCE_HISTORY_WARNING);
    const omitted = list(checkpoint.omitted).length, heldPageCount = list(checkpoint.heldPageUrls).length;
    const runnablePendingCount = pending.size - heldPageCount;
    const pendingSitemapCount = list(checkpoint.pendingSitemaps).length, canContinue = Boolean(runnablePendingCount || pendingSitemapCount);
    const recovery = { version: 1, inspectedThroughBatch: checkpoint.batch, reviewedResources: candidates.size,
      promotedResources, retainedResources, unresolvedResources, historyComplete };
    const next = { ...checkpoint, pending: [...pending], pendingResources: [...pendingResources], checkedResources: [...checkedResources],
      inspectionResourceRecovery: recovery, discoveryIssues: [...issues], discoveryComplete: false, canContinue,
      counts: { audited: checkpoint.audited.length, processedOther: checkpoint.processedOther.length, pending: pending.size,
        ...(checkedResources.size ? { checkedResources: checkedResources.size } : {}), ...(omitted ? { omitted } : {}),
        known: checkpoint.audited.length + checkpoint.processedOther.length + pending.size + checkedResources.size + omitted },
      // Recovery changes the queue before the next crawler batch. Refresh its
      // compact totals here too, so the saved UI and import validators cannot
      // observe the old runnable count beside the newly restored page URLs.
      ...(checkpoint.heldPageUrls !== undefined || checkpoint.heldPageCount !== undefined || checkpoint.runnablePendingCount !== undefined
        ? { heldPageCount, runnablePendingCount } : {}),
      inspection: { ...checkpoint.inspection, activePending: pending.size, planComplete: !pending.size && !pendingSitemapCount },
    };
    validateInspectionResourceRecovery(recovery, { ...next, resourceCount: retainedResources + unresolvedResources });
    finished = { required, changed: true, checkpoint: next, promotedResources, unresolvedResources, historyComplete };
    return finished;
  };
  return { required, requiresHistory: candidates.size > 0, addRecord, addReport: (report, options = {}) => {
    const scan = report?.kind === 'comparison' ? report.current : report;
    return addRecord({ ...options, report, batch: options.batch ?? scan?.crawlProgress?.batch ?? scan?.continuation?.batch });
  }, finish };
}
