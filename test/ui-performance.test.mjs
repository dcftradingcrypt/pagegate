import test from 'node:test';
import assert from 'node:assert/strict';
import { app, config, report } from './helpers/ui-app.mjs';

test('a burst of request progress preserves the Stop control and renders the latest counts once', async () => {
  const ui = app(), timers = new Map();let nextTimer = 0, writes = 0, html = '';
  ui.context.setTimeout = fn => { const id = ++nextTimer; timers.set(id, fn); return id; };
  ui.context.clearTimeout = id => timers.delete(id);
  ui.run('Date.now = () => 1000;');
  Object.defineProperty(ui.node('#progress-panel'), 'innerHTML', { get: () => html, set: value => { writes++; html = value; } });
  ui.state.running = true;
  ui.state.job = {state:'running',phase:'checking',progress:{checksPerformed:0,discoveredPages:1,auditedPages:0}};
  ui.call('renderProgress');
  for(let count = 1; count <= 5000; count++) {
    ui.state.job = {state:'running',phase:count % 2 ? 'crawling' : 'checking',progress:{checksPerformed:count,discoveredPages:5001,auditedPages:count,url:`https://example.com/${count}`}};
    ui.call('scheduleProgressRender');
  }
  assert.equal(timers.size, 1, 'only one trailing update waits for the entire burst');
  assert.equal(writes, 1, 'the existing Stop button stays attached during request notifications');
  const flush = [...timers.values()][0];timers.clear();flush();
  assert.equal(writes, 1, 'equivalent internal crawl phases do not replace the controls');
  assert.equal(ui.node('#progress-requests').textContent, '5,000');
  assert.equal(ui.node('#progress-audited').textContent, '5,000');
  assert.equal(ui.node('#progress-url').textContent, 'https://example.com/5000');

  ui.call('scheduleProgressRender');
  let aborted = false;ui.state.hostedController = {abort() { aborted = true; }};
  await ui.call('cancelScan');
  assert.ok(aborted, 'Stop aborts immediately, independently of the display timer');
  assert.equal(timers.size, 0);
  assert.equal(ui.state.cancelling, true);
  assert.match(html, /data-cancel disabled/);
  assert.equal(writes, 2, 'the explicit stop transition updates the control immediately');
});

test('opening a large saved result reads evidence without rebuilding the URL ledger', async t => {
  const ui = app(), scan = report('lazy-large-ledger', 1, 3);
  const audited = 100000, pending = 50000;
  scan.continuation.audited = Array.from({length:audited}, (_, i) => `https://example.com/a/${i}`);
  scan.continuation.pending = Array.from({length:pending}, (_, i) => `https://example.com/p/${i}`);
  scan.continuation.counts = {audited,processedOther:0,pending,known:audited+pending};
  await ui.call('saveCrawlBatch', scan, config, true);
  const fresh = app(ui.database), db = await fresh.call('openHistoryDb');t.after(() => db.close());
  const transaction = db.transaction.bind(db), opened = [];
  db.transaction = (stores, ...args) => { opened.push(...(Array.isArray(stores) ? stores : [stores]));return transaction(stores, ...args); };
  await fresh.call('loadHistory');
  await fresh.call('openSession', 'lazy-large-ledger');
  assert.ok(!opened.some(name => name.startsWith('crawlCheckpoint')), 'findings do not require any checkpoint store');
  assert.equal(fresh.state.coverageCheckpoint, null);
  assert.equal(fresh.state.coverageModelCache, null, 'the hidden URL inventory has not been constructed');
  assert.equal(fresh.call('sessionFindingStats').improvements, 3);
  assert.match(fresh.node('#report-content').innerHTML, /100,000/);
  assert.match(fresh.node('#report-content').innerHTML, /50,000/);

  await fresh.call('openCoverage');
  assert.equal(fresh.state.coverageCheckpoint.pending.length, pending);
  assert.equal(fresh.call('coverageModel').summary.counts.pending, pending);
  assert.ok(opened.some(name => name.startsWith('crawlCheckpoint')), 'the explicit URL action loads the complete saved queue');
});
