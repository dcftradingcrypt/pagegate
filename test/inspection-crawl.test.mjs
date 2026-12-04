import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { scanSite, createCrawlSession, createCrawlSessionAsync, exportCrawlCheckpoint, getCrawlSessionProgress } from '../src/crawler.mjs';
import { validateContinuation } from '../src/continuation.mjs';
import { validateReport, renderHtml, renderMarkdown } from '../src/report.mjs';
import { createWorker } from '../hosted/worker.mjs';
import { createBrowserFetchUrl } from '../hosted/browser-network.mjs';

const page = (res, content = '', status = 200) => {
  res.writeHead(status, { 'Content-Type': 'text/html' });
  res.end(`<html lang="en"><head><title>Fixture</title><meta name="description" content="A fixture description"><meta name="viewport" content="width=device-width"></head><body><h1 id="present">Fixture</h1>${content}</body></html>`);
};
async function fixture(t, handler) {
  const hits = new Map();
  const server = http.createServer((req, res) => {
    hits.set(req.url, (hits.get(req.url) || 0) + 1);
    if (req.url === '/robots.txt') { res.writeHead(404); res.end(); return; }
    handler(req, res);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, hits, config: { startUrl: `${origin}/blog/`, basePath: '/', inspectionMode: 'diagnostic', allowPrivate: true, respectRobots: false, maxPages: 500, maxChecks: 3000 } };
}
function sitemap(res, origin, paths) {
  res.writeHead(200, { 'Content-Type': 'application/xml' });
  res.end(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(path => `<url><loc>${origin}${path}</loc></url>`).join('')}</urlset>`);
}
const link = path => `<a href="${path}">${path}</a>`;

test('diagnosis retains all identities while inspecting the section and three real representatives per language', async t => {
  const articles = Array.from({ length: 10 }, (_, i) => `/blog/article${i + 1}.html`);
  const catalogs = ['', '/en'].flatMap(lang => Array.from({ length: 1000 }, (_, i) => `${lang}/catalog/p${i + 1}.html`));
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') return sitemap(res, site.origin, [...articles, ...catalogs]);
    if (req.url === '/blog/') return page(res, [...articles, '/about'].map(link).join('') + '<img src="/hero.webp" alt="Fixture">');
    if (req.url === '/hero.webp') { res.writeHead(200, { 'Content-Type': 'image/webp' }); res.end('asset'); return; }
    page(res);
  });
  const report = await scanSite(site.config), cp = report.continuation;
  validateContinuation(cp, site.config); validateReport(report);
  assert.equal(report.pages.length, 18, '11 article pages, one static page, six catalog representatives');
  assert.equal(cp.omitted.length, 1994);
  assert.equal(cp.counts.known, 2013);
  assert.equal(cp.inspection.groupCount, 2);
  assert.equal(cp.inspection.planComplete, true);
  assert.equal(cp.canContinue, false);
  assert.equal(cp.discoveryComplete, false);
  assert.equal(report.coverage.complete, false);
  for (const prefix of ['', '/en']) for (const id of [1, 2, 1000]) assert.equal(site.hits.get(`${prefix}/catalog/p${id}.html`), 1);
  assert.equal(site.hits.has('/catalog/p500.html'), false);
  assert.equal(report.checks.find(item => item.requestedUrl.endsWith('/hero.webp')).readMode, 'headers');
  assert.match(renderMarkdown(report, { lang: 'ja' }), /個別に取得せず記録 1994件/);
  assert.match(renderHtml(report, { lang: 'ja' }), /HTML・SEOは未確認/);
});

test('real links are checked even when the sitemap listed them as unselected, without expanding their HTML', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') return sitemap(res, site.origin, [1, 2, 3, 4].map(i => `/catalog/p${i}.html`));
    if (req.url === '/blog/') return page(res, link('/blog/article.html'));
    if (req.url === '/blog/article.html') return page(res, link('/catalog/p3.html') + link('/catalog/p5.html'));
    if (req.url === '/catalog/p3.html') return page(res, 'Missing', 404);
    if (req.url === '/catalog/p5.html') return page(res, link('/catalog/p6.html'));
    page(res);
  });
  const report = await scanSite(site.config);
  validateReport(report);
  assert.equal(site.hits.get('/catalog/p3.html'), 1);
  assert.equal(report.findings.some(f => f.rule === 'http-error' && f.targetUrl.endsWith('/catalog/p3.html')), true);
  assert.equal(site.hits.get('/catalog/p5.html'), 1);
  assert.equal(site.hits.has('/catalog/p6.html'), false, 'response-only checks do not expand navigation');
  assert.equal(report.pages.some(p => p.url.endsWith('/catalog/p5.html')), false);
  assert.equal(report.continuation.linkOnlyChecked.includes(`${site.origin}/catalog/p5.html`), true);
  assert.equal(report.discovery.resources.find(r => r.url.endsWith('/catalog/p5.html')).reason, 'inspection-link-only');
  assert.deepEqual(report.continuation.inspectionGroups[0].selected.map(url => new URL(url).pathname), ['/catalog/p1.html', '/catalog/p2.html', '/catalog/p4.html']);
});

test('an asset that returns HTML is checked as an asset and cannot expand the crawl', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/blog/') return page(res, '<img src="/image.png" alt="Image">');
    page(res, link('/unwanted.html'));
  });
  const report = await scanSite({ ...site.config, discoverSitemaps: false });
  assert.equal(report.pages.length, 1);
  assert.equal(report.findings.some(f => f.rule === 'asset-type-mismatch'), true);
  assert.equal(site.hits.has('/unwanted.html'), false);
  assert.equal(report.checks.find(c => c.requestedUrl.endsWith('/image.png')).readMode, 'headers');
});

test('later sitemap discovery cannot downgrade an actual entry link or asset into an unrequested URL', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') return sitemap(res, site.origin, [1, 2, 3, 4].map(i => `/catalog/p${i}.html`).concat('/assets/r7.html'));
    if (req.url === '/blog/') return page(res, link('/catalog/p3.html') + '<img src="/assets/r7.html" alt="Fixture">');
    page(res, 'Missing', req.url === '/catalog/p3.html' || req.url === '/assets/r7.html' ? 404 : 200);
  });
  const report = await scanSite(site.config);
  validateReport(report);
  for (const path of ['/catalog/p3.html', '/assets/r7.html']) {
    assert.equal(site.hits.get(path), 1, path);
    assert.equal(report.continuation.omitted.includes(`${site.origin}${path}`), false);
    assert.equal(report.findings.some(f => f.rule === 'http-error' && f.targetUrl === `${site.origin}${path}`), true);
  }
});

test('in-flight response-only requests promoted by a fragment get a real HTML body', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/blog/') return page(res, link('/blog/late.html') + '<img src="/catalog/a3.html" alt="Fixture">');
    if (req.url === '/blog/late.html') return setTimeout(() => page(res, link('/catalog/a3.html#present')), 20);
    if (req.url === '/catalog/a3.html') return setTimeout(() => page(res), 80);
    page(res);
  });
  const report = await scanSite({ ...site.config, discoverSitemaps: false, concurrency: 2 });
  const target = report.pages.find(p => p.url.endsWith('/catalog/a3.html'));
  assert.equal(target.parseState, 'complete');
  assert.equal(target.title, 'Fixture');
  assert.deepEqual(target.ids, ['present']);
  assert.equal(report.checks.find(c => c.requestedUrl.endsWith('/catalog/a3.html')).readMode, 'html');
  assert.equal(report.findings.some(f => ['missing-anchor', 'seo-title-missing', 'seo-h1-missing'].includes(f.rule)), false);
});

test('anchor verification cannot turn a frozen representative group into endless pagination', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/blog/') return page(res, link('/catalog/p1.html#present'));
    const id = Number(/p(\d+)\.html/.exec(req.url)?.[1]);
    page(res, link(`/catalog/p${id + 1}.html#present`));
  });
  const report = await scanSite({ ...site.config, discoverSitemaps: false, maxPages: 20 });
  assert.equal(report.continuation.canContinue, false);
  assert.equal(report.pages.length, 3, 'entry, representative, and one real anchor target');
  assert.equal(report.pages.find(p => p.url.endsWith('/p2.html')).inspectionRole, 'fragment-target');
  assert.equal(report.checks.find(c => c.requestedUrl.endsWith('/p3.html')).readMode, 'headers');
  assert.equal(site.hits.has('/catalog/p4.html'), false);
  assert.equal(report.findings.some(f => f.rule === 'missing-anchor'), false);
});

test('entry redirects establish the effective focus and preserve it across resuming saved batches', async t => {
  const articles = Array.from({ length: 6 }, (_, i) => `/blog/a${i + 1}.html`);
  const site = await fixture(t, (req, res) => {
    if (req.url === '/old/') { res.writeHead(301, { Location: '/blog/' }); res.end(); return; }
    page(res, req.url === '/blog/' ? articles.map(link).join('') : '');
  });
  const config = { ...site.config, startUrl: `${site.origin}/old/`, basePath: undefined, discoverSitemaps: false, maxPages: 2, concurrency: 1 };
  let report = await scanSite(config), batches = 1;
  assert.equal(report.continuation.inspectionPolicy.focusPath, '/blog/');
  while (report.continuation.canContinue) {
    assert.ok(batches++ < 8);
    report = await scanSite(config, { continuation: report.continuation });
    validateReport(report);
  }
  assert.equal(report.continuation.counts.audited, 7);
  assert.equal(report.continuation.omitted.length, 0);
  for (const path of ['/old/', '/blog/', ...articles]) assert.equal(site.hits.get(path), 1, path);
});

test('large browser resume classification yields to controls and retains the complete pending inventory', async () => {
  const origin = 'https://example.com', startUrl = `${origin}/blog/`;
  const pending = Array.from({ length: 6000 }, (_, i) => `${origin}/catalog/p${i + 1}.html`);
  const continuation = { version: 1, sessionId: 'async-resume', batch: 1, startUrl, origin, basePath: '/', audited: [startUrl], processedOther: [], pending, pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [], canContinue: true, discoveryComplete: false };
  let controlRan = false;
  const timer = setTimeout(() => { controlRan = true; }, 0);
  const session = await createCrawlSessionAsync({ startUrl, basePath: '/', inspectionMode: 'diagnostic' }, continuation);
  clearTimeout(timer);
  assert.equal(controlRan, true);
  const checkpoint = exportCrawlCheckpoint(session);
  assert.equal(checkpoint.omitted.length, 6000);
  assert.equal(checkpoint.counts.known, 6001);
  assert.equal(getCrawlSessionProgress(session).inspectionPolicy.focusPath, '/blog/');
  assert.match(checkpoint.discoveryIssues[0], /earlier full-crawl checkpoint/);
});

test('switching full to diagnosis and back keeps every URL and never repeats completed HTML pages', async t => {
  const paths = Array.from({ length: 30 }, (_, i) => `/catalog/p${i + 1}.html`);
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') return sitemap(res, site.origin, paths);
    page(res);
  });
  const first = await scanSite({ ...site.config, inspectionMode: 'full', maxPages: 1 });
  assert.equal(first.continuation.pending.length, 30);
  const session = createCrawlSession(site.config, first.continuation);
  const diagnostic = await scanSite(site.config, { session, checkpointMode: 'delta' });
  assert.ok(diagnostic.continuation, 'mode transitions persist a complete new partition');
  assert.equal(diagnostic.continuation.omitted.length, 27);
  assert.equal(diagnostic.continuation.counts.audited, 4);
  const complete = await scanSite({ ...site.config, inspectionMode: 'full' }, { continuation: exportCrawlCheckpoint(session) });
  validateReport(complete);
  assert.equal(complete.continuation.counts.audited, 31);
  assert.equal(complete.continuation.counts.known, 31);
  assert.equal(complete.continuation.omitted, undefined);
  assert.equal(complete.continuation.canContinue, false);
  for (const path of ['/blog/', ...paths]) assert.equal(site.hits.get(path), 1, path);
});

test('diagnosis still enforces explicit crawl scope and required source pages', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') return sitemap(res, site.origin, ['/catalog/p1.html', '/blog/a.html']);
    page(res, req.url === '/blog/' ? link('/outside') : '');
  });
  const report = await scanSite({ ...site.config, basePath: '/blog/', criticalLinks: [{ id: 'required', sourcePath: '/contact1.html', destination: '/booking' }] });
  assert.equal(site.hits.has('/catalog/p1.html'), false);
  assert.equal(site.hits.get('/blog/contact1.html'), 1);
  assert.equal(report.findings.some(f => f.rule === 'critical-link-missing'), true);
  assert.equal(report.continuation.omitted.length, 0);
});

test('hosted response-only transport uses GET status but closes HTML bodies unread', async () => {
  const origin = 'https://pagegate-check.dcftrading.chatgpt.site';
  let cancelled = 0, requests = [];
  const worker = createWorker({}, { fetchImpl: async (url, options) => {
    requests.push({ url, method: options.method });
    return new Response(new ReadableStream({ cancel() { cancelled++; } }), { status: 404, headers: { 'Content-Type': 'text/html' } });
  } });
  const fetchUrl = createBrowserFetchUrl((path, options) => worker.fetch(new Request(`${origin}${path}`, { ...options, headers: { ...options.headers, Origin: origin } })));
  const result = await fetchUrl('https://example.com/catalog/p3.html', { readMode: 'headers' });
  assert.equal(requests[0].method, 'GET');
  assert.equal(result.check.status, 404);
  assert.equal(result.check.outcome, 'broken');
  assert.equal(result.check.readMode, 'headers');
  assert.equal(result.body, '');
  assert.equal(cancelled, 1);
});
