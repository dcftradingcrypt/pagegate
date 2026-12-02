import test from 'node:test';
import assert from 'node:assert/strict';
import { extractPage } from '../src/extract.mjs';
import { analyzeReport } from '../src/analyze.mjs';
import { createSeoAudit, withResponseSeo } from '../src/seo.mjs';
import { compareReports } from '../src/compare.mjs';
import { gateExitCode, renderHtml, renderMarkdown, reportSummary, validateReport } from '../src/report.mjs';

function scan(origin, entries, { omitSeo = false } = {}) {
  const report = { schemaVersion: 1, kind: 'scan', startUrl: `${origin}/`, effectiveOrigin: origin, finishedAt: '2026-12-02T00:00:00Z', config: { basePath: '/', criticalLinks: [] }, pages: [], checks: [], references: [], findings: [], coverage: { complete: true, unverified: 0, notes: [] } };
  for (const [pathname, entry] of Object.entries(entries)) {
    const url = `${origin}${pathname}`, options = typeof entry === 'string' ? { title: entry } : entry;
    const html = `<!doctype html><html lang="en"><head><title>${options.title || ''}</title><meta name="description" content="Details for ${pathname}"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="canonical" href="${url}"></head><body><h1>${pathname}</h1></body></html>`;
    const parsed = extractPage(html, { url });
    const check = { requestedUrl: url, finalUrl: url, status: 200, outcome: 'ok', contentType: 'text/html' };
    report.checks.push(check);
    report.pages.push({ url, finalUrl: url, status: 200, parseState: options.parseState || 'complete', ...parsed, seo: omitSeo ? undefined : withResponseSeo(parsed.seo, check) });
  }
  if (!omitSeo) report.seoAudit = createSeoAudit(report);
  report.findings = analyzeReport(report);
  return report;
}

test('SEO repairs map across origins and require the actual rule and complete page', () => {
  const before = scan('https://production.test', { '/': '' });
  const after = scan('https://preview.test', { '/': 'The repaired home page' });
  const missing = before.findings.find(f => f.rule === 'seo-title-missing');
  assert.ok(missing);
  assert.ok(compareReports(before, after).resolved.some(f => f.rule === missing.rule));
  for (const current of [scan('https://preview.test', { '/': { title: 'Home', parseState: 'truncated' } }), scan('https://preview.test', { '/': 'Home' }, { omitSeo: true }), { ...after, seoAudit: { ...after.seoAudit, rules: [] } }]) {
    const delta = compareReports(before, current);
    assert.ok(delta.notRechecked.some(f => f.rule === missing.rule));
    assert.ok(!delta.resolved.some(f => f.rule === missing.rule));
  }
});

test('a duplicate title repair must re-evaluate every previously affected page', () => {
  const before = scan('https://production.test', { '/': 'Shared title', '/help': 'Shared title' });
  const duplicates = before.findings.filter(f => f.rule === 'seo-title-duplicate');
  assert.ok(duplicates.length);
  const partial = scan('https://preview.test', { '/': 'A clear home title' });
  const pending = compareReports(before, partial);
  assert.equal(pending.resolved.filter(f => f.rule === 'seo-title-duplicate').length, 0);
  assert.equal(pending.notRechecked.filter(f => f.rule === 'seo-title-duplicate').length, duplicates.length);
  const complete = scan('https://preview.test', { '/': 'A clear home title', '/help': 'Help and support' });
  assert.equal(compareReports(before, complete).resolved.filter(f => f.rule === 'seo-title-duplicate').length, duplicates.length);
});

test('bounded or ambiguous metadata cannot falsely resolve a duplicate finding', () => {
  const before = scan('https://production.test', { '/': 'Shared title', '/help': 'Shared title' });
  const long = scan('https://preview.test', { '/': 'Shared '.repeat(250), '/help': 'Shared '.repeat(250) });
  const longDelta = compareReports(before, long);
  assert.equal(longDelta.resolved.filter(f => f.rule === 'seo-title-duplicate').length, 0);
  assert.ok(longDelta.notRechecked.some(f => f.rule === 'seo-title-duplicate'));
  const ambiguous = scan('https://preview.test', { '/': 'Home', '/help': 'Help' });
  ambiguous.pages[0].seo.titleElements.push({ ...ambiguous.pages[0].seo.titleElements[0], text: 'Another title' });
  const ambiguousDelta = compareReports(before, ambiguous);
  assert.equal(ambiguousDelta.resolved.filter(f => f.rule === 'seo-title-duplicate').length, 0);
  assert.ok(ambiguousDelta.notRechecked.some(f => f.rule === 'seo-title-duplicate'));
});

test('a clipped duplicate-group member list cannot prove the whole old group repaired', () => {
  const before = scan('https://production.test', Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`/page-${i}`, 'Shared title'])));
  const after = scan('https://preview.test', Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`/page-${i}`, `Distinct page ${i}`])));
  const oldDuplicates = before.findings.filter(finding => finding.rule === 'seo-title-duplicate');
  assert.equal(oldDuplicates.length, 60);
  assert.ok(oldDuplicates.every(finding => finding.relatedPagesTruncated && finding.relatedPageCount === 60));
  const delta = compareReports(before, after);
  assert.equal(delta.resolved.filter(finding => finding.rule === 'seo-title-duplicate').length, 0);
  assert.equal(delta.notRechecked.filter(finding => finding.rule === 'seo-title-duplicate').length, 60);
});

test('SEO review suggestions remain visible without becoming HTTP gate errors', () => {
  const report = scan('https://example.test', { '/': '' });
  assert.ok(report.findings.some(f => f.auditVersion));
  assert.equal(gateExitCode(report), 0);
  assert.ok(reportSummary(report).improvements > 0);
  assert.match(reportSummary(report).title, /improvement/);
});

test('localized exports include SEO fixes, official sources, and escaped observations', () => {
  const report = scan('https://example.test', { '/': '' });
  const finding = report.findings.find(f => f.rule === 'seo-title-missing');
  finding.observations.push({ sourceUrl: report.startUrl, tag: 'meta', line: 6, text: '</summary><script>bad()</script>', snippet: '<img src=x onerror=alert(1)>' });
  validateReport(report);
  const html = renderHtml(report, { lang: 'ja' }), md = renderMarkdown(report, { lang: 'ja' });
  assert.match(html, /<html lang="ja">/);
  assert.ok(html.includes(finding.titleJa));
  assert.ok(html.includes(finding.fixJa));
  assert.ok(html.includes(finding.guideUrl));
  assert.ok(!html.includes('<script>'));
  assert.match(html, /&lt;img src=x/);
  assert.ok(md.includes(finding.titleJa));
  assert.ok(md.includes(finding.fixJa));
  assert.match(md, /配信HTMLの行.*6/);
});
