import assert from 'node:assert/strict';
import test from 'node:test';
import { parse } from 'parse5';
import { parseRobots } from '../src/network-core.mjs';
import { renderHtml, renderMarkdown, validateReport } from '../src/report.mjs';
import { crawlSettings, inspectCrawlUrl, crawlDetailRows, compactCrawlDetails, validCrawlDiagnostics, CRAWL_DETAILS_EXPORT_LIMIT } from '../web/crawl-details.js';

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
  assert.match(current.get('maxPages').detail, /per-batch/);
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
