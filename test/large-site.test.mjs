import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { scanSite } from '../src/crawler.mjs';
import { validateConfig } from '../src/config.mjs';
import { SCAN_DEFAULTS, SCAN_LIMITS, RESPONSE_CACHE_LIMITS } from '../src/limits.mjs';
import { createResponseCache } from '../src/network-core.mjs';

async function fixture(t, handler) {
  const hits = new Map();
  const server = http.createServer((req, res) => {
    hits.set(req.url, (hits.get(req.url) ?? 0) + 1);
    if (req.url === '/robots.txt') { res.writeHead(404); res.end(); return; }
    handler(req, res);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { origin: `http://127.0.0.1:${server.address().port}`, hits };
}

function document(origin, pathname, body = '') {
  return `<!doctype html><html lang="en"><head><title>Page ${pathname}</title><meta name="description" content="Details for ${pathname}"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="canonical" href="${origin}${pathname}"></head><body><h1>${pathname}</h1>${body}</body></html>`;
}
function html(res, body) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(body); }

test('a real HTTP scan audits more than a thousand sitemap and deeply linked pages', async t => {
  let origin;
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') {
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from({ length: 650 }, (_, i) => `<url><loc>${origin}/mapped/${i}/</loc></url>`).join('')}</urlset>`); return;
    }
    if (req.url === '/alias/') { res.writeHead(301, { Location: '/mapped/17/' }); res.end(); return; }
    if (req.url === '/') { html(res, document(origin, '/', '<a href="/chain/0/">Deep section</a><a href="/alias/">Moved page</a>')); return; }
    const chain = /^\/chain\/(\d+)\/$/u.exec(req.url);
    if (chain && Number(chain[1]) < 550) {
      const n = Number(chain[1]);
      html(res, document(origin, req.url, n < 549 ? `<a href="/chain/${n + 1}/">Next page</a>` : '<h2 id="end">Last page</h2>')); return;
    }
    if (/^\/mapped\/\d+\/$/u.test(req.url)) { html(res, document(origin, req.url)); return; }
    res.writeHead(404); res.end();
  });
  origin = site.origin;
  const progress = [];
  const report = await scanSite(validateConfig({ startUrl: `${origin}/`, allowPrivate: true, maxPages: 1500, maxChecks: 3500, concurrency: 8 }), {
    onProgress: event => { if (event.phase === 'done') progress.push(event); },
  });
  assert.equal(report.pages.length, 1201);
  assert.equal(report.discovery.counts.pagesAudited, 1201);
  assert.equal(report.discovery.sitemaps.find(map => map.kind === 'urlset').newUrlsFound, 650);
  assert.equal(report.continuation.counts.audited, 1201);
  assert.ok(report.continuation.processedOther.some(item => item.state === 'redirect-alias'));
  assert.equal(report.coverage.complete, true);
  assert.equal(report.discovery.counts.pagesRemaining, 0);
  assert.equal(report.pages.find(page => page.url === `${origin}/chain/549/`).parseState, 'complete');
  assert.equal(report.pages.find(page => page.url === `${origin}/mapped/649/`).seo.titleElements[0].text, 'Page /mapped/649/');
  assert.equal(report.pages.find(page => page.url === `${origin}/alias/`).finalUrl, `${origin}/mapped/17/`);
  assert.equal(progress.at(-1).auditedPages, report.discovery.counts.pagesAudited);

  const limited = await scanSite({ startUrl: `${origin}/`, allowPrivate: true, maxPages: 17, maxChecks: 45, concurrency: 8 });
  assert.equal(limited.pages.length, 17);
  assert.equal(limited.coverage.complete, false);
  assert.equal(limited.coverage.pageLimitReached, true);
  assert.ok(limited.coverage.checksPerformed < 45, 'the page limit stops new GETs before draining the remaining request budget');
  assert.ok(limited.discovery.counts.pagesUnvisited > 600);
  assert.ok(limited.discovery.pages.some(page => page.url === `${origin}/mapped/649/` && page.reason === 'page-limit'));
});

test('an HTML asset promoted after response-cache eviction is actually read as a page', async t => {
  let origin, slowResponse, finishedAssets = 0, promotedResponses = 0;
  const assetCount = RESPONSE_CACHE_LIMITS.maxEntries + 20;
  const releaseSlow = () => {
    if (slowResponse && finishedAssets === assetCount && promotedResponses) {
      const response = slowResponse; slowResponse = null;
      html(response, document(origin, '/slow/', '<a href="/promoted/">Now a page link</a>'));
    }
  };
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') { res.writeHead(404); res.end(); return; }
    if (req.url === '/') { html(res, document(origin, '/', `<a href="/slow/">Section</a><img src="/promoted/" alt="Wrong asset">${Array.from({ length: assetCount }, (_, i) => `<img src="/asset/${i}" alt="Asset">`).join('')}`)); return; }
    if (req.url === '/slow/') { slowResponse = res; releaseSlow(); return; }
    if (req.url.startsWith('/asset/')) {
      res.writeHead(200, { 'Content-Type': 'image/png' }); res.end('image'); finishedAssets++;
      setImmediate(releaseSlow); return;
    }
    if (req.url === '/promoted/') { html(res, document(origin, '/promoted/', '<a href="/child/#present">Child</a>')); promotedResponses++; setImmediate(releaseSlow); return; }
    if (req.url === '/child/') { html(res, document(origin, '/child/', '<h2 id="present">Present</h2>')); return; }
    res.writeHead(404); res.end();
  });
  origin = site.origin;
  const report = await scanSite({ startUrl: `${origin}/`, allowPrivate: true, maxChecks: 300, maxPages: 10, concurrency: 8 });
  assert.equal(site.hits.get('/promoted/'), 2, 'released and evicted HTML is fetched again instead of parsing an empty body');
  assert.equal(report.pages.find(page => page.url === `${origin}/promoted/`).title, 'Page /promoted/');
  assert.equal(report.pages.find(page => page.url === `${origin}/child/`).parseState, 'complete');
  assert.ok(report.findings.some(finding => finding.rule === 'asset-type-mismatch' && finding.targetUrl === `${origin}/promoted/`));
  assert.equal(report.findings.some(finding => finding.rule === 'missing-anchor'), false);
  assert.equal(report.coverage.complete, true);
});

test('response cache bounds retained HTML and still shares in-flight requests', async () => {
  const cache = createResponseCache({ maxEntries: 2, maxBytes: 12 });
  let settle;
  const pending = new Promise(resolve => { settle = resolve; });
  cache.set('in-flight', pending);
  assert.equal(cache.get('in-flight'), pending);
  settle({ body: 'aaaa' }); await pending;
  const next = Promise.resolve({ body: 'bbbb' }); cache.set('next', next); await next;
  assert.equal(cache.get('in-flight'), undefined, 'settled bodies are evicted when their combined size exceeds the budget');
  assert.equal(cache.get('next'), next);
  assert.ok(cache.retainedBytes <= 12);
  const large = Promise.resolve({ body: 'too large to retain' }); cache.set('large', large); await large;
  assert.equal(cache.get('large'), undefined);
  assert.ok(cache.retainedBytes <= 12);
  cache.clear(); assert.equal(cache.size, 0); assert.equal(cache.retainedBytes, 0);
});

test('large-site settings share limits without silently changing the default scan size', () => {
  const defaults = validateConfig({ startUrl: 'https://example.test/' });
  assert.equal(defaults.maxPages, SCAN_DEFAULTS.maxPages);
  assert.equal(defaults.maxChecks, SCAN_DEFAULTS.maxChecks);
  const maximum = validateConfig({ startUrl: 'https://example.test/', maxPages: SCAN_LIMITS.maxPages, maxChecks: SCAN_LIMITS.maxChecks });
  assert.equal(maximum.maxPages, 10000); assert.equal(maximum.maxChecks, 100000);
  assert.throws(() => validateConfig({ startUrl: 'https://example.test/', maxPages: SCAN_LIMITS.maxPages + 1 }), /maxPages/u);
});
