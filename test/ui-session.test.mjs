import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

// Run the shipped UI functions against real IndexedDB transactions. The DOM
// fixture only captures rendered output; persistence and export logic are not
// reimplemented here.
const source = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
const startup = source.lastIndexOf('\ntranslateStatic();setView(');
assert.ok(startup > 0, 'the app startup boundary is available to the test harness');

function app(database = new IDBFactory(), options = {}) {
  const nodes = new Map(), downloads = [], listeners = new Map();
  const radios = ['whole', 'quick', 'custom'].map(value => ({ value, checked: value === 'whole' }));
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: '', max: '', checked: false, hidden: false, open: false,
      textContent: '', innerHTML: '', disabled: false,
      setAttribute() {}, getAttribute() {}, addEventListener() {}, close() {},
      showModal() {}, scrollIntoView() {}, focus() {},
      classList: { toggle() {}, add() {}, remove() {} },
    });
    return nodes.get(selector);
  };
  const document = {
    querySelector: node,
    querySelectorAll: selector => selector === 'input[name="scan-preset"]' ? radios : [],
    getElementById: id => node(`#${id}`), documentElement: {}, body: {},
    addEventListener(type, handler) {
      const handlers = listeners.get(type) || []; handlers.push(handler); listeners.set(type, handlers);
    },
  };
  const context = vm.createContext({
    document, navigator: { language: 'ja' },
    localStorage: { getItem() { return null; }, setItem() {} },
    URL, Blob, console, AbortController, crypto: globalThis.crypto,
    location: { hash: '', protocol: 'https:', href: 'https://pagegate.example/' },
    indexedDB: database, IDBKeyRange,
    setTimeout(fn, delay) { const timer = setTimeout(fn, delay); timer.unref(); return timer; },
    clearTimeout,
    window: { scrollTo() {}, addEventListener() {} },
    fetch: options.fetch || (async () => { throw new Error('Unexpected network request'); }),
    __downloads: downloads,
  });
  vm.runInContext(source.slice(0, startup), context);
  vm.runInContext('saveBlob = (blob, name) => __downloads.push({blob, name});', context);
  const run = code => vm.runInContext(code, context);
  const call = (name, ...args) => { context.__args = args; return run(`${name}(...__args)`); };
  const state = run('state');
  state.mode = 'hosted';
  for (const [id, value] of [['max-pages', '250'], ['max-checks', '2500']]) {
    node(`#${id}`).value = value; node(`#${id}`).max = id === 'max-pages' ? '10000' : '100000';
  }
  node('#respect-robots').checked = true;
  node('#discover-sitemaps').checked = true;
  node('#auto-continue').checked = true;
  return { state, run, call, node, downloads, context, database };
}

const config = {
  startUrl: 'https://example.com/', basePath: '/', maxPages: 250,
  maxChecks: 2500, discoverSitemaps: true, respectRobots: true,
};
const url = i => `https://example.com/page-${i}/`;
function checkpoint(sessionId, batch, { done = false, canContinue = !done } = {}) {
  const audited = Array.from({ length: batch }, (_, i) => url(i));
  const pending = done ? [] : [url(batch), url(batch + 1)];
  return {
    version: 1, sessionId, batch, startUrl: config.startUrl,
    origin: 'https://example.com', basePath: '/', audited, processedOther: [],
    pending, pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [],
    discoveryComplete: done, canContinue,
    counts: { audited: audited.length, processedOther: 0, pending: pending.length, known: audited.length + pending.length },
  };
}
function report(sessionId, batch, count = 0, options = {}) {
  const cp = checkpoint(sessionId, batch, options);
  const references = Array.from({ length: count }, (_, i) => ({
    id: `ref-${i}`, sourceUrl: url(batch), targetUrl: url(batch),
    snippet: `<title>Evidence from batch ${batch}, finding ${i}</title>`,
    text: `Batch ${batch}`, tag: 'title', attribute: '', line: i + 1, column: 1,
  }));
  return {
    schemaVersion: 1, kind: 'scan', toolVersion: '0.6.0',
    startUrl: config.startUrl, effectiveOrigin: cp.origin,
    startedAt: `2026-12-02T00:${String(batch).padStart(2, '0')}:00Z`,
    finishedAt: `2026-12-02T00:${String(batch).padStart(2, '0')}:30Z`, config,
    pages: [{ url: url(batch), finalUrl: url(batch), status: 200, title: `Page ${batch}`, ids: [], referenceIds: references.map(r => r.id), parseState: 'complete' }],
    checks: [{ requestedUrl: url(batch), finalUrl: url(batch), status: 200, contentType: 'text/html', reason: null, outcome: 'ok', redirectChain: [] }],
    references,
    findings: Array.from({ length: count }, (_, i) => ({
      stableKey: `same-key-${i}`, rule: 'seo-title-missing', category: 'seo',
      targetUrl: url(batch), sourceUrl: url(batch), severity: 'warning',
      title: `Suggestion ${batch}/${i}`, titleJa: `改善候補 ${batch}/${i}`,
      detail: `Detail ${batch}/${i}`, fix: `Fix ${batch}/${i}`, evidenceIds: [`ref-${i}`],
    })),
    seoAudit: { version: 1, pagesEvaluated: [url(batch)] },
    coverage: {
      complete: options.done || false, cancelled: false,
      pageLimitReached: !options.done, checkLimitReached: false,
      pagesFetched: 1, checksPerformed: 1, skipped: 0, unverified: 0, notes: [],
    },
    discovery: { version: 1, inventoryScope: 'batch', status: options.done ? 'complete' : 'limited', method: 'links+sitemaps', pages: [], sitemaps: [], excluded: [], notes: [] },
    continuation: cp,
  };
}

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
