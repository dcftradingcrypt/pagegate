import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { extractPage } from '../src/extract.mjs';
import { analyzeReport } from '../src/analyze.mjs';
import { createSeoAudit, SEO_RULES } from '../src/seo.mjs';
import { analyzeUrlGrowth, inspectUrlNesting, URL_GROWTH_RULES } from '../src/url-growth.mjs';
import { exportAiFindings } from '../web/ai-findings-export.js';

const origin = 'https://example.test';
const recursiveRule = URL_GROWTH_RULES[0], propagationRule = URL_GROWTH_RULES[1];
const nest = (path, name, value) => `${path}?${encodeURIComponent(name)}=${encodeURIComponent(value)}`;
const absolute = path => new URL(path, origin).href;
const escape = value => value.replace(/&/gu, '&amp;').replace(/"/gu, '&quot;');
function report() {
  return { schemaVersion: 1, kind: 'scan', startUrl: `${origin}/`, effectiveOrigin: origin, config: { basePath: '/' }, pages: [], references: [], checks: [], findings: [], coverage: { complete: true } };
}
function page(scan, path, links = [], { finalPath = path, status = 200, parseState = 'complete', canonical = '/same-canonical', evidenceTruncated = false } = {}) {
  const url = absolute(path), finalUrl = absolute(finalPath);
  const html = `<html lang="en"><head><title>Fixture</title><meta name="description" content="Fixture description"><meta name="viewport" content="width=device-width"><link rel="canonical" href="${escape(absolute(canonical))}"></head><body><h1>Fixture</h1>${links.map(target => `<a href="${escape(target)}">Next</a>`).join('')}</body></html>`;
  const parsed = extractPage(html, { url: finalUrl });
  const result = { url, finalUrl, status, parseState, evidenceTruncated, seo: parsed.seo, referenceIds: parsed.references.map(reference => reference.id) };
  scan.pages.push(result); scan.references.push(...parsed.references);
  scan.checks.push({ requestedUrl: url, finalUrl, status, contentType: 'text/html', outcome: status === 200 ? 'ok' : 'broken', redirectChain: [] });
  return result;
}

test('nested repeated paths are identified with arbitrary parameter names and short numerical evidence', () => {
  const path = nest('/products/item', 'destination', nest('/compare', 'previous-location', '/compare?color=blue'));
  const scan = report(); page(scan, path);
  const [finding] = analyzeUrlGrowth(scan);
  assert.equal(finding.rule, recursiveRule);
  assert.equal(finding.priority, 'high'); assert.equal(finding.severity, 'warning'); assert.equal(finding.category, 'seo');
  assert.equal(finding.targetUrl, absolute(path));
  const evidence = finding.observations[0];
  assert.equal(evidence.sourceStatus, 200); assert.equal(evidence.targetFetched, true);
  assert.equal(evidence.targetHtmlComplete, true);
  assert.equal(evidence.urlGrowth.repeatedPath, '/compare');
  assert.equal(evidence.urlGrowth.repeatedPathOccurrences, 2); assert.equal(evidence.urlGrowth.nestedDepth, 2);
  assert.equal(evidence.urlGrowth.urlLength, absolute(path).length);
  assert.deepEqual(evidence.urlGrowth.parameterNames, ['destination', 'previous-location']);
  assert.deepEqual(evidence.urlGrowth.chain.map(item => item.path), ['/products/item', '/compare', '/compare']);
  assert.match(finding.detailJa, /2段/u); assert.match(finding.titleJa, /入れ子/u); assert.ok(finding.fixJa);
});

test('compare and product round trips retain both recursive URL and actual source-query propagation findings', () => {
  const scan = report();
  const compare1 = nest('/compare', 'origin-list', '/catalog');
  const product1 = nest('/products/item', 'visit-context', compare1);
  const compare2 = nest('/compare', 'back-route', product1);
  const product2 = nest('/products/item', 'another-name', compare2);
  page(scan, compare1, [product1]); page(scan, product1, [compare2]); page(scan, compare2, [product2]); page(scan, product2);
  const findings = analyzeUrlGrowth(scan);
  for (const target of [compare2, product2]) assert.ok(findings.some(finding => finding.rule === recursiveRule && finding.targetUrl === absolute(target)));
  for (const target of [product1, compare2, product2]) {
    const finding = findings.find(item => item.rule === propagationRule && item.targetUrl === absolute(target));
    assert.ok(finding, target); assert.equal(finding.priority, 'medium'); assert.equal(finding.evidenceIds.length, 1);
    const evidence = finding.observations[0];
    assert.equal(evidence.attribute, 'href'); assert.equal(evidence.sourceStatus, 200);
    assert.equal(evidence.urlGrowth.sourceHistory.nestedDepth, 1);
    assert.ok(evidence.urlGrowth.urlLength > evidence.urlGrowth.sourceUrlLength);
  }
});

test('parallel return parameters and section fragments preserve the observed comparison round-trip evidence', () => {
  const scan = report(), original = '/compare?items=one%2Ctwo';
  const product = nest('/products/item', 'previous-view', `${original}#details`);
  const compare = new URL('/compare?items=one%2Ctwo%2Cthree', origin);
  compare.searchParams.set('previous-view', `${original}#details`);
  compare.searchParams.set('product-context', `${product}#comparison`);
  const nextProduct = nest('/products/item', 'previous-view', `${compare.pathname}${compare.search}#care`);
  page(scan, product, [compare.href]); page(scan, compare.href, [nextProduct]);
  const findings = analyzeUrlGrowth(scan);
  for (const target of [compare.href, absolute(nextProduct)]) for (const rule of URL_GROWTH_RULES) {
    assert.ok(findings.some(finding => finding.rule === rule && finding.targetUrl === target), `${rule}: ${target}`);
  }
  const comparison = findings.find(finding => finding.rule === recursiveRule && finding.targetUrl === compare.href);
  assert.deepEqual(comparison.observations[0].urlGrowth.parameterNames, ['product-context', 'previous-view']);
});

test('ordinary queries and single return destinations are not classified as URL growth, even with shared canonicals', () => {
  const scan = report();
  const plain = '/catalog?page=2&color=red&sort=price';
  page(scan, plain, [nest('/login', 'return_to', plain), '/catalog?page=3&color=blue']);
  page(scan, nest('/login', 'return_to', plain));
  page(scan, nest('/catalog', 'return_to', '/catalog'));
  page(scan, nest('/one', 'target', nest('/two', 'next', '/three')));
  assert.deepEqual(analyzeUrlGrowth(scan), []);
  assert.equal(inspectUrlNesting(`${origin}/catalog?page=2&color=blue`, { origin }).firstNested, null);
});

test('only literal same-origin public HTTP URL values are followed when inspecting nesting', () => {
  for (const value of [
    'https://outside.test/a?next=/a', '//outside.test/a?next=/a',
    'https://user:secret@example.test/a?next=/a', '/\\outside.test/a?next=/a',
    'javascript:/a?next=/a', 'ftp://example.test/a?next=/a', 'relative/path?next=/a',
    '%2Fa%3Fnext%3D%2Fa',
  ]) {
    const result = inspectUrlNesting(absolute(nest('/a', 'anything', value)), { origin });
    assert.equal(result.firstNested, null, value); assert.equal(result.recursive, null, value);
  }
  assert.equal(inspectUrlNesting('https://outside.test/a?next=/a', { origin }), null);
  assert.equal(inspectUrlNesting('https://user:secret@example.test/a?next=/a', { origin }), null);
});

test('fully read source hrefs retain unfetched destinations as evidence without claiming a completed page', () => {
  const source = nest('/compare', 'previous', '/catalog');
  const target = nest('/products/item', 'return-route', nest('/compare', 'return-route', source));
  const scan = report(); page(scan, source, [target, target]);
  const before = JSON.stringify({ pages: scan.pages, checks: scan.checks, references: scan.references });
  const findings = analyzeUrlGrowth(scan);
  assert.ok(findings.some(finding => finding.rule === recursiveRule));
  assert.ok(findings.some(finding => finding.rule === propagationRule));
  for (const finding of findings) {
    assert.equal(finding.evidenceIds.length, 2);
    assert.equal(finding.observations.length, 1);
    assert.equal(finding.observations[0].targetFetched, false);
    assert.equal(finding.observations[0].targetStatus, null);
    assert.equal(finding.observations[0].targetHtmlComplete, false);
  }
  assert.equal(JSON.stringify({ pages: scan.pages, checks: scan.checks, references: scan.references }), before);
  assert.equal(scan.pages.length, 1);
});

test('HTTP errors and headers-only responses retain actual response status without claiming complete target HTML', () => {
  const source = nest('/compare', 'from', '/catalog');
  const target = nest('/products/item', 'from', source);
  for (const status of [200, 403, 404, 500]) {
    const scan = report(); page(scan, source, [target]);
    scan.checks.push({ requestedUrl: absolute(target), finalUrl: absolute(target), status, contentType: 'text/html', readMode: 'headers', outcome: status === 200 ? 'ok' : 'broken' });
    const finding = analyzeUrlGrowth(scan).find(item => item.rule === propagationRule);
    assert.equal(finding.observations[0].targetFetched, true, String(status));
    assert.equal(finding.observations[0].targetStatus, status);
    assert.equal(finding.observations[0].targetHtmlComplete, false);
  }
});

test('missing or failed-to-connect checks do not invent status 200, while complete HTML is valid fallback evidence', () => {
  const source = nest('/compare', 'from', '/catalog');
  const target = nest('/products/item', 'from', source);
  for (const check of [null, { status: null, reason: 'connection-error' }, { reason: 'check-limit' }]) {
    const scan = report(); page(scan, source, [target]);
    if (check) scan.checks.push({ requestedUrl: absolute(target), finalUrl: null, outcome: 'unverified', ...check });
    const evidence = analyzeUrlGrowth(scan).find(item => item.rule === propagationRule).observations[0];
    assert.equal(evidence.targetFetched, false); assert.equal(evidence.targetStatus, null); assert.equal(evidence.targetHtmlComplete, false);
  }
  const scan = report(); page(scan, source, [target]); page(scan, target); scan.checks = [];
  const evidence = analyzeUrlGrowth(scan).find(item => item.rule === propagationRule).observations[0];
  assert.equal(evidence.targetFetched, true); assert.equal(evidence.targetStatus, 200); assert.equal(evidence.targetHtmlComplete, true);
});

test('target response lookup prioritizes an exact requested URL and supports final aliases and complete HTML behind redirects', () => {
  const source = nest('/compare', 'from', '/catalog');
  const target = nest('/products/item', 'from', source);
  const scan = report(); page(scan, source, [target]);
  scan.checks.push({ requestedUrl: absolute('/alias'), finalUrl: absolute(target), status: 410, outcome: 'broken' });
  const evidence = () => analyzeUrlGrowth(scan).find(item => item.rule === propagationRule).observations[0];
  assert.equal(evidence().targetStatus, 410, 'the recorded final alias is used when no exact request exists');
  scan.checks.push({ requestedUrl: absolute(target), finalUrl: absolute(target), status: 404, outcome: 'broken' });
  assert.equal(evidence().targetStatus, 404, 'an exact request takes precedence over an earlier alias');
  assert.equal(evidence().targetFetched, true); assert.equal(evidence().targetHtmlComplete, false);
  const redirected = report(); page(redirected, source, [target]); page(redirected, '/clean');
  redirected.checks.push({ requestedUrl: absolute(target), finalUrl: absolute('/clean'), status: 200, outcome: 'ok', redirectChain: [{ url: absolute(target), status: 301, location: '/clean' }] });
  const result = analyzeUrlGrowth(redirected).find(item => item.rule === propagationRule).observations[0];
  assert.equal(result.targetFetched, true); assert.equal(result.targetStatus, 200); assert.equal(result.targetHtmlComplete, true);
});

test('partial, failed and resource-only HTML cannot provide completed source-page evidence', () => {
  const source = nest('/compare', 'from', '/catalog');
  const target = nest('/products/item', 'from', nest('/compare', 'from', source));
  for (const override of [{ parseState: 'truncated' }, { parseState: 'unavailable' }, { status: 404 }, { evidenceTruncated: true }]) {
    const scan = report(); page(scan, source, [target], override);
    assert.deepEqual(analyzeUrlGrowth(scan), [], JSON.stringify(override));
  }
  const scan = report();
  scan.checks.push({ requestedUrl: absolute(target), finalUrl: absolute(target), status: 200, contentType: 'text/html', readMode: 'headers', outcome: 'ok' });
  assert.deepEqual(analyzeUrlGrowth(scan), []);
});

test('requested and final URL evidence remains explicit when redirects change a nested URL', () => {
  const nested = nest('/compare', 'from', nest('/products/item', 'from', '/compare'));
  const scan = report(); page(scan, nested, [], { finalPath: '/compare' });
  const finding = analyzeUrlGrowth(scan).find(item => item.rule === recursiveRule);
  assert.equal(finding.targetUrl, absolute(nested));
  assert.equal(finding.observations[0].attribute, 'requested-url');
  assert.equal(finding.observations[0].requestedUrl, absolute(nested));
  assert.equal(finding.observations[0].finalUrl, absolute('/compare'));
  const redirected = report(); page(redirected, '/old', [], { finalPath: nested });
  assert.equal(analyzeUrlGrowth(redirected)[0].observations[0].attribute, 'final-url');
});

test('branches do not create false ancestry and deep literal chains are inspected iteratively', () => {
  const siblings = `${origin}/root?a=${encodeURIComponent('/one?return_to=/two')}&b=${encodeURIComponent('/two?return_to=/three')}`;
  assert.equal(inspectUrlNesting(siblings, { origin }).recursive, null);
  let chain = '/route-0';
  for (let n = 1; n <= 1200; n++) chain = `/route-${n}?next=${chain}`;
  const deep = inspectUrlNesting(absolute(chain), { origin });
  assert.equal(deep.recursive, null);
  const repeated = inspectUrlNesting(absolute(`/route-0?next=${chain}`), { origin });
  assert.equal(repeated.recursive.nestedDepth, 1201);
  assert.equal(repeated.recursive.repeatedPathOccurrences, 2);
  assert.ok(repeated.recursive.chain.length <= 6);
  assert.ok(repeated.recursive.chainOmitted > 0);
});

test('new SEO rules enter normal analysis, audit registration and all-findings JSONL with source evidence intact', async () => {
  const scan = report(), sessionId = 'url-growth';
  const source = nest('/compare', 'return', '/catalog');
  const target = nest('/products/item', 'previous', nest('/compare', 'return', source));
  page(scan, source, [target]);
  scan.findings = analyzeReport(scan);
  for (const rule of URL_GROWTH_RULES) {
    assert.ok(scan.findings.some(finding => finding.rule === rule));
    assert.ok(SEO_RULES.includes(rule)); assert.ok(createSeoAudit(scan).rules.includes(rule));
  }
  scan.crawlProgress = { version: 1, sessionId, batch: 1 };
  const exported = await exportAiFindings({ sessionId, startUrl: scan.startUrl, batches: [{ batch: 1, findings: scan.findings.length }], readBatch: async () => scan });
  const records = gunzipSync(Buffer.from(await exported.blob.arrayBuffer())).toString('utf8').trim().split('\n').map(line => JSON.parse(line));
  for (const rule of URL_GROWTH_RULES) {
    const row = records.find(record => record.type === 'finding' && record.finding.rule === rule);
    assert.ok(row); assert.ok(row.finding.titleJa); assert.ok(row.finding.fixJa);
    assert.equal(row.finding.targetUrl, absolute(target));
    assert.ok(row.evidenceReferences.some(evidence => evidence.id === scan.references[0].id));
    assert.ok(row.evidenceReferences.some(evidence => evidence.urlGrowth?.nestedDepth > 0 && evidence.targetFetched === false && evidence.targetHtmlComplete === false));
    assert.equal(row.missingEvidenceIds, undefined);
  }
  assert.equal(exported.summary.exportComplete, true);
});
