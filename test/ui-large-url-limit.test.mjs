import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHostedAssets } from '../scripts/build-hosted.mjs';
import { createWorker } from '../hosted/worker.mjs';
import { readJournalCheckpoint } from '../web/checkpoint-journal.js';
import { app } from './helpers/ui-app.mjs';

const target = 'https://example.com';
const service = 'https://pagegate-test.chatgpt.site';
const formerLimit = 1_000_000;
const historicalCount = formerLimit - 3;
const sessionId = 'cross-former-url-limit';
const html = (name, body = '') => `<!doctype html><html lang="en"><head><title>${name}</title></head><body><h1>${name}</h1>${body}</body></html>`;
const historicalUrl = index => index === 0 ? `${target}/` : `${target}/old-${index}/`;

// Keep the real lifetime boundary in this regression. A small mocked limit
// would miss independently hard-coded caps in the UI's saved journal.
test('the shipped hosted UI saves a batch crossing one million identities and resumes its complete journal', async t => {
  const assets = await buildHostedAssets(), hits = new Map();
  const worker = createWorker({}, { fetchImpl: async url => {
    const path = new URL(url).pathname;
    hits.set(path, (hits.get(path) || 0) + 1);
    if (path === '/robots.txt') return new Response('User-agent: *\nAllow: /', { headers: { 'Content-Type': 'text/plain' } });
    if (path === '/redirect/') return new Response(null, { status: 301, headers: { Location: `${target}/destination/` } });
    const body = path === '/destination/'
      ? '<a href="/new-one/">One</a><a href="/new-two/">Two</a><a href="/old-42/">Already audited</a>'
      : path === '/new-one/' ? '<a href="/new-two/">Two again</a><a href="/destination/">Already audited destination</a>' : '';
    return new Response(html(path, body), { headers: { 'Content-Type': 'text/html' } });
  } });
  const originalFetch = globalThis.fetch;
  let runner;
  try {
    globalThis.fetch = (path, options) => {
      assert.equal(path, '/api/fetch');
      return worker.fetch(new Request(`${service}${path}`, { ...options, headers: { ...options.headers, Origin: service } }));
    };
    runner = await import(`data:text/javascript;base64,${Buffer.from(assets['/runner.js'].body).toString('base64')}#large-url-limit`);
  } finally { globalThis.fetch = originalFetch; }

  const calls = { created: 0, exported: 0, modes: [], deltaBytes: [] };
  const attachRunner = (ui, { stopAfter = Infinity } = {}) => {
    let batches = 0;
    ui.context.__shippedRunner = {
      createHostedCrawlSession(...args) { calls.created++; return runner.createHostedCrawlSession(...args); },
      async runHostedCheck(payload, options) {
        assert.equal(payload.continuation, null, 'automatic batches reuse the private live queue');
        calls.modes.push(options.checkpointMode);
        const report = await runner.runHostedCheck(payload, options);
        if (report.continuationDelta) calls.deltaBytes.push(JSON.stringify(report.continuationDelta).length);
        if (++batches === stopAfter) ui.state.stopRequested = true;
        return report;
      },
      exportHostedCrawlCheckpoint(session) { calls.exported++; return runner.exportHostedCrawlCheckpoint(session); },
    };
    ui.run('hostedRunnerPromise = Promise.resolve(__shippedRunner);');
  };
  const current = { startUrl: `${target}/`, basePath: '/', maxPages: 1, maxChecks: 25, concurrency: 1, discoverSitemaps: false };
  let ui = app();
  attachRunner(ui, { stopAfter: 2 });
  let checkpoint = {
    version: 1, sessionId, batch: 7, startUrl: current.startUrl, origin: target, basePath: '/',
    audited: Array.from({ length: historicalCount }, (_, index) => historicalUrl(index)), processedOther: [],
    pending: ['/before/', '/redirect/', '/tail/'].map(path => `${target}${path}`),
    pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [],
    counts: { audited: historicalCount, processedOther: 0, pending: 3, known: formerLimit },
    discoveryComplete: false, canContinue: true,
  };
  await ui.call('beginScan', { current, baseline: null, continuation: checkpoint }, true);
  checkpoint = null;
  assert.notEqual(ui.state.job.state, 'error', ui.state.pauseReason);
  assert.equal(ui.state.persistenceError, false, ui.state.pauseReason);
  assert.deepEqual(calls.modes, ['delta', 'delta']);
  assert.equal(calls.created, 1);
  assert.equal(calls.exported, 0, 'saving and opening results must not export the full identity set');
  assert.equal(ui.state.pendingSave, null);
  assert.equal(hits.get('/before/'), 1);
  assert.equal(hits.get('/redirect/'), 1);
  assert.equal(hits.get('/destination/'), 1);
  assert.equal(hits.get('/tail/'), undefined, 'the pause leaves the next page unfetched');

  const db = await ui.call('openHistoryDb');
  t.after(() => db.close());
  const before = await ui.call('databaseGet', 'crawlBatches', [sessionId, 8]);
  const boundary = await ui.call('databaseGet', 'crawlBatches', [sessionId, 9]);
  assert.equal(before.report.pages[0].url, `${target}/before/`);
  assert.equal(boundary.report.pages[0].finalUrl, `${target}/destination/`);
  assert.ok(boundary.report.findings.length > 0, 'the just-fetched batch keeps its SEO evidence');
  assert.equal(boundary.report.continuation, undefined, 'saved reports never contain duplicated lifetime URL arrays');
  assert.equal(boundary.report.continuationDelta, undefined);
  assert.ok(await ui.call('databaseGet', 'crawlCheckpointDeltas', [sessionId, 9]));

  let saved = await readJournalCheckpoint(db, sessionId);
  assert.equal(saved.batch, 9);
  assert.equal(saved.counts.known, formerLimit + 3);
  assert.equal(saved.audited.length, historicalCount + 2);
  assert.ok(saved.audited.every((url, index) => index >= historicalCount || url === historicalUrl(index)), 'every previously completed URL survives unchanged');
  assert.deepEqual(saved.audited.slice(historicalCount), [`${target}/before/`, `${target}/destination/`]);
  assert.deepEqual(saved.processedOther, [{ url: `${target}/redirect/`, state: 'redirect-alias', reason: `Audited as ${target}/destination/` }]);
  assert.deepEqual(saved.pending, ['/tail/', '/new-one/', '/new-two/'].map(path => `${target}${path}`), 'new discoveries remain in the queue above the former cap');
  assert.deepEqual(saved.discoveryIssues, []);
  saved = null;

  // A new UI has no live crawler or exported checkpoint. Its Resume button
  // must reconstruct the saved journal, including the above-limit delta.
  const database = ui.database;
  ui.state.crawlRuntime = null;
  ui.state.runtimeExport = null;
  ui = null;
  const fresh = app(database);
  attachRunner(fresh);
  await fresh.call('loadHistory');
  await fresh.call('resumeSession', sessionId);
  const freshDb = await fresh.call('openHistoryDb');
  t.after(() => freshDb.close());
  assert.equal(fresh.state.job.state, 'done', fresh.state.pauseReason);
  assert.equal(fresh.state.persistenceError, false, fresh.state.pauseReason);
  assert.equal(calls.created, 2);
  assert.deepEqual(calls.modes, ['delta', 'delta', 'delta', 'delta', 'delta']);
  assert.ok(calls.deltaBytes.every(size => size < 10_000), 'automatic saves stay proportional to the batch, not historical URL count');
  assert.equal(calls.exported, 0);
  assert.equal((await fresh.call('databaseGet', 'crawlCheckpointHeads', sessionId)).base.batch, 7, 'resuming a canonical ledger retains its existing baseline instead of copying a new full snapshot');
  for (const path of ['/before/', '/redirect/', '/destination/', '/tail/', '/new-one/', '/new-two/']) assert.equal(hits.get(path), 1, `${path} must be fetched only once across pause and resume`);
  assert.equal(hits.has('/'), false);
  assert.equal(hits.has('/old-42/'), false);
  assert.equal([...hits.keys()].some(path => path.startsWith('/old-')), false, 'none of the million historical pages is fetched again');

  const completed = await readJournalCheckpoint(db, sessionId);
  assert.equal(completed.batch, 12);
  assert.equal(completed.counts.known, formerLimit + 3);
  assert.equal(completed.audited.length, formerLimit + 2, 'an individual identity list may also cross the former cap');
  assert.ok(completed.audited.every((url, index) => index >= historicalCount || url === historicalUrl(index)));
  assert.deepEqual(completed.pending, []);
  assert.equal(completed.processedOther.length, 1);
  assert.equal(completed.canContinue, false);
  assert.equal(completed.discoveryComplete, true);
  assert.deepEqual(completed.discoveryIssues, []);
  assert.ok(await fresh.call('databaseGet', 'crawlBatches', [sessionId, 8]), 'the older report survives the resume');
  assert.ok(await fresh.call('databaseGet', 'crawlBatches', [sessionId, 9]), 'the boundary report remains available');
});
