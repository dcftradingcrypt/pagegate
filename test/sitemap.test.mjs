import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { scanSite } from '../src/crawler.mjs';
import { decodeSitemapBytes, parseSitemap, robotsSitemaps, SITEMAP_LIMITS } from '../src/sitemap.mjs';
import { createWorker } from '../hosted/worker.mjs';
import { createBrowserFetchUrl } from '../hosted/browser-network.mjs';

const ns = 'http://www.sitemaps.org/schemas/sitemap/0.9';
const xmlEscape = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const urlset = (urls) => `<urlset xmlns="${ns}">${urls.map((url) => `<url><loc>${xmlEscape(url)}</loc></url>`).join('')}</urlset>`;
const index = (urls) => `<sitemapindex xmlns="${ns}">${urls.map((url) => `<sitemap><loc>${xmlEscape(url)}</loc></sitemap>`).join('')}</sitemapindex>`;
const html = (body = '<h1>Page</h1>') => `<!doctype html><html lang="en"><head><title>Page</title></head><body>${body}</body></html>`;
async function fixture(t, handle) {
  const hits = [];
  let origin;
  const server = createServer((req, res) => {
    hits.push(req.url);
    const value = handle(req.url, origin) ?? { status: 404 };
    res.writeHead(value.status ?? 200, { 'Content-Type': value.type ?? 'text/html', ...value.headers });
    res.end(value.body ?? '');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { origin, hits };
}

test('sitemap parsing distinguishes page locs from image/video extensions and preserves URL entities', () => {
  const parsed = parseSitemap(`<?xml version="1.0"?><s:urlset xmlns:s="${ns}" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">
    <s:url><s:loc>https://example.com/a?one=1&amp;two=2</s:loc><image:image><image:loc>https://example.com/image.jpg</image:loc></image:image><video:video><video:content_loc>https://example.com/movie.mp4</video:content_loc></video:video></s:url>
    <s:url><s:loc><![CDATA[https://example.com/b?x=1&y=2]]></s:loc></s:url>
  </s:urlset>`);
  assert.equal(parsed.kind, 'urlset');
  assert.deepEqual(parsed.locations, ['https://example.com/a?one=1&two=2', 'https://example.com/b?x=1&y=2']);
  assert.equal(parsed.invalidEntries, 0);
  assert.deepEqual(robotsSitemaps('User-agent: *\nSitemap: https://example.com/a.xml\nsITEMAP: https://example.com/b.xml # comment\nSitemap: https://example.com/a.xml'), ['https://example.com/a.xml', 'https://example.com/b.xml']);
});

test('malformed XML, external entities, conflicting loc entries, and incomplete documents stay explicit', () => {
  for (const value of [
    '<sitemapindex><sitemap><loc>https://example.com/a.xml</loc></sitemap>',
    '<urlset><url><loc>https://example.com/?one=1&two=2</loc></url></urlset>',
    '<!DOCTYPE urlset [<!ENTITY injected SYSTEM "file:///private">]><urlset><url><loc>&injected;</loc></url></urlset>',
    '<urlset><url><loc>https://example.com/<b>x</b></loc></url></urlset>',
  ]) assert.throws(() => parseSitemap(value), (error) => error.reason === 'invalid-sitemap-xml');
  const duplicate = parseSitemap('<urlset><url><loc>https://example.com/a</loc><loc>https://example.com/b</loc></url></urlset>');
  assert.equal(duplicate.invalidEntries, 1);
  assert.deepEqual(duplicate.locations, []);
  assert.throws(() => parseSitemap(html()), (error) => error.reason === 'not-sitemap');
  const capped = parseSitemap(urlset(['https://example.com/a', 'https://example.com/b']), { maxLocations: 1 });
  assert.equal(capped.limitReached, true);
  assert.equal(capped.locationsFound, 2);
  assert.equal(capped.locations.length, 1);
});

test('large sitemaps preserve more than 5000 URLs and report a smaller requested cap honestly', () => {
  const urls = Array.from({ length: 6001 }, (_, number) => `https://example.com/articles/${number}`);
  const source = urlset(urls);
  const complete = parseSitemap(source);
  assert.deepEqual(complete.locations, urls);
  assert.equal(complete.locationsFound, urls.length);
  assert.equal(complete.limitReached, false);
  const limited = parseSitemap(source, { maxLocations: 5000 });
  assert.deepEqual(limited.locations, urls.slice(0, 5000));
  assert.equal(limited.locationsFound, urls.length);
  assert.equal(limited.limitReached, true);
  assert.equal(parseSitemap(source, { maxLocations: urls.length }).limitReached, false);
  const nested = parseSitemap(index(urls.map((url) => `${url}.xml`)), { maxLocations: 200 });
  assert.equal(nested.kind, 'sitemapindex');
  assert.equal(nested.locations.length, 200);
  assert.equal(nested.locationsFound, urls.length);
  assert.equal(nested.limitReached, true);
});

test('a 60000 URL sitemap continues past its first 50000 known URLs even after reordering', () => {
  const urls = Array.from({ length: 60000 }, (_, number) => `https://example.com/articles/${number}`);
  const source = urlset(urls);
  const first = parseSitemap(source);
  assert.equal(first.locationsFound, 60000);
  assert.equal(first.eligibleLocationsFound, 60000);
  assert.equal(first.skippedKnownCount, 0);
  assert.equal(first.locations.length, 50000);
  assert.equal(first.limitReached, true);
  const known = new Set(first.locations);
  const includeLocation = (value, kind) => {
    assert.equal(kind, 'urlset');
    return !known.has(value);
  };
  const next = parseSitemap(source, { includeLocation });
  assert.deepEqual(next.locations, urls.slice(50000));
  assert.equal(next.locationsFound, 60000);
  assert.equal(next.eligibleLocationsFound, 10000);
  assert.equal(next.skippedKnownCount, 50000);
  assert.equal(next.limitReached, false);
  const reordered = parseSitemap(urlset([...urls].reverse()), { includeLocation });
  assert.deepEqual(reordered.locations, [...next.locations].reverse());
  assert.equal(reordered.skippedKnownCount, 50000);
  assert.equal(reordered.eligibleLocationsFound, 10000);
  assert.equal(reordered.limitReached, false);
});

test('sitemap filtering distinguishes indexes and validates the full XML even when every URL is known', () => {
  const source = urlset(['https://example.com/known-a', 'https://example.com/known-b']);
  const filtered = parseSitemap(source, { maxLocations: 0, includeLocation: () => false });
  assert.deepEqual(filtered.locations, []);
  assert.equal(filtered.locationsFound, 2);
  assert.equal(filtered.eligibleLocationsFound, 0);
  assert.equal(filtered.skippedKnownCount, 2);
  assert.equal(filtered.limitReached, false);
  for (const broken of [
    source.replace('</urlset>', '<url><loc>unterminated</loc></urlset>'),
    source.replace('</urlset>', '<!DOCTYPE injected></urlset>'),
    source.replace('</urlset>', '<url><loc>&unknown;</loc></url></urlset>'),
  ]) assert.throws(() => parseSitemap(broken, { maxLocations: 0, includeLocation: () => false }), (error) => error.reason === 'invalid-sitemap-xml');
  const maps = ['https://example.com/reviewed.xml', 'https://example.com/pending.xml', 'https://example.com/new.xml'];
  const pending = parseSitemap(index(maps), { maxLocations: 1, includeLocation: (value, kind) => {
    assert.equal(kind, 'sitemapindex');
    return value !== maps[0];
  } });
  assert.deepEqual(pending.locations, [maps[1]]);
  assert.equal(pending.locationsFound, 3);
  assert.equal(pending.eligibleLocationsFound, 2);
  assert.equal(pending.skippedKnownCount, 1);
  assert.equal(pending.limitReached, true);
});

test('bounded parsing still validates the tail and inherited namespaces after its URL cap', () => {
  const extraNamespaces = Array.from({ length: 1000 }, (_, number) => `xmlns:extra${number}="urn:extension:${number}"`).join(' ');
  const source = `<s:urlset xmlns:s="${ns}" ${extraNamespaces}><s:url><s:loc>https://example.com/first</s:loc></s:url><s:url><s:loc>https://example.com/second</s:loc></s:url></s:urlset>`;
  const limited = parseSitemap(source, { maxLocations: 1 });
  assert.deepEqual(limited.locations, ['https://example.com/first']);
  assert.equal(limited.locationsFound, 2);
  assert.equal(limited.limitReached, true);
  assert.throws(() => parseSitemap(source.replace('</s:urlset>', '<broken></s:urlset>'), { maxLocations: 1 }), (error) => error.reason === 'invalid-sitemap-xml');
  assert.throws(() => parseSitemap(`<urlset>${'<extension>'.repeat(65)}${'</extension>'.repeat(65)}</urlset>`), (error) => error.reason === 'invalid-sitemap-xml');
});

test('raw gzip sitemap decoding is bounded by the uncompressed size and rejects corrupt streams', async () => {
  const source = urlset(['https://example.com/a']);
  assert.equal((await decodeSitemapBytes(gzipSync(source))).body, source);
  assert.deepEqual(await decodeSitemapBytes(gzipSync('a'.repeat(10000)), { maxBytes: 128 }), { body: '', truncated: true });
  await assert.rejects(() => decodeSitemapBytes(Uint8Array.from([0x1f, 0x8b, 1, 2, 3])), (error) => error.reason === 'invalid-sitemap-gzip');
});

test('the raised sitemap byte allowance accepts larger XML but enforces the decoded byte limit', async () => {
  const source = urlset(['https://example.com/large']).replace('</urlset>', `<!--${'x'.repeat(2100000)}--></urlset>`);
  const decoded = await decodeSitemapBytes(gzipSync(source));
  assert.equal(decoded.truncated, false);
  assert.equal(decoded.body, source);
  assert.equal(parseSitemap(decoded.body).locationsFound, 1);
  assert.deepEqual(await decodeSitemapBytes(gzipSync(source), { maxBytes: 2000000 }), { body: '', truncated: true });
});

test('a homepage redirect retains root scope and recursively audits siblings and deeper links', async (t) => {
  const { origin, hits } = await fixture(t, (path) => {
    if (path === '/') return { status: 302, headers: { Location: '/home/' } };
    if (path === '/home/') return { body: html('<h1>Home</h1><a href="/about/">About</a><a href="/contact/">Contact</a>') };
    if (path === '/about/') return { body: html('<h1>About</h1><a href="/guides/start/">Guide</a>') };
    if (path === '/contact/' || path === '/guides/start/') return { body: html() };
  });
  const scan = await scanSite({ startUrl: `${origin}/`, allowPrivate: true });
  assert.equal(scan.config.basePath, '/');
  assert.equal(scan.coverage.complete, true);
  assert.equal(scan.discovery.status, 'complete');
  assert.equal(scan.discovery.counts.pagesAudited, 4);
  for (const path of ['/about/', '/contact/', '/guides/start/']) {
    assert.ok(hits.includes(path));
    assert.equal(scan.discovery.pages.find((page) => page.url === `${origin}${path}`).state, 'audited');
    assert.ok(scan.seoAudit.pagesEvaluated.includes(`${origin}${path}`));
  }
  assert.equal(scan.discovery.sitemaps[0].state, 'missing');
});

test('robots sitemaps, nested indices, cycles, and raw gzip reveal unlinked pages', async (t) => {
  const { origin, hits } = await fixture(t, (path, host) => {
    if (path === '/robots.txt') return { type: 'text/plain', body: `User-agent: *\nSitemap: ${host}/maps/root.xml` };
    if (path === '/') return { body: html('<h1>Home</h1>') };
    if (path === '/maps/root.xml') return { type: 'application/xml', body: index([`${host}/maps/nested.xml`, `${host}/maps/raw.xml.gz`]) };
    if (path === '/maps/nested.xml') return { type: 'application/xml', body: index([`${host}/maps/root.xml`, `${host}/maps/pages.xml`]) };
    if (path === '/maps/pages.xml') return { type: 'application/xml', body: urlset([`${host}/only-in-sitemap`]) };
    if (path === '/maps/raw.xml.gz') return { type: 'application/gzip', body: gzipSync(urlset([`${host}/compressed-page`])) };
    if (path === '/only-in-sitemap') return { body: html('<h1>Hidden landing page</h1><a href="/deep-child">More</a>') };
    if (path === '/compressed-page' || path === '/deep-child') return { body: html() };
  });
  const progress = [];
  const scan = await scanSite({ startUrl: origin, allowPrivate: true }, { onProgress: (value) => progress.push(value) });
  assert.equal(scan.discovery.counts.sitemapsRead, 4);
  assert.equal(scan.discovery.counts.fromSitemaps, 2);
  assert.equal(scan.discovery.counts.pagesAudited, 4);
  assert.equal(scan.discovery.status, 'complete');
  assert.equal(hits.filter((path) => path === '/maps/root.xml').length, 1);
  assert.equal(hits.includes('/sitemap.xml'), false);
  assert.ok(progress.some((value) => value.phase === 'discovering' && value.auditedPages === 1));
  assert.ok(scan.discovery.pages.find((page) => page.url.endsWith('/deep-child')).sources.includes('link'));
});

test('sitemap-only pages still obey robots policy and are listed as unavailable, not audited', async (t) => {
  const { origin, hits } = await fixture(t, (path, host) => {
    if (path === '/robots.txt') return { type: 'text/plain', body: `User-agent: *\nDisallow: /private\nSitemap: ${host}/sitemap.xml` };
    if (path === '/sitemap.xml') return { type: 'application/xml', body: urlset([`${host}/private`, `${host}/public`]) };
    if (path === '/' || path === '/public' || path === '/private') return { body: html() };
  });
  const scan = await scanSite({ startUrl: origin, allowPrivate: true });
  assert.equal(hits.includes('/private'), false);
  const privatePage = scan.discovery.pages.find((page) => page.url.endsWith('/private'));
  assert.equal(privatePage.state, 'unavailable');
  assert.equal(privatePage.reason, 'robots-disallowed');
  assert.equal(scan.discovery.counts.pagesRemaining, 1);
  assert.equal(scan.discovery.status, 'limited');
});

test('sitemap pages obey directory scope and exclude other origins without requesting them', async (t) => {
  const outside = await fixture(t, () => ({ body: html() }));
  const { origin, hits } = await fixture(t, (path, host) => {
    if (path === '/robots.txt') return { type: 'text/plain', body: `Sitemap: ${host}/sitemap.xml` };
    if (path === '/sitemap.xml') return { type: 'application/xml', body: urlset([`${host}/docs/inside`, `${host}/outside`, `${outside.origin}/foreign`]) };
    if (path.startsWith('/docs/')) return { body: html() };
  });
  const scan = await scanSite({ startUrl: `${origin}/docs/`, allowPrivate: true });
  assert.equal(scan.config.basePath, '/docs/');
  assert.equal(hits.includes('/outside'), false);
  assert.equal(outside.hits.length, 0);
  assert.deepEqual(scan.discovery.excluded.map((value) => value.reason).sort(), ['outside-origin', 'outside-path']);
  assert.equal(scan.discovery.counts.pagesAudited, 2);
  assert.equal(scan.discovery.status, 'complete');
});

test('sitemap redirects cannot cross origins even when normal external link checks are enabled', async (t) => {
  const outside = await fixture(t, (_path, host) => ({ type: 'application/xml', body: urlset([`${host}/foreign`]) }));
  const { origin } = await fixture(t, (path, host) => {
    if (path === '/robots.txt') return { type: 'text/plain', body: `Sitemap: ${host}/map.xml` };
    if (path === '/') return { body: html() };
    if (path === '/map.xml') return { status: 302, headers: { Location: `${outside.origin}/foreign.xml` } };
  });
  const scan = await scanSite({ startUrl: origin, allowPrivate: true, checkExternal: true });
  assert.equal(outside.hits.length, 0);
  assert.equal(scan.discovery.sitemaps.find((value) => value.url.endsWith('/map.xml')).reason, 'sitemap-redirect-outside-origin');
  assert.equal(scan.discovery.status, 'limited');
});

test('page limits retain every known unvisited page with an explicit reason', async (t) => {
  const { origin } = await fixture(t, (path, host) => {
    if (path === '/sitemap.xml') return { type: 'application/xml', body: urlset(['/one', '/two', '/three'].map((value) => host + value)) };
    if (path === '/' || ['/one', '/two', '/three'].includes(path)) return { body: html() };
  });
  const scan = await scanSite({ startUrl: origin, allowPrivate: true, maxPages: 2 });
  assert.equal(scan.discovery.counts.pagesDiscovered, 4);
  assert.equal(scan.discovery.counts.pagesAudited, 2);
  assert.equal(scan.discovery.counts.pagesUnvisited, 2);
  assert.ok(scan.discovery.pages.filter((page) => page.state === 'unvisited').every((page) => page.reason === 'page-limit'));
  assert.equal(scan.coverage.pageLimitReached, true);
  assert.equal(scan.discovery.status, 'limited');
});

test('URL-check budgets include sitemap requests and prioritize pages over earlier assets', async (t) => {
  const { origin, hits } = await fixture(t, (path, host) => {
    if (path === '/') return { body: html('<img src="/asset.png"><a href="/first-page">Page</a><a href="/second-page">Next</a>') };
    if (path === '/sitemap.xml') return { type: 'application/xml', body: urlset([`${host}/third-page`]) };
    if (path.endsWith('-page')) return { body: html() };
    if (path === '/asset.png') return { type: 'image/png', body: 'image' };
  });
  const scan = await scanSite({ startUrl: origin, allowPrivate: true, maxChecks: 3, concurrency: 1 });
  assert.equal(scan.coverage.checksPerformed, 3);
  assert.equal(hits.filter((path) => path !== '/robots.txt').length, 3);
  assert.ok(hits.includes('/first-page'));
  assert.equal(hits.includes('/asset.png'), false);
  assert.equal(scan.discovery.counts.pagesUnvisited, 2, 'the deferred image remains a resource check, not an HTML page candidate');
  assert.ok(scan.continuation.pending.includes(`${origin}/asset.png`));
  assert.deepEqual(scan.continuation.pendingResources, [`${origin}/asset.png`]);
  assert.ok(scan.discovery.pages.filter((page) => page.state === 'unvisited').every((page) => page.reason === 'check-limit'));
});

test('an explicitly declared malformed sitemap stays limited while linked pages are still audited', async (t) => {
  const { origin, hits } = await fixture(t, (path, host) => {
    if (path === '/robots.txt') return { type: 'text/plain', body: `Sitemap: ${host}/broken.xml` };
    if (path === '/broken.xml') return { type: 'application/xml', body: '<sitemapindex><sitemap><loc>https://example.com/missing.xml</loc>' };
    if (path === '/') return { body: html('<a href="/linked">Link</a>') };
    if (path === '/linked') return { body: html() };
  });
  const scan = await scanSite({ startUrl: origin, allowPrivate: true });
  assert.ok(hits.includes('/linked'));
  assert.equal(scan.discovery.counts.pagesAudited, 2);
  assert.equal(scan.discovery.sitemaps.find((value) => value.url.endsWith('/broken.xml')).state, 'invalid');
  assert.equal(scan.discovery.status, 'limited');
  assert.equal(scan.coverage.complete, false);
  assert.ok(scan.coverage.notes.some((value) => value.includes('broken.xml')));
});

test('invalid relative loc URLs are counted and explained on their source sitemap', async (t) => {
  const { origin } = await fixture(t, (path, host) => {
    if (path === '/') return { body: html() };
    if (path === '/sitemap.xml') return { type: 'application/xml', body: index([`${host}/pages.xml`, '/relative-index.xml']) };
    if (path === '/pages.xml') return { type: 'application/xml', body: urlset(['/relative-page']) };
  });
  const scan = await scanSite({ startUrl: origin, allowPrivate: true });
  assert.equal(scan.discovery.excluded.filter((entry) => entry.reason === 'invalid-url').length, 2);
  for (const path of ['/sitemap.xml', '/pages.xml']) {
    const record = scan.discovery.sitemaps.find((entry) => entry.url === `${origin}${path}`);
    assert.equal(record.invalidEntries, 1);
    assert.equal(record.reason, 'invalid-sitemap-entries');
    assert.ok(scan.coverage.notes.some((note) => note.includes(`${origin}${path}`) && note.includes('invalid-sitemap-entries')));
  }
  assert.equal(scan.discovery.status, 'limited');
});

test('recursive sitemap document limits expose skipped documents instead of claiming full discovery', async (t) => {
  const { origin, hits } = await fixture(t, (path, host) => {
    if (path === '/sitemap.xml') return { type: 'application/xml', body: index(Array.from({ length: SITEMAP_LIMITS.documents + 1 }, (_, number) => `${host}/map-${number}.xml`)) };
    if (/^\/map-\d+\.xml$/u.test(path)) return { type: 'application/xml', body: urlset([`${host}/page-${path.match(/\d+/u)[0]}`]) };
    if (path === '/' || path.startsWith('/page-')) return { body: html() };
  });
  const scan = await scanSite({ startUrl: origin, allowPrivate: true });
  assert.equal(scan.discovery.counts.sitemapsRead, SITEMAP_LIMITS.documents);
  assert.equal(hits.filter((path) => path.endsWith('.xml')).length, SITEMAP_LIMITS.documents);
  assert.equal(scan.discovery.sitemaps.filter((value) => value.reason === 'sitemap-document-limit').length, 2);
  assert.equal(scan.discovery.counts.fromSitemaps, SITEMAP_LIMITS.documents - 1);
  assert.equal(scan.discovery.counts.pagesAudited, SITEMAP_LIMITS.documents);
  assert.equal(scan.coverage.complete, false);
  assert.equal(scan.discovery.status, 'limited');
});

test('cancellation during sitemap discovery keeps completed entry evidence and explicit cancellation', async (t) => {
  const { origin } = await fixture(t, (path) => path === '/' ? { body: html() } : undefined);
  const controller = new AbortController();
  const scan = await scanSite({ startUrl: origin, allowPrivate: true }, { signal: controller.signal, onProgress: (value) => { if (value.phase === 'discovering') controller.abort(); } });
  assert.equal(scan.discovery.counts.pagesAudited, 1);
  assert.equal(scan.discovery.status, 'cancelled');
  assert.equal(scan.coverage.cancelled, true);
  assert.ok(scan.discovery.sitemaps.some((value) => value.reason === 'cancelled'));
});

test('hosted sitemap transport decodes raw gzip with the same byte bound as the local runtime', async () => {
  const appOrigin = 'https://checker.example.com';
  const content = urlset(['https://example.com/unlinked', 'https://example.com/another-page', 'https://example.com/third-page']);
  const worker = createWorker({}, { fetchImpl: async () => new Response(gzipSync(content), { headers: { 'Content-Type': 'application/gzip' } }) });
  const fetchUrl = createBrowserFetchUrl((path, options) => worker.fetch(new Request(`${appOrigin}${path}`, { ...options, headers: { ...options.headers, Origin: appOrigin } })));
  const response = await fetchUrl('https://example.com/map.xml.gz', { readMode: 'sitemap', maxBytes: 2000000 });
  assert.equal(response.check.outcome, 'ok');
  assert.equal(response.body, content);
  const limited = await fetchUrl('https://example.com/map.xml.gz', { readMode: 'sitemap', maxBytes: 128 });
  assert.equal(limited.check.outcome, 'unverified');
  assert.equal(limited.check.reason, 'body-limit');
});
