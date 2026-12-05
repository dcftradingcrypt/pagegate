import test from 'node:test';
import assert from 'node:assert/strict';
import { renderHtml, renderMarkdown, reportSummary, validateReport, gateExitCode } from '../src/report.mjs';

function report() {
  return {
    schemaVersion: 1, kind: 'scan', toolVersion: '0.4.0', startUrl: 'https://example.com/', effectiveOrigin: 'https://example.com', finishedAt: '2026-12-02T00:00:00Z',
    config: { basePath: '/', checkExternal: false }, pages: [], checks: [], references: [], findings: [],
    coverage: { complete: false, unverified: 1, notes: [] },
    discovery: {
      version: 1, method: 'links+sitemaps', status: 'limited',
      pages: [
        { url: 'https://example.com/', sources: ['entry'], state: 'audited', reason: null },
        { url: 'https://example.com/sitemap-only/', sources: ['sitemap'], state: 'unvisited', reason: 'page-limit' },
        { url: 'https://example.com/private/', sources: ['link'], state: 'unavailable', reason: 'robots-disallowed' },
      ],
      sitemaps: [{ url: 'https://example.com/sitemap.xml', source: 'robots', state: 'read' }],
      excluded: [{ url: '/missed-relative-page/', kind: 'page', sourceUrl: 'https://example.com/sitemap.xml', reason: 'invalid-url' }],
    },
  };
}

test('portable reports preserve discovered but unaudited URLs and their reasons', () => {
  const scan = validateReport(JSON.parse(JSON.stringify(report())));
  const html = renderHtml(scan, { lang: 'ja' }), markdown = renderMarkdown(scan, { lang: 'ja' });
  for (const output of [html, markdown]) {
    assert.match(output, /https:\/\/example\.com\/sitemap-only\//);
    assert.match(output, /page-limit/);
    assert.match(output, /robots-disallowed/);
    assert.match(output, /\/missed-relative-page\//);
    assert.match(output, /invalid-url/);
    assert.match(output, /HTML・SEO確認済み 1件/);
    assert.match(output, /HTML未確認 2件/);
    assert.match(output, /見つかったページ候補 3件/);
  }
  const summary = reportSummary(scan);
  assert.equal(summary.complete, false);
  assert.equal(summary.discoveredPages, 3);
  assert.equal(summary.auditedPages, 1);
  assert.equal(summary.unvisitedPages, 1);
});

test('import keeps old reports readable and rejects an invalid new discovery inventory', () => {
  const old = report();
  delete old.discovery;
  assert.equal(validateReport(old), old);
  assert.doesNotThrow(() => renderHtml(old));
  const malformed = report();
  malformed.discovery.pages[0].sources = 'sitemap';
  assert.throws(() => validateReport(malformed), /Invalid discovered page/);
  const unsafe = report();
  unsafe.discovery.pages[1].reason = '<script>alert(1)</script>';
  const html = renderHtml(unsafe);
  assert.ok(!html.includes('<script>'));
  assert.match(html, /&lt;script&gt;/);
});

test('saved batch exports retain cumulative progress without implying that pending URLs were audited', () => {
  const scan = report();
  scan.coverage = { complete: true, unverified: 0, notes: [] };
  scan.discovery.inventoryScope = 'batch';
  scan.crawlProgress = { version: 1, sessionId: 'saved-session', batch: 7, counts: { audited: 1250, processedOther: 50, pending: 48000, known: 49300 }, canContinue: true, discoveryComplete: false };
  validateReport(scan);
  assert.equal(gateExitCode(scan), 2, 'a clean batch does not make a remaining queue complete');
  assert.equal(reportSummary(scan).cumulative.audited, 1250);
  assert.equal(reportSummary(scan).findingsScope, 'batch');
  for (const output of [renderHtml(scan, { lang: 'ja' }), renderMarkdown(scan, { lang: 'ja' })]) {
    assert.match(output, /7回目までの巡回の累計/);
    assert.match(output, /HTMLを検査したURL 1250件/);
    assert.match(output, /未確認の全URL 48000件/);
    assert.match(output, /確認待ちページURL 内訳未記録/);
    assert.match(output, /別の回に分かれたページ同士の重複は判定していません/);
  }
  scan.crawlProgress.counts.pending = -1;
  assert.throws(() => validateReport(scan), /Invalid saved crawl progress/);
});

test('portable coverage details stop at 5000 while counts include every URL and prioritize unaudited pages', () => {
  const scan = report();
  scan.discovery.pages = [
    { url: 'https://example.com/already-audited', sources: ['entry'], state: 'audited', reason: null },
    ...Array.from({ length: 5001 }, (_, i) => ({ url: `https://example.com/pending-${i}/`, sources: ['sitemap'], state: 'unvisited', reason: 'page-limit' })),
  ];
  for (const output of [renderHtml(scan, { lang: 'ja' }), renderMarkdown(scan, { lang: 'ja' })]) {
    assert.match(output, /検査の続き待ち 5001件/);
    assert.match(output, /5002件中5000件のURL詳細/);
    assert.match(output, /理由別の件数は全件を集計/);
    assert.match(output, /pending-4999\//);
    assert.doesNotMatch(output, /pending-5000\//);
    assert.doesNotMatch(output, /already-audited/);
  }
  assert.equal(scan.discovery.pages.length, 5002, 'rendering must not remove the full JSON inventory');
});

test('sitemap and exclusion detail caps are explicit without claiming page counts include auxiliary URLs', () => {
  const scan = report();
  scan.discovery.sitemaps = Array.from({ length: 5001 }, (_, i) => ({ url: `https://example.com/map-${i}.xml`, source: 'robots', state: 'unverified', reason: 'http-404' }));
  for (const output of [renderHtml(scan, { lang: 'en' }), renderMarkdown(scan, { lang: 'en' })]) {
    assert.match(output, /Showing 5000 of 5001 URL details\. The original JSON report retains the full inventory/);
    assert.match(output, /map-4999\.xml/);
    assert.doesNotMatch(output, /map-5000\.xml/);
    assert.match(output, /parent sitemap index/);
  }
});
