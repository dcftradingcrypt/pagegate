import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { scanSite, createCrawlSession, exportCrawlCheckpoint, getCrawlSessionProgress } from '../src/crawler.mjs';
import { fetchUrl, isPublicAddress, normalizeHttpUrl, parseRobots } from '../src/network.mjs';

async function fixture(t, handler) {
  const hits = new Map();
  const server = http.createServer((req, res) => {
    hits.set(req.url, (hits.get(req.url) ?? 0) + 1);
    if (req.url === '/robots.txt' && !handler.robots) { res.writeHead(404); res.end(); return; }
    handler(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); });
  return { url: `http://127.0.0.1:${server.address().port}`, hits };
}

function html(res, body, status = 200) { res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(body); }

async function batchBoundaryFixture(t) {
  const waiting = [];
  let released = false;
  const site = await fixture(t, (req, res) => {
    if (req.url === '/') { html(res, '<title>Start</title>' + ['a', 'b', 'c', 'd'].map(path => `<a href="/${path}">${path}</a>`).join('')); return; }
    const reply = () => html(res, `<title>${req.url}</title><!--${'x'.repeat(1500)}ONLY_RAW_BODY-->`);
    if (released) { reply(); return; }
    waiting.push(reply);
    // All four requests are in flight before the first fills the page budget.
    if (waiting.length === 4) { released = true; waiting.splice(0).forEach(send => send()); }
  });
  return { ...site, config: { startUrl: site.url, allowPrivate: true, respectRobots: false, discoverSitemaps: false, maxPages: 2, concurrency: 4 } };
}

test('real HTTP crawl retains source evidence, checks fragments, shares redirect responses, and respects robots', async (t) => {
  const handler = (req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('User-agent: *\nDisallow: /private\n'); return; }
    if (req.url === '/') { html(res, `<title>Release</title>
<a href="/ok#present">Good section</a>
<a href="/ok#missing">Missing section</a>
<img src="/gone.png" alt="Hero">
<img src="/html-image" alt="Fallback">
<a href="/jump">Old route</a>
<a href="/end">New route</a>
<script src="/asset.js"></script>
<a href="/private">Restricted</a>
<a href="https://example.com/external">External</a>`); return; }
    if (req.url === '/ok') { html(res, '<h1 id="present">Present</h1>'); return; }
    if (req.url === '/jump') { res.writeHead(302, { Location: '/end' }); res.end(); return; }
    if (req.url === '/end') { html(res, '<h1>Destination</h1>'); return; }
    if (req.url === '/html-image') { html(res, '<h1>Incorrect asset fallback</h1>'); return; }
    if (req.url === '/asset.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end('console.log(1)'); return; }
    html(res, '<h1>Missing</h1>', 404);
  };
  handler.robots = true;
  const { url, hits } = await fixture(t, handler);
  const report = await scanSite({ startUrl: `${url}/`, allowPrivate: true });
  assert.equal(hits.get('/robots.txt'), 1);
  assert.equal(hits.get('/ok'), 1);
  assert.equal(hits.get('/end'), 1, 'redirect target and direct reference share a network response');
  assert.equal(hits.get('/private') ?? 0, 0);
  assert.equal(report.checks.find((check) => check.requestedUrl === `${url}/private`).reason, 'robots-disallowed');
  assert.equal(report.checks.find((check) => check.requestedUrl.startsWith('https://example.com')).reason, 'external-not-checked');
  assert.deepEqual(report.findings.filter((finding) => finding.severity === 'error').map((finding) => finding.rule).sort(), ['asset-type-mismatch', 'http-error', 'missing-anchor']);
  const missing = report.findings.find((finding) => finding.rule === 'missing-anchor');
  const source = report.references.find((reference) => reference.id === missing.evidenceIds[0]);
  assert.equal(source.line, 3);
  assert.match(source.snippet, /\/ok#missing/);
  assert.equal(report.coverage.complete, false);
});

test('intentional external exclusion does not make an otherwise complete scope incomplete', async (t) => {
  const { url } = await fixture(t, (_req, res) => html(res, '<a href="https://example.com/">Outside</a>'));
  const report = await scanSite({ startUrl: url, allowPrivate: true });
  assert.equal(report.coverage.complete, true);
  assert.equal(report.coverage.unverified, 0);
  assert.equal(report.findings.filter((finding) => !finding.auditVersion).length, 0);
});

test('prior routes are requested even after their navigation disappears, and stay inside basePath', async (t) => {
  const { url, hits } = await fixture(t, (req, res) => {
    if (req.url === '/docs/') html(res, '<title>New navigation</title>');
    else html(res, 'Gone', 404);
  });
  const report = await scanSite({ startUrl: `${url}/docs/`, allowPrivate: true, seedUrls: [`${url}/docs/old.html`, `${url}/elsewhere`] });
  assert.equal(report.config.basePath, '/docs/');
  assert.equal(hits.get('/docs/old.html'), 1);
  assert.equal(hits.get('/elsewhere') ?? 0, 0);
  const finding = report.findings.find((item) => item.targetUrl === `${url}/docs/old.html`);
  assert.equal(finding.rule, 'missing-route');
  assert.equal(report.findings.filter((item) => item.targetUrl === finding.targetUrl && item.severity === 'error').length, 1);
});

test('entry redirects remap seeded prior routes across origin and base path, preserving queries', async (t) => {
  const target = await fixture(t, (req, res) => html(res, req.url === '/new/' ? '<h1>New home</h1>' : '<h1>Gone</h1>', req.url === '/new/' ? 200 : 404));
  const entry = await fixture(t, (_req, res) => { res.writeHead(301, { Location: `${target.url}/new/` }); res.end(); });
  const report = await scanSite({ startUrl: `${entry.url}/old/`, allowPrivate: true, seedUrls: [`${entry.url}/old/lost?edition=2`] });
  assert.equal(report.effectiveOrigin, target.url);
  assert.equal(report.config.basePath, '/new/');
  assert.deepEqual(report.config.seedUrls, [`${target.url}/new/lost?edition=2`]);
  assert.equal(target.hits.get('/new/lost?edition=2'), 1);
  assert.equal(entry.hits.get('/old/lost?edition=2') ?? 0, 0);
  assert.equal(report.findings.find((finding) => finding.rule === 'missing-route').targetUrl, `${target.url}/new/lost?edition=2`);
});

test('entry redirects also remap only internal absolute critical destinations, preserving fragments', async (t) => {
  const external = 'https://outside.example/old/contact/#team';
  const target = await fixture(t, (req, res) => html(res, req.url === '/new/'
    ? `<a href="${target.url}/new/contact/#team">Contact</a><a href="${external}">Partner</a>`
    : '<h1 id="team">Team</h1>'));
  const entry = await fixture(t, (_req, res) => { res.writeHead(301, { Location: `${target.url}/new/` }); res.end(); });
  const report = await scanSite({
    startUrl: `${entry.url}/old/`, allowPrivate: true,
    criticalLinks: [
      { id: 'absolute', sourcePath: '/', destination: `${entry.url}/old/contact/#team` },
      { id: 'relative', sourcePath: '/', destination: '/contact/#team' },
      { id: 'external', sourcePath: '/', destination: external },
    ],
  });
  assert.equal(report.config.criticalLinks[0].destination, `${target.url}/new/contact/#team`);
  assert.equal(report.config.criticalLinks[1].destination, '/contact/#team');
  assert.equal(report.config.criticalLinks[2].destination, external);
  assert.equal(report.findings.some((finding) => finding.rule === 'critical-link-missing'), false);
});

test('critical source pages are seeded and checked without a link from the entry page', async (t) => {
  const { url, hits } = await fixture(t, (req, res) => html(res, req.url === '/docs/contact/' ? '<h1>Contact</h1>' : '<h1>Docs</h1>'));
  const report = await scanSite({
    startUrl: `${url}/docs/`, allowPrivate: true,
    criticalLinks: [{ id: 'contact-booking', sourcePath: '/contact/', destination: '/booking/', label: 'Book a call' }],
  });
  assert.equal(hits.get('/docs/contact/'), 1);
  const finding = report.findings.find((item) => item.rule === 'critical-link-missing');
  assert.equal(finding.targetUrl, `${url}/docs/booking/`);
});

test('bounded concurrency does not overshoot check or page limits', async (t) => {
  const { url, hits } = await fixture(t, (req, res) => html(res, req.url === '/' ? Array.from({ length: 12 }, (_, index) => `<a href="/p${index}">${index}</a>`).join('') : '<h1>Page</h1>'));
  const report = await scanSite({ startUrl: url, allowPrivate: true, discoverSitemaps: false, maxPages: 2, maxChecks: 3, concurrency: 8 });
  const actualChecks = [...hits.entries()].filter(([path]) => path !== '/robots.txt').reduce((total, [, count]) => total + count, 0);
  assert.equal(actualChecks, 3);
  assert.equal(report.coverage.checksPerformed, 3);
  assert.equal(report.pages.length, 2);
  assert.equal(report.pages.filter((page) => page.parseState === 'complete').length, 2);
  assert.equal(report.coverage.pageLimitReached, true);
  assert.equal(report.coverage.checkLimitReached, true);
  assert.equal(report.coverage.complete, false);
});

test('linked images and videos do not consume HTML page slots, regardless of file extension', async (t) => {
  const assets = ['/hero.webp', '/download?video=1', '/thumbnail', '/clip.mp4'];
  const { url } = await fixture(t, (req, res) => {
    if (req.url === '/') {
      html(res, `${assets.map((path) => `<a href="${path}">Media</a>`).join('')}<a href="/guide">Guide</a><a href="/looks-like-image.png">HTML page</a>`);
      return;
    }
    if (assets.includes(req.url)) {
      res.writeHead(200, { 'Content-Type': req.url.includes('video') || req.url.endsWith('.mp4') ? 'video/mp4' : 'image/webp' });
      res.end('fixture asset');
      return;
    }
    html(res, '<h1 id="content">An actual HTML route</h1>');
  });
  const report = await scanSite({ startUrl: url, allowPrivate: true, maxPages: 3, maxChecks: 20, concurrency: 4 });
  assert.deepEqual(report.pages.map((page) => new URL(page.url).pathname).sort(), ['/', '/guide', '/looks-like-image.png']);
  assert.equal(report.pages.every((page) => page.parseState === 'complete'), true);
  for (const path of assets) assert.equal(report.checks.find((check) => check.requestedUrl === `${url}${path}`).outcome, 'ok');
  assert.equal(report.coverage.checksPerformed, 8); // Seven destinations plus the optional sitemap discovery request.
  assert.equal(report.coverage.pageLimitReached, false);
  assert.equal(report.coverage.complete, true);
});

test('a non-HTML entry is still recorded and cannot appear as a complete website scan', async (t) => {
  const { url } = await fixture(t, (_req, res) => { res.writeHead(200, { 'Content-Type': 'video/mp4' }); res.end('video'); });
  const report = await scanSite({ startUrl: url, allowPrivate: true, maxPages: 1 });
  assert.equal(report.pages.length, 1);
  assert.equal(report.pages[0].parseState, 'not-html');
  assert.equal(report.checks[0].outcome, 'ok');
  assert.equal(report.coverage.complete, false);
});

test('truncated HTML does not produce invented missing-anchor findings', async (t) => {
  const { url } = await fixture(t, (req, res) => html(res, req.url === '/' ? '<a href="/long#tail">Tail</a>' : `<p>${'x'.repeat(1000)}</p><h2 id="tail">Tail</h2>`));
  const report = await scanSite({ startUrl: url, allowPrivate: true, maxHtmlBytes: 256 });
  assert.equal(report.pages.find((page) => page.url === `${url}/long`).parseState, 'truncated');
  assert.equal(report.checks.find((check) => check.requestedUrl === `${url}/long`).reason, 'body-limit');
  assert.equal(report.findings.some((finding) => finding.rule === 'missing-anchor'), false);
  assert.equal(report.coverage.complete, false);
});

test('compressed HTML is decoded and its decompressed bytes remain bounded', async (t) => {
  const { url } = await fixture(t, (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Encoding': 'gzip' });
    res.end(gzipSync(`<h1>${'x'.repeat(4000)}</h1>`));
  });
  const complete = await fetchUrl(url, { allowPrivate: true, maxBytes: 5000 });
  assert.equal(complete.body.length, 4009);
  assert.equal(complete.check.outcome, 'ok');
  const limited = await fetchUrl(url, { allowPrivate: true, maxBytes: 256 });
  assert.equal(limited.check.reason, 'body-limit');
  assert.equal(Buffer.byteLength(limited.body), 256);
});

test('an unavailable robots response preserves the concrete reason and does not fetch the page', async (t) => {
  const handler = (req, res) => { res.writeHead(req.url === '/robots.txt' ? 503 : 200); res.end(); };
  handler.robots = true;
  const { url, hits } = await fixture(t, handler);
  const report = await scanSite({ startUrl: url, allowPrivate: true });
  assert.equal(report.checks[0].reason, 'robots-unavailable:http-503');
  assert.equal(hits.get('/') ?? 0, 0);
  assert.equal(report.coverage.complete, false);
});

test('403, 429, and timeouts remain unverified, not broken', async (t) => {
  const { url } = await fixture(t, (req, res) => {
    if (req.url === '/') { html(res, '<a href="/denied">A</a><a href="/rate">B</a><a href="/slow">C</a>'); return; }
    if (req.url === '/slow') return;
    res.writeHead(req.url === '/denied' ? 403 : 429); res.end();
  });
  const report = await scanSite({ startUrl: url, allowPrivate: true, timeoutMs: 100 });
  assert.equal(report.coverage.unverified, 3);
  assert.equal(report.findings.some((finding) => finding.severity === 'error'), false);
  assert.equal(report.checks.find((check) => check.requestedUrl.endsWith('/slow')).reason, 'timeout');
});

test('cancellation returns partial evidence promptly', async (t) => {
  const controller = new AbortController();
  let cancelledAt;
  const { url, hits } = await fixture(t, (req, res) => {
    if (req.url === '/') { html(res, '<a href="/slow">Slow</a>'); return; }
    if (req.url === '/slow') {
      // This linked request cannot start until the entry HTML was parsed.
      // Cancel the outstanding request, independent of CI startup speed.
      cancelledAt = performance.now();
      controller.abort();
      return;
    }
    res.writeHead(404); res.end();
  });
  const report = await scanSite({ startUrl: url, allowPrivate: true, timeoutMs: 5000 }, { signal: controller.signal });
  assert.equal(hits.get('/slow'), 1);
  assert.ok(performance.now() - cancelledAt < 1500);
  assert.equal(report.coverage.cancelled, true);
  assert.equal(report.coverage.complete, false);
  assert.ok(report.pages.some((page) => page.url === `${url}/` && page.parseState === 'complete'));
  assert.equal(report.checks.find((check) => check.requestedUrl === `${url}/slow`).reason, 'cancelled');
});

test('live batches reuse deferred HTML without fetching or auditing a page twice', async (t) => {
  const { config, hits } = await batchBoundaryFixture(t), session = createCrawlSession(config);
  const first = await scanSite(config, { session, checkpointMode: 'delta' });
  assert.equal(first.pages.length, 2);
  assert.equal(first.checks.length, 5);
  const checkpoint = exportCrawlCheckpoint(session);
  assert.equal(checkpoint.pending.length, 3);
  assert.equal(JSON.stringify(checkpoint).includes('ONLY_RAW_BODY'), false);
  assert.equal(JSON.stringify(first.continuationDelta).includes('ONLY_RAW_BODY'), false);
  assert.equal(Object.hasOwn(checkpoint, 'deferredResponses'), false);
  const second = await scanSite(config, { session, checkpointMode: 'delta' });
  const third = await scanSite(config, { session, checkpointMode: 'delta' });
  const reports = [first, second, third], audited = reports.flatMap(report => report.pages.map(page => page.finalUrl));
  assert.deepEqual(reports.map(report => report.pages.length), [2, 2, 1]);
  assert.equal(audited.length, 5); assert.equal(new Set(audited).size, 5);
  assert.equal([...hits.values()].reduce((sum, count) => sum + count, 0), 5);
  assert.ok([...hits.values()].every(count => count === 1));
  assert.deepEqual(reports.map(report => report.coverage.checksPerformed), [5, 3, 1], 'reused URL checks still obey each batch budget');
  assert.ok([second, third].flatMap(report => report.checks).every(check => check.requestCount === 0 && check.cacheHits === 1 && check.reusedFromBatch === 1));
  assert.equal(getCrawlSessionProgress(session).counts.audited, 5);
  assert.equal(getCrawlSessionProgress(session).counts.pending, 0);
});

test('HTML deferred by the evidence-size limit is consumed by the next live batch', async (t) => {
  const waiting = [];
  const body = '<title>Many descriptions</title>' + `<meta name="description" content="${'x'.repeat(1000)}">`.repeat(3500);
  const { url, hits } = await fixture(t, (req, res) => {
    if (req.url === '/') { html(res, '<title>Start</title><a href="/a">A</a><a href="/b">B</a>'); return; }
    waiting.push(res);
    if (waiting.length === 2) waiting.splice(0).forEach(response => html(response, body));
  });
  const config = { startUrl: url, allowPrivate: true, respectRobots: false, discoverSitemaps: false, maxPages: 10, maxHtmlBytes: 5000000, concurrency: 2 };
  const session = createCrawlSession(config), first = await scanSite(config, { session });
  assert.equal(first.coverage.reportSizeLimitReached, true);
  assert.equal(first.pages.length, 2);
  assert.equal(first.continuation.pending.length, 1);
  const second = await scanSite(config, { session });
  assert.equal(second.pages.length, 1);
  assert.equal(second.pages[0].seo.descriptions.length, 3500);
  assert.equal(second.checks[0].requestCount, 0);
  assert.equal(second.continuation.counts.audited, 3);
  assert.equal(second.continuation.pending.length, 0);
  assert.equal(hits.get('/a'), 1); assert.equal(hits.get('/b'), 1);
});

test('an HTTP error arriving at the page boundary is carried forward without another request', async (t) => {
  let pageCompleted = false, missingResponse = null;
  const finishMissing = () => {
    if (pageCompleted && missingResponse) { html(missingResponse, '<h1>Missing</h1><!--MISSING_BODY_ONLY-->', 404); missingResponse = null; }
  };
  const { url, hits } = await fixture(t, (req, res) => {
    if (req.url === '/') { html(res, '<a href="/ok">OK</a><a href="/missing">Missing</a>'); return; }
    if (req.url === '/ok') { html(res, '<title>OK</title>'); return; }
    missingResponse = res; finishMissing();
  });
  const config = { startUrl: url, allowPrivate: true, respectRobots: false, discoverSitemaps: false, maxPages: 2, concurrency: 2 };
  const session = createCrawlSession(config);
  const first = await scanSite(config, { session, onProgress: progress => {
    if (progress.phase === 'crawling' && progress.url === `${url}/ok`) { pageCompleted = true; finishMissing(); }
  } });
  assert.equal(first.pages.length, 2);
  assert.deepEqual(first.continuation.pending, [`${url}/missing`]);
  assert.equal(first.checks.find(check => check.requestedUrl.endsWith('/missing')).status, 404);
  const second = await scanSite(config, { session });
  assert.equal(hits.get('/missing'), 1);
  assert.equal(second.pages[0].parseState, 'unavailable');
  assert.equal(second.checks[0].status, 404); assert.equal(second.checks[0].reason, 'http-404');
  assert.equal(second.checks[0].requestCount, 0); assert.equal(second.checks[0].reusedFromBatch, 1);
  assert.equal(second.continuation.counts.audited, 2); assert.equal(second.continuation.pending.length, 0);
  assert.equal(second.continuation.processedOther[0].url, `${url}/missing`);
  assert.equal(JSON.stringify(second).includes('MISSING_BODY_ONLY'), false);
});

for (const mode of ['cancellation', 'checkpoint import']) test(`${mode} does not retain deferred response bodies`, async (t) => {
  const { config, hits } = await batchBoundaryFixture(t);
  let session = createCrawlSession(config);
  const first = await scanSite(config, { session }), pending = first.continuation.pending;
  if (mode === 'cancellation') {
    const cancelled = await scanSite(config, { session, signal: AbortSignal.abort() });
    assert.equal(cancelled.coverage.cancelled, true); assert.equal(cancelled.pages.length, 0);
    assert.equal([...hits.values()].reduce((sum, count) => sum + count, 0), 5);
  } else {
    const checkpoint = JSON.parse(JSON.stringify(exportCrawlCheckpoint(session)));
    assert.equal(JSON.stringify(checkpoint).includes('ONLY_RAW_BODY'), false);
    session = createCrawlSession(config, checkpoint);
  }
  const resumed = await scanSite({ ...config, maxPages: 10 }, { session });
  assert.equal(resumed.pages.length, pending.length);
  assert.equal(resumed.continuation.counts.audited, 5);
  for (const url of pending) assert.equal(hits.get(new URL(url).pathname), 2, 'uncompleted pages are fetched again after a stop or a fresh process');
  for (const page of first.pages) assert.equal(hits.get(new URL(page.url).pathname), 1, 'completed pages remain completed');
  assert.ok(resumed.checks.every(check => !check.reusedFromBatch));
});

test('deferred responses obey the current concurrency bound and changed network protections', async (t) => {
  const { config, hits } = await batchBoundaryFixture(t), session = createCrawlSession(config);
  const first = await scanSite(config, { session });
  const next = await scanSite({ ...config, maxPages: 10, concurrency: 1 }, { session });
  assert.equal(next.checks.filter(check => check.reusedFromBatch).length, 1, 'retained responses never exceed the current concurrency');
  assert.equal([...hits.values()].reduce((sum, count) => sum + count, 0), 7);
  assert.equal(next.continuation.counts.audited, 5);

  const protectedSite = await batchBoundaryFixture(t), protectedSession = createCrawlSession(protectedSite.config);
  const saved = await scanSite(protectedSite.config, { session: protectedSession });
  const protectedResult = await scanSite({ ...protectedSite.config, allowPrivate: false, maxPages: 10 }, { session: protectedSession });
  assert.equal(protectedResult.pages.length, saved.continuation.pending.length);
  assert.ok(protectedResult.checks.every(check => check.reason === 'blocked-private-address' && !check.reusedFromBatch));
  assert.equal(protectedResult.continuation.counts.audited, first.pages.length);
  assert.equal([...protectedSite.hits.values()].reduce((sum, count) => sum + count, 0), 5);
});

test('entry redirects update crawl origin/path; redirect loops stay bounded', async (t) => {
  const { url, hits } = await fixture(t, (req, res) => {
    if (req.url === '/old') { res.writeHead(301, { Location: '/site/' }); res.end(); return; }
    if (req.url === '/site/') { html(res, '<a href="child">Child</a><a href="loop">Loop</a>'); return; }
    if (req.url === '/site/loop') { res.writeHead(302, { Location: 'loop' }); res.end(); return; }
    html(res, '<h1>Child</h1>');
  });
  const report = await scanSite({ startUrl: `${url}/old`, allowPrivate: true });
  assert.equal(report.config.basePath, '/'); // A homepage redirect must not hide sibling pages from the crawl.
  assert.equal(hits.get('/site/child'), 1);
  assert.equal(hits.get('/site/loop'), 1);
  assert.equal(report.checks.find((check) => check.requestedUrl.endsWith('/loop')).reason, 'redirect-loop');
  assert.equal(report.findings.some((finding) => finding.rule === 'redirect-error'), true);
});

test('private destinations are blocked before an HTTP request unless explicitly enabled', async (t) => {
  const { url, hits } = await fixture(t, (_req, res) => html(res, '<h1>Private</h1>'));
  const report = await scanSite({ startUrl: url, respectRobots: false });
  assert.equal(hits.size, 0);
  assert.equal(report.checks[0].reason, 'blocked-private-address');
  assert.equal(report.coverage.complete, false);
  for (const address of ['127.0.0.1', '10.1.2.3', '172.16.1.2', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '::1', '::ffff:127.0.0.1', '2001:db8::1']) {
    assert.equal(isPublicAddress(address), false, address);
  }
  assert.equal(isPublicAddress('8.8.8.8'), true);
  assert.equal(isPublicAddress('2606:4700:4700::1111'), true);
});

test('URL normalization preserves query identities and rejects credential-bearing or non-HTTP URLs', () => {
  assert.equal(normalizeHttpUrl('HTTPS://EXAMPLE.COM:443/a?x=1#section'), 'https://example.com/a?x=1');
  assert.throws(() => normalizeHttpUrl('https://name:secret@example.com/'));
  assert.throws(() => normalizeHttpUrl('file:///etc/passwd'));
});

test('invalid critical-link contracts fail before any scan begins', async () => {
  const base = { startUrl: 'https://example.com/', criticalLinks: [{ id: 'cta', sourcePath: '/', destination: '/contact/' }] };
  for (const patch of [{ sourcePath: '/../admin' }, { destination: 'javascript:alert(1)' }, { destination: 'contact' }, { destination: '/%2e%2e/admin' }, { destination: 'https://name:secret@example.com/' }]) {
    await assert.rejects(scanSite({ ...base, criticalLinks: [{ ...base.criticalLinks[0], ...patch }] }), TypeError);
  }
  await assert.rejects(scanSite({ ...base, criticalLinks: [base.criticalLinks[0], base.criticalLinks[0]] }), /unique/);
});

test('robots honors explicit bot groups, longest matches, allow ties, wildcards, and encoded paths', () => {
  const allow = parseRobots('User-agent: *\nDisallow: /\nUser-agent: PageGate\nDisallow: /private\nAllow: /private/public\nDisallow: /same\nAllow: /same\nDisallow: /*.pdf$\nDisallow: /café\nUser-agent: PageGate\nDisallow: /second\n');
  assert.equal(allow('https://example.com/normal'), true);
  assert.equal(allow('https://example.com/private/a'), false);
  assert.equal(allow('https://example.com/private/public/a'), true);
  assert.equal(allow('https://example.com/same'), true);
  assert.equal(allow('https://example.com/book.pdf'), false);
  assert.equal(allow('https://example.com/book.pdf?download=1'), true);
  assert.equal(allow('https://example.com/caf%C3%A9'), false);
  assert.equal(allow('https://example.com/second'), false);
});

test('redirect limit and missing Location return concrete redirect failures', async (t) => {
  const { url } = await fixture(t, (req, res) => {
    res.writeHead(302, req.url === '/missing' ? {} : { Location: `/hop${Number(req.url.slice(4) || 0) + 1}` }); res.end();
  });
  const limited = await fetchUrl(`${url}/hop0`, { allowPrivate: true, maxRedirects: 2 });
  assert.equal(limited.check.reason, 'redirect-limit');
  assert.equal(limited.check.redirectChain.length, 3);
  const missing = await fetchUrl(`${url}/missing`, { allowPrivate: true });
  assert.equal(missing.check.reason, 'redirect-missing-location');
});
