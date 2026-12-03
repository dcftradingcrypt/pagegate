import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { scanSite } from '../src/crawler.mjs';
import { runCheck } from '../src/run.mjs';
import { continuationFromReport, validateContinuation } from '../src/continuation.mjs';
import { SCAN_LIMITS } from '../src/limits.mjs';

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
function html(res, title, body = '') {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<!doctype html><html lang="en"><head><title>${title}</title><meta name="description" content="${title}"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><h1>${title}</h1>${body}</body></html>`);
}

test('checkpoint normalization preserves unique query pages and rejects unsafe changes on reuse', () => {
  const checkpoint = {
    version: 1, sessionId: 'normalized-queue', batch: 2567,
    startUrl: 'https://example.test/blog/', origin: 'https://example.test', basePath: '/blog/',
    audited: ['https://EXAMPLE.test:443/blog/post/#heading', 'https://example.test/blog/post/'],
    processedOther: [{ url: 'https://example.test/blog/missing/#fragment', state: 'unavailable', reason: 'http-404' }],
    pending: ['https://example.test/blog/post/#other-heading', 'https://example.test/blog/missing/', 'https://example.test/blog/?page=1', 'https://example.test/blog/?page=2'],
    reviewedSitemaps: ['https://example.test/sitemap.xml#fragment'],
    pendingSitemaps: ['https://example.test/sitemap.xml', 'https://example.test/sitemap-2.xml'],
    discoveryComplete: false, discoveryIssues: [], canContinue: true,
  };
  const normalized = validateContinuation(checkpoint);
  assert.deepEqual(normalized.audited, ['https://example.test/blog/post/']);
  assert.deepEqual(normalized.pending, ['https://example.test/blog/?page=1', 'https://example.test/blog/?page=2']);
  assert.deepEqual(normalized.pendingSitemaps, ['https://example.test/sitemap-2.xml']);
  assert.deepEqual(normalized.counts, { audited: 1, processedOther: 1, pending: 2, known: 4 });
  normalized.pending.push('https://outside.example/blog/');
  assert.throws(() => validateContinuation(normalized), /outside the continued crawl scope/u);
  for (const url of ['file:///blog/private', 'https://name:secret@example.test/blog/private']) {
    assert.throws(() => validateContinuation({ ...checkpoint, pending: [url] }), /HTTP and HTTPS|credentials/u);
    assert.throws(() => validateContinuation({ ...checkpoint, processedOther: [{ url, state: 'unavailable', reason: 'test' }] }), /HTTP and HTTPS|credentials/u);
  }
  assert.throws(() => validateContinuation({ ...checkpoint, processedOther: [{ url: `https://example.test/blog/${'a'.repeat(32768)}`, state: 'unavailable', reason: 'test' }] }), /Invalid processed URL/u);
});

test('a 50050-URL frontier pauses after a few GETs and continues beyond the sitemap cap without repeating pages', async t => {
  let origin;
  const count = 50050;
  let sitemap;
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); res.end(sitemap); return; }
    html(res, `Page ${req.url}`);
  });
  origin = site.origin;
  sitemap = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from({ length: count }, (_, i) => `<url><loc>${origin}/article/${i}</loc></url>`).join('')}</urlset>`;
  const current = { startUrl: `${origin}/`, basePath: '/', allowPrivate: true, maxPages: 3, maxChecks: 8, concurrency: 1 };
  const first = await runCheck({ current });
  assert.equal(first.pages.length, 3);
  assert.equal(first.coverage.checksPerformed, 4, 'entry, sitemap and two pages only; the 50000 remaining URLs are not fetched');
  assert.equal(first.continuation.counts.audited, 3);
  assert.equal(first.continuation.pending.length, 49998);
  assert.deepEqual(first.continuation.pendingSitemaps, [`${origin}/sitemap.xml`]);
  assert.equal(first.continuation.canContinue, true);
  assert.equal(first.continuation.discoveryComplete, false);

  const second = await runCheck({ current, continuation: first.continuation });
  assert.equal(second.continuation.sessionId, first.continuation.sessionId);
  assert.equal(second.continuation.batch, 2);
  assert.equal(second.continuation.counts.audited, 6);
  assert.equal(second.continuation.counts.known, count + 1);
  assert.equal(second.continuation.pending.length, count + 1 - 6);
  assert.equal(second.continuation.pendingSitemaps.length, 0);
  assert.ok(second.continuation.reviewedSitemaps.includes(`${origin}/sitemap.xml`));
  const prior = new Set(first.pages.map(page => page.finalUrl));
  assert.ok(second.pages.every(page => !prior.has(page.finalUrl)));
  assert.equal(site.hits.get('/'), 1);
  assert.ok(second.discovery.pages.length < 100, 'prior pending URLs are not copied into every immutable batch inventory');

  const hitsBefore = [...site.hits.values()].reduce((sum, n) => sum + n, 0);
  const aborted = await runCheck({ current, continuation: second.continuation }, { signal: AbortSignal.abort() });
  assert.equal([...site.hits.values()].reduce((sum, n) => sum + n, 0), hitsBefore);
  assert.equal(aborted.pages.length, 0);
  assert.equal(aborted.coverage.cancelled, true);
  assert.equal(aborted.continuation.batch, 3);
  assert.deepEqual(aborted.continuation.counts, second.continuation.counts);
  assert.equal(aborted.continuation.canContinue, true);
});

test('continuation is not a baseline and freezes the starting URL and crawl path', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') { res.writeHead(404); res.end(); return; }
    html(res, 'Shared title', req.url === '/' ? '<a href="/next/">Next</a>' : '');
  });
  const current = { startUrl: `${site.origin}/`, basePath: '/', allowPrivate: true, maxPages: 1, maxChecks: 10 };
  const first = await runCheck({ current });
  const second = await runCheck({ current, continuation: first.continuation });
  assert.equal(second.kind, 'scan');
  assert.equal(second.pages.length, 1);
  assert.equal(second.continuation.counts.audited, 2);
  assert.equal(second.findings.some(finding => finding.rule === 'seo-title-duplicate'), false, 'cross-batch duplicate metadata is explicitly outside this batch audit');
  assert.ok(second.coverage.notes.some(note => note.includes('Cross-batch')));
  assert.equal(second.continuation.canContinue, false);
  assert.equal(second.continuation.discoveryComplete, true);
  await assert.rejects(runCheck({ current, baseline: first, continuation: first.continuation }), /cannot also use a comparison baseline/u);
  await assert.rejects(runCheck({ current: { ...current, startUrl: `${site.origin}/different/` }, continuation: first.continuation }), /same starting URL/u);
  assert.throws(() => validateContinuation({ ...first.continuation, pending: ['https://outside.example/private'] }), /outside/u);
});

test('old discovery reports can seed a continuation while legacy reports without an inventory cannot', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') { res.writeHead(404); res.end(); return; }
    html(res, req.url, req.url === '/' ? '<a href="/next/">Next</a>' : '');
  });
  const current = { startUrl: `${site.origin}/`, allowPrivate: true, maxPages: 1 };
  const first = await scanSite(current);
  const old = { ...first, toolVersion: '0.5.0', discovery: { ...first.discovery } }; delete old.continuation; delete old.discovery.inventoryScope;
  const checkpoint = continuationFromReport(old);
  assert.equal(checkpoint.audited.length, 1);
  assert.deepEqual(checkpoint.pending, [`${site.origin}/next/`]);
  const second = await runCheck({ current, continuation: checkpoint });
  assert.equal(second.continuation.counts.audited, 2);
  assert.equal(site.hits.get('/'), 1);
  assert.throws(() => continuationFromReport({ ...old, discovery: undefined }), /pending-page inventory/u);
  const storedBatch = { ...first }; delete storedBatch.continuation;
  assert.throws(() => continuationFromReport(storedBatch), /session checkpoint\.json/u);
});

test('portable saved-crawl reports and checkpoint downloads resume the same scope without refetching completed pages', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') { res.writeHead(404); res.end(); return; }
    html(res, req.url, req.url === '/' ? '<a href="/next/">Next</a>' : '');
  });
  const current = { startUrl: `${site.origin}/`, basePath: '/', allowPrivate: true, maxPages: 1 };
  const first = await runCheck({ current });
  const portable = { ...first, crawlProgress: { version: 1, sessionId: first.continuation.sessionId, batch: first.continuation.batch, basePath: '/' }, savedCrawl: { version: 1, sessionId: first.continuation.sessionId, latestBatch: first.continuation.batch, checkpoint: first.continuation, batches: [] } };
  delete portable.continuation;
  const checkpoint = continuationFromReport(JSON.parse(JSON.stringify(portable)));
  assert.deepEqual(checkpoint, first.continuation);
  const wrapper = { schemaVersion: 1, kind: 'crawl-checkpoint', current, checkpoint };
  assert.deepEqual(continuationFromReport(wrapper), checkpoint);
  const second = await runCheck({ current, continuation: checkpoint });
  assert.equal(second.continuation.counts.audited, 2);
  assert.equal(site.hits.get('/'), 1);
  assert.equal(site.hits.get('/next/'), 1);
  assert.throws(() => continuationFromReport({ ...portable, savedCrawl: { ...portable.savedCrawl, sessionId: 'different-session' } }), /does not match/u);
  assert.throws(() => continuationFromReport({ ...portable, savedCrawl: { ...portable.savedCrawl, latestBatch: 9 } }), /does not match/u);
  assert.throws(() => continuationFromReport({ ...portable, effectiveOrigin: 'https://unrelated.example' }), /origin/u);
  assert.throws(() => continuationFromReport({ ...portable, config: { ...portable.config, basePath: '/different/' } }), /same starting URL and crawl path/u);
  assert.throws(() => continuationFromReport({ ...wrapper, current: { ...current, startUrl: `${site.origin}/different/` } }), /same starting URL/u);
});

test('an oversized page is deferred whole, then recorded unavailable instead of looping forever', async t => {
  const huge = Array.from({ length: SCAN_LIMITS.references + 1 }, () => '<a href="/child/">Child</a>').join('');
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') { res.writeHead(404); res.end(); return; }
    html(res, req.url, req.url === '/' ? '<a href="/huge/">Huge page</a>' : huge);
  });
  const current = { startUrl: `${site.origin}/`, allowPrivate: true, maxPages: 250, maxChecks: 2500, concurrency: 1 };
  const first = await runCheck({ current });
  assert.equal(first.pages.length, 1);
  assert.equal(first.coverage.referenceLimitReached, true);
  assert.deepEqual(first.continuation.pending, [`${site.origin}/huge/`]);
  assert.equal(first.references.length, 1);
  const second = await runCheck({ current, continuation: first.continuation });
  assert.equal(second.pages.length, 1);
  assert.equal(second.pages[0].parseState, 'unavailable');
  assert.equal(second.pages[0].evidenceTruncated, true);
  assert.equal(second.continuation.pending.length, 0);
  assert.equal(second.continuation.canContinue, false);
  assert.equal(second.continuation.discoveryComplete, false);
  assert.ok(second.continuation.processedOther.some(item => item.url.endsWith('/huge/') && item.reason === 'reference-limit'));
  assert.equal(site.hits.get('/huge/'), 2);
  assert.equal(site.hits.get('/child/') ?? 0, 0);
});

test('a no-progress pause retains a manually resumable queue and can recover an older checkpoint', async t => {
  let origin;
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); res.end(`<urlset><url><loc>${origin}/next/</loc></url></urlset>`); return; }
    html(res, 'Resumed page');
  });
  origin = site.origin;
  const checkpoint = {
    version: 1, sessionId: 'no-progress', batch: 1, startUrl: `${site.origin}/`, origin: site.origin, basePath: '/',
    audited: [`${site.origin}/`], processedOther: [], pending: [], pendingSitemaps: [`${site.origin}/sitemap.xml`], reviewedSitemaps: [], discoveryComplete: false, discoveryIssues: [], canContinue: true,
  };
  const report = await runCheck({ current: { startUrl: `${site.origin}/`, allowPrivate: true, discoverSitemaps: false }, continuation: checkpoint });
  assert.equal(report.continuation.canContinue, true);
  assert.equal(report.coverage.complete, false);
  assert.ok(report.coverage.notes.some(issue => issue.includes('no progress')));
  assert.equal(site.hits.size, 0);
  const oldCheckpoint = { ...report.continuation, canContinue: false, discoveryIssues: ['Continuation stopped because this batch made no progress. Review the limits and recorded access problems before starting another scan.'] };
  assert.equal(validateContinuation(oldCheckpoint).canContinue, true, 'v0.6 false flag cannot hide a remaining queue');
  const resumed = await runCheck({ current: { startUrl: `${site.origin}/`, allowPrivate: true, discoverSitemaps: true }, continuation: oldCheckpoint });
  assert.equal(resumed.continuation.sessionId, checkpoint.sessionId);
  assert.equal(resumed.continuation.counts.audited, 2);
  assert.equal(resumed.continuation.pending.length, 0);
  assert.equal(resumed.continuation.pendingSitemaps.length, 0);
  assert.equal(resumed.continuation.canContinue, false);
  assert.equal(resumed.continuation.discoveryComplete, true);
  assert.equal(site.hits.get('/') ?? 0, 0, 'the previously checked entry page is not fetched again');
});

test('out-of-scope sitemap entries cannot consume the entire discovery allowance before valid scoped pages', async t => {
  let origin;
  const outside = Array.from({ length: 50001 }, (_, i) => `<url><loc>https://outside.example/article/${i}</loc></url>`).join('');
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); res.end(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${outside}<url><loc>${origin}/docs/hidden/</loc></url></urlset>`); return; }
    html(res, req.url);
  });
  origin = site.origin;
  const report = await scanSite({ startUrl: `${origin}/docs/`, basePath: '/docs/', allowPrivate: true, maxPages: 3 });
  assert.ok(report.pages.some(page => page.url === `${origin}/docs/hidden/`));
  assert.equal(report.continuation.pendingSitemaps.length, 0);
  assert.equal(report.continuation.counts.audited, 2);
  assert.equal(report.discovery.excludedCount, 50001);
  assert.equal(report.discovery.excluded.length, 1000);
  assert.equal(report.discovery.exclusionsTruncated, true);
});

test('large metadata pauses under the byte budget without serializing a giant report', async t => {
  const body = `<h1>${'a'.repeat(180)}</h1>`.repeat(24000);
  const site = await fixture(t, (req, res) => {
    if (req.url === '/sitemap.xml') { res.writeHead(404); res.end(); return; }
    html(res, 'Large metadata', body);
  });
  const report = await scanSite({ startUrl: `${site.origin}/`, allowPrivate: true, maxHtmlBytes: 5000000 });
  assert.equal(report.coverage.reportSizeLimitReached, true);
  assert.equal(report.pages[0].parseState, 'unavailable');
  assert.equal(report.pages[0].reason, 'report-size-limit');
  assert.equal(report.continuation.canContinue, false);
  assert.equal(report.continuation.discoveryComplete, false);
  assert.ok(JSON.stringify(report).length < 20000, 'oversized page evidence is replaced by an explicit unavailable record');
});
