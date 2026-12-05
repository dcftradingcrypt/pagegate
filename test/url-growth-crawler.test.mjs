import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { createCrawlSession, exportCrawlCheckpoint, getCrawlSessionProgress, scanSite } from '../src/crawler.mjs';
import { validateContinuation } from '../src/continuation.mjs';

async function fixture(t, handler) {
  const hits = [];
  const server = http.createServer((req, res) => { hits.push(req.url); handler(req, res); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { origin: `http://127.0.0.1:${server.address().port}`, hits };
}

function html(res, body, heading = true) {
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<!doctype html><html lang="en"><head><title>Fixture</title><meta name="description" content="Fixture"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>${heading ? '<h1>Fixture</h1>' : ''}${body}</body></html>`);
}

const config = origin => ({ startUrl: `${origin}/`, basePath: '/', allowPrivate: true, respectRobots: false, discoverSitemaps: false, concurrency: 1, maxPages: 50, maxChecks: 100 });
const href = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;');

function recursiveSite(req, res) {
  const url = new URL(req.url, 'http://fixture.test');
  if (url.pathname === '/') return html(res, '<a href="/a">Start</a><a href="/normal">Normal</a><a href="/list?page=2">Second page</a><a href="/en/normal">English</a><img src="/logo.png" alt="Logo">');
  if (url.pathname === '/a' || url.pathname === '/b') {
    const next = `${url.pathname === '/a' ? '/b' : '/a'}?from=${encodeURIComponent(req.url)}`;
    return html(res, `<a href="${href(next)}">Continue</a><a href="/normal">Normal</a>`);
  }
  if (url.pathname === '/normal') return html(res, '<a href="/missing">Missing destination</a>', false);
  if (url.pathname === '/missing') { res.writeHead(404); res.end('Missing'); return; }
  if (url.pathname === '/logo.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end('image'); return; }
  html(res, 'Real independent page');
}

test('a reproduced history expansion is held while independent pages, resources and failures are still inspected', async t => {
  const site = await fixture(t, recursiveSite);
  const progress = [];
  const report = await scanSite(config(site.origin), { onProgress: p => progress.push(p) });
  const checkpoint = report.continuation;
  assert.ok(checkpoint.urlGrowth.causes.length, 'the saved hold includes its reproduced cause');
  assert.ok(checkpoint.heldPageUrls.length > 0);
  assert.ok(report.pages.length < 20, 'a repeated mechanism is established without exhausting the fifty-page batch');
  assert.equal(checkpoint.runnablePendingCount, 0);
  assert.equal(checkpoint.canContinue, false, 'held-only work cannot create an automatic empty-batch loop');
  assert.equal(checkpoint.discoveryComplete, false);
  assert.equal(report.coverage.complete, false);
  assert.equal(checkpoint.pending.length, checkpoint.heldPageUrls.length);
  for (const url of checkpoint.heldPageUrls) {
    assert.ok(checkpoint.pending.includes(url));
    assert.equal(checkpoint.audited.includes(url), false);
    assert.equal(checkpoint.pendingResources.includes(url), false);
  }
  for (const path of ['/normal', '/list?page=2', '/en/normal']) assert.ok(checkpoint.audited.includes(`${site.origin}${path}`), path);
  assert.ok(report.findings.some(f => f.rule === 'seo-h1-missing' && f.sourceUrl === `${site.origin}/normal`));
  assert.ok(report.checks.some(c => c.requestedUrl === `${site.origin}/missing` && c.status === 404));
  assert.deepEqual(checkpoint.checkedResources, [`${site.origin}/logo.png`]);
  assert.ok(progress.some(p => p.heldPageCount > 0 && p.urlGrowth?.causes?.length));
  assert.deepEqual(validateContinuation(JSON.parse(JSON.stringify(checkpoint))).heldPageUrls, checkpoint.heldPageUrls);
});

test('proofs and selective holds survive one-page batches and an explicit release affects only the requested batch', async t => {
  const site = await fixture(t, recursiveSite);
  const current = { ...config(site.origin), maxPages: 1 };
  let continuation = null;
  for (let batch = 0; batch < 20; batch++) {
    const report = await scanSite(current, { continuation });
    continuation = JSON.parse(JSON.stringify(report.continuation));
    if (!continuation.canContinue) break;
  }
  assert.ok(continuation.heldPageUrls.length > 0);
  assert.ok(continuation.batch < 20, 'proof survives restarts instead of resetting each batch');
  const before = site.hits.length;
  const heldBefore = new Set(continuation.heldPageUrls);
  const ordinary = await scanSite(current, { continuation });
  assert.equal(site.hits.length, before, 'a normal resume does not silently release held paths');
  assert.equal(ordinary.continuation.canContinue, false);
  const released = await scanSite({ ...current, releaseUrlGrowthHolds: true }, { continuation: ordinary.continuation });
  assert.equal(released.pages.length, 1);
  assert.ok(heldBefore.has(released.pages[0].url));
  assert.ok(released.continuation.heldPageUrls.length > 0, 'newly generated matching links remain held');
  assert.ok(released.continuation.urlGrowth.causes.length > 0, 'release preserves the original evidence');
  const after = site.hits.length;
  const next = await scanSite(current, { continuation: released.continuation });
  assert.equal(site.hits.length, after, 'release is not a permanent bypass');
  assert.equal(next.continuation.canContinue, false);
});

test('independently seeded held URLs are inspected and failed evidence cannot forge unrelated holds', async t => {
  const site = await fixture(t, recursiveSite);
  const current = config(site.origin);
  const first = await scanSite(current);
  const held = first.continuation.heldPageUrls[0];
  const session = createCrawlSession(current, first.continuation);
  const released = await scanSite({ ...current, maxPages: 1, seedUrls: [held] }, { session, checkpointMode: 'delta' });
  assert.ok(released.pages.some(p => p.url === held));
  assert.equal(getCrawlSessionProgress(session).heldPageCount, exportCrawlCheckpoint(session).heldPageUrls.length);
  const invalid = JSON.parse(JSON.stringify(first.continuation));
  invalid.pending.push(`${site.origin}/unrelated`);
  invalid.heldPageUrls.push(`${site.origin}/unrelated`);
  assert.throws(() => validateContinuation(invalid), /does not match.*URL-growth/i);
  const resource = JSON.parse(JSON.stringify(first.continuation));
  resource.pendingResources.push(resource.heldPageUrls[0]);
  assert.throws(() => validateContinuation(resource), /held page.*pending page/i);
});

test('finite workflow steps and meaningful pagination are not suppressed by nested return URLs', async t => {
  const site = await fixture(t, (req, res) => {
    const url = new URL(req.url, 'http://fixture.test');
    if (url.pathname === '/') return html(res, '<a href="/wizard?stage=1">Start</a><a href="/page?page=1">First page</a>');
    if (url.pathname === '/wizard') {
      const stage = Number(url.searchParams.get('stage'));
      return html(res, stage < 5 ? `<a href="${href(`/wizard?stage=${stage + 1}&return_to=${encodeURIComponent(req.url)}`)}">Next step</a>` : 'Finished');
    }
    if (url.pathname === '/page') {
      const page = Number(url.searchParams.get('page'));
      return html(res, page < 4 ? `<a href="${href(`/page?page=${page + 1}&from=${encodeURIComponent(req.url)}`)}">Next page</a>` : 'Last page');
    }
    html(res, 'Done');
  });
  const report = await scanSite(config(site.origin));
  assert.equal(report.continuation.heldPageUrls.length, 0);
  assert.equal(report.continuation.audited.length, 10);
  assert.equal(report.continuation.canContinue, false);
  assert.equal(report.continuation.discoveryComplete, true);
});

test('a sitemap releases only its independently listed URL and that provenance survives a paused batch', async t => {
  let sitemapTarget = null;
  const site = await fixture(t, (req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(404); res.end(); return; }
    if (req.url === '/sitemap.xml') {
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end(`<urlset><url><loc>${href(sitemapTarget)}</loc></url></urlset>`); return;
    }
    recursiveSite(req, res);
  });
  const first = await scanSite(config(site.origin));
  sitemapTarget = first.continuation.heldPageUrls[0];
  const current = { ...config(site.origin), discoverSitemaps: true, maxChecks: 1, maxPages: 1 };
  const paused = await scanSite(current, { continuation: first.continuation });
  assert.ok(paused.continuation.pending.includes(sitemapTarget));
  assert.ok(paused.continuation.growthExemptPageUrls.includes(sitemapTarget));
  assert.equal(paused.continuation.heldPageUrls.includes(sitemapTarget), false);
  assert.equal(paused.continuation.canContinue, true);
  const next = await scanSite(current, { continuation: JSON.parse(JSON.stringify(paused.continuation)) });
  assert.ok(next.pages.some(page => page.url === sitemapTarget));
  assert.equal(next.continuation.growthExemptPageUrls.includes(sitemapTarget), false, 'provenance need not duplicate completed URLs');
  assert.ok(next.continuation.heldPageUrls.length > 0, 'its further copied history is still held');
});

test('progress observers and exported proof objects cannot mutate the live hold policy', async t => {
  const site = await fixture(t, recursiveSite);
  const current = config(site.origin), session = createCrawlSession(current);
  let attempts = 0;
  const report = await scanSite(current, {
    session,
    onProgress(progress) {
      if (!progress.urlGrowth?.causes?.length) return;
      attempts++;
      // The callback itself is observational. A bad consumer cannot erase a
      // cause or replace the transition used by the crawler's next selection.
      progress.urlGrowth.causes.length = 0;
    },
  });
  assert.ok(attempts > 0);
  assert.ok(report.continuation.heldPageUrls.length > 0);
  const exported = exportCrawlCheckpoint(session);
  assert.throws(() => { exported.urlGrowth.causes[0].transitions.length = 0; }, TypeError);
  assert.ok(getCrawlSessionProgress(session).urlGrowth.causes[0].transitions.length > 0);
  const hits = site.hits.length;
  await scanSite(current, { session });
  assert.equal(site.hits.length, hits, 'held paths remain held after an observer tries to modify them');
});

test('classifying a large saved expansion saves bounded deltas and keeps every URL without more requests', async t => {
  const marker = 'a'.repeat(1500);
  const site = await fixture(t, (req, res) => {
    const url = new URL(req.url, 'http://fixture.test');
    if (url.pathname === '/') return html(res, `<a href="/a?marker=${marker}">Start</a>`);
    const next = `${url.pathname === '/a' ? '/b' : '/a'}?marker=${marker}&from=${encodeURIComponent(req.url)}`;
    html(res, `<a href="${href(next)}">Continue</a>`);
  });
  const current = config(site.origin), first = await scanSite(current);
  const target = first.continuation.heldPageUrls[0];
  assert.ok(target);
  const checkpoint = JSON.parse(JSON.stringify(first.continuation));
  // Different actual encodings of the same observed literal marker preserve
  // exact URL identity. Each one still satisfies the reproduced transformation
  // and ancestry, so it is an appropriate saved-frontier classification case.
  const start = target.indexOf('marker=') + 'marker='.length;
  checkpoint.pending = Array.from({ length: 3500 }, (_, number) => {
    const prefix = Array.from({ length: 12 }, (_, bit) => number & (1 << bit) ? '%61' : 'a').join('');
    return target.slice(0, start) + prefix + target.slice(start + 12);
  });
  checkpoint.heldPageUrls = []; checkpoint.growthExemptPageUrls = [];
  checkpoint.heldPageCount = 0; checkpoint.growthExemptPageCount = 0;
  checkpoint.runnablePendingCount = checkpoint.pending.length;
  checkpoint.canContinue = true;
  checkpoint.counts.pending = checkpoint.pending.length;
  checkpoint.counts.known = checkpoint.counts.audited + checkpoint.counts.processedOther + (checkpoint.counts.checkedResources ?? 0) + checkpoint.counts.pending;
  const session = createCrawlSession(current, checkpoint), requestsBefore = site.hits.length;
  let batches = 0, classified = 0;
  while (getCrawlSessionProgress(session).canContinue && batches < 8) {
    const report = await scanSite(current, { session, checkpointMode: 'delta' });
    assert.equal(report.pages.length, 0);
    assert.equal(report.checks.length, 0);
    assert.ok(report.continuationDelta.heldPageUrlsAdded.length > 0, 'classification-only work counts as progress');
    classified += report.continuationDelta.heldPageUrlsAdded.length;
    assert.equal(report.crawlProgress.counts.pending, 3500, 'holding never removes pending identities');
    if (batches === 0) {
      assert.equal(report.crawlProgress.canContinue, true, 'storage work is saved before consuming the whole large delta');
      assert.ok(report.coverage.notes.some(note => note.includes('storage budget')));
    }
    batches++;
  }
  assert.ok(batches > 1 && batches < 8);
  assert.equal(classified, 3500);
  assert.equal(site.hits.length, requestsBefore);
  const saved = exportCrawlCheckpoint(session);
  assert.equal(saved.pending.length, 3500);
  assert.equal(saved.heldPageUrls.length, 3500);
  assert.equal(saved.runnablePendingCount, 0);
  assert.equal(saved.discoveryComplete, false);
});

function branchySite(req, res) {
    const url = new URL(req.url, 'http://fixture.test');
    if (url.pathname === '/') return html(res, '<a href="/a?branch=0">Trap</a><a href="/ordinary">Ordinary page</a><a href="/missing">Broken link</a>' +
      Array.from({ length: 150 }, (_, i) => `<a href="/article/${i}">Article ${i}</a>`).join(''));
    if (url.pathname === '/a' || url.pathname === '/b') {
      const nextPath = url.pathname === '/a' ? '/b' : '/a';
      return html(res, Array.from({ length: 40 }, (_, i) => `<a href="${href(`${nextPath}?branch=${i}&from=${encodeURIComponent(req.url)}`)}">Choice ${i}</a>`).join(''));
    }
    if (url.pathname === '/missing') { res.writeHead(404); res.end(); return; }
    html(res, 'Ordinary content', url.pathname !== '/ordinary');
}

test('connected probes reproduce a branchy trap early while ordinary pages still get scheduler turns', async t => {
  const site = await fixture(t, branchySite);
  let firstProof = null;
  const report = await scanSite({ ...config(site.origin), maxPages: 18 }, { onProgress(progress) {
    if (!firstProof && progress.urlGrowth?.causes?.length) firstProof = { pages: progress.pages, limitation: progress.urlGrowth.limitation };
  } });
  assert.ok(report.continuation.urlGrowth.causes.length > 0, 'a connected generation path is reproduced before visiting the whole normal frontier');
  assert.ok(report.continuation.heldPageUrls.length > 0);
  assert.ok(report.continuation.audited.includes(`${site.origin}/ordinary`));
  assert.ok(report.checks.some(check => check.requestedUrl === `${site.origin}/missing` && check.status === 404));
  assert.ok(report.continuation.pending.some(value => value.includes('/article/')), 'ordinary URLs remain queued for later batches');
  assert.equal(report.continuation.canContinue, true);
  assert.ok(firstProof && firstProof.pages < 18);
  assert.equal(firstProof.limitation, undefined, 'probe order establishes proof before the diagnostic working budget is exhausted');
  if (report.continuation.urlGrowth.limitation) {
    assert.equal(report.coverage.complete, false);
    assert.ok(report.coverage.notes.some(note => note.includes('witness-memory budget')));
  }
});

test('serialized one-page resumes extend saved probes without starving ordinary work', async t => {
  const site = await fixture(t, branchySite);
  const current = { ...config(site.origin), maxPages: 1 };
  let checkpoint = null;
  for (let batch = 0; batch < 10; batch++) {
    const report = await scanSite(current, { continuation: checkpoint });
    checkpoint = JSON.parse(JSON.stringify(report.continuation));
  }
  assert.ok(checkpoint.urlGrowth.causes.length > 0, 'saved connected witnesses take priority over the broad old frontier');
  assert.ok(checkpoint.audited.includes(`${site.origin}/ordinary`));
  assert.ok(checkpoint.processedOther.some(item => item.url === `${site.origin}/missing` && item.reason === 'http-404'));
  assert.ok(checkpoint.pending.some(value => value.includes('/article/')));
  assert.ok(checkpoint.heldPageUrls.length > 0);
  assert.equal(checkpoint.canContinue, true);
});
