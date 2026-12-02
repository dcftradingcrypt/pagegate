import { fetchUrl, normalizeHttpUrl, parseRobots } from './network.mjs';
import { extractPage } from './extract.mjs';
import { analyzeReport } from './analyze.mjs';
import { createSeoAudit, withResponseSeo } from './seo.mjs';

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
  if (!Array.isArray(input.seedUrls ?? []) || (input.seedUrls ?? []).length > 5000) throw new TypeError('seedUrls must be an array of at most 5000 URLs.');
  for (const name of ['checkExternal', 'allowPrivate', 'respectRobots']) {
    if (input[name] != null && typeof input[name] !== 'boolean') throw new TypeError(`${name} must be a boolean.`);
  }
  return {
    startUrl,
    basePath: basePath(input.basePath, startUrl),
    maxPages: integer(input.maxPages, 40, 1, 500, 'maxPages'),
    maxChecks: integer(input.maxChecks, 400, 1, 3000, 'maxChecks'),
    concurrency: integer(input.concurrency, 4, 1, 16, 'concurrency'),
    timeoutMs: integer(input.timeoutMs, 8000, 50, 60000, 'timeoutMs'),
    maxHtmlBytes: integer(input.maxHtmlBytes, 2000000, 128, 10000000, 'maxHtmlBytes'),
    maxRedirects: integer(input.maxRedirects, 8, 0, 16, 'maxRedirects'),
    checkExternal: input.checkExternal ?? false,
    allowPrivate: input.allowPrivate ?? false,
    respectRobots: input.respectRobots ?? true,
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
  const responseCache = new Map();
  const robotsCache = new Map();
  const tasks = new Map();
  const queue = [];
  let checksPerformed = 0;
  const coverage = {
    complete: true, cancelled: false, pageLimitReached: false,
    checkLimitReached: false, pagesFetched: 0, checksPerformed: 0,
    skipped: 0, unverified: 0, notes: [],
  };
  const note = (value) => { if (!coverage.notes.includes(value)) coverage.notes.push(value); };
  const emit = (phase, extra = {}) => {
    if (typeof onProgress !== 'function') return;
    // Observer errors must not corrupt a scan or leave its requests running.
    try { onProgress({ phase, pages: pages.size, checks: checks.size, ...extra }); } catch { /* observational callback */ }
  };
  const withinScope = (value) => {
    const url = new URL(value);
    return url.origin === effectiveOrigin && (url.pathname.startsWith(config.basePath) || url.pathname === config.basePath.slice(0, -1));
  };

  async function robotsPolicy(urlString) {
    if (!config.respectRobots) return { allowed: true };
    const origin = new URL(urlString).origin;
    if (!robotsCache.has(origin)) {
      robotsCache.set(origin, (async () => {
        const result = await fetchUrl(`${origin}/robots.txt`, {
          allowPrivate: config.allowPrivate, timeoutMs: config.timeoutMs,
          maxBytes: 512000, maxRedirects: 5, signal, readMode: 'text', responseCache,
        });
        const status = result.check.status;
        if (status >= 400 && status < 500) return { test: () => true };
        if (result.check.outcome === 'ok') return { test: parseRobots(result.body) };
        return { reason: signal?.aborted ? 'cancelled' : `robots-unavailable:${result.check.reason ?? 'no-response'}` };
      })());
    }
    const policy = await robotsCache.get(origin);
    if (policy.reason) return { allowed: false, reason: policy.reason };
    return policy.test(urlString) ? { allowed: true } : { allowed: false, reason: 'robots-disallowed' };
  }

  function storeResult(url, result) {
    checks.set(url, result.check);
    emit('checking', { url });
    return result;
  }

  function getCheck(url) {
    if (requests.has(url)) return requests.get(url);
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

  function enqueue(value, asPage = false) {
    let url;
    try { url = normalizeHttpUrl(value); } catch { return; }
    if (new URL(url).origin !== effectiveOrigin && !config.checkExternal) { recordExternal(url); return; }
    asPage = asPage && withinScope(url);
    if (pages.has(url) || (tasks.has(url) && (!asPage || tasks.get(url).page))) return;
    const existing = tasks.get(url);
    if (existing && !existing.done) { existing.page ||= asPage; return; }
    const task = { url, page: asPage, done: false };
    tasks.set(url, task);
    queue.push(task);
  }

  async function processPage(url, result) {
    if (pages.has(url)) return;
    const check = result.check;
    const successful = check.status >= 200 && check.status < 300;
    const html = HTML_TYPES.has(check.contentType);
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
    pages.set(url, {
      url, finalUrl: check.finalUrl ?? url, status: check.status,
      title: extracted.title, parseState, ids: extracted.ids,
      ...(extracted.seo ? { seo: withResponseSeo(extracted.seo, check) } : {}),
      referenceIds: extracted.references.map((reference) => reference.id),
    });
    for (const reference of extracted.references) references.set(reference.id, reference);
    emit('crawling', { url });
    for (const reference of extracted.references) enqueue(reference.targetUrl, reference.kind === 'link');
  }

  emit('starting', { url: config.startUrl });
  const entry = await getCheck(config.startUrl);
  if (entry.check.finalUrl && entry.check.status !== null) {
    effectiveOrigin = new URL(entry.check.finalUrl).origin;
    if (input.basePath == null) config.basePath = directory(new URL(entry.check.finalUrl).pathname);
  }
  config.seedUrls = [...new Set(config.seedUrls.map((seed) => remapSeed(seed, initialScope, { origin: effectiveOrigin, basePath: config.basePath })))];
  config.criticalLinks = config.criticalLinks.map((contract) => /^https?:\/\//i.test(contract.destination)
    ? { ...contract, destination: remapSeed(contract.destination, initialScope, { origin: effectiveOrigin, basePath: config.basePath }) }
    : contract);
  // Prior routes and important source pages get a place in the queue before
  // newly discovered navigation. Removing a menu link cannot hide a lost route.
  for (const seed of config.seedUrls) {
    if (withinScope(seed)) enqueue(seed, true);
    else note(`A seed URL outside the crawl scope was not crawled: ${seed}`);
  }
  for (const contract of config.criticalLinks) {
    const source = new URL(contract.sourcePath.replace(/^\/+/, ''), `${effectiveOrigin}${config.basePath}`).href;
    if (withinScope(source)) enqueue(source, true);
  }
  await processPage(config.startUrl, entry);

  await new Promise((resolve) => {
    let active = 0;
    const pump = () => {
      while (active < config.concurrency && queue.length) {
        const task = queue.shift();
        active += 1;
        (async () => {
          const result = await getCheck(task.url);
          if (task.page) await processPage(task.url, result);
        })().catch(() => {
          storeResult(task.url, skippedCheck(task.url, 'internal-error', 'unverified'));
          note(`A URL could not be processed: ${task.url}`);
        }).finally(() => { task.done = true; active -= 1; pump(); });
      }
      if (!active && !queue.length) resolve();
    };
    pump();
  });

  coverage.cancelled = Boolean(signal?.aborted);
  coverage.pagesFetched = pages.size;
  coverage.checksPerformed = checksPerformed;
  coverage.skipped = [...checks.values()].filter((check) => check.outcome === 'skipped').length;
  coverage.unverified = [...checks.values()].filter((check) => check.outcome === 'unverified').length;
  const meaningfulSkips = [...checks.values()].some((check) => check.outcome === 'skipped' && check.reason !== 'external-not-checked');
  coverage.complete = !coverage.cancelled && !coverage.pageLimitReached && !coverage.checkLimitReached && !coverage.unverified && !meaningfulSkips &&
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
  note('Checks use server-delivered HTML and HTTP responses. JavaScript is not executed.');
  const report = {
    schemaVersion: 1, kind: 'scan', toolVersion: '0.3.0',
    startUrl: config.startUrl, effectiveOrigin, startedAt, finishedAt: new Date().toISOString(), config,
    pages: [...pages.values()].sort((a, b) => a.url.localeCompare(b.url)),
    checks: [...checks.values()].sort((a, b) => a.requestedUrl.localeCompare(b.requestedUrl)),
    references: [...references.values()].sort((a, b) => a.id.localeCompare(b.id)), findings: [], coverage,
  };
  report.seoAudit = createSeoAudit(report);
  report.findings = analyzeReport(report);
  emit('done', { findings: report.findings.length, message: coverage.complete ? 'Scan completed.' : 'Scan completed with limited coverage.' });
  return report;
}
