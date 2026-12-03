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
  assert.equal(records.at(-1).complete, true);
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
  assert.equal(records.at(-1).complete, true);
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
  assert.equal(records.at(-1).complete, true);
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
