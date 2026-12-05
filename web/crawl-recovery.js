/** Recover identities omitted by the retired lifetime URL limit, never evidence. */
import { classifyInspectionUrl, newInspectionGroup, updateInspectionGroup } from './inspection-plan.js';

export const LEGACY_URL_LIMIT_WARNING = 'The discovered-URL record limit was reached. Additional URLs were not retained or followed.';
export const LEGACY_URL_LIMIT_ISSUE = LEGACY_URL_LIMIT_WARNING;

const list = value => Array.isArray(value) ? value : [];
const safeCount = value => Number.isSafeInteger(value) && value >= 0;
const sameScope = (a, b) => a?.sessionId === b?.sessionId && a?.startUrl === b?.startUrl && a?.origin === b?.origin && a?.basePath === b?.basePath;
const COUNT_FIELDS = ['inspectedBatches', 'fullBatches', 'compactBatches', 'missingBatches', 'invalidBatches', 'unknownWarningBatches', 'addedPages', 'addedResources', 'promotedPages', 'requeuedSitemaps', 'invalidReferences'];
const RANGE_FIELDS = ['inspected', 'compact', 'missing', 'invalid', 'unknownWarning'];
const RECOVERY_FIELDS = ['addedPages', 'addedResources', 'promotedPages', 'requeuedSitemaps'];
const RESOURCE_KINDS = new Set(['image', 'media', 'script', 'stylesheet', 'iframe']);
const fail = message => { throw new Error(`Saved crawl recovery: ${message}`); };

function scanOf(value) { return value?.kind === 'comparison' ? value.current : value; }
function progressOf(value) { const scan = scanOf(value); return scan?.continuation || scan?.crawlProgress || scan; }

/** Notes can prove a loss occurred. Only an explicit issue list proves absence. */
export function legacyUrlLossStatus(value) {
  const scan = scanOf(value);
  const issueLists = [scan?.discoveryIssues, scan?.continuation?.discoveryIssues, scan?.crawlProgress?.discoveryIssues].filter(rows => rows !== undefined);
  if ([...issueLists, scan?.discovery?.notes, scan?.coverage?.notes, scan?.notes].some(rows => list(rows).includes(LEGACY_URL_LIMIT_WARNING))) return 'present';
  return issueLists.length && issueLists.every(rows => Array.isArray(rows) && rows.every(issue => typeof issue === 'string')) ? 'absent' : 'unknown';
}

function rangeLength(ranges) { return ranges.reduce((sum, row) => sum + row.lastBatch - row.firstBatch + 1, 0); }
function normalizeRanges(rows) {
  const result = [];
  for (const row of rows.slice().sort((a, b) => a.firstBatch - b.firstBatch)) {
    const previous = result.at(-1);
    if (previous && row.firstBatch <= previous.lastBatch + 1) previous.lastBatch = Math.max(previous.lastBatch, row.lastBatch);
    else result.push({ firstBatch: row.firstBatch, lastBatch: row.lastBatch });
  }
  return result;
}
function checkedRanges(rows, sourceBatch) {
  if (!Array.isArray(rows)) fail('invalid evidence batch ranges.');
  let previous = 0;
  for (const row of rows) {
    if (!row || !Number.isSafeInteger(row.firstBatch) || !Number.isSafeInteger(row.lastBatch) || row.firstBatch < 1 || row.lastBatch < row.firstBatch || row.lastBatch > sourceBatch || row.firstBatch <= previous) fail('invalid evidence batch ranges.');
    previous = row.lastBatch;
  }
  return rows.map(row => ({ firstBatch: row.firstBatch, lastBatch: row.lastBatch }));
}

/** Optional durable receipt, deliberately separate from a claim of completeness. */
export function validateCrawlRecovery(value, checkpoint = null) {
  if (value == null) return null;
  if (!value || value.version !== 1 || value.kind !== 'legacy-url-limit-recovery' || value.status !== 'recovered-recorded-candidates' || value.unknownOmittedUrls !== true ||
      typeof value.sessionId !== 'string' || !/^[A-Za-z\d_-]{1,100}$/u.test(value.sessionId) || !Number.isSafeInteger(value.sourceBatch) || value.sourceBatch < 1 ||
      !Number.isSafeInteger(value.appliedBatch) || value.appliedBatch !== value.sourceBatch + 1 || typeof value.historyComplete !== 'boolean' || typeof value.requeuedAllReviewedSitemaps !== 'boolean') fail('invalid recovery receipt.');
  const start = normalizedUrl(value.startUrl), origin = normalizedUrl(value.origin);
  if (!start || !origin || new URL(origin).origin !== value.origin || typeof value.basePath !== 'string' || !value.basePath.startsWith('/') || !value.basePath.endsWith('/') || value.basePath.startsWith('//') || /[?#\\]/u.test(value.basePath)) fail('invalid recovery scope.');
  if (checkpoint && (!sameScope(value, checkpoint) || value.sourceBatch > checkpoint.batch)) fail('the recovery receipt belongs to a different saved crawl.');
  if (value.boundaryBatch !== null && (!Number.isSafeInteger(value.boundaryBatch) || value.boundaryBatch < 1 || value.boundaryBatch > value.sourceBatch)) fail('invalid recovery boundary.');
  const counts = {}, batches = {};
  for (const key of COUNT_FIELDS) {
    if (!safeCount(value.counts?.[key])) fail('invalid recovery counts.');
    counts[key] = value.counts[key];
  }
  for (const key of RANGE_FIELDS) batches[key] = checkedRanges(value.batches?.[key], value.sourceBatch);
  for (const [key, count] of [['inspected', 'inspectedBatches'], ['compact', 'compactBatches'], ['missing', 'missingBatches'], ['invalid', 'invalidBatches'], ['unknownWarning', 'unknownWarningBatches']]) {
    if (rangeLength(batches[key]) !== counts[count]) fail('recovery ranges do not match their counts.');
  }
  if (counts.fullBatches + counts.compactBatches + counts.invalidBatches !== counts.inspectedBatches) fail('recovery evidence counts do not match.');
  if (value.historyComplete && (counts.compactBatches || counts.missingBatches || counts.invalidBatches || counts.unknownWarningBatches || counts.invalidReferences)) fail('incomplete evidence cannot be marked fully read.');
  if (!Array.isArray(value.provenance)) fail('invalid recovery provenance.');
  const seen = new Set(), totals = Object.fromEntries(RECOVERY_FIELDS.map(key => [key, 0]));
  const provenance = value.provenance.map(row => {
    if (!row || !Number.isSafeInteger(row.batch) || row.batch < 1 || row.batch > value.sourceBatch || seen.has(row.batch)) fail('invalid recovery provenance batch.');
    seen.add(row.batch);
    const result = { batch: row.batch };
    for (const key of RECOVERY_FIELDS) {
      if (!safeCount(row[key])) fail('invalid recovery provenance count.');
      result[key] = row[key]; totals[key] += row[key];
    }
    return result;
  });
  for (const key of RECOVERY_FIELDS) if (key === 'requeuedSitemaps' ? totals[key] > counts[key] : totals[key] !== counts[key]) fail('recovery provenance does not match its counts.');
  return { version: 1, kind: value.kind, status: value.status, sessionId: value.sessionId, startUrl: value.startUrl, origin: value.origin, basePath: value.basePath,
    sourceBatch: value.sourceBatch, appliedBatch: value.appliedBatch, boundaryBatch: value.boundaryBatch, historyComplete: value.historyComplete,
    requeuedAllReviewedSitemaps: value.requeuedAllReviewedSitemaps, unknownOmittedUrls: true, counts, batches, provenance };
}

function normalizedUrl(value) {
  if (typeof value !== 'string' || value.length > 32768) return null;
  try { const url = new URL(value); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null; url.hash = ''; return url.href; } catch { return null; }
}

/**
 * Input checkpoint is already normalized/validated. Consume one saved report at
 * a time; no report bodies or per-target copies are retained in the receipt.
 * The caller commits the prepared checkpoint and receipt with the NEXT report.
 */
export function createLegacyUrlRecovery(checkpoint, { previousRecovery = null } = {}) {
  if (!checkpoint || !Number.isSafeInteger(checkpoint.batch) || checkpoint.batch < 1) fail('a validated checkpoint is required.');
  const prior = validateCrawlRecovery(previousRecovery ?? checkpoint.crawlRecovery, checkpoint);
  const required = !prior && legacyUrlLossStatus(checkpoint) === 'present';
  let finished = null;
  if (!required) return { required, addRecord() {}, addReport() {}, finish() { return { checkpoint: prior && !checkpoint.crawlRecovery ? { ...checkpoint, crawlRecovery: prior, discoveryComplete: false } : checkpoint, crawlRecovery: prior, changed: false, required }; } };

  const audited = new Set(checkpoint.audited), processed = new Set(checkpoint.processedOther.map(row => row.url));
  const pending = new Set(checkpoint.pending), pendingResources = new Set(list(checkpoint.pendingResources)), checkedResources = new Set(list(checkpoint.checkedResources));
  const omitted = new Set(list(checkpoint.omitted)), linkOnlyPending = new Set(list(checkpoint.linkOnlyPending)), linkOnlyChecked = new Set(list(checkpoint.linkOnlyChecked));
  const inspectionPolicy = checkpoint.inspectionPolicy, inspectionGroups = new Map(list(checkpoint.inspectionGroups).map(group => [group.key, group]));
  const pendingSitemaps = new Set(checkpoint.pendingSitemaps), reviewedSitemaps = new Set(checkpoint.reviewedSitemaps);
  const added = new Map(), seen = new Set(), provenance = new Map();
  const counts = Object.fromEntries(COUNT_FIELDS.map(key => [key, 0])), batches = Object.fromEntries(RANGE_FIELDS.map(key => [key, []]));
  const inScope = url => { const parsed = new URL(url); return parsed.origin === checkpoint.origin && (parsed.pathname.startsWith(checkpoint.basePath) || parsed.pathname === checkpoint.basePath.slice(0, -1)); };
  const recordRange = (key, firstBatch, lastBatch = firstBatch) => batches[key].push({ firstBatch, lastBatch });
  const forBatch = batch => { let row = provenance.get(batch); if (!row) { row = { batch, ...Object.fromEntries(RECOVERY_FIELDS.map(key => [key, 0])) }; provenance.set(batch, row); } return row; };
  const count = (row, key, amount = 1) => { counts[key] += amount; if (row) row[key] += amount; };
  const requeueSitemap = (value, row = null) => {
    const url = normalizedUrl(value);
    if (!url || new URL(url).origin !== checkpoint.origin || pendingSitemaps.has(url)) return;
    reviewedSitemaps.delete(url); pendingSitemaps.add(url); count(row, 'requeuedSitemaps');
  };
  const recoverReference = (reference, row) => {
    if (!reference || reference.kind !== 'link' && !RESOURCE_KINDS.has(reference.kind)) { counts.invalidReferences++; return; }
    const url = normalizedUrl(reference.targetUrl);
    if (!url) { counts.invalidReferences++; return; }
    if (!inScope(url) || audited.has(url) || processed.has(url)) return;
    if (inspectionPolicy) {
      // A deliberately unrequested sitemap candidate is not a lost identity.
      // An actual saved HTML reference does justify a response check, while a
      // completed link-only response must never be fetched again by recovery.
      if (linkOnlyPending.has(url) || linkOnlyChecked.has(url)) return;
      const wasKnown = pending.has(url) || checkedResources.has(url) || omitted.has(url);
      const previous = added.get(url);
      let asPage = false, asLink = false;
      if (reference.kind === 'link') {
        const decision = classifyInspectionUrl(url, inspectionPolicy);
        if (decision.kind === 'pattern') {
          // Resource references are not page-pattern discoveries. A newly
          // recovered resource can acquire that identity from a later link.
          if (!wasKnown || previous?.role === 'resource') {
            const group = inspectionGroups.get(decision.groupKey);
            inspectionGroups.set(decision.groupKey, group ? updateInspectionGroup(group, url) : newInspectionGroup(decision, url));
          }
          asPage = Boolean(inspectionGroups.get(decision.groupKey)?.selected.includes(url));
          asLink = !asPage;
        } else asPage = decision.kind === 'full';
      }
      if (checkedResources.has(url)) {
        if (asLink) { linkOnlyChecked.add(url); return; }
        if (!asPage) return;
        checkedResources.delete(url); pending.add(url); count(row, 'promotedPages');
      } else if (pending.has(url)) {
        if (!pendingResources.has(url) || !asPage && !asLink) return;
        if (asPage) pendingResources.delete(url);
        if (asLink) linkOnlyPending.add(url);
        if (previous?.role === 'resource') {
          count(previous.row, 'addedResources', -1); count(row, 'addedPages'); added.set(url, { role: 'page', row });
        } else if (asPage) count(row, 'promotedPages');
      } else {
        pending.add(url);
        if (!asPage) pendingResources.add(url);
        if (asLink) linkOnlyPending.add(url);
        if (omitted.delete(url)) {
          // Keep the receipt schema: promotedPages means an already recorded
          // candidate moved into active inspection, which can be response-only.
          count(row, 'promotedPages');
        } else {
          const role = asPage || asLink ? 'page' : 'resource';
          added.set(url, { role, row }); count(row, role === 'page' ? 'addedPages' : 'addedResources');
        }
      }
      return;
    }
    if (reference.kind === 'link') {
      if (pendingResources.has(url)) {
        pendingResources.delete(url);
        const previous = added.get(url);
        if (previous?.role === 'resource') {
          count(previous.row, 'addedResources', -1); count(row, 'addedPages'); added.set(url, { role: 'page', row });
        } else count(row, 'promotedPages');
      } else if (checkedResources.has(url)) {
        checkedResources.delete(url); pending.add(url); count(row, 'promotedPages');
      } else if (!pending.has(url)) {
        pending.add(url); added.set(url, { role: 'page', row }); count(row, 'addedPages');
      }
    } else if (!checkedResources.has(url) && !pending.has(url)) {
      pending.add(url); pendingResources.add(url); added.set(url, { role: 'resource', row }); count(row, 'addedResources');
    }
  };
  const matchingReport = (report, batch) => {
    const scan = scanOf(report), progresses = [scan?.continuation, scan?.crawlProgress].filter(Boolean);
    if (scan?.kind !== 'scan' || normalizedUrl(scan.startUrl) !== checkpoint.startUrl || (scan.effectiveOrigin != null && scan.effectiveOrigin !== checkpoint.origin) || (scan.config?.basePath != null && scan.config.basePath !== checkpoint.basePath)) return null;
    if (progresses.some(progress => !sameScope(progress, checkpoint) || progress.batch !== batch)) return null;
    return scan;
  };
  const addRecord = record => {
    if (finished) fail('recovery has already been finalized.');
    if (record?.type === 'summary') return;
    if (record?.type === 'gap') {
      const { firstBatch, lastBatch } = record;
      checkedRanges([{ firstBatch, lastBatch }], checkpoint.batch); recordRange('missing', firstBatch, lastBatch); return;
    }
    const batch = record?.batch;
    if (!Number.isSafeInteger(batch) || batch < 1 || batch > checkpoint.batch) fail('invalid report batch.');
    if (seen.has(batch)) return;
    seen.add(batch);
    if (record.evidenceState === 'invalid') { recordRange('inspected', batch); counts.invalidBatches++; recordRange('invalid', batch); return; }
    if (!record.report || record.evidenceState === 'missing') { recordRange('missing', batch); return; }
    recordRange('inspected', batch);
    const scan = matchingReport(record.report, batch);
    if (!scan) { counts.invalidBatches++; recordRange('invalid', batch); return; }
    if (scan.evidenceOnly || record.evidenceState === 'compact') { counts.compactBatches++; recordRange('compact', batch); }
    else counts.fullBatches++;
    const warningState = legacyUrlLossStatus(scan);
    if (warningState === 'absent') return;
    if (warningState === 'unknown') recordRange('unknownWarning', batch);
    const row = forBatch(batch);
    for (const reference of list(scan.references)) recoverReference(reference, row);
    for (const map of list(scan.discovery?.sitemaps)) if (map?.state === 'read') requeueSitemap(map.url, row);
  };
  const finish = (summary = {}) => {
    if (finished) return finished;
    for (const key of RANGE_FIELDS) batches[key] = normalizeRanges(batches[key]);
    counts.inspectedBatches = rangeLength(batches.inspected); counts.missingBatches = rangeLength(batches.missing); counts.unknownWarningBatches = rangeLength(batches.unknownWarning);
    const historyComplete = summary.historyComplete === true && !counts.compactBatches && !counts.missingBatches && !counts.invalidBatches && !counts.unknownWarningBatches && !counts.invalidReferences;
    // Missing full evidence may hide which sitemap lost its targets. Retrying
    // its reviewed sources is safe with the completed-page identities intact.
    const requeuedAllReviewedSitemaps = !historyComplete;
    if (requeuedAllReviewedSitemaps) for (const url of checkpoint.reviewedSitemaps) requeueSitemap(url);
    const crawlRecovery = validateCrawlRecovery({ version: 1, kind: 'legacy-url-limit-recovery', status: 'recovered-recorded-candidates',
      sessionId: checkpoint.sessionId, startUrl: checkpoint.startUrl, origin: checkpoint.origin, basePath: checkpoint.basePath,
      sourceBatch: checkpoint.batch, appliedBatch: checkpoint.batch + 1, boundaryBatch: summary.boundaryBatch ?? null, historyComplete,
      requeuedAllReviewedSitemaps, unknownOmittedUrls: true, counts, batches,
      provenance: [...provenance.values()].filter(row => RECOVERY_FIELDS.some(key => row[key])).sort((a, b) => a.batch - b.batch),
    }, checkpoint);
    const next = { ...checkpoint, pending: [...pending], pendingResources: [...pendingResources], checkedResources: [...checkedResources],
      pendingSitemaps: [...pendingSitemaps], reviewedSitemaps: [...reviewedSitemaps], discoveryIssues: [...checkpoint.discoveryIssues],
      counts: { audited: checkpoint.audited.length, processedOther: checkpoint.processedOther.length, pending: pending.size,
        ...(checkedResources.size ? { checkedResources: checkedResources.size } : {}), ...(omitted.size ? { omitted: omitted.size } : {}),
        known: checkpoint.audited.length + checkpoint.processedOther.length + pending.size + checkedResources.size + omitted.size },
      ...(inspectionPolicy ? { inspectionGroups: [...inspectionGroups.values()], omitted: [...omitted], linkOnlyPending: [...linkOnlyPending], linkOnlyChecked: [...linkOnlyChecked],
        inspection: { ...checkpoint.inspection, groupCount: inspectionGroups.size, omitted: omitted.size, linkChecks: linkOnlyChecked.size,
          activePending: pending.size, planComplete: !pending.size && !pendingSitemaps.size } } : {}),
      ...(checkpoint.heldPageUrls ? { heldPageCount: checkpoint.heldPageUrls.length, runnablePendingCount: pending.size - checkpoint.heldPageUrls.length } : {}),
      canContinue: Boolean(pending.size - (checkpoint.heldPageUrls?.length || 0) || pendingSitemaps.size), discoveryComplete: false, crawlRecovery };
    // Newly recovered references can change the resource partition after a
    // prior preparation. Its small inspection marker no longer covers it.
    delete next.inspectionResourceRecovery;
    finished = { checkpoint: next, crawlRecovery, changed: true, required }; return finished;
  };
  return { required, addRecord, addReport: (report, options = {}) => addRecord({ ...options, report, batch: options.batch ?? progressOf(report)?.batch }), finish };
}
