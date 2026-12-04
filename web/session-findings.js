// A result page is a small view over the saved reports, not another copy of
// every report or of the crawl checkpoint. The caller supplies the complete
// (small) batch metadata index and reads reports from its existing store.
const CATEGORIES = new Set(['seo', 'accessibility', 'usability']);
const MAX_PAGE_SIZE = 200;
const list = value => Array.isArray(value) ? value : [];
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const stripHash = value => typeof value === 'string' ? value.split('#')[0] : '';
const SEARCH_POSITION_LIMIT = 32;
const searchCaches = new WeakMap();

/** Keep small search positions between pages, never report bodies or findings. */
export function createSessionFindingsCache() {
  const cache = Object.freeze({});
  searchCaches.set(cache, null);
  return cache;
}

function searchCacheFor(cache, { batches, query, category, matches, matchKey }) {
  if (cache == null) return null;
  if (!searchCaches.has(cache)) throw new TypeError('Invalid finding search cache.');
  // A caller that recreates its matcher per render can name the matching
  // context (for example its display language). Otherwise function identity
  // ensures that a different custom matcher cannot reuse old positions.
  const matcher = matchKey === undefined ? matches : matchKey;
  let current = searchCaches.get(cache);
  if (!current || current.batches !== batches || current.query !== query || current.category !== category || current.matcher !== matcher) {
    current = { batches, query, category, matcher, positions: new Map(), metadataCountsReliable: true };
    searchCaches.set(cache, current);
  }
  return current;
}

function rememberSearchPosition(cache, position) {
  if (!cache) return;
  cache.positions.delete(position.matched);
  cache.positions.set(position.matched, position);
  while (cache.positions.size > SEARCH_POSITION_LIMIT) cache.positions.delete(cache.positions.keys().next().value);
}

export function isImprovementFinding(finding) {
  return !!finding && (CATEGORIES.has(finding.category) || typeof finding.rule === 'string' && finding.rule.startsWith('seo-'));
}

export function findingCategory(finding) {
  if (finding?.rule === 'check-unverified') return 'unknown';
  return CATEGORIES.has(finding?.category) ? finding.category : typeof finding?.rule === 'string' && finding.rule.startsWith('seo-') ? 'seo' : 'links';
}

function abortError() {
  const error = new Error('Finding search was cancelled.');
  error.name = 'AbortError';
  return error;
}

function checkAbort(signal) { if (signal?.aborted) throw abortError(); }

async function abortable(value, signal) {
  if (signal?.aborted) {
    Promise.resolve(value).catch(() => {});
    throw abortError();
  }
  if (!signal) return value;
  let onAbort;
  try {
    return await Promise.race([
      value,
      new Promise((_, reject) => {
        onAbort = () => reject(abortError());
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) onAbort();
      }),
    ]);
  } finally { signal.removeEventListener('abort', onAbort); }
}

function scanOf(value) {
  const report = value?.report ?? value;
  const scan = report?.kind === 'comparison' ? report.current : report;
  if (!scan || scan.schemaVersion !== 1 || scan.kind !== 'scan' || typeof scan.startUrl !== 'string' ||
      !Array.isArray(scan.findings) || !Array.isArray(scan.references) || !Array.isArray(scan.checks)) return null;
  const valid = finding => !!finding && typeof finding === 'object' &&
    ['rule', 'sourceUrl', 'targetUrl', 'title', 'detail', 'fix'].every(key => typeof finding[key] === 'string') &&
    ['error', 'warning', 'info'].includes(finding.severity) &&
    Array.isArray(finding.evidenceIds) && finding.evidenceIds.every(id => typeof id === 'string') &&
    (finding.relatedPages === undefined || Array.isArray(finding.relatedPages) && finding.relatedPages.every(url => typeof url === 'string')) &&
    (finding.observations === undefined || Array.isArray(finding.observations) && finding.observations.every(item => item && typeof item === 'object' && typeof item.sourceUrl === 'string'));
  return scan.findings.every(valid) ? scan : null;
}

function metadataIndex(batches) {
  if (!Array.isArray(batches)) throw new TypeError('A complete batch metadata index is required.');
  const byBatch = new Map();
  for (const item of batches) {
    if (!Number.isSafeInteger(item?.batch) || item.batch < 1) throw new TypeError('Invalid saved batch number.');
    if (byBatch.has(item.batch)) throw new TypeError('Duplicate saved batch number.');
    // Copy only what the query needs. A running crawl may replace the caller's
    // metadata while this snapshot is being searched.
    byBatch.set(item.batch, { batch: item.batch, improvements: count(item.improvements) });
  }
  return [...byBatch.values()].sort((a, b) => a.batch - b.batch);
}

function defaultMatches(finding, query) {
  return [finding.rule, finding.category, finding.title, finding.detail, finding.fix,
    finding.sourceUrl, finding.targetUrl, ...list(finding.relatedPages)]
    .filter(value => typeof value === 'string').join(' ').toLowerCase().includes(query);
}

function compactConfig(config, rows) {
  const result = {};
  for (const key of ['startUrl', 'basePath', 'maxPages', 'maxChecks', 'concurrency', 'timeoutMs',
    'maxHtmlBytes', 'maxRedirects', 'checkExternal', 'allowPrivate', 'respectRobots', 'discoverSitemaps']) {
    if (['string', 'number', 'boolean'].includes(typeof config?.[key])) result[key] = config[key];
  }
  const keys = new Set(rows.map(row => row.finding.stableKey));
  result.criticalLinks = list(config?.criticalLinks)
    .filter(rule => rule && keys.has(`critical-link-missing|${rule.id}`))
    .map(rule => {
      const retained = {};
      for (const key of ['id', 'label', 'sourcePath', 'destination', 'minOccurrences']) {
        if (['string', 'number', 'boolean'].includes(typeof rule[key])) retained[key] = rule[key];
      }
      return retained;
    });
  // seedUrls may contain 50,000 identities. They are discovery input, not
  // evidence for a displayed finding, and must not survive through row.scan.
  return result;
}

// Keep only evidence needed by findings on this result page. Holding a raw
// report on each row could retain fifty large reports for fifty result rows.
function retainPageEvidence(scan, rows) {
  if (!rows.length) return;
  const ids = new Set(rows.flatMap(row => list(row.finding.evidenceIds)));
  const targets = new Set(rows.map(row => stripHash(row.finding.targetUrl)));
  const context = {
    schemaVersion: scan.schemaVersion ?? 1, kind: 'scan', toolVersion: scan.toolVersion,
    startUrl: scan.startUrl, effectiveOrigin: scan.effectiveOrigin,
    startedAt: scan.startedAt, finishedAt: scan.finishedAt,
    config: compactConfig(scan.config, rows), coverage: scan.coverage,
    findings: rows.map(row => row.finding),
    references: list(scan.references).filter(reference => ids.has(reference.id)),
    checks: list(scan.checks).filter(check => targets.has(stripHash(check.requestedUrl)) || targets.has(stripHash(check.finalUrl))),
    pages: [], evidenceOnly: true,
  };
  for (const row of rows) row.scan = context;
}

/**
 * Read a page of improvement findings across ALL supplied saved batches.
 *
 * readBatch(batchNumber, {signal}) may return a scan, a comparison, or a saved
 * {report} record. entries preserve each finding's original index and batch.
 * matches(finding, scan) is used for nonempty text queries, after the category
 * filter; a UI can match its translated titles and explanations there.
 *
 * With no text/category filter, valid metadata supplies the exact recorded
 * total and lets the query skip reports before/after this page. Invalid or
 * missing counts fall back to a one-report-at-a-time search. Filtered queries
 * stop after offset + limit + 1 matches, so total is a LOWER BOUND until the
 * end is reached. Missing/invalid report records make totalExact false. Reader
 * exceptions propagate: a failed database must not be retried for every batch.
 * Missing reports leave explicit gaps in an unfiltered metadata-ranked page;
 * nextOffset still advances past that page, so missing records cannot create a
 * retry loop or shift later findings into duplicate pages. A count mismatch
 * falls back to streaming, whose offsets refer to available matches.
 * Persist metadataCountsReliable === false for this metadata snapshot and pass
 * ignoreMetadataCounts: true on later pages. That keeps all pages in the same
 * coordinate system after a mismatch, including when earlier batches are
 * skipped by a later offset.
 *
 * cache from createSessionFindingsCache() can be reused while the supplied
 * batches array is one immutable saved-history snapshot. It remembers at most
 * 32 positions for filtered/streaming pagination, so advancing does not reread
 * all earlier reports. Changing the snapshot, query, category, or matching
 * context clears those positions. matchKey identifies a custom matcher's
 * context when the caller recreates the function on every render.
 */
export async function querySessionFindings({
  batches, readBatch, offset = 0, limit = 50, query = '', category = 'all',
  signal, onProgress, matches, ignoreMetadataCounts = false, cache, matchKey,
} = {}) {
  if (typeof readBatch !== 'function') throw new TypeError('A saved-report reader is required.');
  if (!Number.isSafeInteger(offset) || offset < 0) throw new RangeError('Invalid finding offset.');
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) throw new RangeError(`Finding page size must be between 1 and ${MAX_PAGE_SIZE}.`);
  if (!Number.isSafeInteger(offset + limit)) throw new RangeError('Invalid finding page boundary.');
  if (category !== 'all' && !CATEGORIES.has(category)) throw new RangeError('Invalid improvement category.');
  if (matches != null && typeof matches !== 'function') throw new TypeError('Invalid finding matcher.');
  if (typeof ignoreMetadataCounts !== 'boolean') throw new TypeError('Invalid metadata count policy.');
  const index = metadataIndex(batches), textQuery = String(query ?? '').trim().toLowerCase();
  const searchCache = searchCacheFor(cache, { batches, query: textQuery, category, matches, matchKey });
  const plain = !textQuery && category === 'all';
  const metadataTotal = index.every(item => item.improvements !== null)
    ? index.reduce((sum, item) => sum + item.improvements, 0) : null;
  let metadataCountsReliable = !ignoreMetadataCounts && metadataTotal !== null && Number.isSafeInteger(metadataTotal) && searchCache?.metadataCountsReliable !== false;
  const expectedCounts = new Map(index.map(item => [item.batch, item.improvements]));
  let scannedBatches = 0;
  const scanned = new Set(), missing = new Set();
  const notify = (batch, total, totalExact) => {
    checkAbort(signal);
    onProgress?.({ currentBatch: batch, scannedBatches, totalBatches: index.length,
      total, totalExact, missingBatches: [...missing] });
  };
  const read = async batch => {
    checkAbort(signal);
    let scan;
    try { scan = scanOf(await abortable(readBatch(batch, { signal }), signal)); }
    catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw abortError();
      throw error;
    }
    checkAbort(signal);
    scanned.add(batch); scannedBatches = scanned.size;
    if (!scan) missing.add(batch); else missing.delete(batch);
    if (scan && expectedCounts.get(batch) !== null && scan.findings.reduce((sum, finding) => sum + Number(isImprovementFinding(finding)), 0) !== expectedCounts.get(batch)) metadataCountsReliable = false;
    return scan;
  };
  let yieldedAt = Date.now();
  const yieldBatch = async (force = true) => {
    if (!force && Date.now() - yieldedAt < 8) return;
    await new Promise(resolve => setTimeout(resolve, 0)); checkAbort(signal); yieldedAt = Date.now();
  };

  if (plain && metadataCountsReliable) {
    let position = 0, fallback = false;
    const entries = [];
    for (let itemIndex = 0; itemIndex < index.length; itemIndex++) {
      const item = index[itemIndex];
      checkAbort(signal);
      if (position + item.improvements <= offset) {
        position += item.improvements;
        // Skipping tiny metadata rows does not need a timer per 128 batches.
        // Repeated forced timers made deep pages slow even when
        // only one report actually needed to be read.
        if (itemIndex % 128 === 127) await yieldBatch(false);
        continue;
      }
      if (position >= offset + limit) break;
      if (!item.improvements) continue;
      const scan = await read(item.batch);
      if (!scan) {
        position += item.improvements;
        notify(item.batch, metadataTotal, false); await yieldBatch(); continue;
      }
      let observed = 0;
      const rows = [];
      for (let findingIndex = 0; findingIndex < scan.findings.length; findingIndex++) {
        if (findingIndex % 1024 === 1023) await yieldBatch();
        const finding = scan.findings[findingIndex];
        if (!isImprovementFinding(finding)) continue;
        if (position + observed >= offset && position + observed < offset + limit) rows.push({ batch: item.batch, index: findingIndex, finding });
        observed++;
      }
      if (observed !== item.improvements) { fallback = true; break; }
      retainPageEvidence(scan, rows); entries.push(...rows); position += observed;
      notify(item.batch, metadataTotal, !missing.size);
      await yieldBatch();
    }
    if (!fallback) {
      const hasMore = offset + limit < metadataTotal;
      return { entries, total: metadataTotal, totalExact: !missing.size, hasMore,
        nextOffset: hasMore ? offset + limit : null, scannedBatches, missingBatches: [...missing].sort((a, b) => a - b), metadataCountsReliable };
    }
    // Release the fast-path contexts before replaying the available reports.
    entries.length = 0;
  }

  const entries = [];
  let start = null;
  if (searchCache) {
    for (const position of searchCache.positions.values()) {
      if (position.matched <= offset && (!start || position.matched > start.matched)) start = position;
    }
    for (const batch of start?.missingBatches ?? []) missing.add(batch);
  }
  let matched = start?.matched ?? 0, exhausted = true, nextPosition = null;
  for (let itemIndex = start?.itemIndex ?? 0; itemIndex < index.length; itemIndex++) {
    const item = index[itemIndex];
    checkAbort(signal);
    // When counts are not fully trustworthy, do not treat a zero as proof
    // that this report cannot contain suggestions.
    const scan = await read(item.batch);
    if (!scan) { notify(item.batch, matched, false); await yieldBatch(); continue; }
    const rows = [];
    let stoppedInsideBatch = false;
    for (let findingIndex = itemIndex === start?.itemIndex ? start.findingIndex : 0; findingIndex < scan.findings.length; findingIndex++) {
      if (findingIndex % 1024 === 1023) await yieldBatch();
      const finding = scan.findings[findingIndex];
      if (!isImprovementFinding(finding) || category !== 'all' && findingCategory(finding) !== category) continue;
      if (textQuery && !(matches ? matches(finding, scan) : defaultMatches(finding, textQuery))) continue;
      matched++;
      if (matched > offset && entries.length + rows.length < limit) rows.push({ batch: item.batch, index: findingIndex, finding });
      if (matched > offset + limit) {
        stoppedInsideBatch = findingIndex + 1 < scan.findings.length;
        // The lookahead match is the first row of the next page. Resume just
        // before it, preserving counts and missing-report evidence, without
        // retaining this report (or any earlier report) in memory.
        nextPosition = { matched: matched - 1, itemIndex, findingIndex, missingBatches: [...missing] };
        break;
      }
    }
    retainPageEvidence(scan, rows); entries.push(...rows);
    if (matched > offset + limit) exhausted = !stoppedInsideBatch && itemIndex + 1 === index.length;
    notify(item.batch, matched, exhausted && itemIndex + 1 === index.length && !missing.size);
    await yieldBatch();
    if (matched > offset + limit) break;
  }
  checkAbort(signal);
  if (searchCache) {
    searchCache.metadataCountsReliable &&= metadataCountsReliable;
    if (nextPosition) rememberSearchPosition(searchCache, nextPosition);
  }
  const hasMore = matched > offset + entries.length;
  return { entries, total: matched, totalExact: exhausted && !missing.size, hasMore,
    nextOffset: hasMore ? offset + entries.length : null, scannedBatches, missingBatches: [...missing].sort((a, b) => a - b), metadataCountsReliable };
}
