import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { createUrlGrowthMonitor } from '../web/url-growth-state.js';
import { validateContinuation } from '../src/continuation.mjs';
import { validateConfig } from '../src/config.mjs';
import { app, config, report } from './helpers/ui-app.mjs';

function heldReport(sessionId) {
  const origin = new URL(config.startUrl).origin;
  const monitor = createUrlGrowthMonitor({ origin }), fetched = [], references = [];
  let source = config.startUrl, target;
  for (let step = 0; step < 12; step++) {
    target = new URL(new URL(source).pathname === '/product' ? '/compare' : '/product', origin);
    target.searchParams.set('return', new URL(source).pathname + new URL(source).search);
    const reference = { id: `actual-link-${step}`, kind: 'link', sourceUrl: source, targetUrl: target.href,
      raw: target.pathname + target.search, tag: 'a', attribute: 'href', text: 'Continue', line: 1, column: 1,
      snippet: `<a href="${target.pathname + target.search}">Continue</a>` };
    fetched.push(source); references.push(reference);
    monitor.observePage({ url: source, finalUrl: source, status: 200, parseState: 'complete', seo: { version: 1 } }, [reference]);
    if (monitor.snapshot().causes.length && monitor.matchUrl(target.href)) break;
    source = target.href;
  }
  assert.equal(monitor.snapshot().causes.length, 1, 'a connected served-link chain must justify the held fixture');
  const scan = report(sessionId, 1), pending = [target.href];
  scan.toolVersion = '0.6.17';
  scan.pages = fetched.map((url, i) => ({ url, finalUrl: url, title: 'Product or comparison', status: 200, parseState: 'complete', ids: [], referenceIds: [references[i].id], seo: { version: 1 } }));
  scan.references = references;
  scan.checks = fetched.map(url => ({ requestedUrl: url, finalUrl: url, status: 200, contentType: 'text/html', reason: null, outcome: 'ok', redirectChain: [] }));
  scan.seoAudit.pagesEvaluated = fetched;
  Object.assign(scan.coverage, { complete: false, pageLimitReached: false, pagesFetched: fetched.length, checksPerformed: fetched.length });
  scan.continuation = {
    ...scan.continuation, audited: fetched, pending, pendingResources: [], checkedResources: [], heldPageUrls: pending,
    growthExemptPageUrls: [], heldPageCount: 1, growthExemptPageCount: 0, runnablePendingCount: 0,
    urlGrowth: monitor.snapshot(), canContinue: false, discoveryComplete: false,
    counts: { audited: fetched.length, processedOther: 0, pending: 1, checkedResources: 0, known: fetched.length + 1 },
  };
  return scan;
}

function afterExplicitCheck(first) {
  const next = structuredClone(first), before = first.continuation, inspected = before.heldPageUrls[0];
  const remaining = `${new URL(config.startUrl).origin}/ordinary-next`;
  next.startedAt = '2026-12-02T00:02:00Z'; next.finishedAt = '2026-12-02T00:02:30Z';
  next.pages = [{ url: inspected, finalUrl: inspected, title: 'Product', status: 200, parseState: 'complete', ids: [], referenceIds: ['ordinary-next'], seo: { version: 1 } }];
  next.references = [{ id: 'ordinary-next', kind: 'link', sourceUrl: inspected, targetUrl: remaining, raw: '/ordinary-next', snippet: '<a href="/ordinary-next">Next</a>', text: 'Next', tag: 'a', attribute: 'href', line: 1, column: 1 }];
  next.checks = [{ requestedUrl: inspected, finalUrl: inspected, status: 200, contentType: 'text/html', reason: null, outcome: 'ok', redirectChain: [] }];
  next.seoAudit.pagesEvaluated = [inspected];
  Object.assign(next.coverage, { complete: false, pageLimitReached: true, pagesFetched: 1, checksPerformed: 1 });
  next.continuation = {
    ...before, batch: 2, audited: [...before.audited, inspected], pending: [remaining], heldPageUrls: [], growthExemptPageUrls: [remaining],
    heldPageCount: 0, growthExemptPageCount: 1, runnablePendingCount: 1, canContinue: true,
    counts: { ...before.counts, audited: before.counts.audited + 1, known: before.counts.known + 1 },
  };
  return next;
}

test('the live-runtime checkpoint export preserves held-only canContinue false and remains importable', async () => {
  const scan = heldReport('held-runtime-export'), cp = scan.continuation, ui = app();
  ui.state.report = scan;
  ui.state.runtimeProgress = ui.call('progressSummary', cp);
  ui.state.runtimeExport = async () => cp;
  const restored = await ui.call('latestCheckpoint', cp.sessionId);
  assert.equal(restored.canContinue, false);
  assert.equal(ui.call('canResumeSaved', restored), false);
  await ui.call('exportCheckpoint', cp.sessionId);
  const exported = JSON.parse(await ui.downloads[0].blob.text());
  assert.equal(exported.checkpoint.canContinue, false);
  assert.deepEqual(exported.checkpoint.heldPageUrls, cp.pending);
  assert.equal(validateContinuation(exported.checkpoint).canContinue, false);
});

test('a historical reproduced cause does not claim a current uninspected area after every hold is inspected', () => {
  const scan = heldReport('historical-cause'), cp = scan.continuation, ui = app();
  scan.continuation = { ...cp, audited: [...cp.audited, ...cp.pending], pending: [], heldPageUrls: [], heldPageCount: 0, runnablePendingCount: 0,
    canContinue: false, discoveryComplete: true, counts: { ...cp.counts, audited: cp.counts.known, pending: 0 } };
  scan.coverage.complete = true;
  const html = ui.call('renderGrowthSummary', scan, { actions: false });
  assert.match(html, /確認した記録を残しています/);
  assert.match(html, /現在保留しているURLはありません/);
  assert.doesNotMatch(html, /自動検査を終了しました。未確認の範囲があります/);
  assert.doesNotMatch(html, /data-growth-release/);
  assert.match(html, /actual|HTMLの取得元/, 'the earlier proof remains available');
});

test('the actual release button passes the hosted config flag and checks exactly one batch while normal work remains', async () => {
  const ui = app(), first = heldReport('release-one-batch'), next = afterExplicitCheck(first);
  await ui.call('saveCrawlBatch', first, config, true);
  await ui.call('openSession', first.continuation.sessionId);
  assert.match(ui.node('#report-content').innerHTML, /data-growth-release/);
  const payloads = [];
  ui.context.__execute = async payload => {
    payloads.push(payload);
    assert.equal(validateConfig(payload.current).releaseUrlGrowthHolds, true, 'hosted config validation must retain the explicit release');
    assert.equal(ui.state.autoRun, false, 'this action is one batch even when the saved preference is automatic');
    assert.equal(payload.continuation.canContinue, false);
    assert.equal(payload.continuation.heldPageCount, 1);
    if (payloads.length > 1) throw new Error('An extra automatic batch must not run after explicit release');
    return { report: next, cancelled: false, jobId: null };
  };
  ui.run('executeBatch = payload => __execute(payload);');
  await ui.click({ 'data-growth-release': first.continuation.sessionId });
  assert.equal(payloads.length, 1);
  assert.equal(ui.state.persistenceError, false);
  assert.equal(ui.state.sessions[0].latestBatch, 2);
  assert.equal(ui.state.sessions[0].canContinue, true, 'normal pending work remains saved after the single requested batch');
  assert.equal(ui.state.job.state, 'paused');
  const checkpoint = await ui.call('latestCheckpoint', first.continuation.sessionId);
  assert.deepEqual([...checkpoint.pending], next.continuation.pending);
});

test('one explicit held-URL batch preserves both automatic and manual continuation preferences', async () => {
  for (const automatic of [true, false]) {
    const ui = app(), first = heldReport(`release-preference-${automatic}`), next = afterExplicitCheck(first);
    await ui.call('saveCrawlBatch', first, config, automatic);
    await ui.call('openSession', first.continuation.sessionId);
    let runs = 0;
    ui.context.__execute = async () => { runs++; return { report: next, cancelled: false, jobId: null }; };
    ui.run('executeBatch = payload => __execute(payload);');
    await ui.click({ 'data-growth-release': first.continuation.sessionId });
    assert.equal(runs, 1);
    assert.equal(ui.state.sessions[0].autoContinue, automatic, `the ${automatic ? 'automatic' : 'manual'} preference must survive the temporary one-batch action`);
    const fresh = app(ui.database);
    await fresh.call('loadHistory');
    assert.equal(fresh.state.sessions[0].autoContinue, automatic);
  }
});

test('a reproduction limitation with zero causes stays visible and reaches AI export without dropping ordinary pending URLs', async () => {
  const ui = app(), scan = report('limited-proof', 1, 1), cp = scan.continuation;
  const pending = [...cp.pending], limitation = { reason: 'evidence-memory-budget', unretainedEdges: 8, byteBudget: 2 * 1024 * 1024 };
  Object.assign(cp, { pendingResources: [], checkedResources: [], heldPageUrls: [], growthExemptPageUrls: pending,
    heldPageCount: 0, growthExemptPageCount: pending.length, runnablePendingCount: pending.length,
    urlGrowth: { version: 1, causes: [], evidenceEdges: [], limitation } });
  cp.counts.checkedResources = 0;
  await ui.call('saveCrawlBatch', scan, config, true);
  await ui.call('openSession', cp.sessionId);
  assert.match(ui.node('#report-content').innerHTML, /リンク生成の再現確認が一部未完了/);
  assert.match(ui.node('#report-content').innerHTML, /8件（延べ）のリンク観測/);
  assert.match(ui.node('#report-content').innerHTML, /通常の検査は続け/);
  assert.equal(ui.call('canResumeSaved', ui.state.sessions[0]), true);
  assert.deepEqual([...(await ui.call('latestCheckpoint', cp.sessionId)).pending], pending);
  await ui.call('exportAiResults');
  const records = gunzipSync(Buffer.from(await ui.downloads[0].blob.arrayBuffer())).toString('utf8').trim().split('\n').map(JSON.parse);
  const context = records.find(record => record.type === 'inspection-context');
  assert.deepEqual(context.progress.urlGrowth.limitation, limitation);
  assert.equal(context.progress.urlGrowth.causes.length, 0);
  assert.equal(context.progress.heldPageCount, 0);
  assert.equal(context.progress.runnablePendingCount, pending.length);
  assert.equal(context.progress.counts.pending, pending.length);
  assert.equal(context.coverage.complete, false);
  const portable = await ui.call('portableReport'), fresh = app();
  await fresh.call('importReport', structuredClone(portable));
  assert.deepEqual([...(await fresh.call('latestCheckpoint', cp.sessionId)).pending], pending);
  assert.deepEqual(fresh.state.sessions[0].urlGrowth.limitation, limitation);
});
