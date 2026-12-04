import test from 'node:test';
import assert from 'node:assert/strict';
import { app as createApp, checkpoint, config, report } from './helpers/ui-app.mjs';
import { storageTransaction } from '../web/session-store.js';
import { readJournalCheckpoint } from '../web/checkpoint-journal.js';

function app(database) {
  const ui = createApp(database);
  // Imported modules run outside the UI VM. Supply the same browser key-range
  // implementation through the storage module's supported test/runtime option.
  ui.state.storageOptions = { keyRange: ui.context.IDBKeyRange };
  return ui;
}

async function saveSession(ui, id, batches = 1, day = '2026-12-01') {
  for (let batch = 1; batch <= batches; batch++) {
    const value = report(id, batch, 1);
    value.startedAt = `${day}T00:${String(batch).padStart(2, '0')}:00Z`;
    value.finishedAt = `${day}T00:${String(batch).padStart(2, '0')}:30Z`;
    await ui.call('saveCrawlBatch', value, config, true);
  }
}

async function saveLegacy(ui, id, createdAt = '2025-01-02T03:04:00Z') {
  const value = report(`fixture-${id}`, 1, 1);
  delete value.continuation;
  value.startedAt = createdAt; value.finishedAt = createdAt;
  value.findings[0].title = `Saved report ${id}`;
  const db = await ui.call('openHistoryDb');
  await storageTransaction(db, 'checks', 'readwrite', tx => tx.objectStore('checks').put({ id, createdAt, report: value }));
}

const displayed = (ui, selector) => `${ui.node(selector).textContent} ${ui.node(selector).innerHTML}`;
const hasCode = code => error => error.code === code;

function holdRead(ui, predicate) {
  const original = ui.context.readCrawlRecord;
  let release, entered, captured = false;
  const gate = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { entered = resolve; });
  ui.context.readCrawlRecord = async (...args) => {
    const value = await original(...args);
    if (!captured && predicate(...args)) {
      captured = true; entered();
      // Hold an already-read record, including its pre-deletion report body.
      // Deliberately ignore cancellation to exercise the caller's stale guard.
      await gate;
    }
    return value;
  };
  return { ready, release, restore() { release(); ui.context.readCrawlRecord = original; } };
}

test('a row delete reads the current saved target and removes it directly without opening a dialog', async () => {
  const ui = app(), selected = 'direct-old', other = 'direct-new';
  await saveSession(ui, selected, 2, '2025-01-02');
  await saveSession(ui, other, 1, '2026-12-01');
  const otherSaved = await ui.call('databaseGet', 'crawlSessions', other);
  const stale = ui.state.sessions.find(item => item.id === selected);
  stale.latestBatch = 999; stale.savedBatchCount = 999; stale.updatedAt = '2000-01-01T00:00:00Z';
  let dialogsOpened = 0;
  ui.node('#history-delete-dialog').showModal = () => { dialogsOpened++; };

  await ui.click({ 'data-delete-session': selected });
  assert.equal(dialogsOpened, 0, 'the row action must finish without a confirmation screen');
  assert.equal(ui.state.historyDeletion, null);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', selected)).deleted, true);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [selected, 1]), undefined);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [selected, 2]), undefined);
  assert.equal(await readJournalCheckpoint(await ui.call('openHistoryDb'), selected), undefined);
  assert.deepEqual(await ui.call('databaseGet', 'crawlSessions', other), otherSaved);
  assert.ok(!ui.node('#history-panel').innerHTML.includes(`data-delete-session="${selected}"`));
});

test('a direct whole-session deletion clears its open result and keeps another same-URL session resumable', async () => {
  const ui = app(), selected = 'delete-open', other = 'keep-other';
  await saveSession(ui, selected, 2);
  await saveSession(ui, other, 1);
  const otherMetadata = await ui.call('databaseGet', 'crawlSessions', other);
  const otherCheckpoint = await readJournalCheckpoint(await ui.call('openHistoryDb'), other);
  await ui.call('openSession', selected);
  await ui.call('openImprovements', selected);
  ui.state.checkpoint = checkpoint(selected, 2);
  ui.state.lastSavedCheckpoint = checkpoint(selected, 2);
  assert.equal(ui.call('progressOf', ui.state.report).sessionId, selected);

  await ui.click({ 'data-delete-session': selected });
  assert.equal(ui.state.historyDeletion, null);
  assert.equal(ui.state.report, null);
  assert.equal(ui.state.view, 'scan');
  assert.equal(ui.state.improvements, null);
  assert.notEqual(ui.state.checkpoint?.sessionId, selected);
  assert.notEqual(ui.state.lastSavedCheckpoint?.sessionId, selected);
  assert.ok(ui.state.deletedSessionIds.has(selected));
  const removed = await ui.call('databaseGet', 'crawlSessions', selected);
  assert.equal(removed.deleted, true); assert.equal(removed.startUrl, undefined, 'only the resurrection-prevention marker remains');
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [selected, 1]), undefined);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [selected, 2]), undefined);
  assert.equal(await readJournalCheckpoint(await ui.call('openHistoryDb'), selected), undefined);
  assert.deepEqual(await ui.call('databaseGet', 'crawlSessions', other), otherMetadata);
  assert.deepEqual(await readJournalCheckpoint(await ui.call('openHistoryDb'), other), otherCheckpoint);
  assert.ok(!ui.node('#history-panel').innerHTML.includes(`data-delete-session="${selected}"`));

  await ui.call('openSession', other);
  assert.equal(ui.call('progressOf', ui.state.report).sessionId, other);
  ui.run('beginScan = async payload => { globalThis.__resumedAfterDelete = payload; };');
  await ui.call('resumeSession', other);
  assert.equal(ui.context.__resumedAfterDelete.continuation.sessionId, other);
  assert.deepEqual(ui.context.__resumedAfterDelete.continuation.pending, otherCheckpoint.pending);
});

test('deleting an older session preserves an unrelated open and running session', async () => {
  const ui = app(), selected = 'delete-inactive', active = 'keep-active';
  await saveSession(ui, selected);
  await saveSession(ui, active);
  await ui.call('openSession', active);
  const openReport = ui.state.report;
  ui.state.running = true;
  ui.state.runtimeProgress = { version: 1, sessionId: active, batch: 1 };
  ui.state.checkpoint = checkpoint(active, 1);
  await ui.call('deleteHistoryEntries', [{ kind: 'session', id: selected }]);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', selected)).deleted, true);
  assert.ok(await ui.call('databaseGet', 'crawlSessions', active));
  assert.equal(ui.state.report, openReport);
  assert.equal(ui.state.running, true);
  assert.equal(ui.state.checkpoint.sessionId, active);
  assert.equal(ui.state.runtimeProgress.sessionId, active);
});

test('legacy deletion identifies the exact saved entry even when URL and timestamp match', async () => {
  const ui = app(), selected = 'legacy-same-a', other = 'legacy-same-b';
  await saveLegacy(ui, selected);
  await saveLegacy(ui, other);
  await ui.call('loadHistory');
  await ui.click({ 'data-history-open': other });
  const otherReport = ui.state.report;
  assert.equal(ui.state.openedLegacyId, other);

  await ui.click({ 'data-delete-legacy': selected });
  assert.equal(await ui.call('databaseGet', 'checks', selected), undefined);
  assert.ok(await ui.call('databaseGet', 'checks', other));
  assert.equal(ui.state.report, otherReport);
  assert.equal(ui.state.openedLegacyId, other);

  await ui.call('deleteHistoryEntries', [{ kind: 'legacy', id: other }]);
  assert.equal(await ui.call('databaseGet', 'checks', other), undefined);
  assert.equal(ui.state.report, null);
  assert.equal(ui.state.openedLegacyId, null);
  assert.equal(ui.state.view, 'scan');
});

test('deleting a legacy comparison clears its child baseline and retained idle job without deleting another same-URL report', async () => {
  const ui = app(), other = 'legacy-comparison-neighbor';
  await saveLegacy(ui, other);
  const baseline = report('comparison-baseline-fixture', 1, 0), current = report('comparison-current-fixture', 2, 1);
  delete baseline.continuation; delete current.continuation;
  const comparison = { schemaVersion: 1, kind: 'comparison', baseline, current, delta: { added: current.findings, existing: [], resolved: [], notRechecked: [] } };
  assert.equal(ui.call('validateReport', comparison), true);
  await ui.call('rememberScan', comparison);
  const selected = ui.state.legacyHistory[0].id;
  await ui.call('loadHistory');
  const otherSaved = await ui.call('databaseGet', 'checks', other);
  await ui.click({ 'data-history-open': selected });
  const opened = ui.state.report, child = ui.call('scanOf', opened);
  assert.equal(opened.kind, 'comparison');
  assert.equal(child, opened.current);
  assert.equal(ui.state.openedLegacyId, selected);
  ui.node('#current-url').value = config.startUrl;
  ui.state.forcedBaseline = child;
  ui.state.job = { state: 'done', report: opened };
  ui.state.jobId = 'retained-legacy-comparison-job';
  assert.equal(ui.call('matchingPrevious'), child, 'recheckScan retains the current scan child as its comparison baseline');

  await ui.call('deleteHistoryEntries', [{ kind: 'legacy', id: selected }]);
  assert.equal(ui.state.report, null);
  assert.equal(ui.state.forcedBaseline, null);
  assert.equal(ui.state.job, null);
  assert.equal(ui.state.jobId, null);
  assert.equal(ui.call('matchingPrevious'), null);
  assert.equal(await ui.call('databaseGet', 'checks', selected), undefined);
  assert.deepEqual(await ui.call('databaseGet', 'checks', other), otherSaved);
  await ui.click({ 'data-history-open': other });
  assert.equal(ui.state.openedLegacyId, other);
  assert.equal(ui.state.report.startUrl, config.startUrl);
});

test('older sessions and legacy reports beyond the first ten remain reachable for individual deletion', async () => {
  const ui = app();
  for (let index = 1; index <= 12; index++) {
    const day = `2026-01-${String(index).padStart(2, '0')}`;
    await saveSession(ui, `older-session-${index}`, 1, day);
    await saveLegacy(ui, `older-legacy-${index}`, `${day}T00:00:00Z`);
  }
  await ui.call('loadHistory');
  assert.equal(ui.state.sessions.length, 10); assert.equal(ui.state.legacyHistory.length, 10);
  assert.equal(ui.state.historyHasMore, true); assert.equal(ui.state.legacyHistoryHasMore, true);
  assert.ok(!ui.state.sessions.some(item => item.id === 'older-session-1'));
  assert.ok(!ui.state.legacyHistory.some(item => item.id === 'older-legacy-1'));

  await ui.click({ 'data-history-more': 'session' });
  await ui.click({ 'data-history-more': 'legacy' });
  assert.equal(ui.state.historyLimit, 20); assert.equal(ui.state.legacyHistoryLimit, 20);
  assert.equal(ui.state.sessions.length, 12); assert.equal(ui.state.legacyHistory.length, 12);
  assert.equal(ui.state.historyHasMore, false); assert.equal(ui.state.legacyHistoryHasMore, false);
  assert.match(ui.node('#history-panel').innerHTML, /data-delete-session="older-session-1"/);
  assert.match(ui.node('#history-panel').innerHTML, /data-delete-legacy="older-legacy-1"/);

  await ui.call('openSession', 'older-session-1');
  assert.equal(ui.state.sessions.length, 12, 'opening an older session must not truncate the expanded list');
  await ui.call('deleteHistoryEntries', [{ kind: 'session', id: 'older-session-1' }]);
  assert.equal(ui.state.sessions.length, 11);
  assert.ok(ui.state.sessions.some(item => item.id === 'older-session-2'));
  await ui.call('deleteHistoryEntries', [{ kind: 'legacy', id: 'older-legacy-1' }]);
  assert.equal(ui.state.legacyHistory.length, 11);
  assert.ok(ui.state.legacyHistory.some(item => item.id === 'older-legacy-2'));
  await ui.call('loadHistory');
  assert.equal(ui.state.sessions.length, 11); assert.equal(ui.state.legacyHistory.length, 11);
});

test('a save that wins after deletion preflight leaves the target intact until an explicit retry', async () => {
  const ui = app(), id = 'changed-during-direct-delete';
  await saveSession(ui, id);
  await ui.call('loadHistory');
  ui.call('toggleHistorySelection', 'session', id, true);
  const otherTab = app(ui.database), originalDelete = ui.context.deleteSavedHistory;
  let changed = false;
  ui.context.deleteSavedHistory = async (...args) => {
    if (!changed) { changed = true; await otherTab.call('saveCrawlBatch', report(id, 2, 2), config, true); }
    return originalDelete(...args);
  };
  try {
    await assert.rejects(ui.call('deleteSelectedHistory'), hasCode('PAGEGATE_HISTORY_CHANGED'));
  } finally { ui.context.deleteSavedHistory = originalDelete; }
  assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).latestBatch, 2);
  assert.ok(await ui.call('databaseGet', 'crawlBatches', [id, 2]));
  assert.equal(ui.state.historyDeletion, null);
  assert.equal(ui.state.historySelection.size, 1, 'a failed deletion preserves the selection for retry');
  assert.ok(displayed(ui, '#history-delete-error').trim());

  await ui.call('deleteSelectedHistory');
  assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).deleted, true);
  assert.equal(ui.state.historySelection.size, 0);
});

test('active scanning, pending saves, and active AI exports block deletion before and during preflight', async t => {
  const cases = [
    { name: 'active scan', activate: (ui, id) => { ui.state.running = true; ui.state.runtimeProgress = { version: 1, sessionId: id, batch: 1 }; ui.state.checkpoint = checkpoint(id, 1); } },
    { name: 'pending save', activate: (ui, id) => { ui.state.pendingSave = { report: report(id, 2, 1), config, automatic: true }; } },
    { name: 'AI export', activate: (ui, id) => { ui.state.aiExport = { running: true, sessionId: id, controller: new AbortController() }; } }
  ];
  for (const { name, activate } of cases) {
    const ui = app(), id = `busy-${name.replaceAll(' ', '-')}`;
    await saveSession(ui, id);
    const hold = holdRead(ui, (_db, store, key) => store === 'crawlSessions' && key === id);
    t.after(() => hold.restore());
    const deleting = ui.call('deleteHistoryEntries', [{ kind: 'session', id }]);
    const rejected = assert.rejects(deleting, hasCode('PAGEGATE_HISTORY_BUSY'), name);
    await hold.ready;
    activate(ui, id); hold.release();
    await rejected;
    hold.restore();
    assert.ok(await ui.call('databaseGet', 'crawlSessions', id), name);
    assert.ok(await ui.call('databaseGet', 'crawlBatches', [id, 1]), name);
    assert.equal(ui.state.historyDeletion, null, name);
    assert.ok(displayed(ui, '#history-delete-error').trim(), name);
    await assert.rejects(ui.call('deleteHistoryEntries', [{ kind: 'session', id }]), hasCode('PAGEGATE_HISTORY_BUSY'), name);
    assert.equal(ui.state.historyDeletion, null, name);
  }
});

test('checkbox selection survives rendering and one toolbar action deletes exactly the selected session and legacy IDs', async () => {
  const ui = app(), sessionId = 'shared-session-id', legacyId = 'shared-legacy-id', extra = 'another-selected-crawl';
  await saveSession(ui, sessionId, 2);
  await saveSession(ui, legacyId);
  await saveSession(ui, extra);
  await saveLegacy(ui, sessionId);
  await saveLegacy(ui, legacyId);
  await ui.call('loadHistory');
  await ui.call('openSession', legacyId);
  const openReport = ui.state.report;
  const preservedSession = await ui.call('databaseGet', 'crawlSessions', legacyId);
  const preservedLegacy = await ui.call('databaseGet', 'checks', sessionId);
  await ui.change({ 'data-select-history': 'session', 'data-history-id': sessionId }, true);
  await ui.change({ 'data-select-history': 'legacy', 'data-history-id': legacyId }, true);
  await ui.change({ 'data-select-history': 'session', 'data-history-id': extra }, true);
  assert.equal(ui.state.historySelection.size, 3);
  ui.call('renderHistory');
  await ui.call('loadHistory');
  assert.equal(ui.state.historySelection.size, 3, 'history refresh must keep the user selection');

  await ui.click({ 'data-clear-history-selection': '' });
  assert.equal(ui.state.historySelection.size, 0, 'clearing selection must not delete its records');
  assert.equal((await ui.call('databaseGet', 'crawlSessions', sessionId)).latestBatch, 2);
  assert.ok(await ui.call('databaseGet', 'checks', legacyId));
  await ui.change({ 'data-select-history': 'session', 'data-history-id': sessionId }, true);
  await ui.change({ 'data-select-history': 'legacy', 'data-history-id': legacyId }, true);
  await ui.change({ 'data-select-history': 'session', 'data-history-id': extra }, true);
  let dialogsOpened = 0;
  ui.node('#history-delete-dialog').showModal = () => { dialogsOpened++; };
  await ui.click({ 'data-delete-selected': '' });

  assert.equal(dialogsOpened, 0);
  assert.equal(ui.state.historySelection.size, 0);
  assert.equal(ui.state.historyDeletion, null);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', sessionId)).deleted, true);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', extra)).deleted, true);
  assert.equal(await ui.call('databaseGet', 'checks', legacyId), undefined);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [sessionId, 1]), undefined);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [sessionId, 2]), undefined);
  assert.equal(await readJournalCheckpoint(await ui.call('openHistoryDb'), sessionId), undefined);
  assert.deepEqual(await ui.call('databaseGet', 'crawlSessions', legacyId), preservedSession, 'a same-ID legacy selection must not select a crawl');
  assert.deepEqual(await ui.call('databaseGet', 'checks', sessionId), preservedLegacy, 'a same-ID crawl selection must not select a legacy report');
  assert.equal(ui.state.report, openReport);
});

test('selecting displayed history never selects earlier unloaded records or newly revealed rows', async () => {
  const ui = app();
  for (let index = 1; index <= 12; index++) await saveSession(ui, `visible-${index}`, 1, `2026-01-${String(index).padStart(2, '0')}`);
  await ui.call('loadHistory');
  const visible = ui.state.sessions.map(item => item.id);
  assert.equal(visible.length, 10);
  await ui.click({ 'data-select-visible': '' });
  assert.equal(ui.state.historySelection.size, 10);
  await ui.call('showMoreHistory', 'session');
  assert.equal(ui.state.sessions.length, 12);
  assert.equal(ui.state.historySelection.size, 10, 'revealing more rows must not add new deletion targets');
  await ui.call('deleteSelectedHistory');
  for (const id of visible) assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).deleted, true);
  for (const id of ['visible-1', 'visible-2']) {
    assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).deleted, undefined);
    assert.ok(await ui.call('databaseGet', 'crawlBatches', [id, 1]));
  }
  assert.equal(ui.state.sessions.length, 2);
});

test('one changed member aborts a selected mixed deletion and preserves every selected record and checkbox', async () => {
  const ui = app(), first = 'atomic-first', changed = 'atomic-changed', legacy = 'atomic-legacy';
  await saveSession(ui, first, 2);
  await saveSession(ui, changed);
  await saveLegacy(ui, legacy);
  await ui.call('loadHistory');
  await ui.call('openSession', first);
  const openReport = ui.state.report, savedFirst = await ui.call('databaseGet', 'crawlSessions', first);
  const savedLegacy = await ui.call('databaseGet', 'checks', legacy);
  for (const [kind, id] of [['session', first], ['session', changed], ['legacy', legacy]]) ui.call('toggleHistorySelection', kind, id, true);
  const otherTab = app(ui.database), originalDelete = ui.context.deleteSavedHistory;
  ui.context.deleteSavedHistory = async (...args) => {
    await otherTab.call('saveCrawlBatch', report(changed, 2, 2), config, true);
    return originalDelete(...args);
  };
  try {
    await assert.rejects(ui.call('deleteSelectedHistory'), hasCode('PAGEGATE_HISTORY_CHANGED'));
  } finally { ui.context.deleteSavedHistory = originalDelete; }
  assert.deepEqual(await ui.call('databaseGet', 'crawlSessions', first), savedFirst);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', changed)).latestBatch, 2);
  assert.deepEqual(await ui.call('databaseGet', 'checks', legacy), savedLegacy);
  assert.ok(await ui.call('databaseGet', 'crawlBatches', [first, 2]));
  assert.ok(await ui.call('databaseGet', 'crawlBatches', [changed, 2]));
  assert.equal(ui.state.report, openReport);
  assert.equal(ui.state.historySelection.size, 3);
  assert.equal(ui.state.historyDeletion, null);
  assert.ok(displayed(ui, '#history-delete-error').trim());

  await ui.call('deleteSelectedHistory');
  assert.equal((await ui.call('databaseGet', 'crawlSessions', first)).deleted, true);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', changed)).deleted, true);
  assert.equal(await ui.call('databaseGet', 'checks', legacy), undefined);
  assert.equal(ui.state.report, null);
  assert.equal(ui.state.historySelection.size, 0);
});

test('a selected crawl becoming busy prevents the entire group from being deleted', async () => {
  const ui = app(), first = 'group-idle', active = 'group-active';
  await saveSession(ui, first);
  await saveSession(ui, active);
  await ui.call('loadHistory');
  ui.call('toggleHistorySelection', 'session', first, true);
  ui.call('toggleHistorySelection', 'session', active, true);
  ui.state.running = true; ui.state.checkpoint = checkpoint(active, 1);
  ui.state.runtimeProgress = { version: 1, sessionId: active, batch: 1 };
  await assert.rejects(ui.call('deleteSelectedHistory'), hasCode('PAGEGATE_HISTORY_BUSY'));
  assert.equal(ui.state.historySelection.size, 2);
  assert.equal(ui.state.running, true);
  for (const id of [first, active]) {
    assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).deleted, undefined);
    assert.ok(await ui.call('databaseGet', 'crawlBatches', [id, 1]));
  }
  await ui.change({ 'data-select-history': 'session', 'data-history-id': active }, false);
  assert.equal(ui.state.historySelection.size, 1, 'a busy selected crawl can be unchecked without clearing every other selection');
  await ui.call('deleteSelectedHistory');
  assert.equal((await ui.call('databaseGet', 'crawlSessions', first)).deleted, true);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', active)).deleted, undefined);
  assert.equal(ui.state.running, true);
  assert.equal(ui.state.checkpoint.sessionId, active);
});

test('a stale second tab cannot save, resume, export, or use an in-memory checkpoint after deletion', async () => {
  const owner = app(), id = 'deleted-in-another-tab';
  await saveSession(owner, id);
  const stale = app(owner.database), memory = report(id, 1, 1);
  await stale.call('loadHistory');
  stale.call('setReport', memory);
  stale.state.checkpoint = memory.continuation;
  stale.state.importedCheckpoint = { checkpoint: memory.continuation, current: config };
  stale.state.runtimeProgress = { version: 1, sessionId: id, batch: 1 };
  let runtimeExports = 0;
  stale.state.runtimeExport = async () => { runtimeExports++; return memory.continuation; };
  stale.run('beginScan = async payload => { globalThis.__unexpectedDeletedResume = payload; };');

  await owner.call('deleteHistoryEntries', [{ kind: 'session', id: id }]);
  assert.equal(stale.state.deletedSessionIds.has(id), false, 'this tab must detect the durable marker without relying on another tab\'s memory');
  await assert.rejects(stale.call('saveCrawlBatch', report(id, 2, 1), config, true), hasCode('PAGEGATE_SESSION_DELETED'));
  await assert.rejects(stale.call('latestCheckpoint', id, memory.continuation), hasCode('PAGEGATE_SESSION_DELETED'));
  await assert.rejects(stale.call('resumeSession', id), hasCode('PAGEGATE_SESSION_DELETED'));
  assert.equal(stale.context.__unexpectedDeletedResume, undefined);
  assert.equal(runtimeExports, 0, 'a deleted durable session cannot be restored from the live crawler fallback');
  await assert.rejects(stale.call('aiExportContext', { sessionId: id, report: memory, pendingReport: report(id, 2, 1) }, new AbortController().signal), hasCode('PAGEGATE_SESSION_DELETED'));
  await stale.call('exportAiResults');
  assert.equal(stale.downloads.length, 0, 'old report memory must not produce a new all-results download');
  assert.ok(stale.state.aiExport.error);
  assert.equal((await owner.call('databaseGet', 'crawlSessions', id)).deleted, true);
  assert.equal(await owner.call('databaseGet', 'crawlBatches', [id, 2]), undefined);
});

test('an aborted delete transaction leaves the report, history, and checkpoint intact and can be retried', async () => {
  const ui = app(), id = 'delete-rollback';
  await saveSession(ui, id, 2);
  await ui.call('loadHistory');
  await ui.call('openSession', id);
  const openReport = ui.state.report, view = ui.state.view;
  const metadata = await ui.call('databaseGet', 'crawlSessions', id);
  const db = await ui.call('openHistoryDb'), savedCheckpoint = await readJournalCheckpoint(db, id);
  const originalTransaction = db.transaction.bind(db);
  let aborted = false;
  db.transaction = (...args) => {
    const tx = originalTransaction(...args);
    if (args[1] !== 'readwrite' || !Array.from(tx.objectStoreNames).includes('crawlSessions')) return tx;
    const objectStore = tx.objectStore.bind(tx), stores = new Map();
    tx.objectStore = name => {
      if (stores.has(name)) return stores.get(name);
      const store = objectStore(name);
      if (name === 'crawlSessions') {
        const put = store.put.bind(store);
        store.put = (...values) => {
          const request = put(...values);
          if (values[0]?.id === id && values[0]?.deleted) request.addEventListener('success', () => { aborted = true; tx.abort(); }, { once: true });
          return request;
        };
      }
      stores.set(name, store); return store;
    };
    return tx;
  };
  try {
    await assert.rejects(ui.call('deleteHistoryEntries', [{ kind: 'session', id }]));
  } finally { db.transaction = originalTransaction; }
  assert.equal(aborted, true, 'the transaction must fail after the deletion operations ran, not before they were attempted');
  assert.equal(ui.state.report, openReport); assert.equal(ui.state.view, view);
  assert.equal(ui.state.deletedSessionIds.has(id), false);
  assert.equal(ui.state.historyDeletion, null);
  assert.ok(displayed(ui, '#history-delete-error').trim());
  assert.deepEqual(await ui.call('databaseGet', 'crawlSessions', id), metadata);
  assert.ok(await ui.call('databaseGet', 'crawlBatches', [id, 1]));
  assert.ok(await ui.call('databaseGet', 'crawlBatches', [id, 2]));
  assert.deepEqual(await readJournalCheckpoint(db, id), savedCheckpoint);
  assert.match(ui.node('#history-panel').innerHTML, /data-delete-session="delete-rollback"/);

  await ui.call('deleteHistoryEntries', [{ kind: 'session', id }]);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', id)).deleted, true);
  assert.equal(ui.state.report, null);
});

for (const openingFunction of ['openSession', 'openImprovements']) {
  test(`a delayed ${openingFunction} read cannot repaint a locally deleted session`, { timeout: 5000 }, async t => {
    const ui = app(), selected = `delayed-${openingFunction}`, other = `preserved-${openingFunction}`;
    await saveSession(ui, selected);
    await saveSession(ui, other);
    await ui.call('openSession', other);
    const otherReport = ui.state.report;
    const hold = holdRead(ui, (_db, store, key) => store === 'crawlBatches' && Array.isArray(key) && key[0] === selected);
    t.after(() => hold.restore());
    const pending = ui.call(openingFunction, selected).then(() => null, error => error);
    await hold.ready;
    await ui.call('deleteHistoryEntries', [{ kind: 'session', id: selected }]);
    const afterDeletion = ui.node('#report-content').innerHTML;
    assert.equal(ui.state.report, otherReport);
    hold.release();
    const error = await pending;
    if (error) assert.ok(error.name === 'AbortError' || ['PAGEGATE_SESSION_DELETED', 'PAGEGATE_HISTORY_DELETING'].includes(error.code), error.message);
    assert.equal(ui.state.report, otherReport);
    assert.equal(ui.node('#report-content').innerHTML, afterDeletion);
    assert.equal(ui.state.improvements, null);
    assert.equal(ui.call('progressOf', ui.state.report).sessionId, other);
    assert.ok(!ui.state.sessions.some(session => session.id === selected));
    assert.equal((await ui.call('databaseGet', 'crawlSessions', selected)).deleted, true);
  });
}
