import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { scanSite, createCrawlSession } from '../src/crawler.mjs';
import { exportAiFindings } from '../web/ai-findings-export.js';
import { crawlIntegrity, unavailablePageCount } from '../web/crawl-integrity.js';
import { app } from './helpers/ui-app.mjs';

test('full and delta results retain an earlier robots-blocked page after the final successful batch', async t => {
  let origin;
  const hits = new Map();
  const server = http.createServer((request, response) => {
    hits.set(request.url, (hits.get(request.url) || 0) + 1);
    if (request.url === '/robots.txt') {
      response.writeHead(200, { 'Content-Type': 'text/plain' });
      response.end('User-agent: *\nDisallow: /blocked\n');
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(`<!doctype html><html lang="en"><head><title>Coverage fixture ${request.url}</title><meta name="description" content="The coverage fixture at ${request.url} demonstrates saved inspection results across separate batches."><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="canonical" href="${origin}${request.url}"></head><body><main><h1>Coverage fixture ${request.url}</h1>${request.url === '/' ? '<a href="/blocked">Blocked page</a><a href="/good">Good page</a>' : '<p>The final page can be inspected successfully.</p>'}</main></body></html>`);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  origin = `http://127.0.0.1:${server.address().port}`;
  const config = { startUrl: `${origin}/`, basePath: '/', allowPrivate: true, respectRobots: true, discoverSitemaps: false, maxPages: 1, maxChecks: 25, concurrency: 1 };

  async function inspect(checkpointMode) {
    const reports = [], session = checkpointMode === 'delta' ? createCrawlSession(config) : null;
    let continuation = null;
    do {
      assert.ok(reports.length < 4, 'the fixture finishes in three batches');
      const report = await scanSite(config, { checkpointMode, ...(session ? { session } : { continuation }) });
      reports.push(report);
      continuation = report.continuation ?? report.crawlProgress;
    } while (continuation.canContinue);
    assert.equal(reports.length, 3);
    assert.equal(reports.at(-1).pages[0].url, `${origin}/good`);
    assert.equal(reports.at(-1).coverage.complete, true, 'only the final batch is complete');
    assert.equal(continuation.discoveryComplete, true, 'discovery completion keeps its existing meaning');
    return reports;
  }

  const full = await inspect('full'), delta = await inspect('delta');
  assert.equal(hits.get('/blocked'), undefined, 'the blocked page was never fetched');
  assert.equal(full.at(-1).continuation.processedOther.find(row => row.url === `${origin}/blocked`).state, 'unavailable');
  const earlierFull = structuredClone(full);
  // Old full checkpoints omitted the small counters. Their terminal URL
  // records still carry the unavailable state and remain valid input.
  for (const report of earlierFull) {
    delete report.continuation.unavailable;
    delete report.continuation.nonHtml;
  }

  for (const [label, reports] of [['current full', full], ['older full', earlierFull], ['delta', delta]]) {
    const last = reports.at(-1), progress = last.continuation ?? last.crawlProgress, ui = app();
    ui.call('setReport', last);
    assert.equal(ui.call('hasIncompleteCoverage'), true, label);
    assert.equal(ui.call('verdict').title, ui.call('t', 'incompleteTitle'), label);
    assert.match(ui.node('#report-content').innerHTML, /HTML・SEOの検査を完了できなかったURLが1件/u, label);
    assert.equal(crawlIntegrity(last).unavailable, 1, label);
    assert.equal(progress.counts.pending, 0, label);
    assert.equal(progress.discoveryComplete, true, label);

    const exported = await exportAiFindings({
      sessionId: progress.sessionId, startUrl: last.startUrl,
      batches: reports.map((report, i) => ({ batch: i + 1, findings: report.findings.length })),
      readBatch: async batch => reports[batch - 1],
    });
    const records = gunzipSync(Buffer.from(await exported.blob.arrayBuffer())).toString('utf8').trim().split('\n').map(line => JSON.parse(line));
    const latest = records.filter(record => record.type === 'inspection-context').at(-1);
    assert.equal(exported.summary.scannedBatches, 3, label);
    assert.equal(latest.progress.unavailable, 1, label);
    assert.equal(latest.progress.discoveryComplete, true, label);
    assert.equal(exported.summary.crawlComplete, false, label);
    assert.equal(records.at(-1).crawlComplete, false, label);
    assert.equal(records.at(-1).complete, false, label);
  }
});

test('the legacy fallback counts unavailable pages without treating files or redirect aliases as failed HTML', () => {
  assert.equal(unavailablePageCount({ processedOther: [{ state: 'not-html' }, { state: 'redirect-alias' }] }), 0);
  assert.equal(unavailablePageCount({ processedOther: [{ state: 'unavailable' }, { state: 'not-html' }, { state: 'unavailable' }] }), 2);
  const summary = { unavailable: 1 };
  Object.defineProperty(summary, 'processedOther', { get() { throw new Error('Compact summaries must not traverse the URL ledger'); } });
  assert.equal(unavailablePageCount(summary), 1);
});
