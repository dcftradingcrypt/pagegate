import assert from 'node:assert/strict';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { app, config, report, url } from './helpers/ui-app.mjs';

async function saveHistory(ui, id, { batches = 21, counts = new Map([[2, 2], [19, 3]]), decorate } = {}) {
  for (let batch = 1; batch <= batches; batch++) {
    const value = report(id, batch, counts.get(batch) || 0);
    decorate?.(value, batch);
    await ui.call('saveCrawlBatch', value, config, true);
  }
  await ui.call('openSession', id);
}

async function settle(ui) {
  if (ui.state.improvementsRequest) await ui.state.improvementsRequest;
}

async function recordReads(ui) {
  const db = await ui.call('openHistoryDb'), reads = [];
  const transaction = db.transaction.bind(db);
  db.transaction = (...args) => {
    const tx = transaction(...args), objectStore = tx.objectStore.bind(tx), wrapped = new Map();
    tx.objectStore = name => {
      if (wrapped.has(name)) return wrapped.get(name);
      const store = objectStore(name);
      for (const method of ['get', 'getAll', 'openCursor', 'openKeyCursor']) {
        const original = store[method].bind(store);
        store[method] = (...values) => { reads.push({ store: name, method, key: values[0] }); return original(...values); };
      }
      wrapped.set(name, store);
      return store;
    };
    return tx;
  };
  return reads;
}

test('the cumulative improvements metric opens every saved batch even when the latest batch is clean', async () => {
  let requests = 0;
  const ui = app(undefined, { fetch: async () => { requests++; throw new Error('Viewing saved improvements cannot crawl the site'); } });
  await saveHistory(ui, 'improvement-total');
  assert.equal(ui.state.sessionFindings.batches.has(19), false, 'the normal report window excludes the later findings');
  assert.equal(ui.state.report.findings.length, 0, 'the most recent batch itself has no suggestions');
  assert.match(ui.node('#report-content').innerHTML, /data-open-improvements="improvement-total"/);
  assert.match(ui.node('#report-workbench').innerHTML, /data-explorer="improvements"/);
  const before = JSON.stringify(await ui.call('latestCheckpoint', 'improvement-total'));
  const reads = await recordReads(ui);
  await ui.click({ 'data-open-improvements': 'improvement-total' });
  await settle(ui);
  assert.equal(ui.state.explorer, 'improvements');
  assert.equal(ui.state.improvements.result.total, 5);
  assert.equal(ui.state.improvements.entries.length, 5);
  assert.deepEqual([...new Set(ui.state.improvements.entries.map(entry => entry.batch))], [2, 19]);
  assert.match(ui.node('#workbench-results').innerHTML, /改善候補 19\/2/);
  assert.equal(reads.some(read => ['crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas'].includes(read.store)), false,
    'opening suggestions does not reconstruct the potentially huge URL ledger');
  assert.equal(JSON.stringify(await ui.call('latestCheckpoint', 'improvement-total')), before);
  assert.equal(requests, 0);
  assert.equal(ui.state.running, false);
});

test('the dedicated tab searches evidence across all history rather than the displayed ten batches', async () => {
  const ui = app();
  await saveHistory(ui, 'improvement-search', {
    decorate(value, batch) {
      if (batch === 19) value.references[2].snippet = '<meta name="description" content="OnlyInLaterSavedEvidence">';
    },
  });
  await ui.click({ 'data-explorer': 'improvements' });
  await settle(ui);
  await ui.input('report-search', 'OnlyInLaterSavedEvidence');
  // Exercise the real input debounce and renderResults routing, not just the
  // lower-level search function invoked directly by the test.
  await new Promise(resolve => setTimeout(resolve, 200));
  await settle(ui);
  assert.equal(ui.state.improvements.entries.length, 1);
  const [entry] = ui.state.improvements.entries;
  assert.equal(entry.batch, 19);
  assert.equal(entry.index, 2, 'the original finding index survives filtering');
  assert.equal(entry.finding.titleJa, '改善候補 19/2');
  assert.match(ui.node('#workbench-results').innerHTML, /OnlyInLaterSavedEvidence/);
  assert.equal(ui.state.sessionFindings.batches.has(19), false, 'global search does not replace or enlarge the ordinary report window');
});

test('global improvement pagination stays bounded and preserves source-batch evidence despite repeated finding IDs', async () => {
  const ui = app(), counts = new Map(Array.from({ length: 30 }, (_, index) => [index + 1, 5]));
  await saveHistory(ui, 'improvement-pages', { batches: 31, counts });
  await ui.call('openImprovements', 'improvement-pages');
  await settle(ui);
  const visited = new Map();
  let pageCount = 0;
  while (true) {
    const current = ui.state.improvements;
    assert.ok(current.entries.length > 0 && current.entries.length <= 100, 'a page retains only its bounded entries');
    for (const entry of current.entries) {
      assert.equal(visited.has(entry.key), false, 'pages must not repeat the same finding occurrence');
      visited.set(entry.key, entry.batch);
    }
    pageCount++;
    if (!current.result.hasMore) break;
    assert.ok(pageCount < 5, 'pagination must reach the end');
    await ui.click({ 'data-improvement-next': '' });
    await settle(ui);
  }
  assert.equal(visited.size, 150);
  assert.ok(pageCount > 1);
  assert.equal(ui.state.improvements.result.total, 150);
  const entry = ui.state.improvements.entries.find(value => value.batch > 20);
  assert.ok(entry, 'a finding outside the initial ten batches remains reachable');
  await ui.click({ 'data-issue-key': entry.key });
  await settle(ui);
  assert.equal(ui.state.selectedKey, entry.key);
  const refs = ui.call('evidenceFor', entry);
  assert.equal(refs[0].snippet, `<title>Evidence from batch ${entry.batch}, finding ${entry.index}</title>`);
  assert.equal(ui.call('checkFor', entry).requestedUrl, url(entry.batch));
  assert.match(ui.node('#workbench-results').innerHTML, new RegExp(`Evidence from batch ${entry.batch}, finding ${entry.index}`));
  const copied = [];
  ui.context.navigator.clipboard = { writeText: async text => copied.push(text) };
  await ui.click({ 'data-copy-brief': entry.key });
  assert.equal(copied.length, 1, 'the displayed global finding can be copied without selecting its old report window');
  assert.match(copied[0], new RegExp(`Evidence from batch ${entry.batch}, finding ${entry.index}`));
  const lastOffset = ui.state.improvements.offset;
  await ui.click({ 'data-improvement-previous': '' });
  await settle(ui);
  assert.ok(ui.state.improvements.offset < lastOffset);
  assert.ok(ui.state.sessionFindings.batches.size <= 10);
});

test('the improvements tab excludes unrelated failures and filters categories across saved batches', async () => {
  const ui = app();
  await saveHistory(ui, 'improvement-category', {
    counts: new Map([[2, 2], [19, 3]]),
    decorate(value, batch) {
      if (batch === 2) {
        Object.assign(value.findings[0], { rule: 'http-status', category: 'links', severity: 'error', titleJa: 'リンク切れのみ' });
        Object.assign(value.findings[1], { rule: 'check-unverified', category: 'unknown', severity: 'info', titleJa: '通信できず未確認' });
      }
      if (batch === 19) {
        Object.assign(value.findings[0], { rule: 'accessibility-image-alt', category: 'accessibility', titleJa: '画像の説明を追加' });
        Object.assign(value.findings[1], { rule: 'usability-viewport', category: 'usability', titleJa: '画面幅の指定を追加' });
      }
    },
  });
  await ui.call('openImprovements', 'improvement-category');
  await settle(ui);
  assert.equal(ui.state.improvements.result.total, 3);
  assert.equal(ui.state.improvements.entries.length, 3);
  assert.doesNotMatch(ui.node('#workbench-results').innerHTML, /リンク切れのみ|通信できず未確認/);
  await ui.click({ 'data-improvement-category': 'accessibility' });
  await settle(ui);
  assert.equal(ui.state.improvements.entries.length, 1);
  assert.equal(ui.state.improvements.entries[0].finding.titleJa, '画像の説明を追加');
});

test('missing old report evidence is disclosed instead of presenting a clean current batch as no improvements', async () => {
  const ui = app();
  await saveHistory(ui, 'improvement-missing');
  const db = await ui.call('openHistoryDb');
  await new Promise((resolve, reject) => {
    const tx = db.transaction('crawlBatches', 'readwrite');
    tx.objectStore('crawlBatches').delete(['improvement-missing', 19]);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Fixture deletion failed'));
  });
  await ui.call('openImprovements', 'improvement-missing');
  await settle(ui);
  assert.ok(ui.state.improvements.result.missingBatches.includes(19));
  assert.equal(ui.state.improvements.result.totalExact, false);
  assert.equal(ui.state.improvements.entries.length, 2);
  assert.match(ui.node('#workbench-results').innerHTML, /記録|読み込|確認でき|欠け|missing|unavailable/i);
});

test('AI export from the improvements view includes old findings with explanations and evidence without exporting the URL queue', async () => {
  let requests = 0;
  const ui = app(undefined, { fetch: async () => { requests++; throw new Error('Export cannot request the checked website'); } });
  await saveHistory(ui, 'improvement-ai');
  await ui.call('openImprovements', 'improvement-ai');
  await settle(ui);
  const reads = await recordReads(ui);
  await ui.click({ 'data-export-ai': '' });
  assert.equal(ui.downloads.length, 1);
  const download = ui.downloads[0];
  assert.match(download.name, /\.jsonl\.gz$/);
  const text = gunzipSync(Buffer.from(await download.blob.arrayBuffer())).toString('utf8');
  const records = text.trim().split('\n').map(line => JSON.parse(line));
  const findings = records.filter(row => row.type === 'finding');
  assert.equal(findings.length, 5);
  assert.deepEqual([...new Set(findings.map(row => row.batch))], [2, 19]);
  const late = findings.find(row => row.batch === 19 && row.index === 2);
  assert.ok(late);
  assert.equal(late.evidenceReferences[0].snippet, '<title>Evidence from batch 19, finding 2</title>');
  assert.ok(late.description.problem && late.description.why && late.description.action, 'the AI file carries the same plain explanations as the on-screen detail');
  assert.equal(records.at(-1).type, 'summary');
  assert.equal(records.at(-1).findings, 5);
  assert.equal(records.at(-1).exportComplete, true);
  assert.equal(records.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.equal(text.includes(url(21)), false, 'uninspected queue URLs are not copied into a findings export');
  assert.equal(reads.some(read => ['crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas'].includes(read.store)), false);
  assert.equal(requests, 0);
  assert.equal(ui.state.running, false);
});

test('a standalone report without a saved-session identity exports its visible findings instead of a corrupt empty batch', async () => {
  const ui = app(), standalone = report('standalone-fixture', 1, 2);
  delete standalone.continuation;
  delete standalone.crawlProgress;
  ui.call('setReport', standalone);
  await ui.click({ 'data-explorer': 'improvements' });
  await settle(ui);
  assert.equal(ui.state.improvements.entries.length, 2);
  await ui.click({ 'data-export-ai': '' });
  assert.equal(ui.downloads.length, 1);
  const records = gunzipSync(Buffer.from(await ui.downloads[0].blob.arrayBuffer())).toString('utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(records.filter(row => row.type === 'finding').length, 2);
  assert.equal(records.at(-1).exportComplete, true);
  assert.equal(records.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.deepEqual(records.at(-1).corruptBatches, []);
});

test('opening improvements directly from history still works when only the latest report body is missing', async () => {
  const original = app();
  await saveHistory(original, 'improvement-latest-missing');
  const db = await original.call('openHistoryDb');
  await new Promise((resolve, reject) => {
    const tx = db.transaction('crawlBatches', 'readwrite');
    tx.objectStore('crawlBatches').delete(['improvement-latest-missing', 21]);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Fixture deletion failed'));
  });
  const restored = app(original.database);
  await restored.call('loadHistory');
  assert.equal(restored.state.report, null);
  await restored.click({ 'data-open-improvements': 'improvement-latest-missing' });
  await settle(restored);
  assert.equal(restored.state.improvements.error, null);
  assert.equal(restored.state.improvements.entries.length, 5);
  assert.ok(restored.state.improvements.entries.some(entry => entry.batch === 19));
});

test('an automatically completed batch preserves the open improvement search, category, page and selected evidence snapshot', async () => {
  const ui = app(), id = 'improvement-live', counts = new Map(Array.from({ length: 30 }, (_, index) => [index + 1, 5]));
  await saveHistory(ui, id, {
    batches: 31, counts,
    decorate(value) {
      for (const finding of value.findings) Object.assign(finding, { category: 'accessibility', rule: 'accessibility-image-alt' });
    },
  });
  await ui.call('openImprovements', id);
  await settle(ui);
  await ui.input('report-search', 'Evidence from batch');
  await new Promise(resolve => setTimeout(resolve, 200));
  await settle(ui);
  await ui.click({ 'data-improvement-category': 'accessibility' });
  await settle(ui);
  await ui.click({ 'data-improvement-next': '' });
  await settle(ui);
  const view = ui.state.improvements, chosen = view.entries[2];
  assert.ok(view.offset > 0 && chosen, 'the reader has moved beyond the first page');
  await ui.click({ 'data-issue-key': chosen.key });
  const snapshot = {
    query: ui.state.query, category: view.category, offset: view.offset,
    metadata: JSON.stringify(view.metadata), entries: JSON.stringify(view.entries.map(entry => entry.key)),
    result: view.result, request: ui.state.improvementsRequest,
  };
  const next = report(id, 32, 1);
  ui.state.running = true;
  // The live loop receives the next report, saves it, and later redraws the
  // visible report. None of those actions are a request to reset this search.
  ui.call('setReport', next, { jobId: 'next-live-batch', render: false });
  await ui.call('saveCrawlBatch', next, config, true);
  ui.call('renderReport');
  assert.equal(ui.call('progressOf', ui.state.report).batch, 32, 'the underlying crawl report still advances');
  assert.equal(ui.state.sessions.find(session => session.id === id).latestBatch, 32);
  assert.equal(ui.state.explorer, 'improvements');
  assert.equal(ui.state.improvements, view);
  assert.equal(ui.state.query, snapshot.query);
  assert.equal(view.query, snapshot.query);
  assert.equal(view.category, snapshot.category);
  assert.equal(view.offset, snapshot.offset);
  assert.equal(ui.state.selectedKey, chosen.key);
  assert.equal(JSON.stringify(view.metadata), snapshot.metadata, 'the displayed result snapshot does not absorb a new batch mid-page');
  assert.equal(JSON.stringify(view.entries.map(entry => entry.key)), snapshot.entries);
  assert.equal(view.result, snapshot.result);
  assert.equal(ui.state.improvementsRequest, snapshot.request, 'a background save does not restart the global history search');
  assert.match(ui.node('#report-workbench').innerHTML, /value="Evidence from batch"/);
  assert.match(ui.node('#workbench-results').innerHTML, new RegExp(`Evidence from batch ${chosen.batch}, finding ${chosen.index}`));
});

test('a missing per-batch metadata row is recovered from saved reports before listing and exporting all improvements', async () => {
  const original = app(), id = 'improvement-metadata-recover';
  await saveHistory(original, id, { batches: 2, counts: new Map([[1, 3], [2, 3]]) });
  const db = await original.call('openHistoryDb');
  await new Promise((resolve, reject) => {
    const tx = db.transaction('crawlBatchMetadata', 'readwrite');
    tx.objectStore('crawlBatchMetadata').delete([id, 1]);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Fixture metadata deletion failed'));
  });
  const restored = app(original.database);
  await restored.call('loadHistory');
  const reads = await recordReads(restored);
  await restored.click({ 'data-open-improvements': id });
  await settle(restored);
  assert.equal(restored.state.improvements.error, null);
  assert.equal(Boolean(restored.state.improvements.metadata.indexIncomplete), false);
  assert.deepEqual([...restored.state.improvements.metadata.batches.map(item => item.batch)], [1, 2]);
  assert.equal(restored.state.improvements.result.total, 6);
  assert.equal(restored.state.improvements.entries.length, 6);
  assert.ok(restored.state.improvements.entries.some(entry => entry.batch === 1));
  await restored.click({ 'data-export-ai': '' });
  assert.equal(restored.downloads.length, 1);
  const records = gunzipSync(Buffer.from(await restored.downloads[0].blob.arrayBuffer())).toString('utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(records.filter(row => row.type === 'finding').length, 6);
  assert.equal(records.at(-1).findings, 6);
  assert.equal(records.at(-1).exportComplete, true);
  assert.equal(records.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.equal(reads.some(read => ['crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas'].includes(read.store)), false,
    'repairing the finding index does not decode the crawl queue');
});

test('missing both metadata and report body discloses an incomplete index and blocks a misleading all-findings export', async () => {
  const original = app(), id = 'improvement-metadata-incomplete';
  await saveHistory(original, id, { batches: 2, counts: new Map([[1, 3], [2, 3]]) });
  const db = await original.call('openHistoryDb');
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['crawlBatchMetadata', 'crawlBatches'], 'readwrite');
    tx.objectStore('crawlBatchMetadata').delete([id, 1]);
    tx.objectStore('crawlBatches').delete([id, 1]);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Fixture metadata and report deletion failed'));
  });
  const restored = app(original.database);
  await restored.call('loadHistory');
  const reads = await recordReads(restored);
  await restored.click({ 'data-open-improvements': id });
  await settle(restored);
  assert.equal(restored.state.improvements.metadata.indexIncomplete, true);
  const message = restored.call('t', 'improvementIndexIncomplete');
  assert.notEqual(message, 'improvementIndexIncomplete', 'the incomplete-index explanation is translated');
  assert.ok(`${restored.node('#report-content').innerHTML}${restored.node('#workbench-results').innerHTML}`.includes(message));
  await restored.click({ 'data-export-ai': '' });
  assert.equal(restored.downloads.length, 0, 'three surviving findings cannot be downloaded as the complete recorded set of six');
  assert.equal(reads.some(read => ['crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas'].includes(read.store)), false);
});

async function aiExportRecords(ui) {
  const download = ui.downloads.findLast(item => item.name.endsWith('.jsonl.gz'));
  assert.ok(download, ui.state.aiExport?.error || 'the AI export produces a gzip download');
  return gunzipSync(Buffer.from(await download.blob.arrayBuffer())).toString('utf8').trim().split('\n').map(line => JSON.parse(line));
}

test('AI export includes newly saved findings while an early clean improvement snapshot stays open', async () => {
  const ui = app(), id = 'ai-export-live-snapshot';
  await saveHistory(ui, id, { batches: 1, counts: new Map() });
  await ui.call('openImprovements', id);
  const view = ui.state.improvements, metadata = view.metadata, result = view.result;
  assert.equal(result.total, 0);

  ui.state.running = true;
  const next = report(id, 2, 3);
  ui.call('setReport', next, { render: false });
  await ui.call('saveCrawlBatch', next, config, true);
  ui.call('renderReport');
  assert.equal(ui.state.improvements, view);
  assert.equal(ui.call('improvementTotal'), 3, 'the saved cumulative count has advanced');
  assert.equal(metadata.latestBatch, 1, 'the reader remains on its stable earlier snapshot');

  await ui.click({ 'data-export-ai': '' });
  const rows = await aiExportRecords(ui), findings = rows.filter(row => row.type === 'finding');
  assert.equal(findings.length, 3, 'all-result export reads the latest committed batch index');
  assert.deepEqual([...new Set(findings.map(row => row.batch))], [2]);
  assert.ok(findings.every(row => row.source === 'saved'));
  assert.equal(findings[2].evidenceReferences[0].snippet, '<title>Evidence from batch 2, finding 2</title>');
  assert.equal(rows.at(-1).exportComplete, true);
  assert.equal(rows.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.equal(ui.state.improvements, view, 'export leaves the active reader snapshot intact');
  assert.equal(view.metadata, metadata);
  assert.equal(view.result, result);
  assert.equal(ui.state.explorer, 'improvements');
});

test('AI export reads new batches saved by another tab even when the local history cache is older', async () => {
  const ui = app(), id = 'ai-export-other-tab';
  await saveHistory(ui, id, { batches: 1, counts: new Map() });
  await ui.call('openImprovements', id);
  const view = ui.state.improvements, metadata = view.metadata;
  const other = app(ui.database);
  await other.call('saveCrawlBatch', report(id, 2, 2), config, true);
  assert.equal(ui.state.sessions.find(session => session.id === id).latestBatch, 1);

  await ui.click({ 'data-export-ai': '' });
  const rows = await aiExportRecords(ui), findings = rows.filter(row => row.type === 'finding');
  assert.equal(findings.length, 2);
  assert.deepEqual([...new Set(findings.map(row => row.batch))], [2]);
  assert.equal(findings[1].evidenceReferences[0].snippet, '<title>Evidence from batch 2, finding 1</title>');
  assert.equal(rows.at(-1).exportComplete, true);
  assert.equal(rows.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.equal(ui.state.improvements, view);
  assert.equal(view.metadata, metadata, 'a fresh export does not reset the displayed result snapshot');
});

test('AI export includes the current unsaved newer batch with its source and preserves pending storage recovery', async () => {
  const ui = app(), id = 'ai-export-unsaved';
  await saveHistory(ui, id, { batches: 1, counts: new Map() });
  const current = report(id, 2, 3);
  ui.call('setReport', current);
  const pending = { report: current, config, automatic: true };
  ui.state.pendingSave = pending;
  ui.state.persistenceError = true;
  assert.equal(ui.state.report.findings.length, 3);

  await ui.click({ 'data-export-ai': '' });
  const rows = await aiExportRecords(ui), findings = rows.filter(row => row.type === 'finding');
  assert.equal(findings.length, 3, 'the report currently visible to the user is retained');
  assert.ok(findings.every(row => row.batch === 2 && row.source === 'memory'));
  assert.equal(findings[2].evidenceReferences[0].snippet, '<title>Evidence from batch 2, finding 2</title>');
  assert.deepEqual(rows.at(-1).unsavedBatches, [2]);
  assert.equal(rows.at(-1).exportComplete, true);
  assert.equal(rows.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.equal(ui.state.pendingSave, pending, 'an evidence export does not consume the pending save');
  assert.equal(ui.state.report, current);
  assert.equal(ui.state.persistenceError, true);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, 2]), undefined, 'export does not write an unsaved batch into history');
});

test('AI export keeps the chosen history session while its improvements view is still loading', async () => {
  const ui = app(), previousId = 'ai-export-previous', selectedId = 'ai-export-selected';
  await ui.call('saveCrawlBatch', report(previousId, 1, 0), config, true);
  const selected = report(selectedId, 1, 3);
  for (const reference of selected.references) reference.snippet = `Selected-session evidence ${reference.id}`;
  await ui.call('saveCrawlBatch', selected, config, true);
  await ui.call('openSession', previousId);

  const originalRead = ui.context.readCrawlRecord;
  let release, entered, firstRead = true;
  const gate = new Promise(resolve => { release = resolve; });
  const ready = new Promise(resolve => { entered = resolve; });
  ui.context.readCrawlRecord = async (db, store, key, options) => {
    if (store === 'crawlSessions' && key === selectedId && firstRead) {
      firstRead = false;
      entered();
      await gate;
    }
    return originalRead(db, store, key, options);
  };
  const opening = ui.call('openImprovements', selectedId);
  await ready;
  assert.equal(ui.state.improvements.sessionId, selectedId);
  assert.equal(ui.state.improvements.metadata, null);
  assert.equal(ui.call('progressOf', ui.state.report).sessionId, previousId);

  const exporting = ui.click({ 'data-export-ai': '' });
  release();
  await Promise.all([opening, exporting]);
  const rows = await aiExportRecords(ui), findings = rows.filter(row => row.type === 'finding');
  assert.equal(findings.length, 3);
  assert.ok(findings.every(row => row.sessionId === selectedId && row.source === 'saved'));
  assert.equal(findings[2].evidenceReferences[0].snippet, 'Selected-session evidence ref-2');
  assert.equal(rows.at(-1).sessionId, selectedId);
  assert.equal(rows.at(-1).exportComplete, true);
  assert.equal(rows.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.equal(ui.state.improvements.sessionId, selectedId, 'export does not reopen the previous report session');
});

for (const attemptedSave of [false, true]) {
  test(`AI export exposes a competing same-number pending batch ${attemptedSave ? 'after a rejected save' : 'before any save attempt'}`, async () => {
    const ui = app(), id = `ai-export-competing-${attemptedSave ? 'attempted' : 'pending'}`;
    await saveHistory(ui, id, { batches: 1, counts: new Map() });
    const other = app(ui.database), committed = report(id, 2, 2);
    await other.call('saveCrawlBatch', committed, config, true);

    const competing = report(id, 2, 3);
    competing.continuation.pending.push('https://example.com/competing-frontier/');
    competing.continuation.counts.pending++;
    competing.continuation.counts.known++;
    competing.references[0].snippet = '<title>Evidence from the competing run</title>';
    ui.call('setReport', competing);
    const pending = { report: competing, config, automatic: true };
    ui.state.pendingSave = pending;
    ui.state.persistenceError = true;
    if (attemptedSave) {
      await assert.rejects(ui.call('saveCrawlBatch', competing, config, true), error => error.code === 'PAGEGATE_CRAWL_CONFLICT');
    }
    assert.equal(ui.run('batchCommitIds.has(state.pendingSave.report)'), attemptedSave);
    const savedBefore = JSON.stringify(await ui.call('databaseGet', 'crawlBatches', [id, 2]));
    const checkpointBefore = JSON.stringify(await ui.call('latestCheckpoint', id));
    const reads = await recordReads(ui);

    await ui.click({ 'data-export-ai': '' });
    assert.equal(ui.downloads.length, 0, 'different reports with the same session and batch cannot be merged silently');
    assert.equal(ui.state.aiExport.error, ui.call('t', 'aiExportConflict'));
    assert.equal(ui.node('#ai-export-status').hidden, false, 'the export menu error remains visible in the normal results view');
    assert.match(ui.node('#ai-export-status').innerHTML, /role="alert"/);
    assert.ok(ui.node('#ai-export-status').innerHTML.includes(ui.call('t', 'aiExportConflict')));
    assert.equal(ui.state.explorer, 'issues');
    assert.equal(ui.state.pendingSave, pending);
    assert.equal(ui.state.report, competing);
    assert.equal(ui.state.persistenceError, true);
    assert.equal(reads.some(read => ['crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas'].includes(read.store)), false);
    assert.equal(JSON.stringify(await ui.call('databaseGet', 'crawlBatches', [id, 2])), savedBefore);
    assert.equal(JSON.stringify(await ui.call('latestCheckpoint', id)), checkpointBefore);
  });
}

test('AI export uses persisted evidence for a normally loaded report clone without inventing a pending conflict', async () => {
  const ui = app(), id = 'ai-export-loaded-clone', original = report(id, 1, 2);
  await ui.call('saveCrawlBatch', original, config, true);
  await ui.call('openSession', id);
  const loaded = ui.state.report;
  assert.notEqual(loaded, original, 'IndexedDB returns a distinct report object');
  assert.equal(ui.run('batchCommitIds.has(state.report)'), false);

  await ui.click({ 'data-export-ai': '' });
  const rows = await aiExportRecords(ui), findings = rows.filter(row => row.type === 'finding');
  assert.equal(findings.length, 2);
  assert.ok(findings.every(row => row.source === 'saved'));
  assert.equal(findings[1].evidenceReferences[0].snippet, '<title>Evidence from batch 1, finding 1</title>');
  assert.deepEqual(rows.at(-1).unsavedBatches, []);
  assert.equal(rows.at(-1).exportComplete, true);
  assert.equal(rows.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.equal(ui.state.report, loaded);
  assert.equal(ui.node('#ai-export-status').hidden, false);
  assert.ok(ui.node('#ai-export-status').innerHTML.includes(ui.call('aiExportMessage', rows.at(-1))));
  assert.equal(ui.state.explorer, 'issues', 'export through the menu does not open another result view');
});

test('AI export shows a visible error and creates no download when every recorded finding body is missing', async () => {
  const ui = app(), id = 'ai-export-no-finding-bodies';
  await saveHistory(ui, id, { batches: 3, counts: new Map([[1, 2], [2, 1]]) });
  const db = await ui.call('openHistoryDb');
  await new Promise((resolve, reject) => {
    const tx = db.transaction('crawlBatches', 'readwrite');
    for (const batch of [1, 2]) tx.objectStore('crawlBatches').delete([id, batch]);
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Fixture finding-body deletion failed'));
  });
  assert.equal(ui.call('improvementTotal'), 3, 'the saved counters still record positive findings');
  assert.equal(ui.state.report.findings.length, 0, 'the surviving latest report is clean');
  const reads = await recordReads(ui);

  await ui.click({ 'data-export-ai': '' });
  assert.equal(ui.downloads.length, 0, 'a header and zero-finding footer are not a usable all-results export');
  assert.equal(ui.state.aiExport.error, ui.call('t', 'aiExportEmpty'));
  assert.equal(ui.node('#ai-export-status').hidden, false);
  assert.match(ui.node('#ai-export-status').innerHTML, /role="alert"/);
  assert.ok(ui.node('#ai-export-status').innerHTML.includes(ui.call('t', 'aiExportEmpty')));
  assert.equal(ui.state.explorer, 'issues');
  assert.equal(reads.some(read => ['crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas'].includes(read.store)), false);
});

test('reimporting an unchanged portable report in another tab preserves its commit identity and keeps AI export available', async () => {
  const ui = app(), id = 'ai-export-portable-reimport', original = report(id, 1, 2);
  await ui.call('saveCrawlBatch', original, config, true);
  await ui.call('openSession', id, { latest: original });
  const before = await ui.call('databaseGet', 'crawlBatchMetadata', [id, 1]);
  const savedBefore = JSON.stringify(await ui.call('databaseGet', 'crawlBatches', [id, 1]));
  assert.ok(before.commitId);
  assert.equal(ui.run('batchCommitIds.has(state.report)'), true, 'the live completed report retains its commit identity');
  const portable = JSON.parse(await (await ui.call('portableJsonBlob')).text());
  const other = app(ui.database);
  await other.call('importReport', portable);
  const imported = await ui.call('databaseGet', 'crawlBatchMetadata', [id, 1]);
  assert.equal(imported.commitId, before.commitId, 'keeping the existing saved body also keeps its identity');
  assert.equal(imported.findings, 2);
  assert.equal(imported.improvements, 2);
  assert.equal(JSON.stringify(await ui.call('databaseGet', 'crawlBatches', [id, 1])), savedBefore);
  const reads = await recordReads(ui);

  await ui.click({ 'data-export-ai': '' });
  const rows = await aiExportRecords(ui), findings = rows.filter(row => row.type === 'finding');
  assert.equal(findings.length, 2);
  assert.ok(findings.every(row => row.source === 'saved'));
  assert.equal(findings[1].evidenceReferences[0].snippet, '<title>Evidence from batch 1, finding 1</title>');
  assert.equal(rows.at(-1).exportComplete, true);
  assert.equal(rows.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.equal(ui.state.report, original);
  assert.equal(ui.state.pendingSave ?? null, null);
  assert.equal(ui.state.aiExport.error, null);
  assert.equal(reads.some(read => ['crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas'].includes(read.store)), false);
});

test('AI export reads authoritative saved evidence when older metadata has no commit ID and there is no pending result', async () => {
  const ui = app(), id = 'ai-export-legacy-commit', original = report(id, 1, 2);
  await ui.call('saveCrawlBatch', original, config, true);
  await ui.call('openSession', id, { latest: original });
  const db = await ui.call('openHistoryDb');
  await new Promise((resolve, reject) => {
    const tx = db.transaction('crawlBatchMetadata', 'readwrite'), store = tx.objectStore('crawlBatchMetadata');
    const request = store.get([id, 1]);
    request.onsuccess = () => {
      const legacy = request.result;
      delete legacy.commitId;
      store.put(legacy);
    };
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Fixture legacy metadata update failed'));
  });
  const metadataBefore = JSON.stringify(await ui.call('databaseGet', 'crawlBatchMetadata', [id, 1]));
  const bodyBefore = JSON.stringify(await ui.call('databaseGet', 'crawlBatches', [id, 1]));
  assert.equal(ui.run('batchCommitIds.has(state.report)'), true);
  assert.equal(ui.state.pendingSave ?? null, null);
  const reads = await recordReads(ui);

  await ui.click({ 'data-export-ai': '' });
  const rows = await aiExportRecords(ui), findings = rows.filter(row => row.type === 'finding');
  assert.equal(findings.length, 2);
  assert.ok(findings.every(row => row.source === 'saved'));
  assert.deepEqual(rows.at(-1).unsavedBatches, []);
  assert.equal(rows.at(-1).exportComplete, true);
  assert.equal(rows.at(-1).crawlComplete, false, 'exporting all recorded findings does not finish the pending crawl');
  assert.equal(findings[1].evidenceReferences[0].snippet, '<title>Evidence from batch 1, finding 1</title>');
  assert.equal(ui.state.aiExport.error, null);
  assert.equal(ui.state.report, original);
  assert.equal(ui.state.pendingSave ?? null, null);
  assert.equal(reads.some(read => ['crawlCheckpoints', 'crawlCheckpointHeads', 'crawlCheckpointBases', 'crawlCheckpointDeltas'].includes(read.store)), false);
  assert.equal(JSON.stringify(await ui.call('databaseGet', 'crawlBatchMetadata', [id, 1])), metadataBefore, 'viewing evidence does not rewrite legacy identity metadata');
  assert.equal(JSON.stringify(await ui.call('databaseGet', 'crawlBatches', [id, 1])), bodyBefore);
});
