import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { IDBFactory } from 'fake-indexeddb';
import { createCrawlSession, exportCrawlCheckpoint, getCrawlSessionProgress, scanSite } from '../src/crawler.mjs';
import { runCheck } from '../src/run.mjs';
import { validateContinuation } from '../src/continuation.mjs';
import { validateReport } from '../src/report.mjs';
import { openCrawlDatabase, storageTransaction } from '../web/session-store.js';
import { CHECKPOINT_JOURNAL_STORES, prepareCheckpointWrite, readJournalCheckpoint } from '../web/checkpoint-journal.js';

async function fixture(t, handler) {
  const hits = new Map();
  const server = http.createServer((req, res) => {
    hits.set(req.url, (hits.get(req.url) ?? 0) + 1);
    handler(req, res);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { origin: `http://127.0.0.1:${server.address().port}`, hits };
}

function html(res, body = '') {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<!doctype html><html lang="en"><head><title>Page</title><meta name="description" content="Page"></head><body><h1>Page</h1>${body}</body></html>`);
}

const settings = origin => ({ startUrl: `${origin}/`, basePath: '/', allowPrivate: true, respectRobots: false, discoverSitemaps: false, concurrency: 1, maxChecks: 20 });
const normalized = checkpoint => validateContinuation(JSON.parse(JSON.stringify(checkpoint)));

function commit(db, delta, baseCheckpoint = null) {
  return storageTransaction(db, CHECKPOINT_JOURNAL_STORES, 'readwrite', (tx, controls) => {
    prepareCheckpointWrite(tx, controls, { delta, baseCheckpoint, onStored: controls.setResult });
  });
}

test('pausing cannot promote an HTML fallback for a deferred resource into an endless crawl', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/') return html(res, '<a href="/real/">Article</a><img src="/missing/image.png" alt="Logo">');
    if (req.url === '/real/') return html(res, 'Article');
    return html(res, '<a href="next/">Fallback navigation</a>');
  });
  const current = settings(site.origin);
  const full = await scanSite({ ...current, maxPages: 100 });
  assert.deepEqual(full.continuation.audited.sort(), [`${site.origin}/`, `${site.origin}/real/`]);
  site.hits.clear();
  let checkpoint = null;
  for (let batch = 0; batch < 5; batch++) {
    const report = await scanSite({ ...current, maxPages: 1 }, { continuation: checkpoint });
    checkpoint = normalized(report.continuation);
    if (batch === 0) {
      assert.deepEqual(checkpoint.pendingResources, [`${site.origin}/missing/image.png`]);
      assert.equal(report.discovery.resources[0].state, 'unvisited');
    } else assert.equal(report.discovery.resources[0].state, 'checked-resource');
    validateReport(report);
    if (!checkpoint.canContinue) break;
  }
  assert.equal(checkpoint.batch, 2);
  assert.equal(checkpoint.canContinue, false);
  assert.deepEqual(checkpoint.audited.sort(), full.continuation.audited.sort());
  assert.deepEqual(checkpoint.checkedResources, [`${site.origin}/missing/image.png`]);
  assert.equal(site.hits.get('/missing/image.png'), 1);
  assert.equal([...site.hits.keys()].some(path => path.includes('/next/')), false);
});

test('a real navigation link promotes a checked resource and the journal preserves that intent', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/') return html(res, '<img src="/candidate" alt="Resource">');
    if (req.url === '/later/') return html(res, '<img src="/candidate" alt="Shared resource"><a href="/candidate">Read this page</a>');
    if (req.url === '/candidate') return html(res, '<a href="/child/">Child</a>');
    html(res);
  });
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const current = { ...settings(site.origin), maxPages: 1 };
  const session = createCrawlSession(current);
  const first = await runCheck({ current }, { session, checkpointMode: 'delta' });
  assert.equal(first.continuation, undefined);
  assert.deepEqual(first.continuationDelta.checkedResourcesAdded, [`${site.origin}/candidate`]);
  assert.equal(site.hits.get('/child/'), undefined);
  await commit(db, first.continuationDelta);

  const second = await runCheck({ current: { ...current, seedUrls: [`${site.origin}/later/`] } }, { session, checkpointMode: 'delta' });
  assert.deepEqual(second.continuationDelta.checkedResourcesRemoved, [`${site.origin}/candidate`]);
  assert.deepEqual(second.continuationDelta.pendingAdded, [`${site.origin}/candidate`]);
  assert.equal(second.crawlProgress.pendingResourceCount, 0, 'an image reference cannot downgrade a real link');
  assert.equal(site.hits.get('/candidate'), 1, 'the already checked resource was not refetched before page promotion');
  await commit(db, second.continuationDelta);
  for (let attempt = 0; attempt < 3 && getCrawlSessionProgress(session).canContinue; attempt++) {
    const report = await runCheck({ current }, { session, checkpointMode: 'delta' });
    await commit(db, report.continuationDelta);
  }
  const checkpoint = exportCrawlCheckpoint(session);
  assert.equal(checkpoint.canContinue, false);
  assert.equal(checkpoint.audited.length, 4);
  assert.equal(site.hits.get('/candidate'), 2, 'promotion fetches a fresh body for the HTML audit');
  assert.equal(site.hits.get('/child/'), 1);
  assert.deepEqual(normalized(await readJournalCheckpoint(db, checkpoint.sessionId)), normalized(checkpoint));
});

test('legacy queues and extension-looking page URLs keep their original scope and intent', async t => {
  const site = await fixture(t, (req, res) => html(res, req.url === '/article.png' ? '<a href="/next/">Next</a>' : ''));
  const checkpoint = {
    version: 1, sessionId: 'legacy-role', batch: 7, startUrl: `${site.origin}/`, origin: site.origin, basePath: '/',
    audited: [`${site.origin}/`], processedOther: [], pending: [`${site.origin}/article.png`], pendingSitemaps: [], reviewedSitemaps: [],
    discoveryComplete: false, discoveryIssues: [], canContinue: true,
  };
  const session = createCrawlSession(settings(site.origin), checkpoint);
  checkpoint.pending.push('https://outside.example/');
  checkpoint.audited.length = 0;
  const result = await scanSite(settings(site.origin), { session, checkpointMode: 'delta' });
  assert.equal(result.crawlProgress.counts.audited, 3);
  assert.equal(site.hits.get('/'), undefined);
  assert.equal(result.continuationDelta, undefined, 'the legacy checkpoint without saved totals establishes one normalized baseline');
  assert.deepEqual(result.continuation.audited, [`${site.origin}/`, `${site.origin}/article.png`, `${site.origin}/next/`]);
  assert.equal(result.crawlProgress.counts.pending, 0);
});

test('a sitemap can promote a deferred resource into a real page before the next batch', async t => {
  let origin;
  const site = await fixture(t, (req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(404); res.end(); return; }
    if (req.url === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); res.end(`<urlset><url><loc>${origin}/article.svg</loc></url></urlset>`); return; }
    if (req.url === '/') return html(res, '<img src="/article.svg" alt="Resource">');
    html(res, req.url === '/article.svg' ? '<a href="/child/">Child</a>' : '');
  });
  origin = site.origin;
  const current = { ...settings(origin), discoverSitemaps: true, maxPages: 1 };
  const first = await scanSite(current);
  assert.deepEqual(first.continuation.pending, [`${origin}/article.svg`]);
  assert.deepEqual(first.continuation.pendingResources, [], 'a sitemap is navigation provenance even when an image referenced the URL first');
  const second = await scanSite({ ...current, maxPages: 3 }, { continuation: first.continuation });
  assert.ok(second.continuation.audited.includes(`${origin}/article.svg`));
  assert.ok(second.continuation.audited.includes(`${origin}/child/`));
  assert.equal(second.continuation.canContinue, false);
});

test('resource checkpoint fields are scoped and pending resource roles must refer to queued URLs', () => {
  const base = {
    version: 1, sessionId: 'typed-roles', batch: 1, startUrl: 'https://example.test/blog/', origin: 'https://example.test', basePath: '/blog/',
    audited: [], processedOther: [], pending: ['https://example.test/blog/asset'], pendingResources: ['https://example.test/blog/asset#fragment'], checkedResources: ['https://example.test/blog/checked'],
    pendingSitemaps: [], reviewedSitemaps: [], discoveryComplete: false, discoveryIssues: [], canContinue: true,
  };
  const checkpoint = validateContinuation(base);
  assert.deepEqual(checkpoint.pendingResources, ['https://example.test/blog/asset']);
  assert.equal(checkpoint.counts.known, 2);
  assert.equal(checkpoint.counts.checkedResources, 1);
  assert.throws(() => validateContinuation({ ...base, pendingResources: ['https://example.test/blog/missing'] }), /absent from the continued crawl queue/);
  assert.throws(() => validateContinuation({ ...base, checkedResources: ['https://example.test/private'] }), /outside/);
  assert.throws(() => validateContinuation({ ...base, pendingResources: ['https://outside.test/blog/asset'] }), /outside/);
});

test('a 272726-URL imported frontier is validated once; each live batch emits only its own changes', async t => {
  const site = await fixture(t, (_req, res) => html(res));
  const current = { ...settings(site.origin), maxPages: 3 };
  const checkpoint = {
    version: 1, sessionId: 'large-real-shape', batch: 7, startUrl: `${site.origin}/`, origin: site.origin, basePath: '/',
    audited: Array.from({ length: 1013 }, (_, i) => `${site.origin}/old/${i}`), processedOther: [],
    pending: Array.from({ length: 272726 }, (_, i) => `${site.origin}/works/${i}.html`),
    pendingSitemaps: [], reviewedSitemaps: [], discoveryComplete: false, discoveryIssues: [], canContinue: true,
    counts: { audited: 1013, processedOther: 0, pending: 272726, known: 273739 },
  };
  const session = createCrawlSession(current, checkpoint);
  const nativeURL = globalThis.URL;
  let parsedUrls = 0;
  globalThis.URL = class extends nativeURL { constructor(...args) { super(...args); parsedUrls++; } };
  try {
    for (let index = 0; index < 2; index++) {
      const report = await runCheck({ current }, { session, checkpointMode: 'delta' });
      assert.equal(report.continuation, undefined);
      assert.equal(report.continuationDelta.auditedAdded.length, 3);
      assert.equal(report.continuationDelta.pendingRemoved.length, 3);
      assert.equal(report.crawlProgress.counts.pending, 272726 - 3 * (index + 1));
      assert.ok(JSON.stringify(report.continuationDelta).length < 5000, 'the remaining 272000 URLs are not serialized in the batch result');
      assert.ok(report.discovery.pages.length <= 3, 'only attempted prior URLs enter the immutable batch report');
    }
  } finally { globalThis.URL = nativeURL; }
  assert.ok(parsedUrls < 1000, `${parsedUrls} URL parses: a live batch must not revalidate or enqueue the cumulative frontier`);
  assert.equal([...site.hits.values()].reduce((sum, count) => sum + count, 0), 6);
  const exported = exportCrawlCheckpoint(session);
  assert.equal(exported.audited.length, 1019);
  assert.equal(exported.pending.length, 272720);
  assert.equal(exported.batch, 9);
});

test('a saved crawl above one million identities retains new links, redirect aliases and every pending role', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/redirect') { res.writeHead(301, { Location: '/final' }); res.end(); return; }
    if (req.url === '/final') return html(res, '<a href="/old/0">Already audited</a><a href="/next">New page</a><img src="/asset.png" alt="New resource">');
    if (req.url.endsWith('.png')) { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end('image'); return; }
    html(res);
  });
  const auditedCount = 1_000_001;
  const current = { ...settings(site.origin), maxPages: 1, maxChecks: 4 };
  const checkpoint = {
    version: 1, sessionId: 'beyond-old-lifetime-limit', batch: 4000, startUrl: `${site.origin}/`, origin: site.origin, basePath: '/',
    audited: Array.from({ length: auditedCount }, (_, i) => `${site.origin}/old/${i}`),
    processedOther: [{ url: `${site.origin}/old-missing`, state: 'unavailable', reason: 'http-404' }],
    pending: [`${site.origin}/redirect`, `${site.origin}/waiting`, `${site.origin}/pending.png`],
    pendingResources: [`${site.origin}/pending.png`], checkedResources: [`${site.origin}/checked.png`],
    pendingSitemaps: [], reviewedSitemaps: [], discoveryComplete: false, discoveryIssues: [], canContinue: true,
    counts: { audited: auditedCount, processedOther: 1, pending: 3, checkedResources: 1, known: auditedCount + 5 },
  };
  const session = createCrawlSession(current, checkpoint);
  const originalKnown = auditedCount + 5;
  assert.equal(getCrawlSessionProgress(session).counts.known, originalKnown);
  const first = await scanSite(current, { session, checkpointMode: 'delta' });
  validateReport(first);
  assert.equal(first.crawlProgress.counts.known, originalKnown + 3, 'the new redirect destination and both newly linked URLs are retained');
  assert.deepEqual(first.continuationDelta.auditedAdded, [`${site.origin}/final`]);
  assert.deepEqual(first.continuationDelta.processedOtherAdded, [{ url: `${site.origin}/redirect`, state: 'redirect-alias', reason: `Audited as ${site.origin}/final` }]);
  assert.deepEqual(first.continuationDelta.pendingAdded, [`${site.origin}/next`, `${site.origin}/asset.png`]);
  assert.deepEqual(first.continuationDelta.pendingRemoved, [`${site.origin}/redirect`]);
  assert.deepEqual(first.continuationDelta.pendingResourcesAdded, [`${site.origin}/asset.png`]);
  assert.equal(first.coverage.pageLimitReached, true);
  assert.equal(first.pages.length, 1);
  assert.ok(JSON.stringify(first.continuationDelta).length < 5000, 'saving a bounded batch does not copy the million completed identities');
  assert.equal(first.crawlProgress.discoveryIssues.length, 0, 'cumulative history must not discard additional discoveries');

  const second = await scanSite(current, { session });
  assert.equal(second.continuation.audited.length, auditedCount + 2, 'full checkpoints also retain every audited identity');
  assert.deepEqual(second.continuation.pending, [`${site.origin}/pending.png`, `${site.origin}/next`, `${site.origin}/asset.png`]);
  assert.deepEqual(second.continuation.pendingResources, [`${site.origin}/pending.png`, `${site.origin}/asset.png`]);
  const resumed = createCrawlSession(current, second.continuation);
  for (let batch = 0; batch < 2; batch++) {
    const report = await scanSite(current, { session: resumed, checkpointMode: 'delta' });
    assert.ok(report.pages.length <= current.maxPages);
    assert.ok(report.coverage.checksPerformed <= current.maxChecks);
  }
  const final = exportCrawlCheckpoint(resumed);
  assert.equal(final.audited.length, auditedCount + 3);
  for (let index = 0; index < auditedCount; index++) assert.equal(final.audited[index], checkpoint.audited[index]);
  assert.deepEqual(final.processedOther, [checkpoint.processedOther[0], { url: `${site.origin}/redirect`, state: 'redirect-alias', reason: `Audited as ${site.origin}/final` }]);
  assert.deepEqual(final.checkedResources, [`${site.origin}/checked.png`, `${site.origin}/pending.png`, `${site.origin}/asset.png`]);
  assert.deepEqual(final.pending, []);
  assert.deepEqual(final.pendingResources, []);
  assert.equal(final.counts.known, originalKnown + 3);
  assert.equal(final.discoveryComplete, true);
  assert.equal(final.canContinue, false);
  assert.equal(final.batch, 4004);
  assert.equal(site.hits.get('/old/0'), undefined, 'an already audited URL is never fetched again');
  assert.equal(site.hits.get('/checked.png'), undefined, 'an already checked resource is never fetched again');
  assert.equal([...site.hits.values()].reduce((sum, hits) => sum + hits, 0), 6);
  for (const hits of site.hits.values()) assert.equal(hits, 1);
});

test('live session handles reject concurrent use and exported objects cannot mutate saved state', async t => {
  let releaseEntry;
  const gate = new Promise(resolve => { releaseEntry = resolve; });
  const site = await fixture(t, async (req, res) => {
    if (req.url === '/') { await gate; return html(res, '<a href="/missing">Missing</a>'); }
    res.writeHead(404); res.end();
  });
  const current = settings(site.origin), session = createCrawlSession(current);
  assert.equal(getCrawlSessionProgress(session).batch, 0);
  assert.throws(() => exportCrawlCheckpoint(session), /first batch/);
  assert.throws(() => getCrawlSessionProgress({}), /Unknown crawl session/);
  const running = scanSite(current, { session, checkpointMode: 'delta' });
  await assert.rejects(scanSite(current, { session, checkpointMode: 'delta' }), /already has a running batch/);
  assert.throws(() => exportCrawlCheckpoint(session), /running batch/);
  releaseEntry();
  const report = await running;
  const checkpoint = exportCrawlCheckpoint(session);
  checkpoint.processedOther[0].reason = 'modified-export';
  checkpoint.pending.push('https://outside.example/');
  report.continuationDelta.processedOtherAdded[0].state = 'not-html';
  assert.equal(getCrawlSessionProgress(session).unavailable, 1);
  assert.equal(getCrawlSessionProgress(session).nonHtml, 0);
  assert.notEqual(exportCrawlCheckpoint(session).processedOther[0].reason, 'modified-export');
  assert.equal(exportCrawlCheckpoint(session).pending.length, 0);
  await assert.rejects(scanSite({ ...current, basePath: '/changed/' }, { session, checkpointMode: 'delta' }), /same starting URL and crawl path/);
});

test('a cancelled untouched entry can establish its redirected origin only through an explicit full snapshot', async t => {
  const destination = await fixture(t, (_req, res) => html(res));
  const source = await fixture(t, (_req, res) => { res.writeHead(302, { Location: `${destination.origin}/` }); res.end(); });
  const current = settings(source.origin), session = createCrawlSession(current);
  const first = await scanSite(current, { session, checkpointMode: 'delta', signal: AbortSignal.abort() });
  assert.equal(first.continuationDelta.baseBatch, 0);
  assert.deepEqual(first.continuationDelta.pendingAdded, [`${source.origin}/`]);
  const transitionBase = exportCrawlCheckpoint(session);
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  await commit(db, first.continuationDelta);
  const resumed = await scanSite(current, { session, checkpointMode: 'delta' });
  assert.equal(resumed.continuationDelta, undefined);
  assert.equal(resumed.continuation.origin, destination.origin);
  assert.deepEqual(resumed.scopeTransition, { reason: 'entry-redirect', baseBatch: 1, origin: source.origin, basePath: '/' });
  assert.deepEqual(resumed.continuation.audited, [`${destination.origin}/`]);
  validateReport(resumed);
  await storageTransaction(db, CHECKPOINT_JOURNAL_STORES, 'readwrite', (tx, controls) => {
    prepareCheckpointWrite(tx, controls, { checkpoint: resumed.continuation, scopeTransition: resumed.scopeTransition, transitionBase, onStored: controls.setResult });
  });
  assert.deepEqual(normalized(await readJournalCheckpoint(db, transitionBase.sessionId)), normalized(exportCrawlCheckpoint(session)));
});

test('an explicit crawl folder cannot acquire an out-of-folder redirect in its private checkpoint', async t => {
  const site = await fixture(t, (req, res) => {
    if (req.url === '/blog/') { res.writeHead(302, { Location: '/outside/' }); res.end(); return; }
    html(res);
  });
  const report = await scanSite({ ...settings(site.origin), startUrl: `${site.origin}/blog/`, basePath: '/blog/' });
  assert.equal(report.continuation.audited.length, 0);
  assert.deepEqual(report.continuation.processedOther, [{ url: `${site.origin}/blog/`, state: 'unavailable', reason: 'redirect-outside-scope' }]);
  validateReport(report);
});

test('failed declared sitemaps are attempted once per crawl, retain their failure, and survive resume', async t => {
  let origin;
  const site = await fixture(t, (req, res) => {
    if (req.url === '/robots.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(`User-agent: *\nAllow: /\n${['missing.xml', 'invalid.xml', 'unavailable.xml'].map(name => `Sitemap: ${origin}/${name}`).join('\n')}`);
      return;
    }
    if (['/missing.xml', '/sitemap.xml'].includes(req.url)) { res.writeHead(404); res.end(); return; }
    if (req.url === '/invalid.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); res.end('<urlset><url>'); return; }
    if (req.url === '/unavailable.xml') { res.writeHead(503); res.end(); return; }
    const page = req.url === '/' ? 0 : Number(req.url.slice(1));
    html(res, page < 3 ? `<a href="/${page + 1}">Next</a>` : '');
  });
  origin = site.origin;
  const current = { ...settings(origin), respectRobots: true, discoverSitemaps: true, maxPages: 1 };
  let session = createCrawlSession(current);
  const first = await scanSite(current, { session, checkpointMode: 'delta' });
  assert.deepEqual(first.discovery.sitemaps.filter(map => map.source === 'robots').map(map => [new URL(map.url).pathname, map.state, map.reason]), [
    ['/missing.xml', 'unverified', 'http-404'],
    ['/invalid.xml', 'invalid', 'invalid-sitemap-xml'],
    ['/unavailable.xml', 'unverified', 'http-503'],
  ]);
  assert.equal(first.discovery.counts.sitemapsRead, 0, 'finished failures must never be reported as successfully read');
  assert.equal(first.crawlProgress.discoveryComplete, false);
  assert.equal(first.crawlProgress.discoveryIssues.length, 3);
  assert.equal(first.continuationDelta.reviewedSitemapsAdded.length, 4, 'the default missing sitemap and declared failures are all completed attempts');
  for (let batch = 2; batch <= 4; batch++) {
    if (batch === 3) session = createCrawlSession(current, normalized(exportCrawlCheckpoint(session)));
    const report = await scanSite(current, { session, checkpointMode: 'delta' });
    assert.equal(report.discovery.sitemaps.length, 0, 'a continuation must not revive completed failures from robots.txt');
    assert.equal(report.discovery.counts.sitemapsRead, 0);
    assert.equal(report.crawlProgress.discoveryIssues.length, 3);
    assert.equal(report.coverage.complete, false, 'remembered discovery failures remain visible even after the page queue completes');
  }
  assert.equal(exportCrawlCheckpoint(session).canContinue, false);
  for (const path of ['/missing.xml', '/invalid.xml', '/unavailable.xml', '/sitemap.xml', '/', '/1', '/2', '/3']) assert.equal(site.hits.get(path), 1, `${path} should be requested only once`);

  await scanSite(current, { checkpointMode: 'delta' });
  for (const path of ['/missing.xml', '/invalid.xml', '/unavailable.xml']) assert.equal(site.hits.get(path), 2, 'starting a fresh crawl must recheck a previously failed sitemap');
});

test('budget-limited and cancelled sitemap attempts remain pending until a later batch reads them', async t => {
  let origin, cancelMapRequest;
  const site = await fixture(t, (req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(`User-agent: *\nAllow: /\nSitemap: ${origin}/map.xml`); return; }
    if (req.url === '/map.xml') {
      if (cancelMapRequest) { cancelMapRequest(); res.destroy(); return; }
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end(`<urlset><url><loc>${origin}/hidden/</loc></url></urlset>`);
      return;
    }
    html(res);
  });
  origin = site.origin;
  const current = { ...settings(origin), respectRobots: true, discoverSitemaps: true, maxPages: 1, maxChecks: 1 };
  const session = createCrawlSession(current);
  const limited = await scanSite(current, { session, checkpointMode: 'delta' });
  assert.deepEqual(limited.continuationDelta.pendingSitemapsAdded, [`${origin}/map.xml`]);
  assert.deepEqual(limited.continuationDelta.reviewedSitemapsAdded, []);
  assert.equal(site.hits.get('/map.xml') ?? 0, 0);
  assert.equal(limited.discovery.sitemaps[0].reason, 'check-limit');

  const controller = new AbortController();
  cancelMapRequest = () => controller.abort();
  const cancelled = await scanSite({ ...current, maxChecks: 20 }, { session, checkpointMode: 'delta', signal: controller.signal });
  assert.equal(cancelled.coverage.cancelled, true);
  assert.equal(cancelled.discovery.sitemaps[0].reason, 'cancelled');
  assert.deepEqual(exportCrawlCheckpoint(session).pendingSitemaps, [`${origin}/map.xml`]);
  assert.deepEqual(exportCrawlCheckpoint(session).reviewedSitemaps, []);

  cancelMapRequest = null;
  const completed = await scanSite({ ...current, maxChecks: 20 }, { session, checkpointMode: 'delta' });
  assert.equal(completed.discovery.counts.sitemapsRead, 1);
  assert.equal(completed.discovery.sitemaps[0].state, 'read');
  assert.deepEqual(exportCrawlCheckpoint(session).pendingSitemaps, []);
  assert.deepEqual(exportCrawlCheckpoint(session).reviewedSitemaps, [`${origin}/map.xml`]);
  assert.equal(site.hits.get('/map.xml'), 2, 'one cancelled request is retried exactly once');
  assert.equal(site.hits.get('/hidden/'), 1);
});
