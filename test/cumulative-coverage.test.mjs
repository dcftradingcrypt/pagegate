import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { scanSite } from '../src/crawler.mjs';
import { validateContinuation } from '../src/continuation.mjs';
import { IDBFactory } from 'fake-indexeddb';
import { openCrawlDatabase, storageTransaction } from '../web/session-store.js';
import { CHECKPOINT_JOURNAL_STORES, prepareCheckpointWrite, readJournalCheckpoint } from '../web/checkpoint-journal.js';
import { coverageComplete, gateExitCode, renderHtml, renderMarkdown, reportSummary, validateReport } from '../src/report.mjs';

test('a successful final batch preserves earlier robots refusals in full checkpoint and report completion', async t => {
  const hits = [];
  const server = http.createServer((request, response) => {
    hits.push(request.url);
    if (request.url === '/robots.txt') {
      response.writeHead(200, { 'Content-Type': 'text/plain' });
      response.end('User-agent: *\nDisallow: /blocked\n');
      return;
    }
    if (request.url === '/document.pdf') {
      response.writeHead(200, { 'Content-Type': 'application/pdf' });
      response.end('%PDF-1.4');
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(`<!doctype html><html lang="en"><head><title>${request.url}</title><meta name="description" content="Description of ${request.url}"><meta name="viewport" content="width=device-width"></head><body><h1>${request.url}</h1>${request.url === '/' ? '<a href="/blocked">Blocked</a><a href="/document.pdf">Document</a><a href="/good">Good</a>' : ''}</body></html>`);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const startUrl = `http://127.0.0.1:${server.address().port}/`;
  const config = { startUrl, basePath: '/', allowPrivate: true, respectRobots: true, discoverSitemaps: false, maxPages: 1, maxChecks: 20, concurrency: 1 };
  const reports = [];
  let continuation = null;
  for (let batch = 0; batch < 3; batch++) {
    const report = await scanSite(config, { continuation });
    reports.push(validateReport(report));
    continuation = JSON.parse(JSON.stringify(report.continuation));
  }
  const latest = reports.at(-1);
  assert.deepEqual(reports.map(report => report.continuation.unavailable), [0, 1, 1]);
  assert.deepEqual(reports.map(report => report.continuation.nonHtml), [0, 0, 1]);
  assert.equal(latest.coverage.complete, true, 'the final batch itself completed its checks');
  assert.equal(latest.continuation.discoveryComplete, true, 'the existing discovery/queue contract is unchanged');
  assert.equal(latest.continuation.canContinue, false);
  assert.deepEqual(latest.continuation.processedOther.map(item => [new URL(item.url).pathname, item.state, item.reason]), [
    ['/blocked', 'unavailable', 'robots-disallowed'], ['/document.pdf', 'not-html', 'non-html'],
  ]);
  const imported = validateContinuation({ ...latest.continuation, unavailable: 0, nonHtml: 0 });
  assert.equal(imported.unavailable, 1, 'validated full checkpoints derive counters from their actual URL states');
  assert.equal(imported.nonHtml, 1);
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  await storageTransaction(db, CHECKPOINT_JOURNAL_STORES, 'readwrite', (tx, controls) => {
    prepareCheckpointWrite(tx, controls, { checkpoint: latest.continuation });
  });
  const reopened = await readJournalCheckpoint(db, latest.continuation.sessionId);
  assert.equal(reopened.unavailable, 1, 'snapshot-only journal reload retains the small cumulative counters');
  assert.equal(reopened.nonHtml, 1);
  assert.deepEqual(hits.filter(path => path !== '/robots.txt'), ['/', '/document.pdf', '/good'], 'completed pages and the denied URL were not refetched');
  for (const report of [latest, (() => {
    const old = structuredClone(latest);
    delete old.continuation.unavailable; delete old.continuation.nonHtml;
    return old;
  })()]) {
    assert.equal(coverageComplete(report), false);
    assert.equal(gateExitCode(report), 2);
    assert.equal(reportSummary(report).complete, false);
    assert.equal(reportSummary(report).title, 'Checks are incomplete');
    for (const output of [renderHtml(report, { lang: 'ja' }), renderMarkdown(report, { lang: 'ja' })]) {
      assert.match(output, /確認できていない項目があります/);
    }
  }
});

function scan(progress) {
  return { schemaVersion: 1, kind: 'scan', startUrl: 'https://coverage.example/', config: {}, pages: [], checks: [], references: [], findings: [],
    coverage: { complete: true, unverified: 0, notes: [] }, ...progress };
}
const finished = { canContinue: false, discoveryComplete: true, batch: 3, counts: { audited: 2, processedOther: 1, pending: 0, known: 3 } };

test('report completion treats cumulative unavailable counts equally in full and compact records', () => {
  for (const field of ['continuation', 'crawlProgress']) {
    const incomplete = scan({ [field]: { ...finished, unavailable: 1 } });
    assert.equal(coverageComplete(incomplete), false);
    assert.equal(gateExitCode(incomplete), 2);
    const complete = scan({ [field]: { ...finished, unavailable: 0, nonHtml: 1 } });
    assert.equal(coverageComplete(complete), true, 'a confirmed non-HTML response is not an unavailable page');
    assert.equal(gateExitCode(complete), 0);
    const comparison = { schemaVersion: 1, kind: 'comparison', baseline: incomplete, current: complete, delta: { added: [], existing: [], resolved: [], notRechecked: [] } };
    assert.equal(coverageComplete(comparison), false, 'comparison coverage includes the baseline');
    assert.equal(gateExitCode(comparison), 2);
    incomplete.findings.push({ severity: 'error' });
    assert.equal(gateExitCode(incomplete), 1, 'confirmed errors retain their existing gate priority');
  }
});

test('legacy full checkpoints distinguish unavailable records from other completed roles', () => {
  const records = [
    { url: 'https://coverage.example/manual.pdf', state: 'not-html', reason: 'non-html' },
    { url: 'https://coverage.example/old', state: 'redirect-alias', reason: 'Audited as https://coverage.example/new' },
  ];
  const report = scan({ continuation: { ...finished, processedOther: records } });
  assert.equal(coverageComplete(report), true);
  assert.equal(gateExitCode(report), 0);
  records.push({ url: 'https://coverage.example/blocked', state: 'unavailable', reason: 'robots-disallowed' });
  assert.equal(coverageComplete(report), false);
  assert.equal(gateExitCode(report), 2);
});
