import { SEARCH_SIGNAL_RULES, searchSignalContext, searchSignalResult } from './seo-search-signals.mjs';

/** URL identity is scoped to a site; external origins are never discarded. */
export function siteScope(reportOrConfig) {
  const config = reportOrConfig.config ?? reportOrConfig;
  const start = new URL(reportOrConfig.startUrl ?? config.startUrl);
  const origin = new URL(reportOrConfig.effectiveOrigin ?? start.origin).origin;
  let basePath = config.basePath;
  if (basePath === undefined || basePath === null) {
    basePath = start.pathname.endsWith('/') ? start.pathname : start.pathname.slice(0, start.pathname.lastIndexOf('/') + 1);
  }
  basePath = `/${String(basePath).replace(/^\/+|\/+$/gu, '')}`;
  if (basePath !== '/') basePath += '/';
  return { origin, basePath };
}

export function withoutFragment(value) {
  try {
    const url = new URL(value);
    url.hash = '';
    return url.href;
  } catch {
    return String(value);
  }
}

function relativePath(url, scope) {
  if (url.origin !== scope.origin) return null;
  if (scope.basePath === '/') return url.pathname;
  if (url.pathname === scope.basePath.slice(0, -1)) return '';
  if (!url.pathname.startsWith(scope.basePath)) return null;
  return `/${url.pathname.slice(scope.basePath.length)}`;
}

export function canonicalSiteUrl(value, reportOrConfig, { fragment = true } = {}) {
  try {
    const url = new URL(value);
    const relative = relativePath(url, siteScope(reportOrConfig));
    const suffix = `${url.search}${fragment ? url.hash : ''}`;
    if (!fragment) url.hash = '';
    return relative === null ? `external:${url.href}` : `site:${relative}${suffix}`;
  } catch {
    return `invalid:${String(value)}`;
  }
}

export function mapSiteUrl(value, fromReport, toConfigOrReport) {
  const url = new URL(value);
  const relative = relativePath(url, siteScope(fromReport));
  if (relative === null) return url.href;
  const target = siteScope(toConfigOrReport);
  const mappedPath = relative === ''
    ? target.basePath === '/' ? '/' : target.basePath.slice(0, -1)
    : `${target.basePath}${relative.slice(1)}`;
  return `${target.origin}${mappedPath}${url.search}${url.hash}`;
}

export function resolveSitePath(value, reportOrConfig) {
  if (/^https?:\/\//iu.test(String(value))) return new URL(value).href;
  const scope = siteScope(reportOrConfig);
  return new URL(String(value ?? '/').replace(/^\/+/, ''), `${scope.origin}${scope.basePath}`).href;
}

const activeIndexes = new WeakMap();
function createReportIndex(report) {
  const index = {
    checksRequested: new Map(), checksFinal: new Map(), pagesUrl: new Map(), pagesFinal: new Map(),
    refsId: new Map(), refsSource: new Map(), refsTarget: new Map(),
    evaluated: new Set((report.seoAudit?.pagesEvaluated ?? []).map(withoutFragment)),
  };
  const first = (map, key, value, position) => { if (!map.has(key)) map.set(key, { value, position }); };
  const append = (map, key, position) => { if (!map.has(key)) map.set(key, []); map.get(key).push(position); };
  (report.checks ?? []).forEach((check, position) => {
    first(index.checksRequested, withoutFragment(check.requestedUrl), check, position);
    first(index.checksFinal, withoutFragment(check.finalUrl), check, position);
  });
  (report.pages ?? []).forEach((page, position) => {
    first(index.pagesUrl, withoutFragment(page.url), page, position);
    first(index.pagesFinal, withoutFragment(page.finalUrl), page, position);
  });
  (report.references ?? []).forEach((reference, position) => {
    append(index.refsId, reference.id, position);
    append(index.refsSource, withoutFragment(reference.sourceUrl), position);
    append(index.refsTarget, withoutFragment(reference.targetUrl), position);
  });
  return index;
}

/** Index only for one synchronous analysis, so callers may still edit reports. */
export function withReportIndex(report, action) {
  if (activeIndexes.has(report)) return action();
  activeIndexes.set(report, createReportIndex(report));
  try { return action(); } finally { activeIndexes.delete(report); }
}

function earliest(map, keys) {
  let found;
  for (const key of keys) {
    const item = map.get(key);
    if (item && (!found || item.position < found.position)) found = item;
  }
  return found?.value;
}

function referencesAt(report, positions) {
  return [...new Set(positions)].sort((left, right) => left - right).map((position) => report.references[position]);
}

export function referencesTo(report, value) {
  const key = withoutFragment(value), index = activeIndexes.get(report);
  return index ? (index.refsTarget.get(key) ?? []).map((position) => report.references[position])
    : (report.references ?? []).filter((reference) => withoutFragment(reference.targetUrl) === key);
}

function referencesByIds(report, ids) {
  const index = activeIndexes.get(report);
  if (index) return referencesAt(report, [...ids].flatMap((id) => index.refsId.get(id) ?? []));
  return (report.references ?? []).filter((reference) => ids.has(reference.id));
}

export function findCheck(report, value) {
  const key = withoutFragment(value);
  const index = activeIndexes.get(report);
  if (index) return index.checksRequested.get(key)?.value ?? index.checksFinal.get(key)?.value;
  return (report.checks ?? []).find((check) => withoutFragment(check.requestedUrl) === key)
    ?? (report.checks ?? []).find((check) => withoutFragment(check.finalUrl) === key);
}

export function findPage(report, value, check = findCheck(report, value)) {
  const keys = new Set([withoutFragment(value)]);
  if (check?.finalUrl) keys.add(withoutFragment(check.finalUrl));
  const index = activeIndexes.get(report);
  if (index) return earliest(index.pagesUrl, keys) ?? earliest(index.pagesFinal, keys);
  return (report.pages ?? []).find((page) => keys.has(withoutFragment(page.url)))
    ?? (report.pages ?? []).find((page) => keys.has(withoutFragment(page.finalUrl)));
}

export function isSuccessful(check) {
  return Boolean(check && check.outcome === 'ok' && check.status >= 200 && check.status < 300);
}

export function isCompletePage(page) {
  return Boolean(page && page.parseState === 'complete' && page.status >= 200 && page.status < 300);
}

function hasCompleteLinkEvidence(page) {
  return isCompletePage(page) && !page.evidenceTruncated;
}

export function pageReferences(report, page) {
  if (!page) return [];
  const ids = new Set(page.referenceIds ?? []);
  const urls = new Set([withoutFragment(page.url), withoutFragment(page.finalUrl)]);
  const index = activeIndexes.get(report);
  if (index) return referencesAt(report, [
    ...[...ids].flatMap((id) => index.refsId.get(id) ?? []),
    ...[...urls].flatMap((url) => index.refsSource.get(url) ?? []),
  ]);
  return (report.references ?? []).filter((reference) => ids.has(reference.id) || urls.has(withoutFragment(reference.sourceUrl)));
}

/** Redirect locations can replace a fragment; locations without # inherit it. */
function rawFragment(value, check) {
  let hash;
  try { hash = new URL(value).hash.slice(1); } catch { return null; }
  for (const redirect of check?.redirectChain ?? []) {
    if (!String(redirect.location ?? '').includes('#')) continue;
    try { hash = new URL(redirect.location, redirect.url).hash.slice(1); } catch { /* unusable redirect is handled elsewhere */ }
  }
  if (!hash || hash.includes(':~:text=')) return null;
  return hash;
}

export function effectiveFragment(value, check) {
  const hash = rawFragment(value, check);
  if (hash === null) return null;
  // URL percent decoding followed by forgiving UTF-8 matches browser fragment lookup.
  const bytes = new TextEncoder().encode(hash);
  const decoded = [];
  for (let index = 0; index < bytes.length; index++) {
    const pair = String.fromCharCode(bytes[index + 1] ?? 0, bytes[index + 2] ?? 0);
    if (bytes[index] === 37 && /^[0-9a-f]{2}$/iu.test(pair)) {
      decoded.push(Number.parseInt(pair, 16));
      index += 2;
    } else decoded.push(bytes[index]);
  }
  return new TextDecoder().decode(new Uint8Array(decoded));
}

export function hasAnchor(page, value, check) {
  const raw = rawFragment(value, check);
  if (raw === null) return true;
  const decoded = effectiveFragment(value, check);
  // https://html.spec.whatwg.org/multipage/browsing-the-web.html#the-indicated-part-of-the-document
  return (page.ids ?? []).includes(raw) || (page.ids ?? []).includes(decoded) || /^top$/iu.test(decoded);
}

function findingIdentity(finding, report) {
  if (finding.rule === 'critical-link-missing') return finding.stableKey;
  // Seeding an already broken route must not turn an existing 404 into a new error.
  const rule = ['http-error', 'missing-route'].includes(finding.rule) ? 'missing-resource' : finding.rule;
  return `${rule}|${canonicalSiteUrl(finding.targetUrl, report, { fragment: finding.rule === 'missing-anchor' })}`;
}

function expectedAssetTypes(baseline, finding) {
  const ids = new Set(finding.evidenceIds ?? []);
  return new Set(referencesByIds(baseline, ids).map((reference) => reference.kind));
}

function compatibleAssetType(type, kind) {
  const mime = String(type ?? '').split(';', 1)[0].trim().toLowerCase();
  if (kind === 'image') return mime.startsWith('image/');
  if (kind === 'script') return /(?:javascript|ecmascript)$/u.test(mime);
  if (kind === 'stylesheet') return mime === 'text/css';
  return false;
}

function contractResolved(baseline, current, finding) {
  const contract = (baseline.config?.criticalLinks ?? []).find((entry) => `critical-link-missing|${encodeURIComponent(entry.id)}` === finding.stableKey);
  if (!contract) return false;
  const source = mapSiteUrl(resolveSitePath(contract.sourcePath, baseline), baseline, current);
  const destination = mapSiteUrl(resolveSitePath(contract.destination, baseline), baseline, current);
  const page = findPage(current, source);
  if (!hasCompleteLinkEvidence(page)) return false;
  return pageReferences(current, page).filter((reference) => reference.kind === 'link' && reference.targetUrl === destination).length >= Math.max(1, contract.minOccurrences ?? 1);
}

function auditProvesResolved(baseline, current, finding) {
  const audit = current.seoAudit;
  // Older reports and partial reads cannot prove that a newly supported audit passed.
  if (!audit || audit.version !== finding.auditVersion || !audit.rules?.includes(finding.rule)) return false;
  if (SEARCH_SIGNAL_RULES.includes(finding.rule)) {
    if (audit.searchSignalsVersion !== 1) return false;
    const index = activeIndexes.get(current);
    const signals = index ? index.searchSignals ??= searchSignalContext(current) : searchSignalContext(current);
    let url;
    try { url = mapSiteUrl(finding.targetUrl, baseline, current); } catch { return false; }
    return searchSignalResult(signals, finding.rule, url).state === 'pass';
  }
  // A bounded sample of a large duplicate group cannot prove that every old
  // member was rechecked. Keep it unverified when the full membership is absent.
  if (finding.relatedPagesTruncated || finding.relatedPageCount > (finding.relatedPages?.length ?? 0)) return false;
  const evaluated = activeIndexes.get(current)?.evaluated ?? new Set((audit.pagesEvaluated ?? []).map(withoutFragment));
  const sources = [...new Set([finding.sourceUrl || finding.targetUrl, ...(finding.relatedPages ?? [])])];
  if (!sources.length) return false;
  for (const source of sources) {
    let target;
    try { target = mapSiteUrl(source, baseline, current); } catch { return false; }
    const page = findPage(current, target);
    if (!isCompletePage(page) || page.seo?.version !== finding.auditVersion) return false;
    if (!evaluated.has(withoutFragment(page.finalUrl || page.url))) return false;
    // Full HTML can still contain bounded or ambiguous metadata that the
    // cross-page duplicate rule did not compare. Missing output is not a pass.
    const field = finding.rule === 'seo-title-duplicate' ? 'titleElements'
      : finding.rule === 'seo-description-duplicate' ? 'descriptions' : null;
    if (field) {
      const elements = page.seo[field];
      if (!Array.isArray(elements) || elements.length !== 1 || elements[0].textTruncated) return false;
    }
  }
  return true;
}

function targetProvesResolved(baseline, current, finding) {
  if (finding.auditVersion) return auditProvesResolved(baseline, current, finding);
  if (finding.rule === 'critical-link-missing') return contractResolved(baseline, current, finding);
  const target = mapSiteUrl(finding.targetUrl, baseline, current);
  const check = findCheck(current, target);
  if (!isSuccessful(check)) return false;
  const page = findPage(current, target, check);
  switch (finding.rule) {
    case 'http-error':
    case 'server-error':
    case 'redirect-error':
      return true;
    case 'missing-route':
      return isCompletePage(page);
    case 'missing-anchor': {
      return isCompletePage(page) && hasAnchor(page, target, check);
    }
    case 'asset-type-mismatch': {
      const kinds = expectedAssetTypes(baseline, finding);
      return kinds.size > 0 && [...kinds].every((kind) => compatibleAssetType(check.contentType, kind));
    }
    case 'check-unverified':
      return !page || isCompletePage(page) || page.parseState === 'not-html';
    default:
      return false;
  }
}

function referencesProveRemoved(baseline, current, finding) {
  if (finding.auditVersion) return false;
  if (['missing-route', 'critical-link-missing'].includes(finding.rule)) return false;
  const ids = new Set(finding.evidenceIds ?? []);
  const oldReferences = referencesByIds(baseline, ids);
  if (!oldReferences.length) return false;
  const sourceUrls = [...new Set(oldReferences.map((reference) => reference.sourceUrl))];
  const includeFragment = finding.rule === 'missing-anchor';
  const targetKey = canonicalSiteUrl(finding.targetUrl, baseline, { fragment: includeFragment });
  const oldAssetKinds = finding.rule === 'asset-type-mismatch' ? expectedAssetTypes(baseline, finding) : null;
  for (const sourceUrl of sourceUrls) {
    const source = mapSiteUrl(sourceUrl, baseline, current);
    const page = findPage(current, source);
    if (!hasCompleteLinkEvidence(page)) return false;
    const offending = pageReferences(current, page).some((reference) => {
      if (finding.rule === 'asset-type-mismatch' && !oldAssetKinds.has(reference.kind)) return false;
      if (finding.rule === 'missing-anchor' && reference.kind !== 'link') return false;
      return canonicalSiteUrl(reference.targetUrl, current, { fragment: includeFragment }) === targetKey;
    });
    if (offending) return false;
  }
  return true;
}

/** Absence of a finding is not evidence of a fix; require a successful recheck. */
export function compareReports(baseline, current) {
  return withReportIndex(baseline, () => withReportIndex(current, () => compareIndexedReports(baseline, current)));
}

function compareIndexedReports(baseline, current) {
  const delta = { added: [], existing: [], resolved: [], notRechecked: [] };
  const previous = new Map((baseline.findings ?? []).map((finding) => [findingIdentity(finding, baseline), finding]));
  const present = new Set();
  for (const finding of current.findings ?? []) {
    const identity = findingIdentity(finding, current);
    present.add(identity);
    delta[previous.has(identity) ? 'existing' : 'added'].push(finding);
  }
  for (const [identity, finding] of previous) {
    if (present.has(identity)) continue;
    const resolved = targetProvesResolved(baseline, current, finding) || referencesProveRemoved(baseline, current, finding);
    delta[resolved ? 'resolved' : 'notRechecked'].push(finding);
  }
  return delta;
}
