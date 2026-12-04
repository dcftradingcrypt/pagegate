import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { fetchUrl } from '../src/network.mjs';
import { createWorker } from '../hosted/worker.mjs';
import { createBrowserFetchUrl } from '../hosted/browser-network.mjs';

const appOrigin = 'https://pagegate-check.dcftrading.chatgpt.site';
const soft404 = '<!doctype html><html><head><title>Not found</title></head><body><h1>404</h1><a href="/help">Help</a></body></html>';
const xhtml = '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Created</title></head><body>Content</body></html>';
const sitemap = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.com/page</loc></url></urlset>';

function responseFor(path, origin) {
  const status = Number(/^\/status\/(\d+)$/u.exec(path)?.[1]);
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'googlebot: noindex', Link: `<${origin}/canonical>; rel="canonical"` };
  if (status) return { status, headers, body: null };
  if (path === '/redirect') return { status: 302, headers: { ...headers, Location: '/status/404' }, body: null };
  if (path === '/soft-404') return { status: 200, headers, body: soft404 };
  if (path === '/xhtml') return { status: 201, headers: { ...headers, 'Content-Type': 'application/xhtml+xml' }, body: xhtml };
  if (path === '/text-error') return { status: 503, headers: { ...headers, 'Content-Type': 'text/plain' }, body: 'Service unavailable' };
  if (path === '/sitemap-error') return { status: 404, headers: { ...headers, 'Content-Type': 'application/xml' }, body: sitemap };
  return { status: 200, headers: { ...headers, 'Content-Type': path === '/asset' ? 'image/png' : 'text/html' }, body: null };
}

async function transport(t, kind) {
  const cancelled = new Set(), reads = new Map();
  if (kind === 'node') {
    let origin;
    const server = http.createServer((request, response) => {
      const fixture = responseFor(request.url, origin);
      response.writeHead(fixture.status, fixture.headers);
      if (fixture.body !== null) response.end(fixture.body);
      else {
        // Do not end the response: waiting for this body would lose the known
        // HTTP result to a timeout. The transport must stop after the headers.
        response.on('close', () => cancelled.add(request.url));
        response.flushHeaders();
      }
    });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
    origin = `http://127.0.0.1:${server.address().port}`;
    return { origin, cancelled, reads, fetch: (path, options = {}) => fetchUrl(origin + path, { allowPrivate: true, timeoutMs: 1000, ...options }) };
  }
  const origin = 'https://inspection-body.example.com';
  const worker = createWorker({}, { fetchImpl: async url => {
    const path = new URL(url).pathname, fixture = responseFor(path, origin);
    const body = fixture.body ?? new ReadableStream({
      pull() { reads.set(path, (reads.get(path) ?? 0) + 1); },
      cancel() { cancelled.add(path); },
    }, { highWaterMark: 0 });
    return new Response(body, { status: fixture.status, headers: fixture.headers });
  } });
  const fetch = createBrowserFetchUrl((path, options) => worker.fetch(new Request(appOrigin + path, {
    ...options, headers: { ...options.headers, Origin: appOrigin },
  })));
  return { origin, cancelled, reads, fetch: (path, options = {}) => fetch(origin + path, { timeoutMs: 1000, ...options }) };
}

for (const kind of ['node', 'hosted']) {
  test(`${kind} HTML transport skips unfinished non-2xx bodies and retains HTTP and crawl evidence`, async t => {
    const site = await transport(t, kind);
    const policy = url => ({ allowed: true, robots: { url, product: 'PageGate', allowed: true, mode: 'parsed', policyUrl: site.origin + '/robots.txt' } });
    for (const status of [300, 400, 401, 403, 404, 410, 429, 500, 503]) {
      const result = await site.fetch(`/status/${status}`, { readMode: 'html', beforeRequest: policy });
      assert.equal(result.check.status, status);
      assert.equal(result.check.reason, `http-${status}`);
      assert.equal(result.check.outcome, status === 404 || status === 410 || status >= 500 ? 'broken' : 'unverified');
      assert.equal(result.check.contentType, 'text/html');
      assert.deepEqual(result.check.xRobotsTag, ['googlebot: noindex']);
      assert.deepEqual(result.check.linkHeader, [`<${site.origin}/canonical>; rel="canonical"`]);
      assert.deepEqual(result.check.robots, [policy(site.origin + `/status/${status}`).robots]);
      assert.equal(result.body, '');
      assert.equal(result.truncated, false);
      if (kind === 'hosted') {
        assert.equal(site.reads.get(`/status/${status}`) ?? 0, 0, 'the HTML error body must not be consumed');
        assert.equal(site.cancelled.has(`/status/${status}`), true);
      }
    }
    const redirect = await site.fetch('/redirect', { readMode: 'html', beforeRequest: policy });
    assert.deepEqual(redirect.check.redirectChain, [{ url: site.origin + '/redirect', status: 302, location: '/status/404' }]);
    assert.equal(redirect.check.status, 404);
    assert.equal(redirect.check.finalUrl, site.origin + '/status/404');
    assert.deepEqual(redirect.check.robots.map(item => item.url), [site.origin + '/redirect', site.origin + '/status/404']);
    assert.equal(redirect.check.requestCount, 2);
  });

  test(`${kind} HTML transport reads successful HTML even when its content says not found`, async t => {
    const site = await transport(t, kind);
    for (const [path, status, body] of [['/soft-404', 200, soft404], ['/xhtml', 201, xhtml]]) {
      const result = await site.fetch(path, { readMode: 'html' });
      assert.equal(result.check.status, status);
      assert.equal(result.check.outcome, 'ok');
      assert.equal(result.body, body, 'body content must not cause successful HTML to be omitted');
      assert.equal(result.truncated, false);
    }
  });

  test(`${kind} body optimization preserves text, sitemap, resource, and headers-only modes`, async t => {
    const site = await transport(t, kind);
    const text = await site.fetch('/text-error', { readMode: 'text' });
    assert.equal(text.check.status, 503);
    assert.equal(text.body, 'Service unavailable');
    const map = await site.fetch('/sitemap-error', { readMode: 'sitemap' });
    assert.equal(map.check.status, 404);
    assert.equal(map.body, sitemap);
    for (const [path, readMode] of [['/asset', 'html'], ['/headers-only', 'headers']]) {
      const result = await site.fetch(path, { readMode });
      assert.equal(result.check.status, 200);
      assert.equal(result.check.outcome, 'ok');
      assert.equal(result.body, '');
      if (kind === 'hosted') assert.equal(site.cancelled.has(path), true);
    }
  });
}
