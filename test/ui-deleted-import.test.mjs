import test from 'node:test';
import assert from 'node:assert/strict';
import { app as createApp, config, report } from './helpers/ui-app.mjs';
import { readJournalCheckpoint } from '../web/checkpoint-journal.js';
import { storageTransaction } from '../web/session-store.js';

function app(database) {
  const ui = createApp(database);
  ui.state.storageOptions = { keyRange: ui.context.IDBKeyRange };
  return ui;
}
const hasCode = code => error => error.code === code;
const plain = value => JSON.parse(JSON.stringify(value));
async function afterTimestamp(value) {
  const timestamp = typeof value === 'number' ? value : Date.parse(value);
  assert.ok(Number.isFinite(timestamp));
  // Establish actual ordering for the millisecond timestamps used by storage;
  // an arbitrary delay would make the race depend on machine speed.
  while (Date.now() <= timestamp) await new Promise(resolve => setTimeout(resolve, 0));
}

async function backupSession(ui, id) {
  await ui.call('saveCrawlBatch', report(id, 1, 2), config, true);
  await ui.call('saveCrawlBatch', report(id, 2, 1), config, true);
  await ui.call('openSession', id);
  const blob = await ui.call('portableJsonBlob');
  return JSON.parse(await blob.text());
}
async function removeSession(ui, id) {
  await ui.call('prepareHistoryDeletion', 'session', id);
  await ui.call('confirmHistoryDeletion');
}
async function sessionRecords(ui) {
  return storageTransaction(await ui.call('openHistoryDb'), 'crawlSessions', 'readonly', (tx, { guard, setResult }) => {
    const request = tx.objectStore('crawlSessions').getAll();
    request.onsuccess = guard(() => setResult(request.result));
  });
}

test('deliberately importing a deleted portable backup restores its evidence under a new identity and still blocks stale writers', async () => {
  const ui = app(), id = 'deleted-portable', backup = await backupSession(ui, id);
  const originalText = JSON.stringify(backup);
  const staleTab = app(ui.database);
  await staleTab.call('openSession', id);
  const staleNextBatch = report(id, 3, 1);
  await removeSession(ui, id);
  const tombstone = await ui.call('databaseGet', 'crawlSessions', id);
  assert.equal(tombstone.deleted, true);

  await afterTimestamp(tombstone.deletedAt);
  await ui.call('importReport', backup, { label: 'backup.json' });
  const restoredId = ui.call('progressOf', ui.state.report).sessionId;
  assert.notEqual(restoredId, id);
  assert.match(restoredId, /^[A-Za-z\d_-]{1,100}$/u);
  assert.equal(JSON.stringify(backup), originalText, 'the imported backup itself is not rewritten');
  const restoredSession = await ui.call('databaseGet', 'crawlSessions', restoredId);
  assert.equal(restoredSession.latestBatch, 2);
  assert.equal(restoredSession.savedBatchCount, 2);
  assert.deepEqual(restoredSession.counts, backup.savedCrawl.checkpoint.counts);
  assert.equal(restoredSession.findingTotals.improvements, 3);
  for (const item of backup.savedCrawl.batches) {
    const saved = await ui.call('databaseGet', 'crawlBatches', [restoredId, item.batch]);
    assert.equal(saved.sessionId, restoredId);
    assert.equal(saved.report.crawlProgress.sessionId, restoredId);
    assert.equal(saved.report.crawlProgress.batch, item.batch);
    assert.deepEqual(saved.report.findings, item.report.findings);
    assert.deepEqual(saved.report.references, item.report.references);
    assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, item.batch]), undefined);
  }
  const restoredCheckpoint = await readJournalCheckpoint(await ui.call('openHistoryDb'), restoredId);
  assert.deepEqual({ ...restoredCheckpoint, sessionId: id }, backup.savedCrawl.checkpoint);
  assert.deepEqual(await ui.call('databaseGet', 'crawlSessions', id), tombstone);
  assert.equal(await readJournalCheckpoint(await ui.call('openHistoryDb'), id), undefined);
  assert.ok(ui.state.sessions.some(item => item.id === restoredId));
  assert.ok(!ui.state.sessions.some(item => item.id === id));

  assert.equal(staleTab.state.deletedSessionIds.has(id), false, 'another tab has no in-memory deletion marker');
  await assert.rejects(staleTab.call('saveCrawlBatch', staleNextBatch, config, true), hasCode('PAGEGATE_SESSION_DELETED'));
  assert.deepEqual(await ui.call('databaseGet', 'crawlSessions', id), tombstone);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, 3]), undefined);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', restoredId)).savedBatchCount, 2);
});

test('a checkpoint-only file imported after deletion resumes under a new session while preserving its queue', async () => {
  const ui = app(), id = 'deleted-checkpoint', backup = await backupSession(ui, id);
  const originalCheckpoint = backup.savedCrawl.checkpoint;
  await removeSession(ui, id);
  const tombstone = await ui.call('databaseGet', 'crawlSessions', id);
  const text = JSON.stringify({ schemaVersion: 1, kind: 'crawl-checkpoint', checkpoint: originalCheckpoint, current: config });

  await afterTimestamp(tombstone.deletedAt);
  assert.equal(await ui.call('tryImportCheckpoint', text), true);
  const restored = ui.state.importedCheckpoint.checkpoint;
  assert.notEqual(restored.sessionId, id);
  assert.deepEqual(plain({ ...restored, sessionId: id }), originalCheckpoint);
  assert.equal(ui.node('#checkpoint-import-panel').hidden, false);
  assert.ok(ui.node('#checkpoint-import-panel').innerHTML.includes(`data-session-resume="${restored.sessionId}"`));
  ui.run('beginScan = async (payload, automatic) => { globalThis.__resumedCheckpoint = {payload, automatic}; };');
  await ui.call('resumeSession', restored.sessionId);
  const resumed = ui.context.__resumedCheckpoint;
  assert.ok(resumed, 'the restored checkpoint reaches the scan runner');
  assert.equal(resumed.automatic, true);
  assert.equal(resumed.payload.continuation.sessionId, restored.sessionId);
  assert.deepEqual(plain({ ...resumed.payload.continuation, sessionId: id }), originalCheckpoint);
  assert.equal(resumed.payload.current.startUrl, originalCheckpoint.startUrl);
  assert.equal(resumed.payload.current.basePath, originalCheckpoint.basePath);

  // The first result produced from that queue can be saved as the new session;
  // no report or checkpoint is recreated under the deleted identity.
  await ui.call('saveCrawlBatch', report(restored.sessionId, 3, 1), config, true, { baseCheckpoint: resumed.payload.continuation });
  assert.equal((await ui.call('databaseGet', 'crawlSessions', restored.sessionId)).latestBatch, 3);
  assert.equal((await readJournalCheckpoint(await ui.call('openHistoryDb'), restored.sessionId)).batch, 3);
  assert.deepEqual(await ui.call('databaseGet', 'crawlSessions', id), tombstone);
  assert.equal(await readJournalCheckpoint(await ui.call('openHistoryDb'), id), undefined);
});

test('deletion after a live import preflight wins before its write and never silently creates another session', { timeout: 5000 }, async () => {
  const ui = app(), id = 'deleted-during-import', backup = await backupSession(ui, id);
  const deletingTab = app(ui.database);
  let arrived, release;
  const atWrite = new Promise(resolve => { arrived = resolve; });
  const mayWrite = new Promise(resolve => { release = resolve; });
  ui.context.__beforeImportWrite = async () => { arrived(); await mayWrite; };
  ui.run(`
    globalThis.__originalImportTransaction = storageTransaction;
    globalThis.__pausedImportWrite = false;
    storageTransaction = async (...args) => {
      if (!globalThis.__pausedImportWrite && args[2] === 'readwrite' && Array.isArray(args[1]) && args[1].includes('crawlSessions')) {
        globalThis.__pausedImportWrite = true;
        await globalThis.__beforeImportWrite();
      }
      return globalThis.__originalImportTransaction(...args);
    };
  `);
  const importing = ui.call('importReport', backup);
  const rejected = assert.rejects(importing, hasCode('PAGEGATE_SESSION_DELETED'));
  await atWrite;
  try {
    assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).deleted, undefined, 'the import finished preflight against a live session');
    await removeSession(deletingTab, id);
  } finally { release(); }
  await rejected;

  assert.equal(ui.state.deletedSessionIds.has(id), false, 'the database transaction itself must detect the other tab deletion');
  const records = await sessionRecords(ui);
  assert.equal(records.length, 1, 'the stale import must not retry under a new identity');
  assert.equal(records[0].id, id);
  assert.equal(records[0].deleted, true);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, 1]), undefined);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, 2]), undefined);
  assert.equal(await readJournalCheckpoint(await ui.call('openHistoryDb'), id), undefined);
  await ui.call('loadHistory');
  assert.equal(ui.state.sessions.length, 0);
});

test('normalizing a full report without savedCrawl preserves the import start so a newer deletion still wins', { timeout: 5000 }, async () => {
  const ui = app(), id = 'deleted-during-normalization';
  const fullReport = report(id, 1, 2);
  assert.ok(fullReport.continuation);
  assert.equal(Object.hasOwn(fullReport, 'savedCrawl'), false);
  await ui.call('saveCrawlBatch', fullReport, config, true);
  const deletingTab = app(ui.database);
  let arrived, release;
  const atInitialSave = new Promise(resolve => { arrived = resolve; });
  const mayNormalize = new Promise(resolve => { release = resolve; });
  ui.context.__beforeInitialPendingSave = async () => { arrived(); await mayNormalize; };
  ui.run(`
    globalThis.__originalPendingSave = persistPendingSave;
    globalThis.__pendingSaveCalls = 0;
    persistPendingSave = async () => {
      if (++globalThis.__pendingSaveCalls === 1) {
        globalThis.__pendingSavePausedAt = Date.now();
        await globalThis.__beforeInitialPendingSave();
      }
      return globalThis.__originalPendingSave();
    };
  `);
  const importing = ui.call('importReport', fullReport);
  const rejected = assert.rejects(importing, hasCode('PAGEGATE_SESSION_DELETED'));
  await atInitialSave;
  let tombstone;
  try {
    await afterTimestamp(ui.context.__pendingSavePausedAt);
    await removeSession(deletingTab, id);
    tombstone = await ui.call('databaseGet', 'crawlSessions', id);
    assert.equal(tombstone.deleted, true);
    // A recursive call that wrongly resets startedAt would now treat this
    // newer deletion as an old one and restore a different session instead.
    await afterTimestamp(tombstone.deletedAt);
  } finally { release(); }
  await rejected;

  assert.equal(ui.state.deletedSessionIds.has(id), false, 'this tab must learn about deletion from storage');
  const records = await sessionRecords(ui);
  assert.deepEqual(records, [tombstone], 'normalization must not rekey and restore the deleted session');
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, 1]), undefined);
  assert.equal(await readJournalCheckpoint(await ui.call('openHistoryDb'), id), undefined);
  assert.equal(Object.hasOwn(fullReport, 'savedCrawl'), false);
});
