import assert from 'node:assert/strict';
import test from 'node:test';
import { app, config, report, url } from './helpers/ui-app.mjs';

test('opening and reloading a saved crawl retains 19 earlier suggestions after a clean latest batch', async () => {
  const first = app();
  await first.call('saveCrawlBatch', report('nineteen', 1, 19), config, true);
  await first.call('saveCrawlBatch', report('nineteen', 2), config, true);
  await first.call('openSession', 'nineteen');
  assert.equal(first.state.reportScope, 'session');
  assert.equal(first.call('entriesForFilter').length, 19);
  assert.match(first.node('#report-content').innerHTML, /metric-number">19<\/div><div class="metric-label">[^<]*改善/);
  for (const output of [first.call('makeHtml'), first.call('makeMarkdown')]) {
    for (let i = 0; i < 19; i++) assert.ok(output.includes(`改善候補 1/${i}`), `export includes suggestion ${i}`);
    assert.ok(output.includes('Evidence from batch 1, finding 18'));
  }
  const restored = app(first.database);
  await restored.call('loadHistory');
  await restored.call('restoreSession');
  assert.equal(restored.state.reportScope, 'session');
  assert.equal(restored.call('entriesForFilter').length, 19);
  assert.equal(restored.call('progressOf', restored.state.report).batch, 2);
});

test('same finding and reference IDs in different batches keep separate evidence and selections', async () => {
  const ui = app();
  await ui.call('saveCrawlBatch', report('collisions', 1, 1), config, true);
  await ui.call('saveCrawlBatch', report('collisions', 2, 1), config, true);
  await ui.call('openSession', 'collisions');
  const entries = ui.call('entriesForFilter');
  assert.equal(entries.length, 2);
  assert.notEqual(entries[0].key, entries[1].key);
  for (const entry of entries) {
    const batch = ui.call('progressOf', entry.scan).batch;
    const refs = ui.call('evidenceFor', entry);
    assert.equal(refs.length, 1);
    assert.equal(refs[0].snippet, `<title>Evidence from batch ${batch}, finding 0</title>`);
    assert.equal(ui.call('checkFor', entry).requestedUrl, url(batch));
  }
});

test('portable JSON opened in a new browser keeps earlier findings and resumes the latest saved checkpoint', async () => {
  const original = app();
  await original.call('saveCrawlBatch', report('portable', 1, 19), config, true);
  await original.call('saveCrawlBatch', report('portable', 2), config, true);
  await original.call('openSession', 'portable');
  // A user can open an older result before exporting. The resume queue must
  // still come from the latest saved checkpoint, never that displayed batch.
  await original.call('openSavedBatch', 'portable', 1);
  await original.call('exportReport', 'json');
  assert.equal(original.downloads.length, 1);
  const json = await original.downloads[0].blob.text();
  const fresh = app();
  const parsed = fresh.call('parseReport', json);
  for (const [field, value] of [['startUrl', 'https://elsewhere.example/'], ['origin', 'https://elsewhere.example'], ['basePath', '/different/']]) {
    const mismatched = structuredClone(parsed);
    mismatched.savedCrawl.checkpoint[field] = value;
    assert.throws(() => fresh.call('parseReport', JSON.stringify(mismatched)), `a checkpoint with a different ${field} must be rejected`);
  }
  for (const field of ['startUrl', 'effectiveOrigin', 'basePath']) {
    const mismatched = structuredClone(parsed), batch = mismatched.savedCrawl.batches[0].report;
    if (field === 'basePath') batch.config = { ...batch.config, basePath: '/different/' };
    else batch[field] = 'https://elsewhere.example/';
    assert.throws(() => fresh.call('parseReport', JSON.stringify(mismatched)), `a saved batch with a different ${field} must not be merged`);
  }
  await fresh.call('importReport', parsed);
  assert.equal(fresh.call('entriesForFilter').length, 19);
  assert.ok(fresh.call('makeHtml').includes('Evidence from batch 1, finding 18'));
  fresh.run('beginScan = async (payload, automatic) => { globalThis.__resumed = {payload, automatic}; };');
  await fresh.call('resumeSession', 'portable');
  const resumed = fresh.context.__resumed;
  assert.ok(resumed, 'resume starts without requiring source-browser storage');
  assert.equal(resumed.payload.continuation.batch, 2);
  assert.equal(resumed.payload.continuation.audited.length, 2);
  assert.equal(resumed.payload.continuation.pending[0], url(2));
  assert.equal(resumed.payload.baseline, null);
  assert.equal(resumed.automatic, true);
});

test('missing prior batch evidence remains incomplete after portable export and import', async () => {
  const original = app();
  await original.call('saveCrawlBatch', report('missing', 1, 19), config, true);
  await original.call('saveCrawlBatch', report('missing', 3, 0, { done: true }), config, true);
  await original.call('openSession', 'missing');
  assert.equal(original.call('verdict').tone, 'warning');
  const portable = await original.call('portableReport');
  const fresh = app();
  await fresh.call('importReport', structuredClone(portable));
  assert.equal(fresh.call('entriesForFilter').length, 19);
  assert.equal(fresh.call('sessionFindingStats').missing, 1);
  assert.equal(fresh.call('verdict').tone, 'warning');
});

test('a missing latest report does not hide earlier findings or strand the saved resume queue', async () => {
  const original = app();
  await original.call('saveCrawlBatch', report('missing-latest', 1, 19), config, true);
  await original.call('saveCrawlBatch', report('missing-latest', 2), config, true);
  const db = await original.call('openHistoryDb');
  await new Promise((resolve, reject) => {
    const tx = db.transaction('crawlBatches', 'readwrite');
    tx.objectStore('crawlBatches').delete(['missing-latest', 2]);
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
  await original.call('openSession', 'missing-latest');
  assert.equal(original.call('entriesForFilter').length, 19);
  assert.equal(original.call('sessionFindingStats').missing, 1);
  assert.equal(original.call('verdict').tone, 'warning');
  const portable = await original.call('portableReport');
  const fresh = app();
  await fresh.call('importReport', structuredClone(portable));
  assert.equal(fresh.call('entriesForFilter').length, 19);
  assert.equal(fresh.call('sessionFindingStats').missing, 1);
  fresh.run('beginScan = async payload => { globalThis.__resumed = payload; };');
  await fresh.call('resumeSession', 'missing-latest');
  assert.equal(fresh.context.__resumed.continuation.batch, 2);
  assert.equal(fresh.context.__resumed.continuation.pending[0], url(2));
});

test('local aggregate HTML export includes prior findings rather than the last job only', async () => {
  let requests = 0;
  const ui = app(undefined, { fetch: async () => { requests++; throw new Error('Last-job export must not be requested'); } });
  await ui.call('saveCrawlBatch', report('local-export', 1, 19), config, true);
  await ui.call('saveCrawlBatch', report('local-export', 2), config, true);
  await ui.call('openSession', 'local-export');
  ui.state.mode = 'local'; ui.state.exportJobId = 'last-clean-job';
  await ui.call('exportReport', 'html');
  assert.equal(requests, 0);
  assert.equal(ui.downloads.length, 1);
  assert.ok((await ui.downloads[0].blob.text()).includes('改善候補 1/18'));
});

test('v0.6 no-progress checkpoints with remaining URLs remain manually resumable', async () => {
  const ui = app();
  await ui.call('saveCrawlBatch', report('old-pause', 1, 0, { canContinue: false }), config, true);
  await ui.call('openSession', 'old-pause');
  assert.match(ui.node('#report-content').innerHTML, /data-session-resume="old-pause"/);
  ui.run('beginScan = async payload => { globalThis.__resumed = payload; };');
  await ui.call('resumeSession', 'old-pause');
  assert.ok(ui.context.__resumed, 'saved false canContinue cannot make a pending queue permanently unresumable');
  assert.equal(ui.context.__resumed.continuation.canContinue, true);
  assert.equal(ui.context.__resumed.continuation.pending.length, 2);
});

test('a failed scanner connection keeps the saved queue and allows an explicit retry', async () => {
  let online = false, requests = 0;
  const ui = app(undefined, { fetch: async () => {
    requests++;
    if (!online) throw new Error('Temporarily unavailable');
    return {
      ok: true, status: 200, headers: { get: () => 'application/json' },
      json: async () => ({ mode: 'hosted', version: '0.6.1', limits: { maxPages: 10000, maxChecks: 100000 } }),
    };
  } });
  await ui.call('saveCrawlBatch', report('reconnect', 1, 19), config, true);
  await ui.call('saveCrawlBatch', report('reconnect', 2), config, true);
  await ui.call('openSession', 'reconnect');
  ui.state.mode = 'static';
  ui.run('beginScan = async payload => { globalThis.__resumed = payload; };');
  await ui.call('resumeSession', 'reconnect');
  assert.equal(requests, 2, 'automatic connection retry is bounded');
  assert.equal(ui.state.connectionState, 'unavailable');
  assert.equal(ui.context.__resumed, undefined);
  assert.equal(ui.call('entriesForFilter').length, 19);
  assert.match(ui.node('#connection-notice').innerHTML, /data-retry-connection/);
  assert.equal((await ui.call('databaseGet', 'crawlCheckpoints', 'reconnect')).checkpoint.batch, 2);
  online = true;
  await ui.call('detectLocalMode');
  assert.equal(ui.state.mode, 'hosted');
  assert.equal(ui.context.__resumed, undefined, 'checking the connection does not start another scan');
  await ui.call('resumeSession', 'reconnect');
  assert.equal(ui.context.__resumed.continuation.batch, 2);
  assert.equal(ui.context.__resumed.continuation.pending[0], url(2));
});

test('importing a portable copy never replaces richer saved batch evidence', async () => {
  const ui = app();
  const original = report('rich-original', 1, 1);
  original.references.push({
    id: 'additional-original-reference', sourceUrl: url(1), targetUrl: url(50),
    snippet: '<a href="/page-50/">Original link outside the findings</a>',
    text: 'Original link outside the findings', tag: 'a', attribute: 'href', line: 80, column: 1,
  });
  await ui.call('saveCrawlBatch', original, config, true);
  await ui.call('saveCrawlBatch', report('rich-original', 2), config, true);
  await ui.call('openSession', 'rich-original');
  const portable = await ui.call('portableReport');
  await ui.call('importReport', structuredClone(portable));
  const saved = await ui.call('databaseGet', 'crawlBatches', ['rich-original', 1]);
  assert.ok(saved.report.references.some(r => r.id === 'additional-original-reference'));
  assert.equal((await ui.call('databaseGet', 'crawlCheckpoints', 'rich-original')).checkpoint.batch, 2);
});
