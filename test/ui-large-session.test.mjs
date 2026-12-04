import assert from 'node:assert/strict';
import test from 'node:test';
import { app, checkpoint, config, report, url } from './helpers/ui-app.mjs';

const BATCHES = 2567;

function tinySavedReport(sessionId, batch, findings = 0) {
  // The fixture has real report/evidence shapes but only one page per batch.
  // Historical reports deliberately omit the cumulative checkpoint, just as
  // production storage does, so constructing the regression is linear in size.
  const value = report(sessionId, 1, findings);
  value.startedAt = new Date(Date.UTC(2026, 11, 1) + batch * 60_000).toISOString();
  value.finishedAt = new Date(Date.UTC(2026, 11, 1) + batch * 60_000 + 30_000).toISOString();
  value.crawlProgress = {
    version: 1, sessionId, batch, startUrl: config.startUrl,
    origin: 'https://example.com', basePath: '/',
    counts: { audited: batch, processedOther: 0, pending: 2, known: batch + 2 },
    canContinue: true, discoveryComplete: false, discoveryIssues: [],
    pendingSitemapCount: 0, unavailable: 0, nonHtml: 0,
  };
  delete value.continuation;
  value.pages[0].url = value.pages[0].finalUrl = url(batch);
  value.pages[0].title = `Page ${batch}`;
  value.checks[0].requestedUrl = value.checks[0].finalUrl = url(batch);
  value.seoAudit.pagesEvaluated = [url(batch)];
  for (const [index, finding] of value.findings.entries()) {
    finding.sourceUrl = finding.targetUrl = url(batch);
    finding.title = `Suggestion ${batch}/${index}`;
    finding.titleJa = `改善候補 ${batch}/${index}`;
    value.references[index].sourceUrl = value.references[index].targetUrl = url(batch);
    value.references[index].snippet = `<title>Evidence from batch ${batch}, finding ${index}</title>`;
  }
  return value;
}

async function seed(ui, id, { batchCount = BATCHES, everyBatchHasFinding = false } = {}) {
  const db = await ui.call('openHistoryDb');
  const cp = checkpoint(id, batchCount);
  const session = {
    id, startUrl: config.startUrl, createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-03T00:00:00Z', latestBatch: batchCount,
    batches: [], counts: cp.counts, unavailable: 0, nonHtml: 0,
    pendingSitemapCount: 0, canContinue: true, discoveryComplete: false,
    config, autoContinue: true,
  };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['crawlSessions', 'crawlBatches', 'crawlCheckpoints'], 'readwrite');
    for (let batch = 1; batch <= batchCount; batch++) {
      const findings = batch === 1 ? 19 : batch === batchCount ? 2 : everyBatchHasFinding ? 1 : 0;
      const saved = tinySavedReport(id, batch, findings);
      session.batches.push({ batch, finishedAt: saved.finishedAt, pages: 1, audited: 1, errors: 0, improvements: findings, unverified: 0 });
      tx.objectStore('crawlBatches').add({ sessionId: id, batch, createdAt: saved.finishedAt, report: saved });
    }
    tx.objectStore('crawlCheckpoints').put({ id, checkpoint: cp });
    tx.objectStore('crawlSessions').put(session);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Fixture seed failed'));
  });
  return session;
}

async function recordReads(ui) {
  const db = await ui.call('openHistoryDb');
  const reads = [];
  const transaction = db.transaction.bind(db);
  db.transaction = (...args) => {
    const tx = transaction(...args), objectStore = tx.objectStore.bind(tx);
    const wrapped = new Map();
    tx.objectStore = name => {
      if (wrapped.has(name)) return wrapped.get(name);
      const store = objectStore(name), get = store.get.bind(store);
      store.get = key => { reads.push({ store: name, key }); return get(key); };
      wrapped.set(name, store);
      return store;
    };
    return tx;
  };
  return reads;
}

const reportReads = reads => reads.filter(item => item.store === 'crawlBatches');
const optionCount = html => (html.match(/<option\b/g) || []).length;

test('saving batch 2568 never reads or rebuilds thousands of earlier report bodies', async () => {
  const ui = app(), id = 'large-running';
  await seed(ui, id);
  await ui.call('loadHistory');
  const reads = await recordReads(ui);
  const next = report(id, BATCHES + 1);
  next.finishedAt = '2026-12-03T00:01:00Z';
  ui.state.running = true;
  ui.state.report = next;
  ui.state.view = 'report';
  ui.run(`
    globalThis.__savingReportRenders = 0;
    const renderBeforeSave = renderReport;
    renderReport = (...args) => { globalThis.__savingReportRenders++; return renderBeforeSave(...args); };
  `);
  await ui.call('saveCrawlBatch', next, config, true);
  assert.equal(reportReads(reads).length, 0, 'saving needs the session metadata, not historical report bodies');
  assert.equal(ui.context.__savingReportRenders, 0, 'the storage completion path must not render aggregate reports');
  const saved = await ui.call('latestCheckpoint', id);
  assert.equal(saved.batch, BATCHES + 1);
  assert.equal(ui.state.sessions[0].latestBatch, BATCHES + 1);
  assert.equal(ui.call('sessionBatchCount', ui.state.sessions[0]), BATCHES + 1);
  // Imports/manual saves use the same storage boundary; they must not turn an
  // unrelated report rendering failure into a failed durable write either.
  reads.length = 0;
  const manual = report(id, BATCHES + 2);
  manual.finishedAt = '2026-12-03T00:02:00Z';
  ui.state.running = false;
  ui.state.report = manual;
  await ui.call('saveCrawlBatch', manual, config, true);
  assert.equal(reportReads(reads).length, 0);
  assert.equal(ui.context.__savingReportRenders, 0);
  assert.equal((await ui.call('latestCheckpoint', id)).batch, BATCHES + 2);
});

test('opening 2567 saved batches loads one small window and preserves earlier 19 findings and total counts', async () => {
  const ui = app(), id = 'large-opening';
  await seed(ui, id);
  await ui.call('loadHistory');
  const reads = await recordReads(ui);
  await ui.call('openSession', id);
  assert.ok(reportReads(reads).length <= 11, `opened ${reportReads(reads).length} bodies instead of at most 10 plus the current report`);
  assert.ok(ui.state.sessionFindings.batches.size <= 10);
  assert.equal(ui.state.sessionFindings.windowed, true);
  const firstFindings = ui.call('entriesForFilter').filter(entry => ui.call('progressOf', entry.scan).batch === 1);
  assert.equal(firstFindings.length, 19, 'windowing must not lose the original 19 suggestions');
  assert.ok(ui.call('evidenceFor', firstFindings[18])[0].snippet.includes('batch 1, finding 18'));
  const totals = ui.call('sessionFindingStats');
  assert.equal(totals.improvements, 21, 'totals include the two later findings outside the current window');
  assert.equal(totals.saved, BATCHES);
  assert.equal(totals.missing, 0, 'unloaded saved batches are not missing evidence');
  assert.match(ui.node('#report-content').innerHTML, /metric-number">21<\/span>/);
});

test('paging to the final saved batches replaces the window while keeping totals and exact evidence', async () => {
  const ui = app(), id = 'large-paging';
  await seed(ui, id);
  await ui.call('loadHistory');
  await ui.call('openSession', id);
  const reads = await recordReads(ui);
  await ui.call('openSession', id, { offset: 2560 });
  assert.ok(reportReads(reads).length <= 11);
  assert.ok(ui.state.sessionFindings.batches.size <= 10, 'old windows cannot accumulate in memory');
  assert.equal(ui.state.sessionFindings.batches.has(1), false);
  const lastFindings = ui.call('entriesForFilter').filter(entry => ui.call('progressOf', entry.scan).batch === BATCHES);
  assert.equal(lastFindings.length, 2);
  assert.equal(ui.call('evidenceFor', lastFindings[1])[0].snippet, `<title>Evidence from batch ${BATCHES}, finding 1</title>`);
  assert.equal(ui.call('sessionFindingStats').improvements, 21);
  assert.equal(ui.call('sessionFindingStats').missing, 0);
});

test('history and report controls stay bounded when every one of 2567 batches contains findings', async () => {
  const ui = app(), id = 'large-controls';
  await seed(ui, id, { everyBatchHasFinding: true });
  await ui.call('loadHistory');
  await ui.call('openSession', id);
  const historyOptions = optionCount(ui.node('#history-panel').innerHTML);
  const reportOptions = optionCount(ui.node('#report-content').innerHTML);
  assert.ok(historyOptions <= 30, `history generated ${historyOptions} option elements`);
  assert.ok(reportOptions <= 30, `report generated ${reportOptions} option elements`);
  assert.equal(ui.call('sessionFindingStats').improvements, 19 + BATCHES - 2 + 2);
});

test('reloading a large saved crawl restores a bounded window and loads the URL checkpoint on demand', async () => {
  const original = app(), id = 'large-reload';
  await seed(original, id);
  const restored = app(original.database);
  const reads = await recordReads(restored);
  await restored.call('loadHistory');
  assert.equal(await restored.call('restoreSession'), true);
  assert.ok(reportReads(reads).length <= 11, 'startup must not reload all historical report bodies');
  assert.ok(restored.state.sessionFindings.batches.size <= 10);
  assert.equal(restored.call('sessionFindingStats').improvements, 21);
  assert.equal(restored.state.coverageCheckpoint, null, 'startup does not replay the URL ledger');
  await restored.call('openCoverage');
  assert.equal(restored.state.coverageCheckpoint.batch, BATCHES);
  assert.equal(restored.state.coverageCheckpoint.pending[0], url(BATCHES));
});

test('small saved crawls still display all batches and their evidence together', async () => {
  const ui = app(), id = 'small-window';
  await seed(ui, id, { batchCount: 4 });
  await ui.call('loadHistory');
  await ui.call('openSession', id);
  assert.equal(ui.state.sessionFindings.batches.size, 4);
  assert.equal(ui.call('entriesForFilter').length, 21);
  assert.equal(ui.call('sessionFindingStats').missing, 0);
  assert.ok(ui.call('makeHtml').includes('Evidence from batch 1, finding 18'));
  assert.ok(ui.call('makeHtml').includes('Evidence from batch 4, finding 1'));
});

function stubTwoBatchScan(ui, id) {
  ui.context.__fixtureBatchReports = [report(id, 1, 19), report(id, 2, 0, { done: true })];
  ui.run(`
    globalThis.__executedBatches = 0;
    executeBatch = async () => {
      globalThis.__executedBatches++;
      if (!globalThis.__fixtureBatchReports.length) throw new Error('Unexpected extra scan');
      return { report: globalThis.__fixtureBatchReports.shift(), cancelled: false, jobId: null };
    };
  `);
}

async function assertScanSavedAndReleased(ui, id) {
  assert.equal(ui.context.__executedBatches, 2);
  assert.equal((await ui.call('latestCheckpoint', id)).batch, 2);
  assert.equal((await ui.call('databaseGet', 'crawlBatches', [id, 1])).report.findings.length, 19);
  assert.equal((await ui.call('databaseGet', 'crawlBatches', [id, 2])).report.findings.length, 0);
  assert.equal(ui.state.persistenceError, false, 'a saved report failing to render is not a storage failure');
  assert.equal(ui.state.running, false);
  assert.equal(ui.node('#start-button').disabled, false);
  assert.notEqual(ui.state.job.state, 'saving');
}

test('automatic checking commits both batches and releases controls even when report rendering fails', async () => {
  const ui = app(), id = 'render-failure-after-save';
  stubTwoBatchScan(ui, id);
  ui.run(`renderReport = () => { throw new Error('Synthetic result rendering failure'); };`);
  await ui.call('beginScan', { current: config, baseline: null }, true);
  await assertScanSavedAndReleased(ui, id);
});

test('a historical aggregation failure after scanning does not strand saving or lose committed batches', async () => {
  const ui = app(), id = 'history-failure-after-save';
  stubTwoBatchScan(ui, id);
  ui.run(`collectSessionFindings = async () => { throw new Error('Synthetic history aggregation failure'); };`);
  await ui.call('beginScan', { current: config, baseline: null }, true);
  await assertScanSavedAndReleased(ui, id);
});

test('a timed-out batch save stops checking, preserves both checkpoints, retries without refetching, and resumes', async () => {
  const ui = app(), id = 'save-timeout-retry';
  const first = report(id, 1, 19);
  await ui.call('saveCrawlBatch', first, config, true);
  ui.context.__fixturePendingReports = [report(id, 2)];
  ui.run(`
    globalThis.__scanContinuations = [];
    executeBatch = async payload => {
      globalThis.__scanContinuations.push(payload.continuation?.batch || 0);
      if (!globalThis.__fixturePendingReports.length) throw new Error('The scanner continued after a failed save');
      return { report: globalThis.__fixturePendingReports.shift(), cancelled: false, jobId: null };
    };
    const transactionBeforeTimeout = storageTransaction;
    let failNextCrawlWrite = true;
    storageTransaction = (...args) => {
      if (failNextCrawlWrite && args[2] === 'readwrite' && Array.isArray(args[1]) && args[1].includes('crawlBatches')) {
        failNextCrawlWrite = false;
        const error = new Error('Synthetic transaction deadline');
        error.code = 'PAGEGATE_STORAGE_TIMEOUT';
        return Promise.reject(error);
      }
      return transactionBeforeTimeout(...args);
    };
  `);
  await ui.call('beginScan', { current: config, baseline: null, continuation: first.continuation }, true);
  assert.equal(ui.context.__scanContinuations.length, 1, 'a failed save must stop before another batch starts');
  assert.equal(ui.state.persistenceError, true);
  assert.equal(ui.state.running, false);
  assert.equal(ui.node('#start-button').disabled, false);
  assert.equal(ui.state.checkpoint.batch, 2, 'the latest unsaved queue remains available in memory');
  assert.equal(ui.state.report.continuation.batch, 2);
  assert.equal(ui.state.lastSavedCheckpoint.batch, 1, 'the UI keeps the last successful save separate');
  assert.equal((await ui.call('latestCheckpoint', id)).batch, 1);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, 2]), undefined);
  assert.equal(ui.state.pauseReason, ui.call('t', 'storageTimeout'));

  await ui.call('retryCurrentSave');
  assert.equal(ui.context.__scanContinuations.length, 1, 'retrying storage never refetches the website');
  assert.equal(ui.state.persistenceError, false);
  assert.equal(ui.state.running, false);
  assert.equal(ui.node('#start-button').disabled, false);
  assert.equal((await ui.call('latestCheckpoint', id)).batch, 2);
  assert.ok(await ui.call('databaseGet', 'crawlBatches', [id, 2]));

  ui.context.__fixturePendingReports = [report(id, 3, 0, { done: true })];
  await ui.call('resumeSession', id);
  assert.equal(ui.context.__scanContinuations.length, 2);
  assert.equal(ui.context.__scanContinuations[1], 2, 'resume uses the successfully retried checkpoint');
  assert.equal((await ui.call('latestCheckpoint', id)).batch, 3);
  assert.equal(ui.state.persistenceError, false);
  assert.equal(ui.state.running, false);
  assert.equal(ui.node('#start-button').disabled, false);
});

test('stopping while saving commits the current batch and starts no next batch', async () => {
  const ui = app(), id = 'stop-during-save';
  const first = report(id, 1, 19);
  await ui.call('saveCrawlBatch', first, config, true);
  ui.context.__fixturePendingReports = [report(id, 2)];
  let releaseSave, markSaving;
  ui.context.__storageSaveGate = new Promise(resolve => { releaseSave = resolve; });
  const savingStarted = new Promise(resolve => { markSaving = resolve; });
  ui.context.__markSaving = markSaving;
  ui.run(`
    globalThis.__stopScanCalls = 0;
    executeBatch = async () => {
      globalThis.__stopScanCalls++;
      if (!globalThis.__fixturePendingReports.length) throw new Error('The scanner continued after Stop');
      return { report: globalThis.__fixturePendingReports.shift(), cancelled: false, jobId: null };
    };
    const transactionBeforeStop = storageTransaction;
    let delayNextCrawlWrite = true;
    storageTransaction = async (...args) => {
      if (delayNextCrawlWrite && args[2] === 'readwrite' && Array.isArray(args[1]) && args[1].includes('crawlBatches')) {
        delayNextCrawlWrite = false;
        globalThis.__markSaving();
        await globalThis.__storageSaveGate;
      }
      return transactionBeforeStop(...args);
    };
  `);
  const running = ui.call('beginScan', { current: config, baseline: null, continuation: first.continuation }, true);
  await savingStarted;
  try {
    assert.equal(ui.state.job.state, 'saving');
    assert.equal(ui.state.running, true);
    assert.equal((await ui.call('latestCheckpoint', id)).batch, 1);
    await ui.call('cancelScan');
    assert.equal(ui.state.stopRequested, true);
    assert.equal(ui.state.cancelling, true);
    assert.equal(ui.context.__stopScanCalls, 1);
  } finally { releaseSave(); }
  await running;
  assert.equal(ui.context.__stopScanCalls, 1);
  assert.equal((await ui.call('latestCheckpoint', id)).batch, 2);
  assert.ok(await ui.call('databaseGet', 'crawlBatches', [id, 2]));
  assert.equal(ui.state.persistenceError, false);
  assert.equal(ui.state.running, false);
  assert.equal(ui.state.cancelling, false);
  assert.equal(ui.node('#start-button').disabled, false);
  assert.equal(ui.state.job.state, 'cancelled');
  assert.equal(ui.state.pauseReason, ui.call('t', 'sessionPause'));
});

test('full JSON export includes every batch beyond the visible window and restores first and last evidence', async () => {
  const original = app(), id = 'windowed-export', batchCount = 13;
  await seed(original, id, { batchCount, everyBatchHasFinding: true });
  await original.call('loadHistory');
  await original.call('openSession', id);
  const visible = original.state.sessionFindings;
  assert.equal(visible.batches.size, 10);
  original.run(`collectSessionFindings = async () => { throw new Error('Export must not load an aggregate report graph'); };`);
  await original.call('exportReport', 'json');
  assert.equal(original.downloads.length, 1);
  assert.equal(original.downloads[0].blob.type, 'application/json');
  assert.equal(original.state.sessionFindings, visible, 'export must not replace the visible window with the full history');
  assert.equal(original.state.sessionFindings.batches.size, 10);

  const fresh = app();
  const exported = fresh.call('parseReport', await original.downloads[0].blob.text());
  assert.deepEqual(Array.from(exported.savedCrawl.batches, item => item.batch), Array.from({ length: batchCount }, (_, index) => index + 1));
  assert.equal(exported.savedCrawl.checkpoint.batch, batchCount);
  assert.equal(exported.savedCrawl.batches[0].report.findings.length, 19);
  assert.equal(exported.savedCrawl.batches.at(-1).report.findings.length, 2);
  await fresh.call('importReport', exported);
  const firstEntries = fresh.call('entriesForFilter').filter(entry => fresh.call('progressOf', entry.scan).batch === 1);
  assert.equal(firstEntries.length, 19);
  assert.equal(fresh.call('evidenceFor', firstEntries[18])[0].snippet, '<title>Evidence from batch 1, finding 18</title>');
  assert.equal(fresh.call('sessionFindingStats').improvements, 19 + batchCount - 2 + 2);
  await fresh.call('openSession', id, { offset: 10 });
  const lastEntries = fresh.call('entriesForFilter').filter(entry => fresh.call('progressOf', entry.scan).batch === batchCount);
  assert.equal(lastEntries.length, 2);
  assert.equal(fresh.call('evidenceFor', lastEntries[1])[0].snippet, `<title>Evidence from batch ${batchCount}, finding 1</title>`);
  assert.equal((await fresh.call('latestCheckpoint', id)).batch, batchCount);
});

test('exporting one older batch preserves its original identity while carrying the latest resume checkpoint', async () => {
  const original = app(), id = 'older-batch-export', batchCount = 13;
  await seed(original, id, { batchCount });
  await original.call('loadHistory');
  await original.call('openSavedBatch', id, 1);
  const reads = await recordReads(original);
  await original.call('exportCurrentBatch');
  assert.equal(original.downloads.length, 1);
  assert.equal(original.downloads[0].name, 'pagegate-batch-1.json');
  assert.equal(reportReads(reads).length, 0, 'single-batch export must not read other report bodies');
  const fresh = app();
  const exported = fresh.call('parseReport', await original.downloads[0].blob.text());
  assert.equal(exported.crawlProgress.batch, 1);
  assert.equal(exported.savedCrawl.latestBatch, batchCount);
  assert.equal(exported.savedCrawl.checkpoint.batch, batchCount);
  assert.equal(exported.savedCrawl.batches.length, 1);
  assert.equal(exported.savedCrawl.batches[0].batch, 1);
  assert.equal(exported.savedCrawl.batches[0].report.crawlProgress.batch, 1);
  assert.equal(exported.savedCrawl.batches[0].report.references[18].snippet, '<title>Evidence from batch 1, finding 18</title>');

  await fresh.call('importReport', exported);
  assert.equal(fresh.call('entriesForFilter').length, 19);
  assert.equal(fresh.call('progressOf', fresh.state.report).batch, 1, 'an old report must never be relabelled as the newest batch');
  assert.equal(await fresh.call('databaseGet', 'crawlBatches', [id, batchCount]), undefined);
  assert.ok(await fresh.call('databaseGet', 'crawlBatches', [id, 1]));
  assert.equal(fresh.call('sessionFindingStats').missing, batchCount - 1);
  fresh.run(`beginScan = async payload => { globalThis.__singleBatchResume = payload; };`);
  await fresh.call('resumeSession', id);
  assert.equal(fresh.context.__singleBatchResume.continuation.batch, batchCount);
  assert.equal(fresh.context.__singleBatchResume.continuation.pending[0], url(batchCount));
});

test('imports and sample loading cannot replace the current batch while checking or saving', async () => {
  let sampleRequests = 0, fileReads = 0;
  const ui = app(undefined, { fetch: async () => { sampleRequests++; throw new Error('Sample must not load during a scan'); } });
  const current = report('running-report', 2), imported = report('other-report', 1);
  ui.state.report = current;
  ui.state.checkpoint = current.continuation;
  ui.state.running = true;
  ui.state.job = { state: 'saving', report: current };
  ui.node('#report-paste').value = JSON.stringify(imported);
  await ui.call('importFile', { size: 50, name: 'other.json', text: async () => { fileReads++; return JSON.stringify(imported); } });
  await ui.call('importPasted');
  await assert.rejects(ui.call('importReport', imported));
  assert.equal(await ui.call('loadExample'), false);
  await ui.click({ 'data-load-example': '' });
  assert.equal(fileReads, 0);
  assert.equal(sampleRequests, 0);
  assert.equal(ui.state.report, current);
  assert.equal(ui.state.checkpoint, current.continuation);
  assert.equal(ui.state.running, true);
  assert.equal(ui.state.job.state, 'saving');
});
