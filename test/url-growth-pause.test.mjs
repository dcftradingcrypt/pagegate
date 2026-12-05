import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { scanSite } from '../src/crawler.mjs';
import { runBatches } from '../src/batch-files.mjs';
import { rekeySavedCrawl } from '../web/history-identity.js';
import { app, config, report } from './helpers/ui-app.mjs';

async function recursiveSite(t) {
  let origin;
  const server = createServer((request, response) => {
    const current = new URL(request.url, origin);
    const next = new URL(current.pathname === '/product' ? '/compare' : '/product', origin);
    next.searchParams.set('return', current.pathname + current.search);
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(`<html lang="en"><head><title>${current.pathname}</title><meta name="description" content="A fixed product or comparison"><meta name="viewport" content="width=device-width"><link rel="canonical" href="${origin}${current.pathname}"></head><body><h1>${current.pathname}</h1><a href="${next.href.replaceAll('&', '&amp;')}">Continue</a></body></html>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const directory = await mkdtemp(path.join(tmpdir(), 'pagegate-url-growth-'));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  return { directory, current: { startUrl: `${origin}/product`, basePath: '/', allowPrivate: true, respectRobots: false, discoverSitemaps: false, concurrency: 1, maxPages: 3, maxChecks: 20 } };
}

test('CLI continues until only reproduced URL-growth holds remain, and keeps the complete pending record', { timeout: 10000 }, async t => {
  const { directory, current } = await recursiveSite(t);
  const result = await runBatches({ directory, current });
  assert.equal(result.manifest.stopReason, 'url-growth-held');
  assert.ok(result.manifest.batches.length > 1, 'a shape warning alone must not stop the earlier batch');
  assert.equal(result.manifest.complete, false);
  assert.equal(result.checkpoint.canContinue, false);
  assert.equal(result.checkpoint.heldPageUrls.length, result.checkpoint.pending.length);
  assert.ok(result.checkpoint.pending.length > 0);
  const saved = JSON.parse(await readFile(path.join(result.manifest.directory, 'checkpoint.json'), 'utf8'));
  assert.deepEqual(saved.pending, result.checkpoint.pending);
  const firstFile = path.join(result.manifest.directory, result.manifest.batches[0].json);
  const firstBytes = await readFile(firstFile, 'utf8');
  assert.ok(JSON.parse(firstBytes).findings.some(finding => finding.rule === 'seo-url-recursive-history'));
  for (const format of ['html', 'markdown']) {
    const rendered = await readFile(path.join(result.manifest.directory, result.manifest.batches.at(-1)[format]), 'utf8');
    assert.match(rendered, /保留|未確認の範囲/u);
  }
  const resumed = await runBatches({ directory, current, continuation: saved });
  assert.equal(resumed.manifest.stopReason, 'url-growth-held');
  assert.equal(resumed.manifest.batches.length, result.manifest.batches.length, 'normal resume must not start an empty batch or release a hold');
  const released = await runBatches({ directory, current: { ...current, releaseUrlGrowthHolds: true }, continuation: saved });
  assert.equal(released.manifest.batches.length, result.manifest.batches.length + 1);
  assert.ok(released.checkpoint.counts.audited > saved.counts.audited);
  assert.ok(released.checkpoint.heldPageUrls.length > 0, 'new expansion stays held after the explicit extra check');
  assert.equal(await readFile(firstFile, 'utf8'), firstBytes, 'the original evidence is preserved');
});

test('browser saves selective holds, preserves them across reload and portable import, and exports evidence for AI', { timeout: 10000 }, async t => {
  const { current } = await recursiveSite(t);
  current.maxPages = 30;
  const scanned = await scanSite(current);
  assert.ok(scanned.findings.some(finding => finding.rule === 'seo-url-recursive-history'));
  const originalReport = structuredClone(scanned);
  const pending = [...scanned.continuation.pending];
  const ui = app();
  ui.context.__scanned = scanned;
  ui.run('globalThis.__runs = 0; executeBatch = async () => { globalThis.__runs++; return {report: __scanned, cancelled: false, jobId: null}; };');
  await ui.call('beginScan', { current, baseline: null }, true);
  assert.equal(ui.context.__runs, 1);
  assert.equal(ui.state.job.state, 'paused');
  assert.match(ui.state.pauseReason, /未確認の範囲|保留/u);
  assert.deepEqual(scanned, originalReport, 'saving the stop reason does not mutate the runner report or its commit identity');
  const sessionId = scanned.continuation.sessionId;
  assert.equal(ui.state.sessions[0].stopReason, 'url-growth-held');
  const savedBatch = await ui.call('databaseGet', 'crawlBatches', [sessionId, 1]);
  assert.equal(savedBatch.report.batchSession.stopReason, 'url-growth-held');
  assert.equal(ui.call('findingSnapshot', savedBatch.report).batchSession.stopReason, 'url-growth-held');
  const saved = await ui.call('latestCheckpoint', sessionId);
  assert.deepEqual([...saved.pending], pending);
  assert.equal(saved.heldPageUrls.length, pending.length);
  assert.equal(saved.urlGrowth.causes.length, 1);
  assert.match(ui.node('#report-content').innerHTML, /通常のページ検査待ち|追加巡回を保留/u);
  assert.equal(saved.canContinue, false);
  assert.equal(saved.discoveryComplete, false);
  const restored = app(ui.database);
  await restored.call('openSession', sessionId);
  assert.ok(restored.call('entriesForFilter').some(entry => entry.finding.rule === 'seo-url-recursive-history'));
  assert.equal(restored.state.pauseReason, '', 'the new tab has no transient pause message');
  assert.match(restored.node('#report-content').innerHTML, /未確認の範囲|保留/u);
  for (const rendered of [restored.call('makeHtml'), restored.call('makeMarkdown')]) assert.match(rendered, /未確認の範囲|保留/u);
  const portable = await restored.call('portableReport'), fresh = app();
  assert.equal(portable.savedCrawl.batches[0].report.batchSession.stopReason, 'url-growth-held');
  await fresh.call('importReport', structuredClone(portable));
  assert.equal(fresh.state.sessions[0].stopReason, 'url-growth-held');
  assert.match(fresh.node('#report-content').innerHTML, /未確認の範囲|保留/u);
  const rekeyed = rekeySavedCrawl(portable, 'restored-growth-session'), renamed = app();
  await renamed.call('importReport', rekeyed);
  assert.equal(renamed.state.sessions[0].stopReason, 'url-growth-held');
  assert.match(renamed.node('#report-content').innerHTML, /未確認の範囲|保留/u);
  await restored.call('exportAiResults');
  assert.equal(restored.downloads.length, 1);
  const text = gunzipSync(Buffer.from(await restored.downloads[0].blob.arrayBuffer())).toString();
  const records = text.trim().split('\n').map(JSON.parse);
  const findings = records.filter(record => record.type === 'finding');
  assert.equal(records.find(record => record.type === 'inspection-context').stopReason, 'url-growth-held');
  assert.ok(findings.some(record => JSON.stringify(record).includes('seo-url-recursive-history')));
  assert.ok(findings.some(record => JSON.stringify(record).includes('return')));
  const context = records.find(record => record.type === 'inspection-context');
  assert.equal(context.progress.heldPageCount, pending.length);
  assert.equal(context.progress.urlGrowth.causes.length, 1);
  assert.equal(records.at(-1).summary?.crawlComplete ?? records.at(-1).crawlComplete, false);
  assert.ok(findings.some(record => record.finding?.causeId || record.causeId || JSON.stringify(record).includes('causeId')));
});

test('later clean, manual, or completed batches clear the saved growth pause without erasing its earlier evidence', async () => {
  for (const [name, autoContinue, recursive, done] of [['clean', true, false, false], ['manual', false, true, false], ['completed', true, true, true]]) {
    const sessionId = `growth-then-${name}`, ui = app();
    const first = report(sessionId, 1, 1);
    first.findings[0].rule = 'seo-url-recursive-history';
    await ui.call('saveCrawlBatch', first, config, true);
    await ui.call('saveCrawlBatch', first, config, true);
    assert.equal(ui.state.sessions[0].savedBatchCount, 1, 'retrying the same source report remains idempotent');
    await ui.call('openSession', sessionId);
    const olderBackup = await ui.call('portableReport');
    ui.state.pauseSessionId = sessionId;
    ui.state.pauseBatch = 1;
    ui.state.pauseReason = ui.call('t', 'urlGrowthPause');
    const next = report(sessionId, 2, recursive ? 1 : 0, { done });
    if (recursive) next.findings[0].rule = 'seo-url-recursive-history';
    next.batchSession = { sessionId, batch: 1, stopReason: 'url-growth-review' };
    await ui.call('saveCrawlBatch', next, config, autoContinue);
    assert.equal(ui.state.sessions[0].stopReason, null, name);
    const stored = await ui.call('databaseGet', 'crawlBatches', [sessionId, 2]);
    assert.equal(stored.report.batchSession.stopReason, null, name);
    assert.equal((await ui.call('databaseGet', 'crawlBatches', [sessionId, 1])).report.batchSession.stopReason, null, 'a shape-only warning does not create a hold or stop the crawl');
    await ui.call('openSession', sessionId);
    assert.doesNotMatch(ui.node('#report-content').innerHTML, /class="session-stop-note"[^>]*>[^<]*自動継続を一時停止/u, name);
    await ui.call('importReport', structuredClone(olderBackup));
    assert.equal(ui.state.sessions[0].latestBatch, 2);
    assert.equal(ui.state.sessions[0].stopReason, null, 'importing an older paused backup does not restore its pause over a newer batch');
    const fresh = app();
    await fresh.call('importReport', structuredClone(await ui.call('portableReport')));
    assert.equal(fresh.state.sessions[0].stopReason, null);
    assert.doesNotMatch(fresh.node('#report-content').innerHTML, /class="session-stop-note"[^>]*>[^<]*自動継続を一時停止/u);
  }
});

test('ordinary URL parameters and a propagation warning alone do not pause automatic continuation', async () => {
  const ui = app();
  const first = report('ordinary-query', 1, 1);
  first.findings[0].rule = 'seo-url-history-propagation';
  const second = report('ordinary-query', 2, 0, { done: true });
  ui.context.__batches = [first, second];
  ui.run('globalThis.__runs = 0; executeBatch = async () => ({report: __batches[globalThis.__runs++], cancelled: false, jobId: null});');
  await ui.call('beginScan', { current: config, baseline: null }, true);
  assert.equal(ui.context.__runs, 2);
  assert.equal(ui.state.job.state, 'done');
  assert.equal((await ui.call('latestCheckpoint', 'ordinary-query')).discoveryComplete, true);
});
