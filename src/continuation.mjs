import { normalizeHttpUrl } from './network-core.mjs';
import { LEGACY_URL_LIMIT_WARNING, validateCrawlRecovery } from '../web/crawl-recovery.js';
import { validateInspectionPolicy, validateInspectionGroup, validateInspectionSummary } from '../web/inspection-plan.js';
import { INSPECTION_RESOURCE_HISTORY_WARNING, validateInspectionResourceRecovery } from '../web/inspection-recovery.js';

const OTHER_STATES = new Set(['unavailable', 'not-html', 'redirect-alias']);
const RETRY_REASONS = new Set(['page-limit', 'check-limit', 'cancelled', 'not-visited', 'reference-limit', 'report-size-limit']);
const SITEMAP_RETRY_REASONS = new Set(['sitemap-url-limit', 'sitemap-document-limit', 'check-limit', 'cancelled']);
export const newSessionId = () => globalThis.crypto?.randomUUID?.() ?? `crawl-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function scopePath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[?#\\]/u.test(value)) throw new Error('The continuation has an invalid crawl path.');
  const path = new URL(value, 'https://scope.example').pathname;
  return path.endsWith('/') ? path : `${path}/`;
}

/** Checkpoints contain URL identities, never trusted HTTP/SEO evidence. */
export function validateContinuation(value, current = null) {
  if (!value || typeof value !== 'object' || value.version !== 1) throw new Error('Unsupported crawl continuation.');
  if (typeof value.sessionId !== 'string' || !/^[A-Za-z\d_-]{1,100}$/u.test(value.sessionId) || !Number.isInteger(value.batch) || value.batch < 1) throw new Error('The continuation session or batch is invalid.');
  const startUrl = normalizeHttpUrl(value.startUrl), origin = new URL(normalizeHttpUrl(value.origin)).origin, basePath = scopePath(value.basePath);
  const crawlRecovery = validateCrawlRecovery(value.crawlRecovery, { sessionId: value.sessionId, batch: value.batch, startUrl, origin, basePath });
  const inScope = url => url.origin === origin && (url.pathname.startsWith(basePath) || url.pathname === basePath.slice(0, -1));
  // Large saved crawls can contain millions of URLs. Normalize
  // and check each URL with one parse, without map/filter copies of the queue.
  // Always validate again on input: callers can modify a returned checkpoint.
  const parsedUrl = (value, label) => {
    if (typeof value !== 'string' || value.length > 32768) throw new Error(`Invalid ${label} URL in the continuation.`);
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new TypeError('Only HTTP and HTTPS URLs are supported.');
    if (url.username || url.password) throw new TypeError('URLs containing credentials are not supported.');
    url.hash = '';
    return url;
  };
  const urls = (input, label, sitemap = false, omit = null) => {
    if (!Array.isArray(input)) throw new Error(`Invalid ${label} in the continuation.`);
    const result = new Set();
    for (const value of input) {
      const url = parsedUrl(value, label);
      if (sitemap ? url.origin !== origin : !inScope(url)) throw new Error(`A ${label} URL is outside the continued crawl scope.`);
      if (!omit?.(url.href)) result.add(url.href);
    }
    return result;
  };
  const audited = urls(value.audited, 'audited');
  if (!Array.isArray(value.processedOther)) throw new Error('Invalid processed URLs in the continuation.');
  const processed = new Map();
  let unavailable = 0, nonHtml = 0;
  for (const item of value.processedOther) {
    if (!item || !OTHER_STATES.has(item.state) || typeof item.url !== 'string' || typeof item.reason !== 'string' || item.reason.length > 32768) throw new Error('Invalid processed URL in the continuation.');
    const parsed = parsedUrl(item.url, 'processed'), url = parsed.href;
    // The original entry can redirect to the effective origin and then return
    // an unreadable or oversized HTML body. Retain that entry's actual result.
    if (!inScope(parsed) && url !== startUrl) throw new Error('A processed URL is outside the continued crawl scope.');
    if (!audited.has(url)) {
      const previous = processed.get(url);
      unavailable += Number(item.state === 'unavailable') - Number(previous?.state === 'unavailable');
      nonHtml += Number(item.state === 'not-html') - Number(previous?.state === 'not-html');
      processed.set(url, { url, state: item.state, reason: item.reason });
    }
  }
  // A resource response is an HTTP check, not permission to crawl its HTML.
  // Older checkpoints did not retain this distinction; keep their pending
  // URLs as page candidates rather than guessing a role from a file suffix.
  const checkedResources = urls(value.checkedResources ?? [], 'checked resource', false, url => audited.has(url) || processed.has(url));
  const pending = urls(value.pending, 'pending', false, url => audited.has(url) || processed.has(url) || checkedResources.has(url));
  const pendingResources = urls(value.pendingResources ?? [], 'pending resource');
  for (const url of pendingResources) if (!pending.has(url)) throw new Error('A pending resource is absent from the continued crawl queue.');
  const inspectionPolicy = validateInspectionPolicy(value.inspectionPolicy);
  const omitted = urls(value.omitted ?? [], 'individually uninspected');
  for (const url of omitted) if (audited.has(url) || processed.has(url) || pending.has(url) || checkedResources.has(url)) throw new Error('An individually uninspected URL has another crawl role.');
  const linkOnlyPending = urls(value.linkOnlyPending ?? [], 'pending link check');
  const linkOnlyChecked = urls(value.linkOnlyChecked ?? [], 'completed link check');
  for (const url of linkOnlyPending) if (!pendingResources.has(url)) throw new Error('A pending link check is absent from the pending resource queue.');
  for (const url of linkOnlyChecked) if (!checkedResources.has(url)) throw new Error('A completed link check is absent from the checked resource record.');
  const inspectionResourceRecovery = validateInspectionResourceRecovery(value.inspectionResourceRecovery, {
    batch: value.batch, inspectionPolicy, resourceCount: pendingResources.size + checkedResources.size - linkOnlyPending.size - linkOnlyChecked.size,
  });
  if (value.inspectionGroups !== undefined && !Array.isArray(value.inspectionGroups)) throw new Error('Invalid inspection groups in the continuation.');
  const inspectionGroups = [], inspectionKeys = new Set();
  for (const item of value.inspectionGroups ?? []) {
    const group = validateInspectionGroup(item);
    if (!group || inspectionKeys.has(group.key)) throw new Error('Invalid or duplicate inspection group in the continuation.');
    for (const target of [group.first, group.second, group.last, ...group.selected]) {
      if (target == null) continue;
      if (!inScope(parsedUrl(target, 'inspection representative'))) throw new Error('An inspection representative is outside the continued crawl scope.');
    }
    inspectionKeys.add(group.key); inspectionGroups.push(group);
  }
  const savedInspection = validateInspectionSummary(value.inspection);
  if (!inspectionPolicy && (omitted.size || linkOnlyPending.size || linkOnlyChecked.size || inspectionGroups.length || savedInspection)) throw new Error('Inspection classification requires its saved policy.');
  const reviewedSitemaps = urls(value.reviewedSitemaps, 'reviewed sitemap', true);
  const pendingSitemaps = urls(value.pendingSitemaps, 'pending sitemap', true, url => reviewedSitemaps.has(url));
  const inspection = inspectionPolicy ? {
    version: 1, mode: 'diagnostic', focusPath: inspectionPolicy.focusPath,
    groupCount: inspectionGroups.length, omitted: omitted.size, linkChecks: linkOnlyChecked.size,
    activePending: pending.size, planComplete: !pending.size && !pendingSitemaps.size,
  } : null;
  if (savedInspection && Object.keys(inspection).some(key => savedInspection[key] !== inspection[key])) throw new Error('The saved inspection summary does not match its URL records.');
  if (!Array.isArray(value.discoveryIssues) || value.discoveryIssues.length > 10000 || value.discoveryIssues.some(issue => typeof issue !== 'string' || issue.length > 32768)) throw new Error('Invalid discovery limitations in the continuation.');
  if (typeof value.discoveryComplete !== 'boolean' || typeof value.canContinue !== 'boolean') throw new Error('Invalid continuation state.');
  if (current) {
    if (normalizeHttpUrl(current.startUrl) !== startUrl || (current.basePath !== undefined && scopePath(current.basePath) !== basePath)) throw new Error('Continue with the same starting URL and crawl path, or start a new scan.');
  }
  // v0.6 checkpoints treated a no-progress pause as a permanent discovery
  // failure. It is a retryable pause: changing the settings can advance the
  // same queue without discarding the pages already checked.
  const discoveryIssues = [...new Set(value.discoveryIssues)].filter(issue => !issue.startsWith('Continuation stopped because this batch made no progress.'));
  if (crawlRecovery && !discoveryIssues.includes(LEGACY_URL_LIMIT_WARNING)) discoveryIssues.push(LEGACY_URL_LIMIT_WARNING);
  if (inspectionResourceRecovery?.unresolvedResources && !discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING)) discoveryIssues.push(INSPECTION_RESOURCE_HISTORY_WARNING);
  return {
    version: 1, sessionId: value.sessionId, batch: value.batch, startUrl, origin, basePath,
    audited: [...audited], processedOther: [...processed.values()], pending: [...pending], pendingResources: [...pendingResources], checkedResources: [...checkedResources], pendingSitemaps: [...pendingSitemaps], reviewedSitemaps: [...reviewedSitemaps],
    discoveryComplete: value.discoveryComplete && !pending.size && !pendingSitemaps.size && !omitted.size && !linkOnlyChecked.size && !discoveryIssues.length && !crawlRecovery,
    discoveryIssues,
    // Preserve new compact totals, deriving them from validated identities so
    // an imported scalar cannot conceal unavailable pages. Older checkpoints
    // without these fields keep their original shape for compatibility.
    ...(value.unavailable !== undefined || value.nonHtml !== undefined ? { unavailable, nonHtml } : {}),
    ...(crawlRecovery ? { crawlRecovery } : {}),
    ...(inspectionResourceRecovery ? { inspectionResourceRecovery } : {}),
    ...(inspectionPolicy ? { inspectionPolicy, inspectionGroups, inspection, omitted: [...omitted], linkOnlyPending: [...linkOnlyPending], linkOnlyChecked: [...linkOnlyChecked] } : {}),
    counts: { audited: audited.size, processedOther: processed.size, pending: pending.size, ...(checkedResources.size ? { checkedResources: checkedResources.size } : {}), ...(omitted.size ? { omitted: omitted.size } : {}), known: audited.size + processed.size + pending.size + checkedResources.size + omitted.size },
    // A saved queue remains manually resumable. Automatic runners separately
    // compare progress and stop after a batch that did not advance.
    canContinue: Boolean(pending.size || pendingSitemaps.size),
  };
}

/** Older discovery reports can start a continuation without importing their bodies. */
export function continuationFromReport(input) {
  if (input?.version === 1 && input?.sessionId && input?.pending) return validateContinuation(input);
  if (input?.kind === 'crawl-checkpoint') {
    if (input.schemaVersion !== 1) throw new Error('Unsupported saved crawl checkpoint.');
    return validateContinuation(input.checkpoint, input.current ?? null);
  }
  const report = input?.kind === 'comparison' ? input.current : input;
  const saved = report?.savedCrawl ?? input?.savedCrawl;
  if (saved) {
    if (saved.version !== 1 || typeof saved.sessionId !== 'string' || !Number.isInteger(saved.latestBatch) || saved.latestBatch < 1) throw new Error('Unsupported saved crawl bundle.');
    if (!saved.checkpoint) throw new Error('This saved crawl has no resume checkpoint. Open the latest checkpoint.json file.');
    if (!report || report.kind !== 'scan') throw new Error('The saved crawl must include a scan report.');
    const checkpoint = validateContinuation(saved.checkpoint, { startUrl: report.startUrl, basePath: report.config?.basePath ?? report.crawlProgress?.basePath ?? '/' });
    const origin = new URL(normalizeHttpUrl(report.effectiveOrigin ?? report.startUrl)).origin;
    if (checkpoint.sessionId !== saved.sessionId || checkpoint.batch !== saved.latestBatch || checkpoint.origin !== origin) throw new Error('The saved crawl checkpoint does not match the report session, batch, or origin.');
    if (report.crawlProgress && (report.crawlProgress.sessionId !== checkpoint.sessionId || report.crawlProgress.batch > checkpoint.batch)) throw new Error('The displayed batch does not belong to the saved crawl checkpoint.');
    return checkpoint;
  }
  if (report?.continuation) return validateContinuation(report.continuation);
  if (report?.crawlProgress || report?.discovery?.inventoryScope === 'batch') throw new Error('This saved batch omits the full remaining queue. Continue with the session checkpoint.json file or its latest saved checkpoint.');
  if (!report || !Array.isArray(report.discovery?.pages) || !Array.isArray(report.discovery?.sitemaps)) throw new Error('This report has no complete pending-page inventory. Start a fresh scan.');
  const startUrl = normalizeHttpUrl(report.startUrl), origin = new URL(report.effectiveOrigin ?? startUrl).origin;
  const basePath = scopePath(report.config?.basePath ?? '/');
  const inScope = value => { const url = new URL(value); return url.origin === origin && (url.pathname.startsWith(basePath) || url.pathname === basePath.slice(0, -1)); };
  const audited = new Set(), other = new Map(), pending = new Set(), issues = new Set();
  for (const page of report.pages ?? []) {
    const url = normalizeHttpUrl(page.url), final = normalizeHttpUrl(page.finalUrl ?? page.url);
    if (page.parseState === 'complete' && page.seo?.version === 1 && page.status >= 200 && page.status < 300 && inScope(final) && !page.evidenceTruncated) {
      audited.add(final);
      if (url !== final) other.set(url, { url, state: 'redirect-alias', reason: `Audited as ${final}` });
    }
  }
  for (const row of report.discovery.pages) {
    const url = normalizeHttpUrl(row.url);
    if (!inScope(url) || audited.has(url) || other.has(url)) continue;
    if (row.state === 'unvisited' || row.state === 'audited' || RETRY_REASONS.has(row.reason)) pending.add(url);
    else other.set(url, { url, state: row.state === 'not-html' ? 'not-html' : 'unavailable', reason: String(row.reason || row.state) });
  }
  const pendingSitemaps = new Set(), reviewedSitemaps = new Set();
  for (const map of report.discovery.sitemaps) {
    const url = normalizeHttpUrl(map.url);
    if (new URL(url).origin !== origin) { issues.add(`A declared sitemap is outside the crawl origin: ${url}`); continue; }
    if (SITEMAP_RETRY_REASONS.has(map.reason)) pendingSitemaps.add(url);
    else if (['read', 'missing'].includes(map.state)) {
      reviewedSitemaps.add(url);
      if (map.reason && !/^http-(404|410)$/u.test(map.reason)) issues.add(`Sitemap discovery was limited at ${url}: ${map.reason}.`);
    } else issues.add(`Sitemap discovery was limited at ${url}: ${map.reason || map.state}.`);
  }
  if (!report.config?.discoverSitemaps && !report.discovery?.sitemaps.length) issues.add('The original scan did not discover pages from sitemaps.');
  const canContinue = Boolean(pending.size || pendingSitemaps.size);
  return validateContinuation({
    version: 1, sessionId: newSessionId(), batch: 1, startUrl, origin, basePath,
    audited: [...audited], processedOther: [...other.values()], pending: [...pending], pendingSitemaps: [...pendingSitemaps], reviewedSitemaps: [...reviewedSitemaps],
    discoveryComplete: !canContinue && !issues.size, discoveryIssues: [...issues], canContinue,
  });
}
