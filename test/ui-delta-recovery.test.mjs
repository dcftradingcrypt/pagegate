import test from 'node:test';
import assert from 'node:assert/strict';
import { app, checkpoint, config, report } from './helpers/ui-app.mjs';

function incrementalReport(id, batch, findings = 2) {
  const value = report(id, batch, findings), current = value.continuation;
  const previous = checkpoint(id, batch - 1);
  const added = (after, before) => after.filter(url => !before.includes(url));
  const summary = {
    version: 1, sessionId: id, batch, startUrl: current.startUrl,
    origin: current.origin, basePath: current.basePath, counts: { ...current.counts },
    canContinue: current.canContinue, discoveryComplete: current.discoveryComplete,
    unavailable: 0, nonHtml: 0, pendingSitemapCount: 0, reviewedSitemapCount: 0,
    pendingResourceCount: 0, checkedResourceCount: 0, discoveryIssues: [],
  };
  value.crawlProgress = summary;
  value.continuationDelta = {
    kind: 'crawl-checkpoint-delta', version: 1, sessionId: id,
    baseBatch: batch - 1, batch, startUrl: current.startUrl,
    origin: current.origin, basePath: current.basePath, summary,
    auditedAdded: added(current.audited, previous.audited),
    pendingAdded: added(current.pending, previous.pending),
    pendingRemoved: added(previous.pending, current.pending),
  };
  delete value.continuation;
  return { report: value, checkpoint: current };
}

function scannerWithStorageFailure(ui, pending) {
  ui.context.__recoveryReports = pending;
  ui.context.__failRecoveryWrites = true;
  ui.run(`
    globalThis.__recoveryRuns = [];
    executeBatch = async payload => {
      globalThis.__recoveryRuns.push(payload.continuation?.batch || 0);
      const item = globalThis.__recoveryReports.shift();
      if (!item) throw new Error('The scanner advanced before saving its last batch.');
      state.runtimeProgress = item.report.crawlProgress;
      state.runtimeExport = () => item.checkpoint;
      return { report: item.report, cancelled: false, jobId: null };
    };
    const recoveryStorage = storageTransaction;
    storageTransaction = (...args) => {
      if (globalThis.__failRecoveryWrites && args[2] === 'readwrite' && Array.isArray(args[1]) && args[1].includes('crawlBatches')) {
        const error = new Error('Synthetic recovery storage failure');
        error.code = 'PAGEGATE_STORAGE_TIMEOUT';
        return Promise.reject(error);
      }
      return recoveryStorage(...args);
    };
  `);
}

async function failedSecondBatch() {
  const ui = app(), id = 'delta-recovery', first = report(id, 1, 19), second = incrementalReport(id, 2);
  await ui.call('saveCrawlBatch', first, config, true);
  scannerWithStorageFailure(ui, [second]);
  await ui.call('beginScan', { current: config, baseline: null, continuation: first.continuation }, false);
  assert.equal(ui.state.persistenceError, true);
  assert.equal(ui.state.pendingSave?.report, second.report);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, 2]), undefined);
  return { ui, id, first, second };
}

test('retry after browsing an older batch saves the failed delta report and its original findings', async () => {
  const { ui, id, second } = await failedSecondBatch();
  await ui.call('openSavedBatch', id, 1);
  assert.equal(ui.call('progressOf', ui.state.report).batch, 1);
  ui.context.__failRecoveryWrites = false;
  await ui.call('retryCurrentSave');
  const saved = await ui.call('databaseGet', 'crawlBatches', [id, 2]);
  assert.deepEqual(saved.report.findings, second.report.findings);
  assert.deepEqual(saved.report.references, second.report.references);
  assert.equal(saved.report.continuationDelta, undefined);
  assert.equal(ui.state.pendingSave, null);
  assert.equal(ui.state.persistenceError, false);
  assert.equal(ui.context.__recoveryRuns.length, 1, 'A storage retry must not fetch another batch.');
  const resumed = await ui.call('latestCheckpoint', id);
  assert.equal(resumed.batch, 2);
  assert.deepEqual(resumed.pending, second.checkpoint.pending);
});

test('recovery export after browsing still contains the unsaved findings and a matching portable checkpoint', async () => {
  const { ui, id, second } = await failedSecondBatch();
  await ui.call('openSavedBatch', id, 1);
  await ui.call('exportCurrentBatch');
  assert.equal(ui.downloads.length, 1);
  assert.equal(ui.downloads[0].name, 'pagegate-batch-2.json');
  const exported = JSON.parse(await ui.downloads[0].blob.text());
  assert.equal(ui.call('validateReport', exported), true);
  assert.equal(exported.crawlProgress.batch, 2);
  assert.equal(exported.savedCrawl.checkpoint.batch, 2);
  assert.deepEqual(exported.findings, second.report.findings);
  assert.deepEqual(exported.savedCrawl.batches.map(item => item.batch), [2]);
  const restored = app();
  await restored.call('importReport', exported);
  const saved = await restored.call('databaseGet', 'crawlBatches', [id, 2]);
  assert.deepEqual(saved.report.findings, second.report.findings);
  assert.equal((await restored.call('latestCheckpoint', id)).batch, 2);
  assert.ok(ui.state.pendingSave, 'Downloading a backup must not pretend the browser save succeeded.');
});

test('recovery export uses its in-memory report and checkpoint when IndexedDB is unavailable', async () => {
  const { ui, second } = await failedSecondBatch();
  ui.run(`openHistoryDb = async () => { throw new Error('Synthetic unavailable IndexedDB'); };`);
  await ui.call('exportCurrentBatch');
  assert.equal(ui.downloads.length, 1, 'A recovery download must not require reading old batch metadata.');
  const exported = JSON.parse(await ui.downloads[0].blob.text());
  assert.equal(ui.call('validateReport', exported), true);
  assert.equal(exported.savedCrawl.checkpoint.batch, 2);
  assert.deepEqual(exported.savedCrawl.checkpoint.pending, second.checkpoint.pending);
  assert.deepEqual(exported.findings, second.report.findings);
  assert.ok(ui.state.pendingSave);
});

test('Resume commits a failed delta before consuming its checkpoint and preserves both batches', async () => {
  const { ui, id, second } = await failedSecondBatch();
  await ui.call('openSavedBatch', id, 1);
  ui.context.__failRecoveryWrites = false;
  ui.context.__recoveryReports = [incrementalReport(id, 3, 1)];
  await ui.call('resumeSession', id);
  assert.deepEqual(Array.from(ui.context.__recoveryRuns), [1, 2]);
  const saved = await ui.call('databaseGet', 'crawlBatches', [id, 2]);
  assert.deepEqual(saved.report.findings, second.report.findings);
  assert.ok(await ui.call('databaseGet', 'crawlBatches', [id, 3]));
  assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).savedBatchCount, 3);
  assert.equal(ui.state.pendingSave, null);
  assert.equal(ui.state.persistenceError, false);
});

test('a new scan cannot discard recovery data while the failed save remains blocked', async () => {
  const { ui, id, second } = await failedSecondBatch();
  const pending = ui.state.pendingSave;
  await assert.rejects(ui.call('beginScan', { current: { ...config, startUrl: 'https://another.example/' }, baseline: null }, false), /Synthetic recovery storage failure/);
  assert.equal(ui.context.__recoveryRuns.length, 1);
  assert.equal(ui.state.pendingSave, pending);
  assert.equal(ui.state.pendingSave.report, second.report);
  assert.equal(ui.state.persistenceError, true);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).latestBatch, 1);
});

test('retry preserves the imported baseline when the first delta save fails before any local checkpoint exists', async () => {
  const ui = app(), id = 'imported-delta-recovery', baseline = checkpoint(id, 7), pending = incrementalReport(id, 8, 3);
  await ui.call('saveCrawlBatch', report('other-saved-crawl', 1, 1), config, false);
  scannerWithStorageFailure(ui, [pending]);
  await ui.call('beginScan', { current: config, baseline: null, continuation: baseline }, false);
  assert.equal(ui.state.pendingSave?.baseCheckpoint, baseline);
  await ui.call('openSavedBatch', 'other-saved-crawl', 1);
  ui.context.__failRecoveryWrites = false;
  await ui.call('retryCurrentSave');
  const saved = await ui.call('databaseGet', 'crawlBatches', [id, 8]);
  assert.deepEqual(saved.report.findings, pending.report.findings);
  const resumed = await ui.call('latestCheckpoint', id);
  assert.equal(resumed.batch, 8);
  assert.deepEqual(resumed.audited, pending.checkpoint.audited);
  assert.deepEqual(resumed.pending, pending.checkpoint.pending);
  assert.equal((await ui.call('databaseGet', 'crawlCheckpointBases', [id, 7])).checkpoint.batch, 7);
  assert.equal(ui.context.__recoveryRuns.length, 1);
});
