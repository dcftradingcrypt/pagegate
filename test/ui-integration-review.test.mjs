import test from 'node:test';
import assert from 'node:assert/strict';
import { app, checkpoint, config, report, url } from './helpers/ui-app.mjs';
import { readJournalCheckpoint } from '../web/checkpoint-journal.js';

test('same-batch evidence imports keep session totals consistent with the retained committed checkpoint', async () => {
  const ui = app(), id = 'same-batch-import', saved = report(id, 2, 1);
  await ui.call('saveCrawlBatch', saved, config, true);
  // Two clients can resume the same parent with different crawl settings. A
  // same-numbered portable copy may therefore carry a different frontier.
  // Restoring its missing evidence must not replace the committed progress.
  const different = { ...checkpoint(id, 10), batch: 2 };
  const incoming = {
    ...report(id, 2, 1), continuation: different,
    savedCrawl: { version: 1, sessionId: id, latestBatch: 2, checkpoint: different, config, autoContinue: true, batches: [] },
  };
  assert.equal(ui.call('validateReport', incoming), true);
  await ui.call('importReport', incoming);
  const db = await ui.call('openHistoryDb');
  const retained = await readJournalCheckpoint(db, id);
  const metadata = await ui.call('databaseGet', 'crawlSessions', id);
  assert.equal(retained.counts.audited, saved.continuation.counts.audited);
  assert.equal(metadata.counts.audited, retained.counts.audited, 'session header and durable checkpoint must describe the same committed frontier');
  assert.equal(metadata.counts.pending, retained.counts.pending);
  assert.equal(metadata.counts.known, retained.counts.known);
});

function incrementalReport(cp, changes, findings = 1) {
  const result = report(cp.sessionId, cp.batch, findings);
  delete result.continuation;
  const summary = {
    version: 1, sessionId: cp.sessionId, batch: cp.batch, startUrl: cp.startUrl, origin: cp.origin, basePath: cp.basePath,
    counts: cp.counts, canContinue: cp.canContinue, discoveryComplete: cp.discoveryComplete,
    pendingSitemapCount: 0, pendingResourceCount: 0, checkedResourceCount: 0,
  };
  result.crawlProgress = summary;
  result.continuationDelta = {
    kind: 'crawl-checkpoint-delta', version: 1, sessionId: cp.sessionId, baseBatch: cp.batch - 1, batch: cp.batch,
    startUrl: cp.startUrl, origin: cp.origin, basePath: cp.basePath, summary, ...changes,
  };
  return result;
}

test('two tabs cannot acknowledge divergent same-batch deltas, and exact retries remain idempotent', async () => {
  const first = app(), second = app(first.database), id = 'two-tab-delta';
  const base = report(id, 1, 19);
  await first.call('saveCrawlBatch', base, config, true);
  const accepted = incrementalReport(checkpoint(id, 2), { auditedAdded: [url(1)], pendingRemoved: [url(1)], pendingAdded: [url(3)] });
  const otherCheckpoint = { ...checkpoint(id, 2), audited: [url(0), url(2)], pending: [url(1), url(3)] };
  const divergent = incrementalReport(otherCheckpoint, { auditedAdded: [url(2)], pendingRemoved: [url(2)], pendingAdded: [url(3)] }, 3);
  await first.call('saveCrawlBatch', accepted, config, true);
  const committed = await first.call('databaseGet', 'crawlSessions', id);
  assert.equal(committed.savedBatchCount, 2);
  assert.ok(committed.lastCommitId);
  assert.equal((await first.call('databaseGet', 'crawlBatchMetadata', [id, 2])).commitId, committed.lastCommitId);
  await first.call('saveCrawlBatch', accepted, config, true);
  assert.equal((await first.call('databaseGet', 'crawlSessions', id)).savedBatchCount, 2);
  assert.equal((await first.call('databaseGet', 'crawlSessions', id)).lastCommitId, committed.lastCommitId);

  second.state.pendingSave = { report: divergent, config, automatic: true, baseCheckpoint: base.continuation };
  const pending = second.state.pendingSave;
  await assert.rejects(second.call('persistPendingSave'), error => error.code === 'PAGEGATE_CRAWL_CONFLICT');
  assert.equal(second.state.pendingSave, pending, 'the rejected tab must retain its unsaved evidence');
  await assert.rejects(second.call('beginScan', { current: config, baseline: null }, true), error => error.code === 'PAGEGATE_CRAWL_CONFLICT');
  assert.equal(second.state.pendingSave, pending, 'a new scan cannot discard the unresolved conflicting batch');
  const retained = await readJournalCheckpoint(await first.call('openHistoryDb'), id);
  assert.equal(retained.batch, 2);
  assert.deepEqual(retained.audited, checkpoint(id, 2).audited);
  assert.deepEqual(retained.pending, checkpoint(id, 2).pending);
  assert.equal(await first.call('databaseGet', 'crawlCheckpointDeltas', [id, 3]), undefined);
  assert.deepEqual((await first.call('databaseGet', 'crawlBatches', [id, 2])).report.findings, accepted.findings);

  // The winning live session can still advance; the conflict must not leave
  // a partially committed third head or alter its preceding frontier.
  const next = incrementalReport(checkpoint(id, 3), { auditedAdded: [url(2)], pendingRemoved: [url(2)], pendingAdded: [url(4)] });
  await first.call('saveCrawlBatch', next, config, true);
  const third = await readJournalCheckpoint(await first.call('openHistoryDb'), id);
  assert.deepEqual(third.audited, checkpoint(id, 3).audited);
  assert.deepEqual(third.pending, checkpoint(id, 3).pending);
});

test('divergent full snapshots from two first-resume batches cannot bypass the commit identity check', async () => {
  const first = app(), second = app(first.database), id = 'two-tab-first-resume';
  await first.call('saveCrawlBatch', report(id, 1), config, true);
  const accepted = report(id, 2, 1), divergent = report(id, 2, 3);
  divergent.continuation = { ...checkpoint(id, 2), audited: [url(0), url(2)], pending: [url(1), url(3)] };
  await first.call('saveCrawlBatch', accepted, config, true);
  second.state.pendingSave = { report: divergent, config, automatic: true };
  await assert.rejects(second.call('persistPendingSave'), error => error.code === 'PAGEGATE_CRAWL_CONFLICT');
  assert.equal(second.state.pendingSave.report, divergent);
  const retained = await readJournalCheckpoint(await first.call('openHistoryDb'), id);
  assert.equal(retained.batch, 2);
  assert.deepEqual(retained.audited, accepted.continuation.audited);
  assert.deepEqual(retained.pending, accepted.continuation.pending);
  assert.deepEqual((await first.call('databaseGet', 'crawlBatches', [id, 2])).report.findings, accepted.findings);
  await first.call('saveCrawlBatch', accepted, config, true);
  assert.equal((await first.call('databaseGet', 'crawlSessions', id)).savedBatchCount, 2);
});

test('explicit legacy full-report reimports still use evidence merge semantics', async () => {
  const ui = app(), original = report('legacy-full-reimport', 2, 19);
  await ui.call('saveCrawlBatch', original, config, true);
  await ui.call('importReport', structuredClone(original));
  const session = await ui.call('databaseGet', 'crawlSessions', original.continuation.sessionId);
  assert.equal(session.savedBatchCount, 1);
  assert.equal(session.findingTotals.improvements, 19);
  assert.equal((await readJournalCheckpoint(await ui.call('openHistoryDb'), session.id)).batch, 2);
  const fresh = app();
  await fresh.call('importReport', structuredClone(original));
  const imported = (await fresh.call('databaseGet', 'crawlBatches', [session.id, 2])).report;
  assert.equal(fresh.call('progressOf', imported)?.sessionId, session.id, 'a fresh legacy import must retain the batch identity after removing its full continuation');
  assert.equal(fresh.call('progressOf', imported)?.batch, 2);
  assert.equal(fresh.call('sessionFindingStats').findings, 19, 'the original findings remain visible in the saved session');
});
