import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { once } from 'node:events';
import { scanSite } from '../src/crawler.mjs';
import { createFetchUrl, createResponseCache, parseRobots, ROBOTS_TRACE_LIMITS } from '../src/network-core.mjs';

async function fixture(t, handler) {
  const hits = [], server = http.createServer((req, res) => { hits.push({ path: req.url, userAgent: req.headers['user-agent'] }); handler(req, res); });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { origin: `http://127.0.0.1:${server.address().port}`, hits };
}
function html(res, body) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(`<!doctype html><html><head><title>Trace fixture</title></head><body>${body}</body></html>`); }

test('robots explanations retain exact selected groups, winning lines, ties and encoded-path semantics', () => {
  const body = 'User-agent: *\nDisallow: /\nUser-agent: PageGate\nDisallow: /private\nAllow: /private/public\nDisallow: /same\nAllow: /same\nDisallow: /*.pdf$\nDisallow: /café\nCrawl-delay: 12\nUser-agent: PageGate\nDisallow: /second\n';
  const policy = parseRobots(body);
  for (const [path, allowed, line] of [['/private/a', false, 4], ['/private/public/a', true, 5], ['/same', true, 7], ['/book.pdf', false, 8], ['/caf%C3%A9', false, 9], ['/second', false, 12], ['/book.pdf?download=1', true, null], ['/normal', true, null]]) {
    const explanation = policy.explain(`https://example.com${path}`);
    assert.equal(policy(`https://example.com${path}`), allowed);
    assert.equal(explanation.allowed, allowed);
    assert.equal(explanation.matchedRule?.line ?? null, line);
    assert.equal(explanation.selection, 'specific');
    assert.deepEqual(explanation.selectedAgents, ['pagegate']);
  }
  assert.equal(policy.explain('https://example.com/same').matchedRuleCount, 2);
  const description = policy.describe();
  assert.equal(description.groupCount, 2);
  assert.deepEqual(description.crawlDelay, [{ value: '12', line: 10 }]);
  assert.equal(description.crawlDelaySupported, false);
  assert.equal(parseRobots(body, 'Googlebot').explain('https://example.com/normal').selection, 'wildcard');
  assert.equal(parseRobots(body, 'Googlebot')('https://example.com/normal'), false);
  assert.equal(parseRobots('User-agent: other\nDisallow: /').explain('https://example.com/').selection, 'none');
});

test('per-request evidence follows actual redirect policy gates and records cached transport separately', async () => {
  const requests = [], tested = [];
  const fetch = createFetchUrl(async url => {
    requests.push(url);
    return url.endsWith('/go') ? { status: 302, location: '/blocked', body: '' } : { status: 200, contentType: 'text/html', body: '<h1>Done</h1>' };
  });
  const beforeRequest = async url => {
    tested.push(url);
    const allowed = !url.endsWith('/blocked'), reason = allowed ? null : 'robots-disallowed';
    return { allowed, reason, robots: { url, allowed, reason, mode: 'parsed', policyUrl: 'https://example.com/robots.txt' } };
  };
  const result = await fetch('https://example.com/go', { beforeRequest });
  assert.deepEqual(requests, ['https://example.com/go']);
  assert.deepEqual(tested, ['https://example.com/go', 'https://example.com/blocked']);
  assert.deepEqual(result.check.robots.map(item => item.allowed), [true, false]);
  assert.equal(result.check.requestCount, 1);
  assert.equal(result.check.cacheHits, 0);
  assert.equal(result.check.readMode, 'html');
  const responseCache = createResponseCache({ maxEntries: 10, maxBytes: 10000 });
  await fetch('https://example.com/ok', { responseCache, beforeRequest });
  const cached = await fetch('https://example.com/ok', { responseCache, beforeRequest });
  assert.equal(cached.check.requestCount, 0);
  assert.equal(cached.check.cacheHits, 1);
  assert.equal(cached.check.robots.length, 1, 'a reused response still passes the current policy gate');
});

test('real crawl distinguishes PageGate permission, same-body Googlebot rules, noindex and nofollow', async t => {
  const text = 'User-agent: PageGate\nAllow: /\nUser-agent: Googlebot\nDisallow: /private\nCrawl-delay: 3\n';
  const { origin, hits } = await fixture(t, (req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(text); return; }
    html(res, req.url === '/' ? '<meta name="robots" content="noindex,nofollow"><a rel="nofollow" href="/private">A linked page</a>' : '<h1>A private-named public page</h1>');
  });
  const report = await scanSite({ startUrl: `${origin}/`, allowPrivate: true, discoverSitemaps: false });
  assert.equal(hits.filter(item => item.path === '/robots.txt').length, 1);
  assert.equal(hits.filter(item => item.path === '/private').length, 1, 'nofollow does not stop this existing audit crawler');
  assert.equal(hits.every(item => item.userAgent.startsWith('PageGate/')), true, 'Googlebot comparison sends no impersonated request');
  assert.equal(report.pages.every(page => page.parseState === 'complete'), true);
  assert.equal(report.findings.some(item => item.rule === 'seo-noindex'), true);
  const target = report.checks.find(check => check.requestedUrl === `${origin}/private`);
  assert.equal(target.robots[0].allowed, true);
  assert.equal(target.robots[0].matchedRule.directive, 'allow');
  assert.equal(target.robots[0].googlebot.allowed, false);
  assert.equal(target.robots[0].googlebot.matchedRule.path, '/private');
  assert.equal(target.robots[0].googlebot.matchedRule.line, 4);
  const policy = report.crawlTrace.robots[0];
  assert.equal(policy.url, `${origin}/robots.txt`);
  assert.equal(policy.status, 200);
  assert.equal(policy.rawText, text);
  assert.equal(policy.rawTextTruncated, false);
  assert.equal(policy.mode, 'parsed');
  assert.equal(Number.isNaN(Date.parse(policy.fetchedAt)), false);
  assert.equal(policy.googlebot.crawlDelaySupported, false);
  assert.equal(report.crawlTrace.userAgent, hits[0].userAgent);
});

test('robots HTTP outcomes expose PageGate policy without asserting Googlebot permission', async t => {
  for (const status of [404, 429, 503]) await t.test(`HTTP ${status}`, async sub => {
    const { origin, hits } = await fixture(sub, (req, res) => {
      if (req.url === '/robots.txt') { res.writeHead(status); res.end('Not a successful robots document'); return; }
      html(res, '<h1>Home</h1>');
    });
    const report = await scanSite({ startUrl: `${origin}/`, allowPrivate: true, discoverSitemaps: false });
    const expected = status < 500 && status !== 429;
    assert.equal(hits.some(item => item.path === '/'), expected);
    const decision = report.checks[0].robots[0];
    assert.equal(decision.allowed, expected);
    assert.equal(decision.mode, expected ? 'http-4xx-allow' : 'unavailable');
    assert.equal(decision.googlebot, null);
    assert.equal(report.crawlTrace.robots[0].status, status);
    assert.equal(report.checks[0].requestCount, expected ? 1 : 0);
    if (!expected) assert.equal(decision.reason, `robots-unavailable:http-${status}`);
  });
});

test('bypassed robots and a pre-cancelled scan do not manufacture policy retrieval evidence', async t => {
  const { origin, hits } = await fixture(t, (_req, res) => html(res, '<h1>Home</h1>'));
  const config = { startUrl: `${origin}/`, allowPrivate: true, discoverSitemaps: false, respectRobots: false };
  const bypassed = await scanSite(config);
  assert.equal(hits.some(item => item.path === '/robots.txt'), false);
  assert.deepEqual(bypassed.crawlTrace.robots, []);
  assert.equal(bypassed.checks[0].robots[0].mode, 'disabled');
  assert.equal(bypassed.checks[0].robots[0].policyUrl, null);
  assert.equal(bypassed.checks[0].robots[0].googlebot, null);
  const before = hits.length;
  const cancelled = await scanSite({ ...config, respectRobots: true }, { signal: AbortSignal.abort() });
  assert.equal(hits.length, before);
  assert.deepEqual(cancelled.crawlTrace.robots, []);
  assert.deepEqual(cancelled.checks[0].robots, []);
  assert.equal(cancelled.checks[0].requestCount, 0);
});

test('pending frontier has no fake requests, and resuming records new policy while skipping saved pages', async t => {
  const { origin, hits } = await fixture(t, (req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end('User-agent: *\nAllow: /\n'); return; }
    html(res, req.url === '/' ? '<a href="/one">One</a><a href="/two">Two</a>' : '<h1>Next page</h1>');
  });
  const config = { startUrl: `${origin}/`, allowPrivate: true, discoverSitemaps: false, maxPages: 1, maxChecks: 1, concurrency: 1 };
  const first = await scanSite(config);
  assert.equal(first.continuation.pending.length, 2);
  for (const url of first.continuation.pending) assert.equal(first.checks.some(check => check.requestedUrl === url), false);
  assert.equal(first.checks.reduce((sum, check) => sum + check.requestCount, 0), 1);
  const second = await scanSite(config, { continuation: first.continuation });
  assert.equal(second.continuation.batch, 2);
  assert.equal(second.continuation.pending.length, 1);
  assert.equal(hits.filter(item => item.path === '/').length, 1);
  assert.equal(hits.filter(item => item.path === '/robots.txt').length, 2);
  assert.equal(second.crawlTrace.robots.length, 1);
  assert.ok(second.crawlTrace.robots[0].fetchedAt >= first.crawlTrace.robots[0].fetchedAt);
});

test('large robots documents keep bounded source previews and rules without changing matching', async t => {
  const longPath = `/${'x'.repeat(ROBOTS_TRACE_LIMITS.ruleCharacters + 20)}`;
  const rules = Array.from({ length: ROBOTS_TRACE_LIMITS.rules + 5 }, (_, i) => `Disallow: /blocked-${i}`);
  const body = `User-agent: *\n${rules.join('\n')}\nDisallow: ${longPath}\n# ${'padding '.repeat(2000)}`;
  const { origin } = await fixture(t, (req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(body); return; }
    html(res, `<a href="${longPath}">Long blocked path</a>`);
  });
  const report = await scanSite({ startUrl: `${origin}/`, allowPrivate: true, discoverSitemaps: false });
  const snapshot = report.crawlTrace.robots[0];
  assert.equal(snapshot.rawText.length, ROBOTS_TRACE_LIMITS.rawTextCharacters);
  assert.equal(snapshot.rawTextTruncated, true);
  assert.equal(snapshot.rules.length, ROBOTS_TRACE_LIMITS.rules);
  assert.equal(snapshot.rulesOmitted, 6);
  const decision = report.checks.find(check => check.requestedUrl.endsWith(longPath)).robots[0];
  assert.equal(decision.allowed, false);
  assert.equal(decision.matchedRule.path.length, ROBOTS_TRACE_LIMITS.ruleCharacters);
  assert.equal(decision.matchedRule.pathTruncated, true);
  assert.equal(decision.matchedRule.line, ROBOTS_TRACE_LIMITS.rules + 7);
});

test('sitemap requests retain policy evidence and their distinct read mode', async t => {
  let origin;
  const site = await fixture(t, (req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(`User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`); return; }
    if (req.url === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); res.end(`<urlset><url><loc>${origin}/article</loc></url></urlset>`); return; }
    html(res, '<h1>Content</h1>');
  });
  origin = site.origin;
  const report = await scanSite({ startUrl: `${origin}/`, allowPrivate: true });
  const sitemap = report.discovery.sitemaps[0];
  assert.equal(sitemap.state, 'read');
  assert.equal(sitemap.readMode, 'sitemap');
  assert.equal(sitemap.requestCount, 1);
  assert.equal(sitemap.robots[0].allowed, true);
  assert.equal(sitemap.robots[0].policyUrl, `${origin}/robots.txt`);
  assert.equal(site.hits.filter(item => item.path === '/robots.txt').length, 1);
});
