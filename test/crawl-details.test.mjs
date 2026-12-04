import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from 'parse5';
import { parseRobots } from '../src/network-core.mjs';
import { renderHtml, renderMarkdown, validateReport } from '../src/report.mjs';
import { crawlSettings, inspectCrawlUrl, crawlDetailRow, crawlDetailRows, compactCrawlDetails, validCrawlDiagnostics, CRAWL_DETAILS_EXPORT_LIMIT } from '../web/crawl-details.js';

const origin = 'https://example.com', target = origin + '/private';
const robotsText = 'User-agent: PageGate\nAllow: /\nUser-agent: Googlebot\nDisallow: /private\nCrawl-delay: 3\n';
const gate = (detail, id) => detail.gates.find(item => item.id === id);
function scan() {
  return {
    schemaVersion: 1, kind: 'scan', toolVersion: '0.6.3', startUrl: origin + '/', effectiveOrigin: origin,
    finishedAt: '2026-12-02T00:00:00Z',
    config: { basePath: '/', respectRobots: true, discoverSitemaps: true, checkExternal: false, maxPages: 73, maxChecks: 229, concurrency: 3, timeoutMs: 1234, maxHtmlBytes: 45678, maxRedirects: 4, allowPrivate: false, seedUrls: [], criticalLinks: [] },
    pages: [], checks: [], references: [], findings: [], coverage: { complete: true, unverified: 0, notes: [] },
    discovery: { version: 1, status: 'complete', pages: [], sitemaps: [], excluded: [] },
  };
}
function decision(url = target, body = robotsText) {
  return { url, policyUrl: origin + '/robots.txt', mode: 'parsed', ...parseRobots(body).explain(url), googlebot: parseRobots(body, 'Googlebot').explain(url) };
}
function addPage(report, url = target, overrides = {}) {
  const page = { url, finalUrl: url, title: 'A useful page', status: 200, parseState: 'complete', seo: { version: 1, robots: [], xRobotsTag: [], canonicals: [] }, ...overrides };
  report.pages.push(page);
  report.checks.push({ requestedUrl: url, finalUrl: page.finalUrl, status: 200, contentType: 'text/html', outcome: 'ok', reason: null, xRobotsTag: [], linkHeader: [], redirectChain: [], robots: [decision(url)], requestCount: 1, cacheHits: 0 });
  report.discovery.pages.push({ url, state: 'audited', reason: null, sources: ['link'] });
  return page;
}
function addTrace(report, body = robotsText) {
  report.crawlTrace = {
    version: 1, product: 'PageGate', userAgent: 'PageGate/0.6.3', robotsOmitted: 0, decisionsOmitted: 0,
    crawlLimits: { references: 25000, knownUrls: 1000000, evidenceBytes: 20971520, sitemapDocuments: 200, sitemapLocations: 50000, sitemapBytes: 10000000 },
    robots: [{ origin, url: origin + '/robots.txt', finalUrl: origin + '/robots.txt', status: 200, mode: 'parsed', fetchedAt: report.finishedAt, rawText: body, rawTextTruncated: false, ...parseRobots(body).describe(), googlebot: parseRobots(body, 'Googlebot').describe() }],
  };
}

test('settings use actual recorded values and leave missing legacy defaults unknown', () => {
  const report = scan(); addTrace(report);
  const current = new Map(crawlSettings(report).settings.map(row => [row.key, row]));
  assert.equal(current.get('maxPages').value, '73');
  assert.equal(current.get('timeoutMs').value, '1234 ms');
  assert.equal(current.get('userAgent').value, 'PageGate/0.6.3');
  assert.equal(current.get('sitemapLocations').value, '50000');
  assert.equal(current.get('knownUrls').value, '1000000', 'old reports preserve the limit that actually applied');
  assert.match(current.get('maxPages').detail, /per-batch/);
  delete report.crawlTrace.crawlLimits.knownUrls;
  assert.equal(crawlSettings(report).settings.some(row => row.key === 'knownUrls'), false, 'new reports do not imply a lifetime URL cap');
  const legacy = scan(); legacy.config = { basePath: '/' };
  const old = new Map(crawlSettings(legacy).settings.map(row => [row.key, row.value]));
  assert.equal(old.get('maxPages'), 'Not recorded');
  assert.equal(old.get('respectRobots'), 'Not recorded');
  assert.equal(old.get('userAgent'), 'Not recorded in this report');
  assert.equal(old.get('sitemapLocations'), 'Not recorded');
});

test('PageGate permission and Googlebot prohibition expose the exact saved rule and a conditional remedy', () => {
  const report = scan(); addPage(report); addTrace(report);
  const detail = inspectCrawlUrl(report, target);
  assert.equal(gate(detail, 'robots').status, 'pass');
  const google = gate(detail, 'googlebot-robots');
  assert.equal(google.status, 'blocked');
  assert.equal(google.basis, 'derived');
  assert.match(google.evidence.join('\n'), /Disallow: \/private · line 4/);
  assert.match(google.detail, /No Googlebot request/);
  assert.match(google.detail, /review the matched Disallow rule/);
  assert.equal(gate(detail, 'html').status, 'pass');
});

test('noindex, page-level none, incoming rel and canonical remain independent from crawl access', () => {
  const report = scan(), page = addPage(report);
  page.seo.robots.push({ name: 'robots', text: 'none', line: 8 });
  page.seo.canonicals.push({ href: '/representative', resolvedUrl: origin + '/representative', inHead: true, unsupportedAttributes: [], line: 9 });
  report.references.push({ id: 'ref1', targetUrl: target, sourceUrl: origin + '/links', line: 24, rel: 'nofollow ugc', tag: 'a', attribute: 'href' });
  const detail = inspectCrawlUrl(report, target);
  assert.equal(gate(detail, 'robots').status, 'pass');
  assert.equal(detail.indexing.noindex, true);
  assert.equal(detail.indexing.nofollow, true);
  assert.equal(gate(detail, 'incoming-link-rel').status, 'warning');
  assert.match(gate(detail, 'incoming-link-rel').evidence[0], /HTML line 24.*nofollow ugc/);
  assert.match(gate(detail, 'indexing').detail, /only if it was unintended/);
  assert.equal(detail.canonical.state, 'declared');
  assert.deepEqual(detail.canonical.targets, [origin + '/representative']);
  assert.match(gate(detail, 'canonical').detail, /intended representative URL/);
  page.seo.robots = [];
  assert.equal(inspectCrawlUrl(report, target).indexing.nofollow, false, 'a link hint must not become a page-wide robots directive');
});

test('missing HTML evidence remains unknown, while PDF headers and agent scope are honored', () => {
  const old = scan(); addPage(old); delete old.pages[0].seo;
  assert.equal(inspectCrawlUrl(old, target).indexing.noindex, null);
  const pdf = scan(); addPage(pdf, target, { parseState: 'not-html', seo: undefined });
  pdf.checks[0].contentType = 'application/pdf'; pdf.checks[0].xRobotsTag = ['googlebot: noindex, nofollow'];
  const detail = inspectCrawlUrl(pdf, target);
  assert.equal(detail.indexing.noindex, true);
  assert.equal(detail.indexing.complete, false);
  assert.equal(gate(detail, 'html').status, 'info');
  const scoped = scan(); addPage(scoped);
  scoped.pages[0].seo.robots = [{ name: 'googlebot-news', text: 'noindex', line: 3 }];
  scoped.pages[0].seo.xRobotsTag = ['bingbot: noindex, nofollow', 'googlebot: max-snippet: 20, index'];
  assert.equal(inspectCrawlUrl(scoped, target).indexing.noindex, false);
  assert.equal(inspectCrawlUrl(scoped, target).indexing.directives.length, 3, 'other bots remain visible without being applied to Google web search');
});

test('compact diagnostics preserve terminal facts and rel provenance without copying the pending frontier', () => {
  const report = scan(); addPage(report); addTrace(report);
  report.pages[0].seo.robots.push({ name: 'googlebot', text: 'noindex', line: 7 });
  report.references.push({ id: 'ref1', targetUrl: target, sourceUrl: origin + '/links', line: 4, rel: 'nofollow', relTruncated: false });
  report.discovery.pages.push(...Array.from({ length: 1000 }, (_, i) => ({ url: origin + '/pending-' + i, state: 'unvisited', reason: 'page-limit', sources: ['sitemap'] })));
  const compact = compactCrawlDetails(report);
  assert.equal(validCrawlDiagnostics(compact), true);
  assert.equal(compact.discovery.pages.length, 1);
  assert.equal(JSON.stringify(compact).includes('pending-'), false);
  const restored = { ...scan(), pages: [], checks: [], references: [], discovery: undefined, crawlDiagnostics: JSON.parse(JSON.stringify(compact)) };
  const detail = inspectCrawlUrl(restored, target);
  assert.equal(detail.indexing.noindex, true);
  assert.equal(gate(detail, 'robots').status, 'pass');
  assert.equal(gate(detail, 'incoming-link-rel').status, 'warning');
  assert.equal(detail.sources[0].line, 4);
  assert.equal(crawlDetailRows(restored)[0].title, 'A useful page');
  assert.equal(crawlSettings(restored).policies[0].rawText, robotsText);
  assert.equal(validateReport(restored), restored);
  assert.equal(validCrawlDiagnostics({ ...compact, pages: [null] }), false);
});

test('latest continuation states do not rewrite older response observations', () => {
  const report = scan(); addPage(report, target, { parseState: 'unavailable', status: 403, seo: undefined });
  report.checks[0].status = 403; report.checks[0].reason = 'http-403'; report.checks[0].outcome = 'broken';
  report.discovery.pages[0].state = 'unavailable';
  report.continuation = { audited: [target], pending: [], processedOther: [] };
  const detail = inspectCrawlUrl(report, target);
  assert.equal(detail.currentState, 'audited');
  assert.equal(detail.recordedState, 'unavailable');
  assert.equal(detail.currentStateDiffers, true);
  assert.match(gate(detail, 'response').summary, /403/);
  assert.equal(gate(detail, 'html').status, 'warning');
  assert.equal(detail.indexing.noindex, null);
  report.continuation = { audited: [], pending: [target], processedOther: [] };
  assert.equal(inspectCrawlUrl(report, target).currentState, 'unvisited');
});

test('typed checkpoint resources appear in the URL inventory without inventing HTML or response evidence', () => {
  const report = scan(), checked = origin + '/resource-endpoint', queued = origin + '/another-resource';
  report.continuation = { audited: [], pending: [queued], processedOther: [], checkedResources: [checked], pendingResources: [queued] };
  const rows = new Map(crawlDetailRows(report).map(row => [row.url, row]));
  assert.equal(rows.get(checked).state, 'checked-resource');
  assert.equal(rows.get(checked).role, 'resource');
  assert.equal(rows.get(checked).observed, false, 'A checkpoint does not contain a saved response body.');
  assert.equal(rows.get(queued).state, 'unvisited');
  assert.equal(rows.get(queued).role, 'resource');
  const detail = inspectCrawlUrl(report, checked);
  assert.equal(detail.found, true);
  assert.equal(detail.currentState, 'checked-resource');
  assert.equal(detail.recordedState, 'unknown');
  assert.equal(gate(detail, 'html').status, 'info');
  assert.equal(gate(detail, 'response').status, 'unknown');
  assert.equal(detail.indexing.noindex, null);
  const pending = inspectCrawlUrl(report, queued);
  assert.equal(pending.currentRole, 'resource');
  assert.match(gate(pending, 'discovery').detail, /HTTP-only resource check/);
  assert.match(gate(pending, 'html').summary, /without an HTML or SEO inspection/);
  const legacy = scan();
  legacy.continuation = { audited: [], pending: [origin + '/image.webp'], processedOther: [] };
  assert.equal(inspectCrawlUrl(legacy, origin + '/image.webp').currentRole, 'page', 'Missing legacy intent cannot be guessed from the extension.');
});

test('batch resource diagnostics retain HTML fallback evidence and never turn it into a successful HTML audit', () => {
  const report = scan(), resource = origin + '/script-endpoint';
  report.discovery.resources = [{ url: resource, state: 'checked-resource', role: 'resource', reason: null, sources: ['continuation'] }];
  report.checks = [{ requestedUrl: resource, finalUrl: resource, status: 200, contentType: 'text/html', outcome: 'ok', reason: null, redirectChain: [], xRobotsTag: [] }];
  report.references = [{ sourceUrl: origin + '/referring-page', targetUrl: resource, tag: 'script', attribute: 'src', line: 5 }];
  // A saved batch keeps only its own resource observations, even when a full
  // checkpoint contains a much larger resource history and waiting queue.
  report.continuation = {
    audited: [], processedOther: [], checkedResources: [resource, ...Array.from({ length: 1000 }, (_, index) => origin + '/old-resource-' + index)],
    pending: [origin + '/queued-resource'], pendingResources: [origin + '/queued-resource'],
  };
  const detail = inspectCrawlUrl(report, resource);
  assert.equal(detail.currentState, 'checked-resource');
  assert.equal(detail.recordedState, 'checked-resource');
  assert.equal(gate(detail, 'response').status, 'pass');
  assert.equal(gate(detail, 'html').status, 'info');
  assert.doesNotMatch(gate(detail, 'html').summary, /not an HTML page/);
  assert.match(gate(detail, 'html').detail, /successful text\/html response/);
  assert.equal(detail.indexing.complete, false);
  assert.equal(detail.indexing.noindex, null);
  const compact = compactCrawlDetails(report);
  assert.equal(validCrawlDiagnostics(compact), true);
  assert.equal(compact.discovery.resources.length, 1);
  assert.equal(compact.discovery.resources[0].role, 'resource');
  assert.equal(compact.discovery.resources[0].sourceUrls[0].attribute, 'src');
  assert.equal(JSON.stringify(compact).includes('old-resource-'), false);
  assert.equal(JSON.stringify(compact).includes('queued-resource'), false);
  const restored = { ...scan(), crawlDiagnostics: JSON.parse(JSON.stringify(compact)) };
  assert.equal(crawlDetailRows(restored)[0].state, 'checked-resource');
  assert.equal(inspectCrawlUrl(restored, resource).check.contentType, 'text/html');
  assert.equal(gate(inspectCrawlUrl(restored, resource), 'html').status, 'info');
  assert.equal(validateReport(restored), restored);
  for (const output of [renderHtml(restored), renderMarkdown(restored)]) assert.match(output, /without an HTML or SEO inspection/);
  assert.equal(validCrawlDiagnostics({ ...compact, discovery: { ...compact.discovery, resources: [{ url: resource, role: 'resource', state: 'audited' }] } }), false);
});

test('a later resource checkpoint keeps the older pending state and response separate', () => {
  const report = scan(), resource = origin + '/deferred-resource';
  report.discovery.resources = [{ url: resource, state: 'unvisited', role: 'resource', reason: 'check-limit', sources: ['link'] }];
  report.checks = [{ requestedUrl: resource, finalUrl: null, status: null, contentType: null, outcome: 'unverified', reason: 'check-limit', redirectChain: [] }];
  report.continuation = { audited: [], pending: [], processedOther: [], checkedResources: [resource], pendingResources: [] };
  const detail = inspectCrawlUrl(report, resource);
  assert.equal(detail.currentState, 'checked-resource');
  assert.equal(detail.recordedState, 'unvisited');
  assert.equal(detail.currentStateDiffers, true);
  assert.equal(detail.check.status, null);
  assert.equal(gate(detail, 'response').status, 'warning');
  assert.equal(gate(detail, 'html').status, 'info');
  assert.equal(compactCrawlDetails(report).discovery.resources, undefined, 'An earlier unvisited resource row must not become terminal evidence through the latest checkpoint.');
});

test('malformed, omitted and untested redirect-hop robots evidence cannot become a green permission', () => {
  const malformed = scan(); addPage(malformed); malformed.checks[0].robots = [{}];
  assert.equal(gate(inspectCrawlUrl(malformed, target), 'robots').status, 'unknown');
  const partial = scan(); addPage(partial, origin + '/open'); partial.checks[0].robotsOmitted = 1;
  assert.equal(gate(inspectCrawlUrl(partial, origin + '/open'), 'robots').status, 'warning');
  assert.equal(gate(inspectCrawlUrl(partial, origin + '/open'), 'googlebot-robots').status, 'warning');
  const sitemap = scan(), mapUrl = origin + '/sitemap.xml';
  sitemap.discovery.sitemaps.push({ url: mapUrl, finalUrl: 'https://elsewhere.example/sitemap.xml', status: null, state: 'unverified', reason: 'sitemap-origin', robots: [decision(mapUrl)], requestCount: 1, redirectChain: [{ url: mapUrl, status: 302, location: 'https://elsewhere.example/sitemap.xml' }] });
  const detail = inspectCrawlUrl(sitemap, mapUrl);
  assert.equal(gate(detail, 'robots').status, 'warning');
  assert.equal(gate(detail, 'googlebot-robots').status, 'warning');
  assert.match(gate(detail, 'response').evidence.join('\n'), /Network attempts: 1/);
  assert.match(gate(detail, 'response').evidence.join('\n'), /elsewhere\.example/);
});

test('redirect destinations reuse their observed HTML with explicit original-request provenance', () => {
  const report = scan(), entry = origin + '/go', landing = origin + '/landed';
  const page = addPage(report, entry, { finalUrl: landing });
  page.seo.robots.push({ name: 'robots', text: 'noindex', line: 4 });
  report.checks[0].robots = [decision(entry), decision(landing)];
  report.checks[0].redirectChain = [{ url: entry, status: 302, location: landing }];
  report.continuation = { audited: [landing], pending: [], processedOther: [{ url: entry, state: 'unavailable', reason: 'redirect-alias' }] };
  const detail = inspectCrawlUrl(report, landing);
  assert.equal(detail.currentState, 'audited');
  assert.equal(detail.indexing.noindex, true);
  assert.equal(gate(detail, 'html').status, 'pass');
  assert.equal(gate(detail, 'robots').status, 'pass');
  assert.equal(detail.observedThrough, entry);
  assert.match(gate(detail, 'response').evidence.join('\n'), /redirect request starting at: https:\/\/example.com\/go/);
  const restored = { ...scan(), crawlDiagnostics: compactCrawlDetails(report) };
  assert.equal(inspectCrawlUrl(restored, landing).indexing.noindex, true);
});

test('portable HTML and Markdown include conditions, rule evidence, fixes and inert hostile text', () => {
  const report = scan(); addPage(report); addTrace(report);
  report.pages[0].seo.robots.push({ name: 'robots', text: 'noindex', line: 7 });
  report.crawlTrace.robots[0].rawText += '\n</code><script>alert(1)</script><img src=x onerror="alert(2)">';
  report.crawlTrace.robots[0].reason = '<svg onload="alert(3)">';
  const html = renderHtml(report), markdown = renderMarkdown(report);
  for (const output of [html, markdown]) {
    assert.match(output, /Crawler conditions and recorded decisions/);
    assert.match(output, /1234 ms/);
    assert.match(output, /Disallow: \/private · line 4/);
    assert.match(output, /review the matched Disallow rule/);
    assert.match(output, /only if it was unintended/);
  }
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  function walk(node) {
    assert.notEqual(node.tagName, 'script');
    for (const attr of node.attrs || []) {
      assert.equal(/^on/i.test(attr.name), false);
      if (attr.name === 'href') assert.equal(/^javascript:/i.test(attr.value), false);
    }
    for (const child of node.childNodes || []) walk(child);
  }
  walk(parse(html));
});

test('portable crawler details have a visible cap while JSON keeps every URL', () => {
  const report = scan();
  report.discovery.pages = Array.from({ length: CRAWL_DETAILS_EXPORT_LIMIT + 3 }, (_, i) => ({ url: origin + '/p-' + i, state: 'unvisited', reason: 'page-limit', sources: ['sitemap'] }));
  const html = renderHtml(report), markdown = renderMarkdown(report);
  assert.equal((html.match(/class="crawl-url-detail"/g) || []).length, CRAWL_DETAILS_EXPORT_LIMIT);
  for (const output of [html, markdown]) assert.match(output, /500 of 503 recorded URLs/);
  assert.equal(report.discovery.pages.length, 503);
});

test('settings and saved evidence do not traverse the cumulative URL checkpoint', () => {
  const report = scan(); addPage(report); addTrace(report);
  const unavailable = new Proxy([], { get() { throw new Error('The full URL history must not be read for settings or saved evidence'); } });
  report.continuation = { audited: unavailable, pending: unavailable, processedOther: unavailable, checkedResources: unavailable, pendingResources: unavailable, counts: { audited: 543814, pending: 335591 }, batch: 2567 };
  assert.equal(crawlSettings(report).progress.counts.audited, 543814);
  const compact = compactCrawlDetails(report);
  assert.equal(compact.pages.length, 1);
  assert.equal(compact.discovery.pages.length, 1);
  assert.equal(compact.pages[0].url, target);
});

test('one URL inspection uses bounded checkpoint membership without copying all URL arrays', () => {
  const report = scan(); addPage(report, target, { parseState: 'unavailable', status: 403, seo: undefined });
  report.discovery.pages[0].state = 'unavailable';
  report.checks[0].status = 403; report.checks[0].outcome = 'broken';
  const audited = Array.from({ length: 100000 }, (_, i) => origin + '/completed-' + i);
  audited.push(target);
  audited.map = () => { throw new Error('One URL must not clone the cumulative URL list'); };
  report.continuation = { audited, pending: [origin + '/waiting'], processedOther: [] };
  const row = crawlDetailRow(report, target);
  assert.equal(row.state, 'audited');
  assert.equal(row.observed, true);
  assert.equal(row.title, 'A useful page');
  const detail = inspectCrawlUrl(report, target);
  assert.equal(detail.currentState, 'audited');
  assert.equal(detail.recordedState, 'unavailable');
  assert.equal(detail.currentStateDiffers, true);
  assert.match(gate(detail, 'response').summary, /403/);
  assert.equal(crawlDetailRow(report, origin + '/completed-99999').observed, false);
  assert.equal(crawlDetailRow(report, origin + '/absent'), null);
});

test('targeted URL rows preserve pending resource roles, aliases and original evidence', () => {
  const report = scan(), entry = origin + '/old', landing = origin + '/new', resource = origin + '/script';
  addPage(report, entry, { finalUrl: landing });
  report.continuation = { audited: [landing], pending: [resource], pendingResources: [resource], checkedResources: [origin + '/checked-script'], processedOther: [{ url: entry, state: 'redirect-alias', reason: 'redirect-alias' }] };
  assert.equal(crawlDetailRow(report, entry).state, 'redirect-alias');
  assert.equal(crawlDetailRow(report, landing).title, 'A useful page');
  assert.equal(crawlDetailRow(report, landing).observed, true);
  assert.equal(crawlDetailRow(report, resource).state, 'unvisited');
  assert.equal(crawlDetailRow(report, resource).role, 'resource');
  assert.equal(crawlDetailRow(report, resource).observed, false);
  assert.equal(crawlDetailRow(report, origin + '/checked-script').state, 'checked-resource');
  assert.equal(crawlDetailRow(report, origin + '/checked-script').observed, false);
  const oldState = { audited: [], pending: [entry], processedOther: [] };
  assert.equal(crawlDetailRow(report, entry, { checkpoint: oldState }).state, 'unvisited');
  assert.equal(inspectCrawlUrl(report, landing).observedThrough, entry);
});

test('targeted and bulk URL inspection keep the same normalized membership and refresh after appended progress', () => {
  const report = scan();
  report.continuation = { audited: [], pending: [], pendingResources: [], checkedResources: [], processedOther: [] };
  for (let i = 0; i < 40; i++) {
    const url = origin + '/member-' + i;
    if (i % 4 === 0) report.continuation.audited.push(url + '#legacy-fragment');
    if (i % 4 === 1) report.continuation.pending.push(url);
    if (i % 4 === 2) report.continuation.checkedResources.push(url);
    if (i % 4 === 3) report.continuation.processedOther.push({ url, state: 'unavailable', reason: 'http-404' });
  }
  for (let i = 0; i < 40; i++) {
    const url = origin + '/member-' + i, expected = ['audited', 'unvisited', 'checked-resource', 'unavailable'][i % 4];
    assert.equal(crawlDetailRow(report, url).state, expected);
    assert.equal(inspectCrawlUrl(report, url).currentState, expected);
  }
  const added = origin + '/just-completed';
  assert.equal(crawlDetailRow(report, added), null);
  report.continuation.audited.push(added);
  assert.equal(crawlDetailRow(report, added).state, 'audited');
});
