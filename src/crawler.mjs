import { fetchUrl, normalizeHttpUrl, parseRobots } from './network.mjs';
import { extractPage } from './extract.mjs';
import { analyzeReport } from './analyze.mjs';
import { createSeoAudit, withResponseSeo } from './seo.mjs';
import { parseSitemap, robotsSitemaps, SITEMAP_LIMITS } from './sitemap.mjs';
import { createResponseCache } from './network-core.mjs';
import { SCAN_DEFAULTS, SCAN_LIMITS, RESPONSE_CACHE_LIMITS } from './limits.mjs';

const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);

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

function skippedCheck(url, reason, outcome = 'skipped') {
  return { check: { requestedUrl: url, finalUrl: null, status: null, contentType: null, outcome, reason, redirectChain: [] }, body: '', truncated: false };
}

/** A bounded, HTTP-only crawl. No browser, user cookies, or remote analysis APIs. */
export async function scanSite(input, { signal, onProgress } = {}) {
  const config = normalizeConfig(input);
  const startedAt = new Date().toISOString();
  let effectiveOrigin = new URL(config.startUrl).origin;
  const initialScope = { origin: effectiveOrigin, basePath: config.basePath };
  const checks = new Map();
  const pages = new Map();
  const references = new Map();
  const requests = new Map();
  const responseCache = createResponseCache(RESPONSE_CACHE_LIMITS);
  const releasedBodies = new WeakSet();
  const robotsCache = new Map();
  const tasks = new Map();
  const knownUrls = new Set([config.startUrl]);
  const queues = [[], [], []];
  const queueHeads = [0, 0, 0];
  let queuedTasks = 0;
  const candidates = new Map();
  const discovery = { version: 1, method: config.discoverSitemaps ? 'links+sitemaps' : 'links', status: 'complete', pages: [], sitemaps: [], excluded: [], counts: {}, notes: [] };
  let discoveryLimited = false;
  const discoveryNote = (message) => { if (!discovery.notes.includes(message)) discovery.notes.push(message); };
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
      ...extra }); } catch { /* observational callback */ }
  };
  const withinScope = (value) => {
    const url = new URL(value);
    return url.origin === effectiveOrigin && (url.pathname.startsWith(config.basePath) || url.pathname === config.basePath.slice(0, -1));
  };

  async function robotsData(origin) {
    if (!robotsCache.has(origin)) {
      robotsCache.set(origin, (async () => {
        const result = await fetchUrl(`${origin}/robots.txt`, {
          allowPrivate: config.allowPrivate, timeoutMs: config.timeoutMs,
          maxBytes: 512000, maxRedirects: 5, signal, readMode: 'text', responseCache,
        });
        const status = result.check.status;
        if (status >= 400 && status < 500) return { test: () => true, sitemaps: [] };
        if (result.check.outcome === 'ok') return { test: parseRobots(result.body), sitemaps: robotsSitemaps(result.body) };
        return { reason: signal?.aborted ? 'cancelled' : `robots-unavailable:${result.check.reason ?? 'no-response'}` };
      })());
    }
    return robotsCache.get(origin);
  }

  async function robotsPolicy(urlString) {
    if (!config.respectRobots) return { allowed: true };
    const policy = await robotsData(new URL(urlString).origin);
    if (policy.reason) return { allowed: false, reason: policy.reason };
    return policy.test(urlString) ? { allowed: true } : { allowed: false, reason: 'robots-disallowed' };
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

  function getCheck(url, { requireBody = false } = {}) {
    const existing = requests.get(url);
    if (existing) return existing.then((result) => {
      if (requireBody && releasedBodies.has(result) && !pages.has(url)) {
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
      promise = fetchUrl(url, {
        allowPrivate: config.allowPrivate, timeoutMs: config.timeoutMs,
        maxBytes: config.maxHtmlBytes, maxRedirects: config.maxRedirects,
        signal, readMode: 'html', responseCache, beforeRequest: robotsPolicy,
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

  function enqueue(value, asPage = false, source = 'link') {
    let url;
    try { url = normalizeHttpUrl(value); } catch { return; }
    if (!knownUrls.has(url)) {
      if (knownUrls.size >= SCAN_LIMITS.knownUrls) {
        discoveryLimited = true;
        discoveryNote('The discovered-URL record limit was reached. Additional URLs were not retained or followed.');
        return;
      }
      knownUrls.add(url);
    }
    if (new URL(url).origin !== effectiveOrigin && !config.checkExternal) { recordExternal(url); return; }
    asPage = asPage && withinScope(url);
    if (asPage) candidate(url, source);
    if (pages.has(url) || (tasks.has(url) && (!asPage || tasks.get(url).page))) return;
    const existing = tasks.get(url);
    const priority = asPage ? ['baseline', 'contract'].includes(source) ? 0 : 1 : 2;
    if (existing && !existing.done) {
      existing.page ||= asPage;
      if (priority < existing.priority) {
        existing.priority = priority;
        if (!existing.started) queues[priority].push(existing);
      }
      return;
    }
    const task = { url, page: asPage, priority, done: false, started: false };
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
        task.started = true; queuedTasks--;
        if (queueHeads[priority] > 1024 && queueHeads[priority] * 2 > queue.length) {
          queue.splice(0, queueHeads[priority]); queueHeads[priority] = 0;
        }
        return task;
      }
      queues[priority] = []; queueHeads[priority] = 0;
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
    if (url !== config.startUrl && successful && check.finalUrl && !withinScope(check.finalUrl)) return;
    // An <a> can point to a video, image, PDF, or download. Charge the page
    // budget only after the response is known, rather than guessing by its URL.
    if (url !== config.startUrl && successful && !html) return;
    // An unrequested URL is retained in checks; it must not take a page slot
    // from an HTML response that is still arriving in another worker.
    if (url !== config.startUrl && ['check-limit', 'cancelled'].includes(check.reason)) return;
    // No await separates this guard from pages.set, so concurrent responses
    // cannot reserve more HTML/unavailable pages than the configured maximum.
    if (pages.size >= config.maxPages) { coverage.pageLimitReached = true; return; }
    let parseState = successful && html ? (result.truncated ? 'truncated' : check.outcome === 'ok' ? 'complete' : 'unavailable') : successful ? 'not-html' : 'unavailable';
    let extracted = { title: '', ids: [], references: [] };
    if (parseState === 'complete') {
      try { extracted = extractPage(result.body, { url: check.finalUrl ?? url }); }
      catch { parseState = 'unavailable'; note(`HTML could not be parsed: ${url}`); }
    }
    const retainedReferences = [];
    for (const reference of extracted.references) {
      if (references.has(reference.id) || references.size < SCAN_LIMITS.references) {
        references.set(reference.id, reference); retainedReferences.push(reference);
      } else {
        discoveryLimited = true;
        coverage.referenceLimitReached = true;
        discoveryNote('The evidence-record limit was reached. Some links in fetched pages were not retained or followed; the site-wide link check is incomplete.');
      }
    }
    pages.set(url, {
      url, finalUrl: check.finalUrl ?? url, status: check.status,
      title: extracted.title, parseState, ids: extracted.ids,
      ...(extracted.seo ? { seo: withResponseSeo(extracted.seo, check) } : {}),
      referenceIds: retainedReferences.map((reference) => reference.id),
      ...(retainedReferences.length !== extracted.references.length ? { evidenceTruncated: true, referenceCount: extracted.references.length } : {}),
    });
    if (parseState === 'complete' && extracted.seo?.version === 1) auditedPages++;
    for (const reference of retainedReferences) enqueue(reference.targetUrl, reference.kind === 'link');
    emit('crawling', { url });
  }

  async function discoverSitemaps() {
    if (!config.discoverSitemaps || signal?.aborted) return;
    const pending = [], known = new Set();
    let documents = 0, locations = 0, readDocuments = 0;
    const add = (value, source, parentUrl = null) => {
      let url;
      try { url = normalizeHttpUrl(value); } catch {
        discovery.excluded.push({ url: String(value), kind: 'sitemap', sourceUrl: parentUrl, reason: 'invalid-url' });
        const parent = discovery.sitemaps.find((record) => record.url === parentUrl);
        if (parent) { parent.invalidEntries = (parent.invalidEntries ?? 0) + 1; parent.reason = 'invalid-sitemap-entries'; }
        else discoveryNote(`A Sitemap directive in robots.txt contains an invalid absolute HTTP(S) URL: ${String(value).slice(0, 300)}.`);
        discoveryLimited = true; return;
      }
      if (known.has(url)) return;
      known.add(url);
      const record = { url, source, ...(parentUrl ? { parentUrl } : {}), state: 'skipped', status: null, urlsFound: 0, reason: null };
      discovery.sitemaps.push(record);
      if (new URL(url).origin !== effectiveOrigin) {
        record.reason = 'outside-origin'; discoveryLimited = true;
        discovery.excluded.push({ url, kind: 'sitemap', sourceUrl: parentUrl, reason: 'outside-origin' });
      } else pending.push(record);
    };
    const policy = await robotsData(effectiveOrigin);
    for (const value of (policy.sitemaps ?? []).slice(0, SITEMAP_LIMITS.locations)) add(value, 'robots');
    if ((policy.sitemaps?.length ?? 0) > SITEMAP_LIMITS.locations) { discoveryLimited = true; discoveryNote('The sitemap URL discovery limit was reached while reading robots.txt.'); }
    if (!pending.length) add(`${effectiveOrigin}/sitemap.xml`, 'default');
    while (pending.length) {
      const record = pending.shift();
      if (signal?.aborted || documents >= SITEMAP_LIMITS.documents || locations >= SITEMAP_LIMITS.locations || checksPerformed >= config.maxChecks) {
        record.reason = signal?.aborted ? 'cancelled' : documents >= SITEMAP_LIMITS.documents ? 'sitemap-document-limit' : locations >= SITEMAP_LIMITS.locations ? 'sitemap-url-limit' : 'check-limit';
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
      if (record.source === 'default' && [404, 410].includes(result.check.status)) {
        record.state = 'missing'; record.reason = `http-${result.check.status}`;
      } else if (result.check.outcome !== 'ok') {
        record.state = result.check.reason === 'robots-disallowed' ? 'blocked' : 'unverified';
        record.reason = result.check.reason ?? 'no-response'; discoveryLimited = true;
      } else {
        try {
          const parsed = parseSitemap(result.body, { maxLocations: SITEMAP_LIMITS.locations - locations });
          record.kind = parsed.kind; record.state = 'read'; record.urlsFound = parsed.locationsFound; record.invalidEntries = parsed.invalidEntries;
          readDocuments++; sitemapsRead++; locations += parsed.locations.length;
          if (parsed.limitReached || parsed.invalidEntries) {
            discoveryLimited = true;
            record.reason = parsed.limitReached ? 'sitemap-url-limit' : 'invalid-sitemap-entries';
          }
          for (const value of parsed.locations) {
            if (parsed.kind === 'sitemapindex') { add(value, 'index', record.url); continue; }
            let url;
            try { url = normalizeHttpUrl(value); } catch {
              discovery.excluded.push({ url: value, kind: 'page', sourceUrl: record.url, reason: 'invalid-url' });
              record.invalidEntries = (record.invalidEntries ?? 0) + 1; record.reason = 'invalid-sitemap-entries';
              discoveryLimited = true; continue;
            }
            if (!withinScope(url)) {
              discovery.excluded.push({ url, kind: 'page', sourceUrl: record.url, reason: new URL(url).origin !== effectiveOrigin ? 'outside-origin' : 'outside-path' });
              continue;
            }
            enqueue(url, true, 'sitemap');
          }
        } catch (error) {
          record.state = record.source === 'default' && error.reason === 'not-sitemap' ? 'missing' : 'invalid';
          record.reason = error.reason ?? 'invalid-sitemap-xml';
          if (record.state !== 'missing') discoveryLimited = true;
        }
      }
      emit('discovering', { url: record.url, message: 'Sitemap discovery updated.' });
      if (!pending.length && !readDocuments && !known.has(`${effectiveOrigin}/sitemap.xml`)) add(`${effectiveOrigin}/sitemap.xml`, 'default');
    }
    for (const record of discovery.sitemaps) {
      if (!['read', 'missing'].includes(record.state) || record.reason === 'sitemap-url-limit' || record.reason === 'invalid-sitemap-entries') discoveryNote(`Sitemap discovery was limited at ${record.url}: ${record.reason ?? record.state}.`);
    }
  }

  emit('starting', { url: config.startUrl });
  const entry = await getCheck(config.startUrl, { requireBody: true });
  if (entry.check.finalUrl && entry.check.status !== null) {
    effectiveOrigin = new URL(entry.check.finalUrl).origin;
    if (input.basePath == null && initialScope.basePath !== '/') config.basePath = directory(new URL(entry.check.finalUrl).pathname);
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
  candidate(config.startUrl, 'entry');
  await processPage(config.startUrl, entry);
  releaseBody(entry);
  await discoverSitemaps();

  await new Promise((resolve) => {
    let active = 0;
    const pump = () => {
      while (active < config.concurrency && queuedTasks) {
        const task = takeTask();
        if (!task) break;
        active += 1;
        (async () => {
          const result = await getCheck(task.url, { requireBody: task.page });
          try { if (task.page) await processPage(task.url, result); }
          finally { releaseBody(result); }
        })().catch(() => {
          storeResult(task.url, skippedCheck(task.url, 'internal-error', 'unverified'));
          note(`A URL could not be processed: ${task.url}`);
        }).finally(() => { task.done = true; active -= 1; pump(); });
      }
      if (!active && !queuedTasks) resolve();
    };
    pump();
  });

  discovery.pages = [...candidates].map(([url, sources]) => {
    const page = pages.get(url), check = checks.get(url);
    let state = 'unvisited', reason = check?.reason ?? null;
    if (page?.parseState === 'complete' && page.seo?.version === 1) { state = 'audited'; reason = null; }
    else if (['cancelled', 'check-limit'].includes(reason)) state = 'unvisited';
    else if (check?.finalUrl && check.status >= 200 && check.status < 300 && url !== config.startUrl && !withinScope(check.finalUrl)) { state = 'unavailable'; reason = 'redirect-outside-scope'; }
    else if (page?.parseState === 'not-html' || (check?.status >= 200 && check.status < 300 && !HTML_TYPES.has(check.contentType))) { state = 'not-html'; reason = 'non-html'; }
    else if (page && page.parseState !== 'complete') { state = 'unavailable'; reason ||= page.parseState === 'truncated' ? 'body-limit' : 'html-unavailable'; }
    else if (check?.outcome === 'ok') reason = 'page-limit';
    else if (check && !['check-limit', 'cancelled'].includes(reason)) { state = 'unavailable'; reason ||= check.outcome; }
    else reason ||= signal?.aborted ? 'cancelled' : 'not-visited';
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
    excluded: discovery.excluded.length,
  };
  discovery.counts.pagesRemaining = discovery.counts.pagesUnvisited + discovery.counts.pagesUnavailable;

  coverage.cancelled = Boolean(signal?.aborted);
  coverage.pagesFetched = pages.size;
  coverage.checksPerformed = checksPerformed;
  coverage.skipped = [...checks.values()].filter((check) => check.outcome === 'skipped').length;
  coverage.unverified = [...checks.values()].filter((check) => check.outcome === 'unverified').length;
  const meaningfulSkips = [...checks.values()].some((check) => check.outcome === 'skipped' && check.reason !== 'external-not-checked');
  coverage.complete = !discoveryLimited && !coverage.cancelled && !coverage.pageLimitReached && !coverage.checkLimitReached && !coverage.unverified && !meaningfulSkips &&
    ![...pages.values()].some((page) => page.parseState === 'truncated' || (page.parseState === 'unavailable' && page.status >= 200 && page.status < 300));
  if (![...pages.values()].some((page) => page.parseState === 'complete')) {
    coverage.complete = false;
    note('No successful HTML page was completely read, so site navigation could not be inspected.');
  }
  if (coverage.cancelled) note('The scan was cancelled. Results include only checks completed before cancellation.');
  if (coverage.pageLimitReached) note('The page limit was reached. Additional destinations may have been checked without parsing their HTML.');
  if (coverage.checkLimitReached) note('The URL-check limit was reached. Some discovered destinations were not checked.');
  if (checks.size && [...checks.values()].some((check) => check.reason?.startsWith('robots-'))) note('Some URLs could not be checked under the site’s robots.txt policy.');
  if (!config.checkExternal) note('External destinations were listed but not checked.');
  discoveryNote('Discovery follows served HTML links and same-origin XML sitemaps within the chosen path. Unlinked URLs absent from sitemaps and JavaScript-only navigation cannot be discovered by this HTTP scan.');
  for (const message of discovery.notes) note(message);
  discovery.status = coverage.cancelled ? 'cancelled' : !coverage.complete || discovery.counts.pagesRemaining ? 'limited' : 'complete';
  note('Checks use server-delivered HTML and HTTP responses. JavaScript is not executed.');
  const report = {
    schemaVersion: 1, kind: 'scan', toolVersion: '0.5.0',
    startUrl: config.startUrl, effectiveOrigin, startedAt, finishedAt: new Date().toISOString(), config,
    pages: [...pages.values()].sort((a, b) => a.url.localeCompare(b.url)),
    checks: [...checks.values()].sort((a, b) => a.requestedUrl.localeCompare(b.requestedUrl)),
    references: [...references.values()].sort((a, b) => a.id.localeCompare(b.id)), findings: [], coverage, discovery,
  };
  report.seoAudit = createSeoAudit(report);
  report.findings = analyzeReport(report);
  emit('done', { findings: report.findings.length, message: coverage.complete ? 'Scan completed.' : 'Scan completed with limited coverage.' });
  return report;
}
