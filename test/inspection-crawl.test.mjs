import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { scanSite, createCrawlSession, createCrawlSessionAsync, exportCrawlCheckpoint, getCrawlSessionProgress } from '../src/crawler.mjs';
import { validateContinuation } from '../src/continuation.mjs';
import { validateReport } from '../src/report.mjs';
import { createInspectionPolicy } from '../web/inspection-plan.js';

const page = (res, content = '', status = 200, head = '') => {
  res.writeHead(status, { 'Content-Type': 'text/html' });
  res.end(`<html lang="en"><head><title>Fixture</title><meta name="description" content="A fixture description"><meta name="viewport" content="width=device-width">${head}</head><body><h1 id="present">Fixture</h1>${content}</body></html>`);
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
function retiredCheckpoint(origin, { audited = [`${origin}/blog/`], pending = [], omitted = [], checkedResources = [], linkOnlyChecked = [], pendingResources = [], linkOnlyPending = [] } = {}) {
  return { version: 1, sessionId: 'retired-inspection', batch: 1, startUrl: `${origin}/blog/`, origin, basePath: '/', audited,
    processedOther: [], pending, pendingResources, checkedResources, omitted, linkOnlyPending, linkOnlyChecked,
    inspectionPolicy: createInspectionPolicy(`${origin}/blog/`, '/'), inspectionGroups: [],
    pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [], canContinue: Boolean(pending.length), discoveryComplete: false };
}

test('each numeric, language and query URL receives its own SEO audit, including defects outside old representatives', async t => {
  const catalogs = ['', '/en', '/ko'].flatMap(lang => Array.from({ length: 20 }, (_, i) => `${lang}/catalog/p${i + 1}.html`));
  const queries = Array.from({ length: 4 }, (_, i) => `/list?page=${i + 1}`);
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') return sitemap(res, site.origin, [...catalogs, ...queries]);
    if (req.url === '/blog/') return page(res, '<img src="/hero.webp" alt="Fixture">');
    if (req.url === '/hero.webp') { res.writeHead(200, { 'Content-Type': 'image/webp' }); res.end('asset'); return; }
    if (req.url === '/catalog/p10.html') return page(res, link('/found-through-noindex'), 200, '<meta name="robots" content="noindex">');
    if (req.url === '/en/catalog/p10.html') return page(res, '', 200, `<link rel="canonical" href="${site.origin}/one"><link rel="canonical" href="${site.origin}/two">`);
    page(res);
  });
  const report = await scanSite(site.config), cp = report.continuation;
  validateContinuation(cp, site.config); validateReport(report);
  assert.equal(report.config.inspectionMode, 'full', 'old settings cannot reactivate representative sampling');
  assert.equal(report.pages.length, 66, 'entry, every distinct catalog/query URL, and the noindex page link');
  assert.equal(cp.counts.known, 67);
  assert.equal(cp.inspectionPolicy, undefined);
  assert.equal(cp.omitted, undefined);
  assert.equal(cp.canContinue, false);
  assert.equal(cp.discoveryComplete, true);
  for (const path of [...catalogs, ...queries, '/found-through-noindex']) assert.equal(site.hits.get(path), 1, path);
  assert.ok(report.findings.some(f => f.rule === 'seo-noindex' && f.targetUrl === `${site.origin}/catalog/p10.html`));
  assert.ok(report.findings.some(f => f.rule === 'seo-canonical-conflict' && f.targetUrl === `${site.origin}/en/catalog/p10.html`));
  assert.equal(report.checks.find(item => item.requestedUrl.endsWith('/hero.webp')).readMode, 'headers');
});

test('real links beyond sitemap representatives retain HTTP failures and expand HTML navigation', async t => {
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
  assert.ok(report.findings.some(f => f.rule === 'http-error' && f.targetUrl.endsWith('/catalog/p3.html')));
  for (const path of ['/catalog/p5.html', '/catalog/p6.html']) {
    assert.equal(site.hits.get(path), 1);
    assert.ok(report.pages.some(p => p.url === `${site.origin}${path}`));
  }
});

test('navigation and sitemap HTML are audited regardless of extension; asset HTML does not expand navigation', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') return sitemap(res, site.origin, ['/article.svg']);
    if (req.url === '/blog/') return page(res, link('/article.png') + '<img src="/image.png" alt="Image">');
    if (req.url === '/image.png') return page(res, link('/unwanted.html'));
    page(res);
  });
  const report = await scanSite(site.config);
  assert.equal(report.pages.length, 3);
  for (const path of ['/article.svg', '/article.png']) assert.ok(report.pages.some(p => p.url === `${site.origin}${path}`));
  assert.ok(report.findings.some(f => f.rule === 'asset-type-mismatch'));
  assert.equal(site.hits.has('/unwanted.html'), false);
  assert.equal(report.checks.find(c => c.requestedUrl.endsWith('/image.png')).readMode, 'headers');
});

test('fragment identities share one HTML request while every distinct anchor is checked', async t => {
  const site = await fixture(t, (req, res) => page(res, req.url === '/blog/' ? ['/catalog/p3.html#present', '/catalog/p3.html#missing', '/catalog/p3.html#present'].map(link).join('') : ''));
  const report = await scanSite({ ...site.config, discoverSitemaps: false });
  assert.equal(site.hits.get('/catalog/p3.html'), 1);
  assert.equal(report.pages.length, 2);
  assert.ok(report.findings.some(f => f.rule === 'missing-anchor' && f.targetUrl.endsWith('#missing')));
  assert.equal(report.findings.some(f => f.rule === 'missing-anchor' && f.targetUrl.endsWith('#present')), false);
});

test('in-flight resource requests promoted to navigation get a real HTML body', async t => {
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

test('finite pagination follows every actual next link and respects only the configured batch boundary', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/blog/') return page(res, link('/catalog/p1.html#present'));
    const id = Number(/p(\d+)\.html/.exec(req.url)?.[1]);
    page(res, id < 8 ? link(`/catalog/p${id + 1}.html#present`) : '');
  });
  const config = { ...site.config, discoverSitemaps: false, maxPages: 4, concurrency: 1 };
  let report = await scanSite(config), batches = 1;
  assert.equal(report.continuation.canContinue, true);
  assert.equal(report.pages.length, 4);
  while (report.continuation.canContinue) {
    assert.ok(batches++ < 5);
    report = await scanSite(config, { continuation: report.continuation });
  }
  assert.equal(report.continuation.counts.audited, 9);
  assert.equal(report.continuation.discoveryComplete, true);
  for (let id = 1; id <= 8; id++) assert.equal(site.hits.get(`/catalog/p${id}.html`), 1);
  assert.equal(site.hits.has('/catalog/p9.html'), false, 'unlinked page numbers are not invented');
});

test('entry redirects preserve the effective scope across saved batches', async t => {
  const articles = Array.from({ length: 6 }, (_, i) => `/blog/a${i + 1}.html`);
  const site = await fixture(t, (req, res) => {
    if (req.url === '/old/') { res.writeHead(301, { Location: '/blog/' }); res.end(); return; }
    page(res, req.url === '/blog/' ? articles.map(link).join('') : '');
  });
  const config = { ...site.config, startUrl: `${site.origin}/old/`, basePath: undefined, discoverSitemaps: false, maxPages: 2, concurrency: 1 };
  let report = await scanSite(config), batches = 1;
  assert.equal(report.continuation.basePath, '/blog/');
  while (report.continuation.canContinue) {
    assert.ok(batches++ < 8);
    report = await scanSite(config, { continuation: report.continuation });
    validateReport(report);
  }
  assert.equal(report.continuation.counts.audited, 7);
  for (const path of ['/old/', '/blog/', ...articles]) assert.equal(site.hits.get(path), 1, path);
});

test('restoring a large retired omitted inventory yields to browser controls without losing URL identities', async () => {
  const origin = 'https://example.com', startUrl = `${origin}/blog/`;
  const omitted = Array.from({ length: 6000 }, (_, i) => `${origin}/catalog/p${i + 1}.html`);
  const continuation = retiredCheckpoint(origin, { omitted });
  let controlRan = false;
  const timer = setTimeout(() => { controlRan = true; }, 0);
  const session = await createCrawlSessionAsync({ startUrl, basePath: '/', inspectionMode: 'diagnostic' }, continuation);
  clearTimeout(timer);
  assert.equal(controlRan, true);
  const checkpoint = exportCrawlCheckpoint(session);
  assert.deepEqual(checkpoint.pending, omitted);
  assert.equal(checkpoint.counts.known, 6001);
  assert.equal(getCrawlSessionProgress(session).inspectionPolicy, undefined);
  assert.deepEqual(checkpoint.discoveryIssues, []);
});

test('old omitted and response-only page roles resume as HTML without repeating completed pages', async t => {
  const site = await fixture(t, (req, res) => page(res));
  const url = path => `${site.origin}${path}`;
  const cp = retiredCheckpoint(site.origin, { omitted: [url('/catalog/p3.html')], checkedResources: [url('/catalog/p4.html')], linkOnlyChecked: [url('/catalog/p4.html')], pending: [url('/catalog/p5.html')], pendingResources: [url('/catalog/p5.html')], linkOnlyPending: [url('/catalog/p5.html')] });
  const config = { ...site.config, maxPages: 1, discoverSitemaps: false, concurrency: 1 };
  const session = createCrawlSession(config, cp);
  const first = await scanSite(config, { session, checkpointMode: 'delta' });
  assert.ok(first.continuation, 'retiring sampling is committed as a complete snapshot boundary');
  assert.equal(first.continuation.inspectionPolicy, undefined);
  let report = first;
  while (getCrawlSessionProgress(session).canContinue) report = await scanSite(config, { session, checkpointMode: 'delta' });
  assert.ok(report.continuationDelta, 'ordinary subsequent batches remain append-only');
  const complete = exportCrawlCheckpoint(session);
  validateContinuation(complete);
  assert.equal(complete.counts.known, 4);
  assert.equal(complete.counts.audited, 4);
  assert.equal(complete.discoveryComplete, true);
  assert.equal(site.hits.has('/blog/'), false);
  for (const path of ['/catalog/p3.html', '/catalog/p4.html', '/catalog/p5.html']) assert.equal(site.hits.get(path), 1, path);
});

test('explicit crawl scope and required source pages remain respected', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') return sitemap(res, site.origin, ['/catalog/p1.html', '/blog/a.html']);
    page(res, req.url === '/blog/' ? link('/outside') : '');
  });
  const report = await scanSite({ ...site.config, basePath: '/blog/', criticalLinks: [{ id: 'required', sourcePath: '/contact1.html', destination: '/booking' }] });
  assert.equal(site.hits.has('/catalog/p1.html'), false);
  assert.equal(site.hits.get('/blog/contact1.html'), 1);
  assert.ok(report.findings.some(f => f.rule === 'critical-link-missing'));
  assert.equal(report.continuation.omitted, undefined);
});
