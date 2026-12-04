import assert from 'node:assert/strict';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { app, config, report } from './helpers/ui-app.mjs';
import { createInspectionPolicy, classifyInspectionUrl, newInspectionGroup, selectInspectionGroup, updateInspectionGroup } from '../web/inspection-plan.js';
import { crawlDetailRow, crawlDetailRows, crawlSettings, inspectCrawlUrl } from '../web/crawl-details.js';
import { diagnoseCoverage } from '../web/coverage-diagnosis.js';
import { exportAiFindings } from '../web/ai-findings-export.js';

const url = path => `https://example.com/${path}`;
function diagnosticReport(sessionId = 'diagnostic-ui', { findings = 0 } = {}) {
  const scan = report(sessionId, 1, findings, { done: true });
  const startUrl = url('blog/'), policy = createInspectionPolicy(startUrl);
  const catalog = n => url(`catalog/p${n}.html`);
  let group = newInspectionGroup(classifyInspectionUrl(catalog(1), policy), catalog(1));
  for (const n of [2, 3, 4]) group = updateInspectionGroup(group, catalog(n));
  group = selectInspectionGroup(group);
  group = updateInspectionGroup(group, catalog(5));
  const audited = [startUrl, ...group.selected], omitted = [catalog(3)], checkedResources = [catalog(5)];
  const inspection = { version: 1, mode: 'diagnostic', focusPath: '/blog/', groupCount: 1, omitted: 1, linkChecks: 1, activePending: 0, planComplete: true };
  const cp = {
    ...scan.continuation, startUrl, audited, pending: [], pendingResources: [], checkedResources,
    omitted, linkOnlyPending: [], linkOnlyChecked: checkedResources,
    inspectionPolicy: policy, inspectionGroups: [group], inspection,
    counts: { audited: audited.length, processedOther: 0, pending: 0, checkedResources: 1, omitted: 1, known: 6 },
    canContinue: false, discoveryComplete: false,
  };
  scan.startUrl = startUrl;
  scan.config = { ...config, startUrl, inspectionMode: 'diagnostic' };
  scan.continuation = cp;
  scan.inspection = { ...inspection, groupScope: 'batch', groups: [group] };
  scan.pages = audited.map((target, i) => ({ url: target, finalUrl: target, status: 200, title: `Inspected ${i}`, ids: [], referenceIds: [], parseState: 'complete' }));
  scan.checks = [...audited, ...checkedResources].map(target => ({ requestedUrl: target, finalUrl: target, status: 200, contentType: 'text/html', reason: null, outcome: 'ok', redirectChain: [] }));
  scan.seoAudit.pagesEvaluated = audited;
  scan.coverage = { ...scan.coverage, complete: false, pageLimitReached: false, pagesFetched: audited.length, checksPerformed: scan.checks.length };
  scan.discovery = { ...scan.discovery, status: 'limited', pages: [
    ...audited.map(target => ({ url: target, state: 'audited', reason: null, sources: ['link'] })),
    ...omitted.map(target => ({ url: target, state: 'not-selected', reason: 'inspection-not-selected', sources: ['sitemap'] })),
  ], resources: checkedResources.map(target => ({ url: target, state: 'checked-resource', role: 'resource', reason: 'inspection-link-only', sources: ['link'] })) };
  return scan;
}

test('new scans show diagnostic scope, while older scans restore the original full mode', () => {
  const ui = app();
  ui.node('#current-url').value = url('blog');
  ui.call('updateScanBudget');
  assert.equal(ui.call('readScanConfig').current.inspectionMode, 'diagnostic');
  assert.match(ui.node('#inspection-scope-hint').textContent, /\/blog\/.*各言語版/u);
  assert.match(ui.node('#inspection-mode-help').textContent, /サイトマップにあるだけ/u);
  ui.call('restoreScanForm', config);
  assert.equal(ui.node('#inspection-mode').value, 'full');
  assert.equal(ui.call('readScanConfig').current.inspectionMode, 'full');
  ui.node('#current-url').value = url('blog/a.html');
  ui.node('#inspection-mode').value = 'diagnostic';
  ui.call('updateScanBudget');
  assert.match(ui.node('#inspection-scope-hint').textContent, /\/blog\//u);
});

test('saved diagnosis preserves selected completion without marking omitted URLs as inspected', async () => {
  const ui = app(), scan = diagnosticReport();
  assert.equal(ui.call('validateScan', scan), true);
  await ui.call('saveCrawlBatch', scan, scan.config, true);
  const reloaded = app(ui.database);
  await reloaded.call('loadHistory');
  const session = reloaded.state.sessions.find(item => item.id === scan.continuation.sessionId);
  assert.equal(session.inspection.planComplete, true);
  assert.equal(session.inspection.omitted, 1);
  assert.equal(session.inspectionPolicy.focusPath, '/blog/');
  assert.equal(session.discoveryComplete, false);
  assert.match(reloaded.node('#history-panel').innerHTML, /選んだ診断対象の処理は完了/u);
  assert.match(reloaded.node('#history-panel').innerHTML, /全URLを個別に検査して続ける/u);
  await reloaded.call('openSession', session.id);
  const html = reloaded.node('#report-content').innerHTML;
  assert.match(html, /選んだ診断対象の処理を終えました/u);
  for (const label of ['HTML・SEOを確認', 'リンク・ファイルの通信だけ確認', '今回は個別に取得していない', '診断対象の残り']) assert.ok(html.includes(label), label);
  assert.match(html, /同じ内容・正常だとは判定しません/u);
  assert.equal(reloaded.call('verdict').tone, 'neutral');
  assert.equal(reloaded.call('hasIncompleteCoverage'), true, 'the all-URL completion remains false');
  assert.equal(reloaded.call('coverageNavigationCount'), 2, 'the detail inventory includes the individually unfetched URL');
  await reloaded.click({ 'data-inspection-omitted': session.id });
  assert.equal(reloaded.state.coverageFilter, 'reason:inspection-not-selected');
  assert.match(reloaded.node('#workbench-results').innerHTML, /catalog\/p3\.html/u);
  assert.match(reloaded.node('#workbench-results').innerHTML, /応答やSEOを個別には確認していません/u);
  const markdown = reloaded.call('makeMarkdown'), exportedHtml = reloaded.call('makeHtml');
  for (const output of [markdown, exportedHtml]) {
    assert.match(output, /今回は個別に取得していない/u);
    assert.match(output, /実際の最終ページ/u);
    assert.match(output, /catalog\/p1\.html/u);
  }
});

test('old full crawl changes its purpose only through the explicit diagnostic resume button', async () => {
  const ui = app(), scan = report('older-full', 1);
  await ui.call('saveCrawlBatch', scan, config, true);
  ui.call('renderHistory');
  assert.match(ui.node('#history-panel').innerHTML, /data-session-diagnostic="older-full"/u);
  assert.match(ui.node('#history-panel').innerHTML, /data-session-resume="older-full"/u);
  ui.context.__resumes = [];
  ui.run('beginScan = async (payload, automatic) => __resumes.push({payload, automatic});');
  await ui.click({ 'data-session-resume': 'older-full' });
  assert.equal(ui.context.__resumes.at(-1).payload.current.inspectionMode, 'full');
  await ui.click({ 'data-session-diagnostic': 'older-full' });
  assert.equal(ui.context.__resumes.at(-1).payload.current.inspectionMode, 'diagnostic');
  assert.equal(ui.context.__resumes.at(-1).payload.continuation.audited.length, 1, 'completed records are retained');
});

test('a completed diagnosis can explicitly resume all URLs, including a response-only remainder', async () => {
  const ui = app(), scan = diagnosticReport('full-after-diagnosis');
  await ui.call('saveCrawlBatch', scan, scan.config, true);
  ui.context.__payload = null;
  ui.run('beginScan = async payload => { __payload = payload; };');
  await ui.click({ 'data-session-full': scan.continuation.sessionId });
  assert.equal(ui.context.__payload.current.inspectionMode, 'full');
  assert.deepEqual([...ui.context.__payload.continuation.omitted], scan.continuation.omitted);
  assert.match(ui.call('inspectionResumeButton', { id: 'only-response', inspection: { ...scan.inspection, omitted: 0 }, counts: { omitted: 0 } }), /data-session-full/u);
});

test('portable reports and checkpoint-only imports retain the recorded diagnostic purpose', async () => {
  const ui = app(), scan = diagnosticReport('import-diagnosis');
  await ui.call('saveCrawlBatch', scan, scan.config, true);
  await ui.call('openSession', scan.continuation.sessionId);
  const portable = await ui.call('portableReport');
  const restored = app();
  await restored.call('importReport', portable);
  const session = restored.state.sessions.find(item => item.id === scan.continuation.sessionId);
  assert.equal(session.inspection.planComplete, true);
  assert.equal(session.inspectionPolicy.focusPath, '/blog/');
  assert.equal(session.config.inspectionMode, 'diagnostic');
  const checkpointOnly = app();
  assert.equal(await checkpointOnly.call('tryImportCheckpoint', JSON.stringify(scan.continuation)), true);
  assert.equal(checkpointOnly.node('#inspection-mode').value, 'diagnostic');
  assert.match(checkpointOnly.node('#checkpoint-import-panel').innerHTML, /全URLを個別に検査して続ける/u);
  assert.match(checkpointOnly.node('#checkpoint-import-panel').innerHTML, /今回は個別に取得していない/u);
});

test('a later full-mode batch clears stale diagnostic metadata without deleting earlier evidence', async () => {
  const ui = app(), first = diagnosticReport('clear-old-plan');
  await ui.call('saveCrawlBatch', first, first.config, true);
  const next = structuredClone(first), cp = next.continuation;
  next.config.inspectionMode = 'full';
  cp.batch = 2;
  cp.pending = [...cp.omitted, ...cp.linkOnlyChecked];
  cp.checkedResources = [];
  cp.counts = { audited: cp.audited.length, processedOther: 0, pending: cp.pending.length, checkedResources: 0, known: 6 };
  cp.canContinue = true;
  delete next.inspection;
  for (const name of ['inspection', 'inspectionPolicy', 'inspectionGroups', 'omitted', 'linkOnlyPending', 'linkOnlyChecked']) delete cp[name];
  await ui.call('saveCrawlBatch', next, next.config, true);
  const session = ui.state.sessions.find(item => item.id === cp.sessionId);
  assert.equal(session.inspection, undefined);
  assert.equal(session.inspectionPolicy, undefined);
  assert.equal(session.config.inspectionMode, 'full');
  assert.equal(ui.call('inspectionFor', next, session), null);
  const earlier = await ui.call('databaseGet', 'crawlBatches', [cp.sessionId, 1]);
  assert.equal(earlier.report.inspection.omitted, 1);
});

test('selected work completion ends automatic checking even while all-URL coverage remains incomplete', async () => {
  const ui = app(), scan = diagnosticReport('automatic-diagnosis');
  let calls = 0;
  ui.context.__batch = async () => { calls++; assert.equal(calls, 1); return { report: scan, cancelled: false }; };
  ui.run('executeBatch = payload => __batch(payload);');
  await ui.call('beginScan', { current: scan.config, baseline: null }, true);
  assert.equal(calls, 1);
  assert.equal(ui.state.job.state, 'done');
  assert.equal(ui.state.running, false);
  assert.equal(ui.state.pauseReason, '選んだ診断対象の処理を終えました');
  assert.equal(ui.state.sessions[0].discoveryComplete, false);
  assert.equal(ui.state.sessions[0].inspection.planComplete, true);
});

test('discovering more individually unfetched sitemap URLs is progress without extra HTML requests', () => {
  const ui = app(), first = diagnosticReport().continuation;
  const next = structuredClone(first);
  next.omitted.push(url('catalog/p6.html'));
  next.inspection.omitted++;
  next.counts.omitted++;
  next.counts.known++;
  next.inspectionGroups[0] = updateInspectionGroup(next.inspectionGroups[0], url('catalog/p6.html'));
  assert.notEqual(ui.call('checkpointSignature', next), ui.call('checkpointSignature', first));
  assert.equal(next.counts.audited, first.counts.audited);
  assert.equal(next.counts.pending, first.counts.pending);
});

test('URL detail names the recorded representative decision and keeps its own response unknown', () => {
  const scan = diagnosticReport(), omitted = scan.continuation.omitted[0], link = scan.continuation.linkOnlyChecked[0];
  const row = crawlDetailRow(scan, omitted);
  assert.equal(row.state, 'not-selected');
  assert.equal(row.reason, 'inspection-not-selected');
  assert.ok(crawlDetailRows(scan).some(item => item.url === omitted && item.state === 'not-selected'));
  const detail = inspectCrawlUrl(scan, omitted, { lang: 'ja' });
  assert.equal(detail.found, true);
  assert.equal(detail.state, 'not-selected');
  const gate = detail.gates.find(item => item.id === 'inspection-plan');
  assert.equal(gate.basis, 'observed');
  assert.match(gate.summary, /取得対象には選んでいません/u);
  assert.match(gate.detail, /内容や応答が同じとは断定しません/u);
  assert.ok(gate.evidence.some(item => item.endsWith(url('catalog/p1.html'))));
  assert.equal(detail.gates.find(item => item.id === 'response').status, 'unknown');
  assert.equal(detail.gates.find(item => item.id === 'html').status, 'unknown');
  assert.equal(detail.indexing.noindex, null);
  assert.match(inspectCrawlUrl(scan, link, { lang: 'ja' }).gates.find(item => item.id === 'html').summary, /通信結果だけ/u);
  assert.equal(crawlSettings(scan, { lang: 'ja' }).settings.find(item => item.key === 'inspectionFocus').value, '/blog/ と各言語版');
});

test('response-only errors remain actionable rather than disappearing into representative selection', () => {
  const row = { url: url('catalog/p5.html'), state: 'checked-resource', role: 'resource', reason: 'inspection-link-only' };
  assert.equal(diagnoseCoverage({ ...row, status: 404 }).id, 'http-404');
  assert.equal(diagnoseCoverage({ ...row, status: 500 }).group, 'review');
  assert.equal(diagnoseCoverage(row, { check: { reason: 'timeout', status: null } }).id, 'timeout');
  const success = diagnoseCoverage({ ...row, status: 200 }, { lang: 'ja' });
  assert.equal(success.group, 'outside');
  assert.match(success.nextStep, /SEOの合格を意味しません/u);
});

test('AI export retains the policy and changed representatives, with a separate diagnosis completion flag', async () => {
  const scan = diagnosticReport('ai-diagnosis', { findings: 1 });
  const exported = await exportAiFindings({ sessionId: scan.continuation.sessionId, startUrl: scan.startUrl, batches: [{ batch: 1, findings: 1 }], readBatch: async () => scan });
  const records = gunzipSync(Buffer.from(await exported.blob.arrayBuffer())).toString('utf8').trim().split('\n').map(line => JSON.parse(line));
  const context = records.find(item => item.type === 'inspection-context');
  assert.deepEqual(context.inspectionPolicy, scan.continuation.inspectionPolicy);
  assert.equal(context.inspection.groupScope, 'batch');
  assert.deepEqual(context.inspection.groups[0].selected, scan.inspection.groups[0].selected);
  assert.equal(context.inspection.omitted, 1);
  assert.equal(exported.summary.exportComplete, true);
  assert.equal(exported.summary.inspectionComplete, true);
  assert.equal(exported.summary.crawlComplete, false);
  assert.equal(records.at(-1).inspectionComplete, true);
  assert.equal(records.at(-1).crawlComplete, false);
});

test('malformed plan evidence is rejected and session summaries do not leak into another report', () => {
  const ui = app(), scan = diagnosticReport();
  for (const mutate of [
    value => { value.inspection.omitted = -1; },
    value => { value.inspection.groups = [null]; },
    value => { value.continuation.inspectionPolicy.strategy = 'silently-ignore'; },
    value => { value.continuation.omitted = [null]; },
    value => { value.continuation.inspection.omitted = 99; },
  ]) {
    const invalid = structuredClone(scan); mutate(invalid);
    assert.equal(ui.call('validateScan', invalid), false);
  }
  const session = { id: scan.continuation.sessionId, latestBatch: 1, counts: scan.continuation.counts, inspection: scan.inspection };
  assert.equal(ui.call('inspectionFor', report('another-session', 1), session), null);
  assert.equal(ui.call('inspectionFor', {}, session).omitted, 1, 'an explicit history selection can show its metadata before loading batches');
  assert.equal(ui.call('inspectionFor', { ...scan, continuation: undefined }, session).omitted, 1, 'standalone report evidence remains its own source');
});
