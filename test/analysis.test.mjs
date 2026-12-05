import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPage, parseSrcset } from '../src/extract.mjs';
import { analyzeReport } from '../src/analyze.mjs';
import { canonicalSiteUrl, compareReports, mapSiteUrl } from '../src/compare.mjs';

function report(startUrl = 'https://production.test/docs/', overrides = {}) {
  return {
    schemaVersion: 1, kind: 'scan', toolVersion: '0.1.0', startUrl,
    effectiveOrigin: new URL(startUrl).origin,
    config: { startUrl, basePath: '/docs/', seedUrls: [], criticalLinks: [], ...overrides },
    pages: [], checks: [], references: [], findings: [],
    coverage: { complete: true, cancelled: false, pageLimitReached: false, checkLimitReached: false, pagesFetched: 0, checksPerformed: 0, skipped: 0, unverified: 0, notes: [] },
  };
}

function addCheck(scan, url, { status = 200, outcome = status >= 400 ? 'broken' : 'ok', finalUrl = url, reason = null, contentType = 'text/html; charset=utf-8', redirectChain = [] } = {}) {
  scan.checks.push({ requestedUrl: url, finalUrl, status, outcome, reason, contentType, redirectChain });
}

function addPage(scan, url, html = '', { status = 200, parseState = 'complete', finalUrl = url, ...check } = {}) {
  const parsed = extractPage(html, { url: finalUrl });
  scan.references.push(...parsed.references);
  scan.pages.push({ url, finalUrl, status, parseState, title: parsed.title, ids: parsed.ids, referenceIds: parsed.references.map((reference) => reference.id) });
  addCheck(scan, url, { status, finalUrl, ...check });
}

function analyze(scan) {
  scan.findings = analyzeReport(scan);
  return scan;
}

test('extracts served HTML evidence, first href-bearing base, human text, and supported assets', () => {
  const html = `<!doctype html><title>Docs &amp; help</title>
<base target="_blank"><base href="/static/"><base href="https://ignored.test/">
<a id="intro" name="legacy" href="guide?one=1&amp;two=2#part">Read <strong>the guide</strong></a>
<a href="mailto:person@example.test">Mail</a><a href="tel:123">Call</a><a href="data:text/plain,hey">Data</a><a href="https://user:password@secret.test/">Authenticated link</a>
<img src="cover.png" alt="Cover" srcset="small.png 400w, large.png 800w, data:image/png;base64,AAAA 2x">
<picture><source srcset="cover.avif 1x, cover-2.avif 2x"></picture>
<video><source src="clip.webm"></video><script src="app.js"></script>
<link rel="stylesheet" href="app.css"><link rel="shortcut icon" href="favicon.ico"><iframe src="widget"></iframe>
<template><a href="never-rendered">No request</a></template><form action="do-not-submit"></form>`;
  const result = extractPage(html, { url: 'https://example.test/docs/' });
  assert.equal(result.title, 'Docs & help');
  assert.deepEqual(result.ids, ['intro', 'legacy']);
  const link = result.references.find((reference) => reference.kind === 'link');
  assert.equal(link.targetUrl, 'https://example.test/static/guide?one=1&two=2#part');
  assert.equal(link.sourceUrl, 'https://example.test/docs/');
  assert.equal(link.text, 'Read the guide');
  assert.equal(link.line, 3);
  assert.ok(link.column > 0);
  assert.match(link.snippet, /^<a id="intro"/u);
  assert.ok(result.references.every((reference) => reference.snippet.length <= 500));
  assert.equal(new Set(result.references.map((reference) => reference.id)).size, result.references.length);
  assert.equal(result.references.filter((reference) => reference.kind === 'link').length, 1);
  assert.equal(result.references.filter((reference) => reference.kind === 'image').length, 6);
  assert.ok(result.references.some((reference) => reference.kind === 'media'));
  assert.ok(result.references.some((reference) => reference.kind === 'script'));
  assert.ok(result.references.some((reference) => reference.kind === 'stylesheet'));
  assert.ok(result.references.some((reference) => reference.kind === 'iframe'));
  assert.ok(!result.references.some((reference) => /never-rendered|do-not-submit|ignored\.test/u.test(reference.targetUrl)));
});

test('an invalid or forbidden first base falls back to the document URL without adopting later bases', () => {
  const url = 'https://example.test/docs/page.html';
  for (const value of ['javascript:alert(1)', 'DATA:text/plain,ignored', 'http://[invalid']) {
    const result = extractPage(`<head><base href="${value}"><base href="/wrong/">
<link rel="canonical" href="canonical.html"><link rel="next" href="next.html"></head>
<a href="guide?one=1&amp;two=2#part">Guide</a><img src="photo.jpg">`, { url });
    assert.deepEqual(result.references.map(reference => reference.targetUrl), [
      'https://example.test/docs/guide?one=1&two=2#part', 'https://example.test/docs/photo.jpg',
    ], value);
    assert.equal(result.seo.canonicals[0].resolvedUrl, 'https://example.test/docs/canonical.html', value);
    assert.equal(result.seo.paginationLinks[0].resolvedUrl, 'https://example.test/docs/next.html', value);
  }
});

test('valid bases resolve relative and query links using URL parsing before applying the request policy', () => {
  const url = 'https://example.test/docs/page.html?edition=1';
  for (const [base, target] of [
    ['../shared/', 'https://example.test/shared/?page=2&order=asc#results'],
    ['//cdn.example.test/articles/', 'https://cdn.example.test/articles/?page=2&order=asc#results'],
    ['https://other.example.test/catalog/index.html', 'https://other.example.test/catalog/index.html?page=2&order=asc#results'],
    ['\u00a0/static/', 'https://example.test/docs/%C2%A0/static/?page=2&order=asc#results'],
  ]) {
    const result = extractPage(`<base href="${base}"><base href="/wrong/"><a href="?page=2&amp;order=asc#results">Next</a>`, { url });
    assert.equal(result.references[0].targetUrl, target, base);
  }
  for (const base of ['ftp://files.example.test/assets/', 'mailto:person@example.test', 'https://user:password@example.test/assets/']) {
    const result = extractPage(`<base href="${base}"><base href="/wrong/"><a href="relative">Relative</a><a href="https://safe.example.test/absolute">Absolute</a>`, { url });
    assert.deepEqual(result.references.map(reference => reference.targetUrl), ['https://safe.example.test/absolute'], base);
  }
});

test('base-like foreign elements and inert template contents do not override an HTML base', () => {
  const result = extractPage('<svg><base href="/svg/"></base></svg><template><base href="/template/"></template><base href="/actual/"><a href="guide">Guide</a>', { url: 'https://example.test/docs/' });
  assert.equal(result.references[0].targetUrl, 'https://example.test/actual/guide');
});

test('srcset preserves URL commas and rejects unusable descriptor combinations', () => {
  assert.deepEqual(parseSrcset('/a,b.png 1x, /high.png 2x, /wide.png 640w, /bad.png 1x 2x, /h.png 2h'), ['/a,b.png', '/high.png', '/wide.png']);
  assert.deepEqual(parseSrcset('/one.png, /two.png,'), ['/one.png', '/two.png']);
  assert.deepEqual(parseSrcset('data:image/png;base64,AAAA 1x, /two.png 2x'), ['data:image/png;base64,AAAA', '/two.png']);
});

test('empty base and href retain the served page; image alt is a usable link label', () => {
  const result = extractPage('<base href=""><base href="/wrong/"><a href=" "><img alt="Get started" src="photo.jpg"></a>', { url: 'https://example.test/docs/page.html' });
  assert.equal(result.references[0].targetUrl, 'https://example.test/docs/page.html');
  assert.equal(result.references[0].text, 'Get started');
  assert.equal(result.references[1].targetUrl, 'https://example.test/docs/photo.jpg');
});

test('groups a shared broken destination and prefers missing-route for explicitly seeded URLs', () => {
  const scan = report(undefined, { seedUrls: ['https://production.test/docs/removed'] });
  addPage(scan, scan.startUrl, '<a href="removed">First</a>');
  addPage(scan, 'https://production.test/docs/help', '<a href="removed">Footer</a>');
  addCheck(scan, 'https://production.test/docs/removed', { status: 404 });
  const findings = analyzeReport(scan);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'missing-route');
  assert.equal(findings[0].evidenceIds.length, 2);
  assert.equal(findings[0].stableKey, 'missing-route|site:/removed');
});

test('denied and timed-out requests are warnings; observed server and redirect failures are errors', () => {
  const scan = report();
  addCheck(scan, `${scan.startUrl}denied`, { status: 403, outcome: 'unverified', reason: 'http-403' });
  addCheck(scan, `${scan.startUrl}timeout`, { status: null, outcome: 'unverified', reason: 'timeout' });
  addCheck(scan, `${scan.startUrl}server`, { status: 503 });
  addCheck(scan, `${scan.startUrl}loop`, { status: 302, outcome: 'broken', reason: 'redirect-loop' });
  const findings = analyzeReport(scan);
  assert.deepEqual(findings.filter((finding) => finding.severity === 'error').map((finding) => finding.rule).sort(), ['redirect-error', 'server-error']);
  assert.equal(findings.filter((finding) => finding.rule === 'check-unverified').length, 2);
});

test('checks decoded and legacy anchors only against complete successful HTML', () => {
  const scan = report();
  addPage(scan, scan.startUrl, '<a href="guide#caf%C3%A9">Unicode</a><a href="guide#old">Legacy</a><a href="guide#lost">Missing</a><a href="guide#:~:text=hello">Text</a><a href="huge#lost">Truncated</a><a href="guide#%E0%A4">Malformed</a>');
  addPage(scan, `${scan.startUrl}guide`, '<h2 id="café">Cafe</h2><a name="old"></a>');
  addPage(scan, `${scan.startUrl}huge`, '', { parseState: 'truncated', outcome: 'unverified', reason: 'body-limit' });
  const findings = analyzeReport(scan).filter((finding) => finding.rule === 'missing-anchor');
  assert.equal(findings.length, 2);
  assert.ok(findings.some((finding) => finding.targetUrl.endsWith('#lost')));
  assert.ok(findings.some((finding) => finding.targetUrl.endsWith('#%E0%A4')));
});

test('redirect-provided fragments supersede the original fragment', () => {
  const scan = report();
  addPage(scan, scan.startUrl, '<a href="old#obsolete">Read</a>');
  addPage(scan, `${scan.startUrl}old`, '<h2 id="current">Section</h2>', {
    finalUrl: `${scan.startUrl}new`, redirectChain: [{ url: `${scan.startUrl}old`, status: 302, location: 'new#current' }],
  });
  assert.equal(analyzeReport(scan).filter((finding) => finding.rule === 'missing-anchor').length, 0);
});

test('browser fragment semantics include literal percent ids, forgiving UTF-8, and #top', () => {
  const scan = report();
  addPage(scan, scan.startUrl, '<a href="guide#TOP">Top</a><a href="guide#%61">Literal percent id</a><a href="guide#%E0%A4">Invalid UTF-8 replacement</a>');
  addPage(scan, `${scan.startUrl}guide`, '<h2 id="%61">Literal</h2><h2 id="�">Replacement</h2>');
  assert.equal(analyzeReport(scan).filter((finding) => finding.rule === 'missing-anchor').length, 0);
});

test('a successful HTML fallback is an asset failure with only asset evidence', () => {
  const scan = report();
  addPage(scan, scan.startUrl, '<a href="fallback">Page</a><img src="fallback"><script src="fallback"></script>');
  addCheck(scan, `${scan.startUrl}fallback`, { contentType: 'text/html' });
  const findings = analyzeReport(scan);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].rule, 'asset-type-mismatch');
  assert.equal(findings[0].evidenceIds.length, 2);
});

test('critical links count exact served links; incomplete source is never declared missing', () => {
  const scan = report(undefined, { criticalLinks: [{ id: 'signup', label: 'Sign up', sourcePath: '/', destination: '/signup', minOccurrences: 2 }, { id: 'help', sourcePath: '/partial', destination: '/support' }] });
  addPage(scan, scan.startUrl, '<a href="signup">Sign up</a><a href="https://other.test/signup">Other service</a>');
  addPage(scan, `${scan.startUrl}partial`, '', { parseState: 'truncated' });
  const findings = analyzeReport(scan);
  const critical = findings.filter((finding) => finding.rule === 'critical-link-missing');
  assert.equal(critical.length, 1);
  assert.equal(critical[0].targetUrl, 'https://production.test/docs/signup');
  assert.equal(critical[0].stableKey, 'critical-link-missing|signup');
  assert.equal(critical[0].evidenceIds.length, 1);
  assert.ok(findings.some((finding) => finding.rule === 'check-unverified' && finding.targetUrl.endsWith('/partial')));
});

test('maps only scoped internal URLs, preserving query, fragment, and external origins', () => {
  const baseline = report();
  const current = report('https://preview.test/review/', { basePath: '/review/' });
  assert.equal(mapSiteUrl('https://production.test/docs/a?x=1#part', baseline, current), 'https://preview.test/review/a?x=1#part');
  assert.equal(mapSiteUrl('https://production.test/docs', baseline, current), 'https://preview.test/review');
  assert.equal(mapSiteUrl('https://production.test/docs-other/a', baseline, current), 'https://production.test/docs-other/a');
  assert.equal(mapSiteUrl('https://external.test/docs/a', baseline, current), 'https://external.test/docs/a');
  assert.notEqual(canonicalSiteUrl('https://one.test/a', baseline), canonicalSiteUrl('https://two.test/a', baseline));
});

test('same failure survives origin/base changes and shifted HTML line numbers', () => {
  const before = report();
  addPage(before, before.startUrl, '<a href="gone">Gone</a>');
  addCheck(before, `${before.startUrl}gone`, { status: 404 });
  const after = report('https://preview.test/review/', { basePath: '/review/' });
  addPage(after, after.startUrl, '\n\n\n<a href="gone">Changed text</a>');
  addCheck(after, `${after.startUrl}gone`, { status: 404 });
  const delta = compareReports(analyze(before), analyze(after));
  assert.equal(delta.existing.length, 1);
  assert.equal(delta.added.length, 0);
  assert.equal(delta.existing[0].evidenceIds[0], after.references[0].id);
});

test('a pre-existing 404 remains existing when the next scan explicitly seeds that route', () => {
  const before = report();
  addPage(before, before.startUrl, '<a href="gone">Gone</a>');
  addCheck(before, `${before.startUrl}gone`, { status: 404 });
  const after = report(undefined, { seedUrls: [`${before.startUrl}gone`] });
  addPage(after, after.startUrl, '<a href="gone">Gone</a>');
  addCheck(after, `${after.startUrl}gone`, { status: 404 });
  const delta = compareReports(analyze(before), analyze(after));
  assert.equal(delta.added.length, 0);
  assert.equal(delta.existing.length, 1);
  assert.equal(delta.existing[0].rule, 'missing-route');
});

test('new external destinations remain distinct even with the same path', () => {
  const before = report();
  addPage(before, before.startUrl, '<a href="https://one.test/gone">One</a>');
  addCheck(before, 'https://one.test/gone', { status: 404 });
  const after = report();
  addPage(after, after.startUrl, '<a href="https://two.test/gone">Two</a>');
  addCheck(after, 'https://two.test/gone', { status: 404 });
  const delta = compareReports(analyze(before), analyze(after));
  assert.equal(delta.added.length, 1);
  assert.equal(delta.resolved.length, 1);
});

test('a missing result caused by limits, robots, cancellation, or timeouts is not a fix', () => {
  const before = report();
  addPage(before, before.startUrl, '<a href="gone">Gone</a>');
  addCheck(before, `${before.startUrl}gone`, { status: 404 });
  analyze(before);
  for (const reason of ['page-limit', 'check-limit', 'robots-disallowed', 'cancelled', 'timeout']) {
    const after = report();
    addPage(after, after.startUrl, '<a href="gone">Gone</a>');
    addCheck(after, `${after.startUrl}gone`, { status: null, outcome: 'skipped', reason });
    after.coverage.complete = false;
    const delta = compareReports(before, analyze(after));
    assert.equal(delta.resolved.length, 0, reason);
    assert.equal(delta.notRechecked.length, 1, reason);
  }
});

test('removing every offending reference from fully read sources proves resolution', () => {
  const before = report();
  addPage(before, before.startUrl, '<a href="gone">Gone</a>');
  addPage(before, `${before.startUrl}help`, '<a href="gone">Footer</a>');
  addCheck(before, `${before.startUrl}gone`, { status: 404 });
  const after = report();
  addPage(after, after.startUrl, '<p>Removed</p>');
  addPage(after, `${after.startUrl}help`, '<p>Removed</p>');
  const delta = compareReports(analyze(before), analyze(after));
  assert.equal(delta.resolved.length, 1);
  assert.deepEqual(delta.resolved[0].evidenceIds, before.references.map((reference) => reference.id));
  after.pages[1].parseState = 'truncated';
  assert.equal(compareReports(before, analyze(after)).notRechecked.length, 1);
});

test('a seeded route cannot be called fixed merely because its navigation disappeared', () => {
  const before = report(undefined, { seedUrls: ['https://production.test/docs/gone'] });
  addPage(before, before.startUrl, '<a href="gone">Gone</a>');
  addCheck(before, `${before.startUrl}gone`, { status: 404 });
  const after = report();
  addPage(after, after.startUrl, '<p>Removed navigation</p>');
  assert.equal(compareReports(analyze(before), analyze(after)).notRechecked.length, 1);
  addPage(after, `${after.startUrl}gone`, '<p>Restored page</p>');
  assert.equal(compareReports(before, analyze(after)).resolved.length, 1);
});

test('discarded link evidence cannot prove a missing link was removed or a contract is absent', () => {
  const before = report();
  addPage(before, before.startUrl, '<a href="gone">Gone</a>');
  addCheck(before, `${before.startUrl}gone`, { status: 404 });
  const after = report(undefined, { criticalLinks: [{ id: 'required', sourcePath: '/', destination: '/required', minOccurrences: 1 }] });
  addPage(after, after.startUrl, '<p>The stored reference list was capped</p>');
  after.pages[0].evidenceTruncated = true;
  const delta = compareReports(analyze(before), analyze(after));
  assert.equal(delta.resolved.length, 0);
  assert.ok(delta.notRechecked.some(finding => finding.rule === 'http-error'));
  assert.equal(after.findings.some(finding => finding.rule === 'critical-link-missing'), false);
  assert.ok(after.findings.some(finding => finding.rule === 'check-unverified'));
});

test('HTTP success without an actual anchor does not prove a missing-anchor fixed', () => {
  const before = report();
  addPage(before, before.startUrl, '<a href="guide#lost">Read</a>');
  addPage(before, `${before.startUrl}guide`, '<p>No target</p>');
  const after = report();
  addPage(after, after.startUrl, '<a href="guide#lost">Read</a>');
  addCheck(after, `${after.startUrl}guide`, { contentType: 'text/html' });
  assert.equal(compareReports(analyze(before), analyze(after)).notRechecked.length, 1);
  after.checks.pop();
  addPage(after, `${after.startUrl}guide`, '<h2 id="lost">Restored</h2>');
  assert.equal(compareReports(before, analyze(after)).resolved.length, 1);
});

test('a repaired asset needs a compatible type, not merely an HTTP 200', () => {
  const before = report();
  addPage(before, before.startUrl, '<img src="logo">');
  addCheck(before, `${before.startUrl}logo`, { contentType: 'text/html' });
  const after = report();
  addPage(after, after.startUrl, '<img src="logo">');
  addCheck(after, `${after.startUrl}logo`, { contentType: null });
  assert.equal(compareReports(analyze(before), analyze(after)).notRechecked.length, 1);
  after.checks.at(-1).contentType = 'image/svg+xml';
  assert.equal(compareReports(before, analyze(after)).resolved.length, 1);
});

test('a required link is resolved by observed matching links after environment mapping', () => {
  const before = report(undefined, { criticalLinks: [{ id: 'signup', sourcePath: '/', destination: '/signup', minOccurrences: 1 }] });
  addPage(before, before.startUrl, '<p>No signup</p>');
  const after = report('https://preview.test/review/', { basePath: '/review/', criticalLinks: before.config.criticalLinks });
  addPage(after, after.startUrl, '<a href="signup">Sign up</a>');
  const delta = compareReports(analyze(before), analyze(after));
  assert.equal(delta.resolved.length, 1);
  assert.equal(delta.resolved[0].rule, 'critical-link-missing');
});

test('a vanished uncertainty warning is not resolved by omitted or still-unverified results', () => {
  const before = report();
  addPage(before, before.startUrl, '<a href="slow">Slow</a>');
  addCheck(before, `${before.startUrl}slow`, { status: null, outcome: 'unverified', reason: 'timeout' });
  analyze(before);
  for (const outcome of [null, 'skipped', 'unverified']) {
    const after = report();
    addPage(after, after.startUrl, '<a href="slow">Slow</a>');
    if (outcome) addCheck(after, `${after.startUrl}slow`, { status: outcome === 'unverified' ? 200 : null, outcome, reason: outcome === 'unverified' ? 'body-limit' : 'check-limit' });
    // Imported/partial reports can omit a warning; only observed success can resolve it.
    after.findings = [];
    const delta = compareReports(before, after);
    assert.equal(delta.resolved.length, 0, String(outcome));
    assert.equal(delta.notRechecked.length, 1, String(outcome));
  }
});

test('HTTP uncertainty can resolve after an actual successful check even when an unrelated page is limited', () => {
  const before = report();
  addPage(before, before.startUrl, '<a href="slow">Slow</a>');
  addCheck(before, `${before.startUrl}slow`, { status: null, outcome: 'unverified', reason: 'timeout' });
  const after = report();
  addPage(after, after.startUrl, '<a href="slow">Slow</a>');
  addPage(after, `${after.startUrl}slow`, '<p>Available</p>');
  after.coverage.complete = false;
  after.coverage.pageLimitReached = true;
  const delta = compareReports(analyze(before), analyze(after));
  assert.equal(delta.resolved.length, 1);
  assert.equal(delta.notRechecked.length, 0);
});
