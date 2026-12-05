import assert from 'node:assert/strict';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { app, config, report } from './helpers/ui-app.mjs';
import { createInspectionPolicy, classifyInspectionUrl, newInspectionGroup, selectInspectionGroup, updateInspectionGroup } from '../web/inspection-plan.js';
import { crawlDetailRow, crawlDetailRows, crawlSettings, inspectCrawlUrl } from '../web/crawl-details.js';
import { diagnoseCoverage } from '../web/coverage-diagnosis.js';
import { exportAiFindings } from '../web/ai-findings-export.js';
import { createCrawlSession, exportCrawlCheckpoint } from '../src/crawler.mjs';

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

test('new scans have one HTML inspection path and older settings cannot re-enable representative selection', async () => {
  const source = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /id="inspection-mode"|option value="diagnostic"/u);
  const ui = app();
  ui.node('#current-url').value = url('blog');
  ui.call('updateScanBudget');
  assert.equal(ui.call('readScanConfig').current.inspectionMode, 'full');
  const recorded = { ...config, inspectionMode: 'diagnostic' };
  ui.call('restoreScanForm', recorded);
  assert.equal(ui.call('readScanConfig').current.inspectionMode, 'full');
  assert.equal(recorded.inspectionMode, 'diagnostic', 'historical evidence is not rewritten');
  assert.match(ui.call('t', 'inspectionIntro'), /robots\.txt・検索への掲載指定・canonical・内部リンク・応答/u);
  assert.match(ui.call('t', 'inspectionIntro'), /ファイル本文と同じURLの重複取得/u);
});

test('saved representative selections remain visibly unfinished and retain their original evidence', async () => {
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
  assert.match(reloaded.node('#history-panel').innerHTML, /旧版の代表検査/u);
  assert.doesNotMatch(reloaded.node('#history-panel').innerHTML, /選んだ診断対象の処理は完了/u);
  assert.match(reloaded.node('#history-panel').innerHTML, /省いたURLを戻して検査/u);
  await reloaded.call('openSession', session.id);
  const html = reloaded.node('#report-content').innerHTML;
  assert.match(html, /以前の検査で一部のURLを省いていました/u);
  assert.doesNotMatch(html, /選んだ診断対象の処理を終えました/u);
  for (const label of ['HTML・SEOを確認したURL', '通信だけでHTML・SEOは未検査', '個別に取得しなかったURL', '当時の検査待ち']) assert.ok(html.includes(label), label);
  assert.match(html, /同じ内容・正常だとは判断できません/u);
  assert.equal(reloaded.call('verdict').tone, 'warning');
  assert.equal(reloaded.call('hasIncompleteCoverage'), true, 'the all-URL completion remains false');
  assert.equal(reloaded.call('coverageNavigationCount'), 2, 'the detail inventory includes the individually unfetched URL');
  await reloaded.click({ 'data-inspection-omitted': session.id });
  assert.equal(reloaded.state.coverageFilter, 'reason:inspection-not-selected');
  assert.match(reloaded.node('#workbench-results').innerHTML, /catalog\/p3\.html/u);
  assert.match(reloaded.node('#workbench-results').innerHTML, /HTML・SEO・応答は未検査/u);
  const markdown = reloaded.call('makeMarkdown'), exportedHtml = reloaded.call('makeHtml');
  for (const output of [markdown, exportedHtml]) {
    assert.match(output, /個別に取得しなかったURL/u);
    assert.match(output, /旧版は発見済みURL/u);
    assert.match(output, /catalog\/p1\.html/u);
  }
});

test('ordinary resumption always inspects HTML and offers no representative-mode switch', async () => {
  const ui = app(), scan = report('older-full', 1);
  await ui.call('saveCrawlBatch', scan, config, true);
  ui.call('renderHistory');
  assert.doesNotMatch(ui.node('#history-panel').innerHTML, /data-session-diagnostic/u);
  assert.match(ui.node('#history-panel').innerHTML, /data-session-resume="older-full"/u);
  ui.context.__resumes = [];
  ui.run('beginScan = async (payload, automatic) => __resumes.push({payload, automatic});');
  await ui.click({ 'data-session-resume': 'older-full' });
  assert.equal(ui.context.__resumes.at(-1).payload.current.inspectionMode, 'full');
  assert.equal(ui.context.__resumes.at(-1).payload.continuation.audited.length, 1);
});

test('a formerly completed selection restores its omitted and response-only HTML through one resume action', async () => {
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
  assert.equal(checkpointOnly.call('readScanConfig').current.inspectionMode, 'full');
  assert.equal(checkpointOnly.state.importedCheckpoint.current.inspectionMode, 'diagnostic');
  assert.match(checkpointOnly.node('#checkpoint-import-panel').innerHTML, /省いたURLを戻して検査/u);
  assert.match(checkpointOnly.node('#checkpoint-import-panel').innerHTML, /個別に取得しなかったURL/u);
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

test('old selected-work completion cannot claim success while HTML coverage remains incomplete', async () => {
  const ui = app(), scan = diagnosticReport('automatic-diagnosis');
  let calls = 0;
  ui.context.__batch = async () => { calls++; assert.equal(calls, 1); return { report: scan, cancelled: false }; };
  ui.run('executeBatch = payload => __batch(payload);');
  await ui.call('beginScan', { current: scan.config, baseline: null }, true);
  assert.equal(calls, 1);
  assert.equal(ui.state.job.state, 'paused');
  assert.equal(ui.state.running, false);
  assert.equal(ui.state.pauseReason, ui.call('t', 'crawlIncompleteStop'));
  assert.equal(ui.state.sessions[0].discoveryComplete, false);
  assert.equal(ui.state.sessions[0].inspection.planComplete, true);
});

test('restoration reads saved navigation evidence once, restores HTML candidates and keeps confirmed files completed', async () => {
  const ui = app(), first = diagnosticReport('restore-earlier-html');
  const disguisedHtml = url('legal.svg'), pdf = url('manual.pdf');
  first.continuation.checkedResources.push(disguisedHtml, pdf);
  // The fixture's response-only list must remain a separate subset.
  first.continuation.linkOnlyChecked = [url('catalog/p5.html')];
  first.continuation.counts.checkedResources = 3;
  first.continuation.counts.known += 2;
  first.checks.push(
    { requestedUrl: disguisedHtml, finalUrl: disguisedHtml, status: 200, contentType: 'text/html', reason: null, outcome: 'ok', redirectChain: [] },
    { requestedUrl: pdf, finalUrl: pdf, status: 200, contentType: 'application/pdf', reason: null, outcome: 'ok', redirectChain: [] },
  );
  for (const [i, target] of [disguisedHtml, pdf].entries()) first.references.push({ id: `file-navigation-${i}`, sourceUrl: first.startUrl, targetUrl: target, kind: 'link', snippet: `<a href="${target}">Open</a>`, text: 'Open', tag: 'a', attribute: 'href', line: 1, column: 1 });
  await ui.call('saveCrawlBatch', first, first.config, true);
  let executions = 0;
  ui.context.__restoredBatch = async payload => {
    executions++;
    assert.equal(ui.state.running, true);
    assert.equal(payload.current.inspectionMode, 'full');
    assert.equal(payload.continuation.inspectionResourceRecovery.promotedResources, 1);
    assert.equal(payload.continuation.inspectionResourceRecovery.retainedResources, 1);
    assert.equal(payload.continuation.inspectionResourceRecovery.unresolvedResources, 0);
    const checkpoint = exportCrawlCheckpoint(createCrawlSession(payload.current, payload.continuation));
    assert.deepEqual(new Set(checkpoint.pending), new Set([url('catalog/p3.html'), url('catalog/p5.html'), disguisedHtml]));
    assert.deepEqual(checkpoint.checkedResources, [pdf]);
    assert.deepEqual(checkpoint.audited, first.continuation.audited, 'previous HTML audits remain completed');
    assert.equal(checkpoint.inspectionPolicy, undefined);
    const completed = structuredClone(first);
    completed.config.inspectionMode = 'full';
    checkpoint.batch++;
    checkpoint.audited.push(...checkpoint.pending); checkpoint.pending = [];
    checkpoint.runnablePendingCount = 0;
    checkpoint.canContinue = false; checkpoint.discoveryComplete = true;
    checkpoint.counts = { audited: checkpoint.audited.length, processedOther: 0, pending: 0, checkedResources: 1, known: checkpoint.audited.length + 1 };
    completed.continuation = checkpoint;
    delete completed.inspection;
    completed.coverage.complete = true;
    completed.discovery.pages = [];
    return { report: completed, cancelled: false };
  };
  ui.run('executeBatch = payload => __restoredBatch(payload);');
  await ui.call('resumeSession', first.continuation.sessionId);
  assert.equal(executions, 1);
  assert.equal(ui.state.job.state, 'done', ui.state.pauseReason);
  const saved = await ui.call('latestCheckpoint', first.continuation.sessionId);
  assert.equal(saved.inspectionPolicy, undefined);
  assert.equal(saved.inspectionResourceRecovery, undefined);
  assert.deepEqual([...saved.checkedResources], [pdf]);
  const original = await ui.call('databaseGet', 'crawlBatches', [first.continuation.sessionId, 1]);
  assert.equal(original.report.config.inspectionMode, 'diagnostic');
  assert.equal(original.report.inspection.omitted, 1);
});

test('Stop cancels restoration before requests or checkpoint writes and leaves the old record available', async () => {
  const ui = app(), first = diagnosticReport('stop-restoration');
  first.continuation.checkedResources = [...first.continuation.checkedResources, url('legacy-resource.svg')];
  first.continuation.counts.checkedResources++;
  first.continuation.counts.known++;
  await ui.call('saveCrawlBatch', first, first.config, true);
  const restore = ui.run('recoverRetiredInspection');
  ui.context.__stopDuringRestore = async (db, checkpoint, options) => restore(db, checkpoint, { ...options, onProgress: progress => {
    options.onProgress(progress);
    assert.equal(ui.state.running, true);
    assert.match(ui.node('#progress-panel').innerHTML, /data-cancel/u);
    ui.call('cancelScan');
  } });
  ui.run('recoverRetiredInspection = (...args) => __stopDuringRestore(...args); executeBatch = async () => { throw new Error("Restoration was cancelled before any URL request"); };');
  await ui.call('resumeSession', first.continuation.sessionId);
  assert.equal(ui.state.job.state, 'cancelled', ui.state.pauseReason);
  assert.equal(ui.state.running, false);
  assert.equal(ui.state.pauseReason, ui.call('t', 'inspectionRestoreCancelled'));
  const saved = await ui.call('latestCheckpoint', first.continuation.sessionId);
  assert.equal(saved.batch, 1);
  assert.deepEqual([...saved.omitted], first.continuation.omitted);
  assert.equal(saved.inspectionResourceRecovery, undefined);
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
  assert.match(gate.summary, /個別の検査を省いていました/u);
  assert.match(gate.detail, /内容や応答が同じとは判断できません/u);
  assert.ok(gate.evidence.some(item => item.endsWith(url('catalog/p1.html'))));
  assert.equal(detail.gates.find(item => item.id === 'response').status, 'unknown');
  assert.equal(detail.gates.find(item => item.id === 'html').status, 'unknown');
  assert.equal(detail.indexing.noindex, null);
  assert.match(inspectCrawlUrl(scan, link, { lang: 'ja' }).gates.find(item => item.id === 'html').summary, /旧版は通信結果だけ/u);
  assert.equal(crawlSettings(scan, { lang: 'ja' }).settings.find(item => item.key === 'inspectionFocus').value, '/blog/ と各言語版');
});

test('response-only errors remain actionable rather than disappearing into representative selection', () => {
  const row = { url: url('catalog/p5.html'), state: 'checked-resource', role: 'resource', reason: 'inspection-link-only' };
  assert.equal(diagnoseCoverage({ ...row, status: 404 }).id, 'http-404');
  assert.equal(diagnoseCoverage({ ...row, status: 500 }).group, 'review');
  assert.equal(diagnoseCoverage(row, { check: { reason: 'timeout', status: null } }).id, 'timeout');
  const success = diagnoseCoverage({ ...row, status: 200 }, { lang: 'ja' });
  assert.equal(success.group, 'review');
  assert.equal(success.action, 'restore');
  assert.match(success.nextStep, /SEOの合格を意味しません/u);
});

test('AI export names retired representative selection and never treats its completion as SEO completion', async () => {
  const scan = diagnosticReport('ai-diagnosis', { findings: 1 });
  const exported = await exportAiFindings({ sessionId: scan.continuation.sessionId, startUrl: scan.startUrl, batches: [{ batch: 1, findings: 1 }], readBatch: async () => scan });
  const records = gunzipSync(Buffer.from(await exported.blob.arrayBuffer())).toString('utf8').trim().split('\n').map(line => JSON.parse(line));
  const context = records.find(item => item.type === 'inspection-context');
  assert.deepEqual(context.inspectionPolicy, scan.continuation.inspectionPolicy);
  assert.equal(context.inspection.groupScope, 'batch');
  assert.deepEqual(context.inspection.groups[0].selected, scan.inspection.groups[0].selected);
  assert.equal(context.inspection.omitted, 1);
  assert.equal(context.legacyInspection.method, 'retired-representative-selection');
  assert.equal(context.legacyInspection.responseOnlyHtmlUrls, 1);
  assert.match(context.legacyInspection.note, /no individual HTML or SEO audit/u);
  assert.equal(exported.summary.exportComplete, true);
  assert.equal(exported.summary.inspectionComplete, true);
  assert.equal(exported.summary.crawlComplete, false);
  assert.equal(records.at(-1).inspectionComplete, true);
  assert.equal(records.at(-1).crawlComplete, false);
  const message = app().call('aiExportMessage', exported.summary);
  assert.match(message, /以前の検査で一部のURLを省いていました/u);
  assert.doesNotMatch(message, /選んだ診断対象の処理を終えました/u);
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
