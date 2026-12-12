import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { scanSite } from '../src/crawler.mjs';
import { compareReports } from '../src/compare.mjs';
import { renderMarkdown } from '../src/report.mjs';

const doc = (path, head = '', links = '') => `<!doctype html><html lang="ja"><head><title>${path}</title><meta name="description" content="About ${path}"><meta name="viewport" content="width=device-width,initial-scale=1">${head}</head><body><h1>${path}</h1>${links}</body></html>`;

async function fixture(t, run, { robotsStatus = 200 } = {}) {
  let phase = 0;
  const requests = new Map();
  const site = createServer((req, res) => {
    const path = req.url;
    requests.set(path, (requests.get(path) ?? 0) + 1);
    const origin = `http://${req.headers.host}`;
    const text = (body, status = 200, headers = {}) => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', ...headers });
      res.end(body);
    };
    const canonical = url => `<link rel="canonical" href="${url}">`;
    if (path === '/robots.txt') {
      res.writeHead(robotsStatus, { 'Content-Type': 'text/plain' });
      return res.end(`User-agent: Googlebot\n${phase === 0 ? 'Disallow: /google-closed\n' : ''}Sitemap: ${origin}/sitemap.xml\n`);
    }
    if (path === '/sitemap.xml') {
      const urls = ['/', '/gone', '/old', '/noindex', '/header.pdf', '/alternate', '/google-closed', '/good'];
      if (phase === 2) urls.splice(urls.indexOf('/noindex'), 1);
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      return res.end(`<urlset>${urls.map(url => `<url><loc>${origin}${url}</loc></url>`).join('')}</urlset>`);
    }
    if (path === '/') {
      const paths = ['/noindex', '/canonical-bad', '/canonical-chain', '/canonical-unseen', '/locale', '/tools', '/good', '/canonical-redirect'];
      return text(doc(path, canonical('/'), paths.map(url => `<a href="${url}">${url}</a>`).join('')));
    }
    if (phase === 0 && path === '/gone') return text('not present', 410);
    if (phase === 0 && path === '/old') { res.writeHead(301, { Location: '/good' }); return res.end(); }
    if (path === '/header.pdf') {
      res.writeHead(200, { 'Content-Type': 'application/pdf', ...(phase === 0 ? { 'X-Robots-Tag': 'googlebot: noindex' } : {}) });
      return res.end('%PDF-1.4');
    }
    if (path === '/noindex') return text(doc(path, phase === 0 ? '<meta name="robots" content="noindex">' : canonical(path)));
    if (path === '/tools') return text(doc(path, '<meta name="robots" content="noindex">'));
    if (path === '/alternate') return text(doc(path, canonical(phase === 0 ? '/good' : path)));
    if (path === '/canonical-bad') return text(doc(path, canonical(phase === 0 ? '/noindex' : path)));
    if (path === '/canonical-redirect') return text(doc(path, canonical(phase === 0 ? '/old' : path)));
    if (path === '/canonical-chain') return text(doc(path, canonical(phase === 0 ? '/alternate' : path)));
    if (path === '/canonical-unseen') return text(doc(path, canonical('/not-crawled')));
    if (path === '/locale') return text(doc(path, `<link rel="alternate" hreflang="en" href="${origin}${phase === 0 ? '/old' : '/good'}"><link rel="alternate" hreflang="fr" href="${origin}/not-observed">`));
    return text(doc(path, canonical(path)));
  });
  await new Promise(resolve => site.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => site.close(resolve)));
  const base = `http://127.0.0.1:${site.address().port}`;
  return run(base, next => { phase = next; }, requests);
}

const config = base => ({ startUrl: `${base}/`, allowPrivate: true, discoverSitemaps: true, maxPages: 45, maxChecks: 100, concurrency: 2 });
const original = (url, findings, rule, suffix) => findings.find(f => f.rule === rule && f.targetUrl === url + suffix);

test('sitemap disagreements are grounded in exact responses, XML identity and parsed Googlebot rules', async t => {
  await fixture(t, async (base, _, requests) => {
    const report = await scanSite(config(base));
    for (const [rule, path] of [
      ['seo-sitemap-not-found', '/gone'], ['seo-sitemap-redirect', '/old'], ['seo-sitemap-noindex', '/noindex'],
      ['seo-sitemap-noindex', '/header.pdf'], ['seo-sitemap-other-canonical', '/alternate'], ['seo-sitemap-googlebot-blocked', '/google-closed'],
      ['seo-canonical-target-conflict', '/canonical-bad'], ['seo-canonical-target-conflict', '/canonical-redirect'],
      ['seo-canonical-target-conflict', '/canonical-chain'], ['seo-hreflang-target-conflict', '/locale'],
    ]) assert.ok(original(base, report.findings, rule, path), `${rule}: ${path}`);
    const docEntry = report.discovery.pages.find(row => row.url.endsWith('/noindex'));
    assert.ok(docEntry.sources.includes('link') && docEntry.sources.includes('sitemap'));
    assert.equal(docEntry.sitemapSourceUrl, base + '/sitemap.xml');
    assert.equal(original(base, report.findings, 'seo-sitemap-noindex', '/noindex').observations[0].sourceUrl, base + '/sitemap.xml');
    const robots = original(base, report.findings, 'seo-sitemap-googlebot-blocked', '/google-closed');
    assert.equal(robots.observations[1].sourceUrl, base + '/robots.txt');
    assert.match(robots.observations[1].text, /google-closed/u);
    assert.ok(!original(base, report.findings, 'seo-sitemap-noindex', '/tools'));
    assert.ok(!original(base, report.findings, 'seo-canonical-target-conflict', '/canonical-unseen'));
    assert.equal(requests.get('/not-crawled'), undefined);
    assert.equal(requests.get('/not-observed'), undefined);
    assert.match(renderMarkdown(report, { lang: 'ja' }), /seo-sitemap-other-canonical/u);
    assert.ok(report.findings.every(f => !f.rule.startsWith('seo-') || f.severity !== 'error'));
  });
});

test('comparison repairs need new proof, not missing sitemap membership or an unchecked alternate', async t => {
  await fixture(t, async (base, setPhase) => {
    const before = await scanSite(config(base));
    setPhase(1);
    const after = await scanSite(config(base));
    const delta = compareReports(before, after);
    for (const [rule, path] of [
      ['seo-sitemap-not-found', '/gone'], ['seo-sitemap-redirect', '/old'], ['seo-sitemap-noindex', '/noindex'],
      ['seo-sitemap-noindex', '/header.pdf'], ['seo-sitemap-other-canonical', '/alternate'], ['seo-sitemap-googlebot-blocked', '/google-closed'],
      ['seo-canonical-target-conflict', '/canonical-bad'], ['seo-canonical-target-conflict', '/canonical-chain'],
    ]) assert.ok(original(base, delta.resolved, rule, path), `${rule}: ${path}`);
    assert.ok(original(base, delta.notRechecked, 'seo-hreflang-target-conflict', '/locale'), 'an unchecked alternate is not reported as confirmed healthy');
    setPhase(2);
    const missingSitemapEntry = await scanSite(config(base));
    assert.ok(original(base, compareReports(before, missingSitemapEntry).notRechecked, 'seo-sitemap-noindex', '/noindex'));
    assert.ok(original(base, compareReports(before, { ...after, seoAudit: { ...after.seoAudit, searchSignalsVersion: undefined } }).notRechecked, 'seo-sitemap-redirect', '/old'));
  });
});

test('robots.txt 429 defers the audit without treating it as crawl permission', async t => {
  await fixture(t, async (base, _, requests) => {
    const report = await scanSite(config(base));
    assert.equal(requests.get('/'), undefined);
    assert.equal(requests.get('/sitemap.xml'), undefined);
    assert.ok(report.checks.some(check => check.reason === 'robots-unavailable:http-429'));
    assert.equal(report.coverage.complete, false);
  }, { robotsStatus: 429 });
});
