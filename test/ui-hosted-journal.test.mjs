import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHostedAssets } from '../scripts/build-hosted.mjs';
import { createWorker } from '../hosted/worker.mjs';
import { readJournalCheckpoint } from '../web/checkpoint-journal.js';
import { app } from './helpers/ui-app.mjs';

// Exercise the shipped browser bundle, its Worker transport, the real UI batch
// loop and IndexedDB journal together. Only the upstream website is synthetic.
const assets = await buildHostedAssets();
const service = 'https://pagegate-test.chatgpt.site';
const target = 'https://example.com';
let runnerSequence = 0;
const html = (name, body = '') => `<!doctype html><html lang="en"><head><title>${name}</title></head><body><h1>${name}</h1>${body}</body></html>`;

async function fixture() {
  const hits = new Map();
  const worker = createWorker({}, { fetchImpl: async url => {
    const path = new URL(url).pathname;
    hits.set(path, (hits.get(path) || 0) + 1);
    if (path === '/robots.txt') return new Response('User-agent: *\nAllow: /', { headers: { 'Content-Type': 'text/plain' } });
    const body = path === '/' ? html('Home', '<a href="/a/">A</a><a href="/b/">B</a><img src="/missing/pixel.png" alt="Logo">')
      : path === '/missing/pixel.png' ? html('Resource fallback', '<a href="next/">Next</a>')
      : html(path, '<img src="/missing/pixel.png" alt="Logo">');
    return new Response(body, { headers: { 'Content-Type': 'text/html' } });
  } });
  const originalFetch = globalThis.fetch;
  let runner;
  try {
    globalThis.fetch = (path, options) => {
      assert.equal(path, '/api/fetch');
      return worker.fetch(new Request(`${service}${path}`, { ...options, headers: { ...options.headers, Origin: service } }));
    };
    // Each bundle import captures this fixture's transport exactly once.
    runner = await import(`data:text/javascript;base64,${Buffer.from(assets['/runner.js'].body).toString('base64')}#${++runnerSequence}`);
  } finally { globalThis.fetch = originalFetch; }
  const ui = app(), calls = { created: 0, batches: 0, exported: 0, sessions: new Set(), modes: [] };
  ui.context.__shippedRunner = {
    async createHostedCrawlSession(...args) { calls.created++; return runner.createHostedCrawlSession(...args); },
    async runHostedCheck(payload, options) {
      calls.batches++; calls.sessions.add(options.session);
      assert.equal(payload.continuation, null, 'a live batch must not receive a copied full frontier');
      assert.equal(options.checkpointMode, 'delta');calls.modes.push(options.checkpointMode);
      return runner.runHostedCheck(payload, options);
    },
    exportHostedCrawlCheckpoint(session) { calls.exported++; return runner.exportHostedCrawlCheckpoint(session); },
  };
  ui.run('hostedRunnerPromise = Promise.resolve(__shippedRunner);');
  const current = { startUrl: `${target}/`, basePath: '/', maxPages: 1, maxChecks: 25, concurrency: 1, discoverSitemaps: false };
  return { ui, calls, hits, current };
}

test('the shipped hosted runner completes typed batches and journals exact state without materializing every frontier', async () => {
  const { ui, calls, hits, current } = await fixture();
  await ui.call('beginScan', { current, baseline: null }, true);
  assert.equal(ui.state.persistenceError, false, ui.state.pauseReason);
  assert.equal(ui.state.job.state, 'done', ui.state.pauseReason);
  assert.equal(calls.created, 1);
  assert.equal(calls.sessions.size, 1, 'all automatic batches must reuse one private frontier');
  assert.ok(calls.batches >= 3 && calls.batches <= 4);
  assert.equal(calls.exported, 0, 'opening the finished result does not materialize a full checkpoint');
  assert.equal(ui.state.report.continuation, undefined);
  assert.equal(ui.state.pendingSave, null);
  const progress = ui.call('progressOf', ui.state.report), db = await ui.call('openHistoryDb');
  const restored = await readJournalCheckpoint(db, progress.sessionId);
  assert.deepEqual([...restored.audited].sort(), [`${target}/`, `${target}/a/`, `${target}/b/`]);
  assert.deepEqual(restored.pending, []);
  assert.deepEqual(restored.checkedResources, [`${target}/missing/pixel.png`]);
  assert.equal(restored.counts.known, 4);
  assert.equal(hits.get('/missing/pixel.png'), 1);
  assert.equal([...hits.keys()].some(path => path.includes('/next/')), false, 'HTML returned for an image cannot create a navigation tree');
  for (const path of ['/', '/a/', '/b/']) assert.equal(hits.get(path), 1, 'completed pages are never refetched between batches');
  assert.equal(await ui.call('databaseGet', 'crawlCheckpoints', progress.sessionId), undefined);
  assert.equal((await ui.call('databaseGet', 'crawlSessions', progress.sessionId)).savedBatchCount, progress.batch);
  await ui.call('openCoverage');
  const resource = ui.call('coverageModel').rows.find(row=>row.url===`${target}/missing/pixel.png`);
  assert.equal(resource.state,'checked-resource');assert.equal(resource.role,'resource');assert.equal(resource.group,'outside');
  assert.equal(ui.call('crawlViewModel').indexed.get(resource.url).state,'checked-resource');

  const fresh = app(ui.database);
  await fresh.call('loadHistory');
  await fresh.call('restoreSession');
  assert.equal(fresh.state.coverageCheckpoint, null, 'restoring findings leaves the URL ledger unloaded');
  await fresh.call('openCoverage');
  assert.equal(fresh.state.coverageCheckpoint.batch, progress.batch);
  assert.equal(fresh.state.coverageCheckpoint.counts.audited, 3);
  assert.equal(fresh.call('sessionFindingStats').missing, 0);
  assert.equal(fresh.call('coverageModel').rows.find(row=>row.url===resource.url).state,'checked-resource');
});

test('an imported noncanonical checkpoint is normalized once before subsequent delta commits', async () => {
  const { ui, calls, hits, current } = await fixture();
  const checkpoint={version:1,sessionId:'normalized-import',batch:7,startUrl:current.startUrl,origin:target,basePath:'/',audited:[`${target}/#top`,`${target}/`],processedOther:[],pending:[`${target}/a/#fragment`,`${target}/a/`,`${target}/b/`],pendingSitemaps:[],reviewedSitemaps:[],discoveryIssues:[],counts:{audited:2,processedOther:0,pending:3,known:5},canContinue:true,discoveryComplete:false};
  await ui.call('beginScan',{current,baseline:null,continuation:checkpoint},true);
  assert.equal(ui.state.persistenceError,false,ui.state.pauseReason);
  assert.equal(ui.state.job.state,'done',ui.state.pauseReason);
  assert.deepEqual(calls.modes,['delta','delta'],'the crawler, not every UI resume, detects the required normalization snapshot');
  const db=await ui.call('openHistoryDb'),saved=await readJournalCheckpoint(db,checkpoint.sessionId);
  assert.deepEqual([...saved.audited].sort(),[`${target}/`,`${target}/a/`,`${target}/b/`]);
  assert.equal(saved.counts.pending,0);assert.equal(saved.counts.known,4);
  assert.equal(hits.get('/'),undefined,'already audited entry is not refetched');
  const head=await ui.call('databaseGet','crawlCheckpointHeads',checkpoint.sessionId);
  assert.equal(head.base.batch,8,'the first resumed batch provides one normalized snapshot');
  assert.ok(await ui.call('databaseGet','crawlCheckpointDeltas',[checkpoint.sessionId,9]));
});

test('a real delta save failure retains findings through browsing, recovery export, retry and resume', async () => {
  const { ui, calls, hits, current } = await fixture();
  ui.run(`
    const originalTransaction = storageTransaction;
    let failBatchTwo = true;
    storageTransaction = (...args) => {
      if (failBatchTwo && args[2] === 'readwrite' && Array.isArray(args[1]) && args[1].includes('crawlBatches') && progressOf(currentScan())?.batch === 2) {
        failBatchTwo = false;
        const error = new Error('Synthetic storage failure'); error.code = 'PAGEGATE_STORAGE_TIMEOUT';
        return Promise.reject(error);
      }
      return originalTransaction(...args);
    };
  `);
  await ui.call('beginScan', { current, baseline: null }, true);
  assert.equal(ui.state.persistenceError, true);
  assert.equal(calls.batches, 2);
  const pending = ui.state.pendingSave, id = ui.call('progressOf', pending.report).sessionId;
  assert.equal(ui.call('progressOf', pending.report).batch, 2);
  const savedBefore = await readJournalCheckpoint(await ui.call('openHistoryDb'), id);
  assert.equal(savedBefore.batch, 1);
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, 2]), undefined);
  await ui.call('openSavedBatch', id, 1);
  assert.equal(ui.call('progressOf', ui.state.report).batch, 1);
  assert.equal(ui.state.pendingSave, pending, 'browsing must not replace unsaved evidence');
  await ui.call('exportCurrentBatch');
  const exported = JSON.parse(await ui.downloads.at(-1).blob.text());
  assert.equal(exported.crawlProgress.batch, 2);
  assert.equal(exported.savedCrawl.checkpoint.batch, 2);
  assert.deepEqual(exported.findings, pending.report.findings);
  const requestsBeforeRetry = JSON.stringify([...hits]);
  await ui.call('retryCurrentSave');
  assert.equal(JSON.stringify([...hits]), requestsBeforeRetry, 'retry saves the same result without fetching it again');
  assert.equal(ui.state.pendingSave, null);
  assert.equal(ui.state.persistenceError, false);
  assert.deepEqual((await ui.call('databaseGet', 'crawlBatches', [id, 2])).report.findings, pending.report.findings);
  await ui.call('resumeSession', id);
  assert.equal(ui.state.job.state, 'done', ui.state.pauseReason);
  const completed = await readJournalCheckpoint(await ui.call('openHistoryDb'), id);
  assert.equal(completed.counts.audited, 3);
  assert.equal(completed.counts.pending, 0);
  assert.equal(calls.created, 2, 'an explicit resume reconstructs once, automatic continuation reuses that session');
  for (const path of ['/', '/a/', '/b/']) assert.equal(hits.get(path), 1);
});

test('the hosted build fingerprints the journal and its storage dependency together', () => {
  const journalPath = Object.keys(assets).find(key => /^\/checkpoint-journal\.[a-f0-9]+\.js$/.test(key));
  assert.ok(journalPath);
  const dependency = assets[journalPath].body.match(/from '\.\/(session-store\.[a-f0-9]+\.js)'/);
  assert.ok(dependency, 'the journal cannot import a stale unversioned storage schema');
  assert.ok(assets[`/${dependency[1]}`]);
  const chunksDependency = assets[journalPath].body.match(/from '\.\/(checkpoint-chunks\.[a-f0-9]+\.js)'/);
  assert.ok(chunksDependency, 'the journal fingerprints its chunk-storage dependency');
  const chunks = assets[`/${chunksDependency[1]}`];
  assert.ok(chunks);
  const chunksStoreDependency = chunks.body.match(/from '\.\/(session-store\.[a-f0-9]+\.js)'/);
  assert.ok(chunksStoreDependency, 'chunk storage cannot import a stale unversioned schema');
  assert.equal(chunksStoreDependency[1], dependency[1]);
  assert.ok(assets['/app.js'].body.includes(`'./${journalPath.slice(1)}'`));
});
