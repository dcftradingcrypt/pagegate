import pkg from '../package.json' with { type: 'json' };
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorker, publicTarget } from '../hosted/worker.mjs';
import { createBrowserFetchUrl } from '../hosted/browser-network.mjs';
import { SCAN_LIMITS } from '../src/limits.mjs';
import { SITEMAP_LIMITS } from '../src/sitemap.mjs';

const origin = 'https://pagegate-check.dcftrading.chatgpt.site';
function request(input, headers = {}) {
  return new Request(`${origin}/api/fetch`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-PageGate-Client': 'web', ...headers },
    body: JSON.stringify(input),
  });
}
function browserBridge(worker) {
  return createBrowserFetchUrl((path, options) => worker.fetch(new Request(`${origin}${path}`, {
    ...options,
    headers: { ...options.headers, Origin: origin },
  })));
}

test('hosted API serves the app and status, and rejects cross-origin API use', async () => {
  let calls = 0;
  const worker = createWorker({ '/index.html': { body: '<h1>PageGate</h1>', contentType: 'text/html' } }, { fetchImpl: async () => { calls++; return new Response(''); } });
  const page = await worker.fetch(new Request(`${origin}/`));
  assert.equal(page.status, 200);
  assert.equal(await page.text(), '<h1>PageGate</h1>');
  assert.match(page.headers.get('Content-Security-Policy'), /connect-src 'self'/);
  const status = await (await worker.fetch(new Request(`${origin}/api/status`))).json();
  assert.equal(status.mode, 'hosted');
  assert.equal(status.version, pkg.version);
  assert.deepEqual(status.limits, { maxPages: SCAN_LIMITS.maxPages, maxChecks: SCAN_LIMITS.maxChecks });
  const crossOrigin = await worker.fetch(request({ url: 'https://example.com' }, { Origin: 'https://elsewhere.com' }));
  assert.equal(crossOrigin.status, 403);
  const missingHeader = await worker.fetch(request({ url: 'https://example.com' }, { 'X-PageGate-Client': '' }));
  assert.equal(missingHeader.status, 403);
  assert.equal(calls, 0);
});

test('hosted target validation rejects private literals, credentials, own zone, and non-web ports', () => {
  for (const url of [
    'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://[::1]/',
    'http://169.254.169.254/', 'http://localhost/', 'http://abc.local/', 'http://metadata.google.internal/',
    `${origin}/`, 'https://other-owner.chatgpt.site/', 'https://chatgpt.site/', 'https://chatgpt.site./',
    'https://username:password@example.com/', 'https://example.com:8080/', 'file:///etc/passwd',
  ]) assert.throws(() => publicTarget(url, origin), url);
  assert.equal(publicTarget('https://example.com:443/about#details', origin).href, 'https://example.com/about');
});

test('hosted transport keeps target HTTP results distinct from service failures', async () => {
  const sent = [];
  const worker = createWorker({}, { fetchImpl: async (url, options) => {
    sent.push({ url, options });
    return new Response('<h1>Missing</h1>', { status: 404, headers: { 'Content-Type': 'text/html' } });
  } });
  const result = await browserBridge(worker)('https://example.com/missing');
  assert.equal(result.check.outcome, 'broken');
  assert.equal(result.check.reason, 'http-404');
  assert.equal(result.check.status, 404);
  assert.equal(sent[0].options.redirect, 'manual');
  assert.equal(sent[0].options.method, 'GET');
  assert.equal(sent[0].options.headers['User-Agent'], `PageGate/${pkg.version}`);
  assert.equal(sent[0].options.headers.Cookie, undefined);
  assert.equal(sent[0].options.headers.Authorization, undefined);
  const unavailable = await createBrowserFetchUrl(async () => new Response('host down', { status: 503 }))('https://example.com/');
  assert.equal(unavailable.check.outcome, 'unverified');
  assert.equal(unavailable.check.status, null);
  assert.equal(unavailable.check.reason, 'service-unavailable');
  const signIn = await createBrowserFetchUrl(async () => new Response('<h1>Sign in</h1>', { headers: { 'Content-Type': 'text/html' } }))('https://example.com/');
  assert.equal(signIn.check.reason, 'service-unavailable');
});

test('redirect hops retain source evidence and cannot reach a blocked destination', async () => {
  const urls = [], policies = [];
  const worker = createWorker({}, { fetchImpl: async (url) => {
    urls.push(url);
    return new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/private' } });
  } });
  const result = await browserBridge(worker)('https://example.com/go', { beforeRequest: async (url) => { policies.push(url); return { allowed: true }; } });
  assert.equal(result.check.outcome, 'unverified');
  assert.equal(result.check.reason, 'blocked-private-address');
  assert.equal(result.check.redirectChain.length, 1);
  assert.equal(result.check.redirectChain[0].url, 'https://example.com/go');
  assert.deepEqual(urls, ['https://example.com/go']);
  assert.deepEqual(policies, ['https://example.com/go', 'http://127.0.0.1/private']);
});

test('body caps remain incomplete; binary links are checked without downloading their bodies', async () => {
  let binaryCancelled = false;
  const worker = createWorker({}, { fetchImpl: async (url) => url.endsWith('/image') ?
    new Response(new ReadableStream({ cancel() { binaryCancelled = true; } }), { headers: { 'Content-Type': 'image/png' } }) :
    new Response(`<h1>${'a'.repeat(400)}</h1>`, { headers: { 'Content-Type': 'text/html' } }) });
  const fetchUrl = browserBridge(worker);
  const html = await fetchUrl('https://example.com/', { maxBytes: 128 });
  assert.equal(html.check.reason, 'body-limit');
  assert.equal(html.check.outcome, 'unverified');
  assert.equal(html.body.length, 128);
  const image = await fetchUrl('https://example.com/image');
  assert.equal(image.check.outcome, 'ok');
  assert.equal(image.body, '');
  assert.equal(binaryCancelled, true);
});

test('hosted large sitemap requests use the sitemap allowance while HTML keeps its smaller cap', async () => {
  const sitemap = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><!--${'x'.repeat(2100000)}--><url><loc>https://example.com/last-page</loc></url></urlset>`;
  const html = `<!doctype html><html><body>${'x'.repeat(2100000)}</body></html>`;
  const worker = createWorker({}, { fetchImpl: async (url) => new Response(url.endsWith('/sitemap.xml') ? sitemap : html, {
    headers: { 'Content-Type': url.endsWith('/sitemap.xml') ? 'application/xml' : 'text/html' },
  }) });
  const fetchUrl = browserBridge(worker);
  const mapResult = await fetchUrl('https://example.com/sitemap.xml', { readMode: 'sitemap', maxBytes: SITEMAP_LIMITS.bytes });
  assert.equal(mapResult.check.outcome, 'ok');
  assert.equal(mapResult.truncated, false);
  assert.equal(mapResult.body, sitemap);
  const htmlResult = await fetchUrl('https://example.com/large-page', { readMode: 'html', maxBytes: SITEMAP_LIMITS.bytes });
  assert.equal(htmlResult.check.outcome, 'unverified');
  assert.equal(htmlResult.check.reason, 'body-limit');
  assert.equal(htmlResult.truncated, true);
  assert.equal(htmlResult.body.length, 2000000);
});

test('upstream timeouts abort the request and stay unverified', async () => {
  let aborted = false;
  const worker = createWorker({}, { fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => { aborted = true; reject(new Error('Aborted')); }, { once: true });
  }) });
  const result = await browserBridge(worker)('https://example.com/', { timeoutMs: 50 });
  assert.equal(aborted, true);
  assert.equal(result.check.outcome, 'unverified');
  assert.equal(result.check.reason, 'timeout');
});
