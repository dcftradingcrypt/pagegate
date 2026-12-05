import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { scanSite } from '../src/crawler.mjs';
import { app } from './helpers/ui-app.mjs';

test('progress counts performed URL checks separately from skipped external link records', async t => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<html><head><title>One inspected page</title></head><body>${Array.from({length: 20}, (_, i) => `<a href="https://external.example/page-${i}">External ${i}</a>`).join('')}</body></html>`);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  let progress;
  await scanSite({ startUrl: `http://127.0.0.1:${server.address().port}/`, allowPrivate: true, checkExternal: false, respectRobots: false, discoverSitemaps: false }, { onProgress: value => { progress = value; } });
  assert.equal(progress.checks, 21, 'the inventory includes 20 explicitly skipped external URLs');
  assert.equal(progress.checksPerformed, 1, 'only the entry URL was checked');
  const ui = app();
  ui.state.running = true;
  ui.state.job = { state: 'running', progress };
  ui.call('renderProgress');
  const html = ui.node('#progress-panel').innerHTML;
  assert.match(html, /<strong id="progress-requests">1<\/strong><span>今回の応答確認（再利用を含む）<\/span>/u);
  assert.doesNotMatch(html, /<strong>21<\/strong>/u);
  assert.match(html, /前回からの続き/u);
});

test('automatic checking continues when a failed pending sitemap is replaced without changing queue length', async t => {
  let origin, resumed = false;
  const hits = new Map();
  const server = http.createServer((req, res) => {
    hits.set(req.url, (hits.get(req.url) || 0) + 1);
    if (req.url === '/robots.txt') {
      res.end(`User-agent: *\nAllow: /\nSitemap: ${origin}/${resumed ? 'new' : 'old'}.xml\n`);
    } else if (req.url === '/old.xml') {
      res.writeHead(503); res.end('Unavailable');
    } else if (req.url === '/new.xml') {
      res.writeHead(200, { 'Content-Type': 'application/xml' });
      res.end(`<urlset><url><loc>${origin}/real-page/</loc></url></urlset>`);
    } else if (req.url === '/sitemap.xml') {
      res.writeHead(404); res.end();
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html><html lang="en"><head><title>${req.url}</title></head><body><h1>${req.url}</h1></body></html>`);
    }
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  origin = `http://127.0.0.1:${server.address().port}`;
  const current = { startUrl: `${origin}/`, basePath: '/', allowPrivate: true, maxPages: 1, maxChecks: 1, concurrency: 1 };
  const first = await scanSite(current);
  assert.deepEqual(first.continuation.pendingSitemaps, [`${origin}/old.xml`]);
  resumed = true;

  const ui = app(), resumedReports = [];
  await ui.call('saveCrawlBatch', first, current, true);
  ui.context.__runRealBatch = async payload => {
    assert.ok(resumedReports.length < 6, 'the automatic runner must reach the newly discovered page');
    const report = await scanSite(payload.current, { continuation: payload.continuation });
    resumedReports.push(report);
    return { report, cancelled: false, jobId: null };
  };
  ui.run('executeBatch = payload => __runRealBatch(payload);');
  await ui.call('beginScan', { current, baseline: null, continuation: first.continuation }, true);

  const swapped = resumedReports[0].continuation;
  assert.deepEqual(swapped.pendingSitemaps, [`${origin}/new.xml`]);
  for (const key of ['audited', 'processedOther', 'pending', 'pendingSitemaps']) {
    assert.equal(swapped[key].length, first.continuation[key].length, `${key} has the same size after the sitemap swap`);
  }
  assert.equal(swapped.reviewedSitemaps.length, first.continuation.reviewedSitemaps.length + 1, 'the failed sitemap is now recorded as attempted');
  assert.ok(swapped.reviewedSitemaps.includes(`${origin}/old.xml`));
  assert.notEqual(ui.call('checkpointSignature', swapped), ui.call('checkpointSignature', first.continuation));
  assert.ok(resumedReports.length > 1, 'a changed sitemap identity must not be treated as no progress');
  assert.equal(resumedReports.at(-1).continuation.canContinue, false);
  assert.equal(resumedReports.at(-1).continuation.counts.audited, 2);
  assert.equal(hits.get('/'), 1, 'the completed entry must not be fetched again');
  assert.equal(hits.get('/real-page/'), 1);
  assert.equal(ui.state.running, false);
  assert.notEqual(ui.state.pauseReason, ui.call('t', 'sessionNoProgress'));
});
