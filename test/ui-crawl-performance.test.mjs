import assert from 'node:assert/strict';
import test from 'node:test';
import { app, report, config } from './helpers/ui-app.mjs';

function savedReport(id, batch, findings = 0) {
  const value = report(id, batch, findings);
  const checkpoint = value.continuation;
  value.crawlProgress = {
    version: 1, sessionId: id, batch, startUrl: checkpoint.startUrl,
    origin: checkpoint.origin, basePath: checkpoint.basePath, counts: checkpoint.counts,
    canContinue: true, discoveryComplete: false, pendingSitemapCount: 0,
  };
  delete value.continuation;
  return value;
}

function sessionSummary(latest, scans) {
  const progress = latest.crawlProgress;
  const metadata = {
    id: progress.sessionId, startUrl: latest.startUrl, latestBatch: progress.batch,
    metadataVersion: 1, savedBatchCount: progress.batch, counts: progress.counts,
    batches: Array.from({ length: progress.batch }, (_, i) => ({ batch: i + 1, improvements: 0, errors: 0 })),
    findingTotals: { errors: 0, improvements: 0, unknown: false },
    problemBatches: [], problemBatchCount: 0, config,
  };
  return {
    id: progress.sessionId, latestBatch: progress.batch,
    batches: new Map(scans.map(scan => [scan.crawlProgress.batch, scan])),
    metadata, windowed: progress.batch > scans.length, offset: 0,
    from: scans[0].crawlProgress.batch, to: scans.at(-1).crawlProgress.batch,
    windowSize: 10, batchCount: progress.batch, missingBatches: [],
  };
}

function openSummary(ui, latest, summary) {
  ui.state.sessions = [summary.metadata];
  ui.call('setReport', latest, { scope: 'session', summary, render: false });
  ui.state.filter = 'all';
}

test('a direct URL detail and its copy do not load or build the cumulative inventory or sort all findings', async () => {
  const ui = app(), first = savedReport('focused-small', 1, 1), latest = savedReport('focused-small', 2567);
  const summary = sessionSummary(latest, [first]);
  openSummary(ui, latest, summary);
  ui.run(`
    globalThis.__checkpointReads = 0;
    latestCheckpoint = async () => { globalThis.__checkpointReads++; throw new Error('URL details must not read the full checkpoint'); };
    crawlViewModel = () => { throw new Error('URL details must not build the whole inventory'); };
    entriesForFilter = () => { throw new Error('URL details must not sort unrelated findings'); };
    copyText = async value => { globalThis.__copiedCrawlDetail = value; };
  `);
  const url = first.pages[0].url;
  await ui.click({ 'data-crawl-details': url });
  assert.equal(ui.state.explorer, 'crawlDetails');
  assert.equal(ui.state.crawlFocusedRow.url, url);
  assert.equal(ui.state.crawlFocusedRow.batch, 1);
  assert.equal(ui.state.crawlFocusedRow.scan, first);
  assert.equal(ui.context.__checkpointReads, 0);
  assert.equal(ui.state.coverageCheckpoint, null);
  const html = ui.node('#workbench-results').innerHTML;
  assert.match(html, /HTTP 200/);
  assert.match(html, /data-crawl-inventory/);
  assert.doesNotMatch(html, /data-crawl-url=/);
  await ui.click({ 'data-crawl-copy': url });
  assert.ok(ui.context.__copiedCrawlDetail.includes(url));
  assert.match(ui.context.__copiedCrawlDetail, /HTTP 200/);
  assert.equal(ui.context.__checkpointReads, 0);
});

test('a latest report outside the displayed historical window keeps its actual source batch', async () => {
  const ui = app(), first = savedReport('focused-latest', 1), latest = savedReport('focused-latest', 2567);
  openSummary(ui, latest, sessionSummary(latest, [first]));
  const url = latest.pages[0].url;
  await ui.call('openCrawlDetails', url);
  assert.equal(ui.state.crawlFocusedRow.url, url);
  assert.equal(ui.state.crawlFocusedRow.scan, latest);
  assert.equal(ui.state.crawlFocusedRow.batch, 2567);
  assert.ok(ui.node('#workbench-results').innerHTML.includes(ui.call('t', 'crawlSourceBatch', { n: '2,567' })));
  assert.doesNotMatch(ui.node('#workbench-results').innerHTML, /現在の検査待ち一覧にあるURL/);
});

test('improvement details work for standalone reports without a saved crawl session', async () => {
  const ui = app(), scan = savedReport('standalone-detail', 1, 1);
  delete scan.crawlProgress;
  ui.call('setReport', scan, { render: false });
  await ui.call('openImprovements');
  const entry = ui.state.improvements.entries[0];
  assert.ok(entry);
  assert.equal(ui.state.improvements.sessionId, null);
  await ui.click({ 'data-improvement-crawl': entry.key, 'data-crawl-details': entry.finding.targetUrl });
  assert.equal(ui.state.explorer, 'crawlDetails');
  assert.equal(ui.state.crawlFocusedRow.url, entry.finding.targetUrl);
  assert.equal(ui.state.crawlFocusedRow.scan, scan);
  assert.match(ui.node('#workbench-results').innerHTML, /HTTP 200/);
});

test('selecting findings reuses sorted entries without reordering source evidence, and a new window invalidates caches', async () => {
  const ui = app(), scan = savedReport('finding-cache', 1, 1500);
  for (let i = 0; i < scan.findings.length; i++) scan.findings[i].targetUrl = `https://example.com/item/${(i * 347) % 1499}/`;
  const summary = sessionSummary(scan, [scan]);
  openSummary(ui, scan, summary);
  const sourceOrder = [...scan.findings];
  const group = ui.call('reportGroups')[0];
  const sourceEntries = Array.from(group.entries, entry => entry.finding);
  ui.run(`
    globalThis.__findingComparisons = 0;
    const originalLocaleCompareForPerformanceTest = String.prototype.localeCompare;
    String.prototype.localeCompare = function (...args) {
      globalThis.__findingComparisons++;
      return originalLocaleCompareForPerformanceTest.apply(this, args);
    };
  `);
  const sorted = ui.call('entriesForFilter');
  assert.ok(ui.context.__findingComparisons > 1500, 'the shuffled first view requires a real comparison sort');
  assert.deepEqual(Array.from(group.entries, entry => entry.finding), sourceEntries, 'display sorting cannot reorder the batch evidence');
  assert.deepEqual([...scan.findings], sourceOrder);
  for (let i = 0; i < group.entries.length; i++) assert.equal(group.entries[i].finding, group.findings[i], 'export findings and their context must stay paired');
  const stats = ui.call('sessionFindingStats');
  ui.context.__findingComparisons = 0;
  await ui.click({ 'data-issue-key': sorted[1].key });
  assert.equal(ui.context.__findingComparisons, 0, 'selecting an existing issue does not sort all findings again');
  assert.equal(ui.call('sessionFindingStats').findings, stats.findings);
  assert.ok(ui.node('#workbench-results').innerHTML.includes(`data-issue-key="${sorted[1].key}"`));
  const originalSnippet = ui.call('evidenceFor', sorted[1])[0].snippet;
  assert.ok(originalSnippet.includes(`finding ${sorted[1].index}`));

  const next = savedReport('finding-cache', 2, 3), nextSummary = sessionSummary(next, [next]);
  openSummary(ui, next, nextSummary);
  const nextEntries = ui.call('entriesForFilter');
  assert.equal(nextEntries.length, 3);
  assert.equal(ui.call('sessionFindingStats').findings, 3);
  assert.ok(nextEntries.every(entry => entry.batch === 2));
  assert.ok(ui.call('evidenceFor', nextEntries[0])[0].snippet.includes('batch 2'));
  assert.equal(ui.call('reportGroups')[0].findings[0], next.findings[0]);
});
