import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { crawlUrlCounts, resourceProgressCounts } from '../web/crawl-integrity.js';
import { exportAiFindings } from '../web/ai-findings-export.js';
import { renderHtml, renderMarkdown } from '../src/report.mjs';
import { app, config, report } from './helpers/ui-app.mjs';

function mixedReport(id = 'mixed-url-counts') {
  const scan = report(id, 1, 1), checkpoint = scan.continuation;
  checkpoint.pendingResources = [0, 1, 2].map(i => `https://example.com/image-${i}.png`);
  checkpoint.pending.push(...checkpoint.pendingResources);
  checkpoint.checkedResources = [3, 4].map(i => `https://example.com/image-${i}.png`);
  checkpoint.counts = { audited: 1, processedOther: 0, pending: 5, checkedResources: 2, known: 8 };
  return scan;
}

test('URL breakdown uses compact counts for a large crawl without reading its URL arrays', () => {
  const progress = { counts: { audited: 10, pending: 4_000_000, checkedResources: 20, known: 4_000_030 }, pendingResourceCount: 3_999_900, checkedResourceCount: 20 };
  for (const field of ['pending', 'pendingResources', 'checkedResources']) Object.defineProperty(progress, field, { get() { throw new Error(`Unexpected URL ledger access: ${field}`); } });
  assert.deepEqual(crawlUrlCounts(progress), { auditedHtmlUrls: 10, knownUrls: 4_000_030, pendingUrls: 4_000_000, pendingPageUrls: 100, pendingResourceUrls: 3_999_900, checkedResourceUrls: 20 });
  assert.deepEqual(resourceProgressCounts(progress), { pendingResourceCount: 3_999_900, checkedResourceCount: 20 });
});

test('old missing resource counts remain unknown while explicit zero resources yields a page count', () => {
  const old = { counts: { audited: 1, pending: 5, known: 6 } };
  assert.equal(crawlUrlCounts(old).pendingPageUrls, null);
  assert.equal(crawlUrlCounts(old).pendingResourceUrls, null);
  assert.equal(crawlUrlCounts(old).checkedResourceUrls, null);
  assert.equal(resourceProgressCounts(old).pendingResourceCount, undefined);
  assert.equal(crawlUrlCounts({ ...old, pendingResources: [], checkedResources: [] }).pendingPageUrls, 5);
  assert.equal(crawlUrlCounts({ ...old, pendingResourceCount: 6 }).pendingPageUrls, null, 'inconsistent resource totals must not produce a negative page count');
});

test('saved and imported UI results retain page/file counts in history, reports, and exports', async () => {
  const original = app(), scan = mixedReport();
  await original.call('saveCrawlBatch', scan, config, true);
  assert.equal(original.state.sessions[0].pendingResourceCount, 3);
  assert.equal(original.state.sessions[0].checkedResourceCount, 2);
  const stored = await original.call('databaseGet', 'crawlBatches', ['mixed-url-counts', 1]);
  assert.equal(stored.report.crawlProgress.pendingResourceCount, 3);
  assert.equal(stored.report.crawlProgress.checkedResourceCount, 2);

  const restored = app(original.database);
  await restored.call('loadHistory');
  await restored.call('openSession', 'mixed-url-counts');
  assert.match(restored.node('#report-content').innerHTML, /<strong>2<\/strong><h3>確認待ちページURL/);
  assert.match(restored.node('#report-content').innerHTML, /<strong>3<\/strong><h3>ファイル確認待ち/);
  assert.match(restored.call('pendingCountsText', restored.state.sessions[0]), /確認待ちページURL 2 · ファイル確認待ち 3/);
  for (const output of [restored.call('makeHtml'), restored.call('makeMarkdown')]) {
    assert.match(output, /HTMLを検査したURL/);
    assert.match(output, /判明済み全URL/);
    assert.match(output, /確認待ちページURL/);
    assert.match(output, /ファイル確認待ち/);
    assert.match(output, /商品や記事の数ではなく/);
  }
  const portable = await restored.call('portableReport'), fresh = app();
  await fresh.call('importReport', structuredClone(portable));
  assert.equal(fresh.state.sessions[0].pendingResourceCount, 3);
  assert.equal(fresh.state.sessions[0].checkedResourceCount, 2);
  assert.match(fresh.node('#report-content').innerHTML, /<strong>2<\/strong><h3>確認待ちページURL/);
});

test('legacy compact metadata retains an unknown breakdown across portable export and import', async () => {
  const original = app();
  await original.call('saveCrawlBatch', report('old-url-counts', 1, 1), config, true);
  await original.call('openSession', 'old-url-counts');
  assert.match(original.node('#report-content').innerHTML, /<strong>内訳未記録<\/strong><h3>確認待ちページURL/);
  const portable = await original.call('portableReport'), fresh = app();
  await fresh.call('importReport', structuredClone(portable));
  assert.equal(fresh.state.sessions[0].pendingResourceCount, undefined);
  assert.match(fresh.node('#report-content').innerHTML, /<strong>内訳未記録<\/strong><h3>ファイル確認待ち/);
});

test('live progress distinguishes pending pages and files instead of calling all pending URLs pages', () => {
  const ui = app();
  ui.state.running = true;
  ui.state.checkpoint = { batch: 1, counts: { audited: 1, pending: 5 }, pendingResourceCount: 3 };
  ui.state.job = { state: 'running', progress: { cumulativeAuditedPages: 2, pendingPages: 4, pendingResourceCount: 3 } };
  ui.call('renderProgress');
  assert.match(ui.node('#progress-cumulative').textContent, /HTMLを検査したURL 2 · 確認待ちページURL 1 · ファイル確認待ち 3/);
});

test('portable reports and AI JSONL preserve count definitions and an unknown legacy breakdown', async () => {
  const scan = mixedReport('ai-url-counts');
  for (const output of [renderHtml(scan, { lang: 'ja' }), renderMarkdown(scan, { lang: 'ja' })]) {
    assert.match(output, /確認待ちページURL 2/);
    assert.match(output, /ファイル確認待ち 3/);
    assert.match(output, /判明済み全URL 8/);
    assert.match(output, /商品や記事の数ではなく/);
  }
  const ui = app();
  const compact = { ...scan, crawlProgress: ui.call('progressSummary', scan.continuation) };
  delete compact.continuation;
  const result = await exportAiFindings({ sessionId: 'ai-url-counts', startUrl: config.startUrl, batches: [{ batch: 1, findings: 1 }], readBatch: async () => compact });
  const records = gunzipSync(Buffer.from(await result.blob.arrayBuffer())).toString('utf8').trim().split('\n').map(JSON.parse);
  const progress = records.find(row => row.type === 'inspection-context').progress;
  assert.equal(progress.pendingResourceCount, 3);
  assert.equal(progress.checkedResourceCount, 2);
  assert.equal(progress.urlCounts.pendingPageUrls, 2);
  assert.match(records[0].urlCountDefinitions.auditedHtmlUrls, /not a count of products/);

  delete compact.crawlProgress.pendingResourceCount;
  delete compact.crawlProgress.checkedResourceCount;
  delete compact.crawlProgress.counts.checkedResources;
  const legacy = await exportAiFindings({ sessionId: 'ai-url-counts', startUrl: config.startUrl, batches: [{ batch: 1, findings: 1 }], readBatch: async () => compact });
  const legacyRecords = gunzipSync(Buffer.from(await legacy.blob.arrayBuffer())).toString('utf8').trim().split('\n').map(JSON.parse);
  assert.equal(legacyRecords.find(row => row.type === 'inspection-context').progress.urlCounts.pendingPageUrls, null);
});
