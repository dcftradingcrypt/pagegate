import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFragment } from 'parse5';
import { diagnoseCoverage } from '../web/coverage-diagnosis.js';
import { renderHtml, renderMarkdown } from '../src/report.mjs';
import { app, config, report } from './helpers/ui-app.mjs';

const target = name => `https://example.com/${name}/`;
const failures = [
  ['missing', 'http-404', 404],
  ['forbidden', 'http-403', 403],
  ['rate-limited', 'http-429', 429],
  ['server-error', 'http-500', 500],
  ['slow', 'timeout', null],
  ['private', 'robots-disallowed', null],
  ['robots-unreadable', 'robots-unavailable:http-503', null],
  ['too-large', 'body-limit', 200],
  ['unknown', 'future-check-failure', null],
];

function checkFor(row) {
  return {
    requestedUrl: row.url, finalUrl: row.url,
    status: row.status ?? null, contentType: row.contentType ?? null,
    reason: row.reason,
    outcome: row.state === 'not-html' ? 'ok' : [404, 500].includes(row.status) ? 'broken' : 'unverified',
    redirectChain: [],
  };
}

function finishFixture(scan, rows, { audited = [config.startUrl], pending = null, other = null } = {}) {
  scan.discovery.pages = rows;
  const checkpoint = scan.continuation;
  checkpoint.audited = audited;
  checkpoint.pending = pending ?? rows.filter(row => row.state === 'unvisited').map(row => row.url);
  checkpoint.processedOther = other ?? rows.filter(row => ['unavailable', 'not-html', 'redirect-alias'].includes(row.state))
    .map(({ url, state, reason }) => ({ url, state, reason }));
  checkpoint.counts = {
    audited: audited.length, processedOther: checkpoint.processedOther.length,
    pending: checkpoint.pending.length,
    known: audited.length + checkpoint.processedOther.length + checkpoint.pending.length,
  };
  checkpoint.canContinue = Boolean(checkpoint.pending.length || checkpoint.pendingSitemaps.length);
  checkpoint.discoveryComplete = !checkpoint.canContinue;
  return scan;
}

// This deliberately synthetic 439-URL mixture checks count semantics. It is
// not a reconstruction of the user's saved report or its unknown breakdown.
function mixedReport(sessionId = 'coverage-mixed') {
  const scan = report(sessionId, 1);
  const pending = Array.from({ length: 30 }, (_, i) => ({
    url: target(`pending-${i}`), state: 'unvisited',
    reason: i < 20 ? 'page-limit' : i < 25 ? 'check-limit' : 'cancelled', sources: ['sitemap'],
  }));
  const assets = Array.from({ length: 400 }, (_, i) => ({
    url: `https://example.com/images/photo-${i}.jpg`, state: 'not-html', reason: 'non-html',
    status: 200, contentType: 'image/jpeg', sources: ['link'],
  }));
  const unavailable = failures.map(([name, reason, status]) => ({
    url: target(name), state: 'unavailable', reason, status,
    contentType: status == null ? null : 'text/html', sources: ['link'],
  }));
  scan.checks = [...assets, ...unavailable].map(checkFor);
  scan.pages = [{ url: config.startUrl, finalUrl: config.startUrl, status: 200, title: 'Home', ids: [], referenceIds: [], parseState: 'complete' }];
  scan.seoAudit.pagesEvaluated = [config.startUrl];
  scan.coverage = { ...scan.coverage, checksPerformed: scan.checks.length, unverified: 7 };
  return finishFixture(scan, [
    { url: config.startUrl, state: 'audited', reason: null, sources: ['entry'] },
    ...pending, ...assets, ...unavailable,
  ]);
}

function descendants(root, predicate) {
  const found = [];
  const visit = node => {
    if (predicate(node)) found.push(node);
    for (const child of node.childNodes || []) visit(child);
  };
  visit(root);
  return found;
}
const elements = (html, predicate) => descendants(parseFragment(html), predicate);
const attributes = node => Object.fromEntries((node.attrs || []).map(attr => [attr.name, attr.value]));
function textOf(node) {
  return node.nodeName === '#text' ? node.value : (node.childNodes || []).map(textOf).join('');
}
const plainText = html => textOf(parseFragment(html));
const bodyRows = html => elements(html, node => node.tagName === 'tr' && node.childNodes.some(child => child.tagName === 'td'));
function rowFor(html, url) {
  return bodyRows(html).find(row => textOf(row).includes(url));
}
function assertExplained(html, row, { lang = 'ja' } = {}) {
  const rendered = rowFor(html, row.url);
  assert.ok(rendered, `the report renders ${row.url}`);
  const text = textOf(rendered), diagnosis = diagnoseCoverage(row, { lang, kind: row.kind || 'page' });
  assert.ok(text.includes(diagnosis.reason), `${row.url} has its observed reason`);
  assert.ok(text.includes(diagnosis.nextStep), `${row.url} has its next action`);
  if (row.reason) assert.ok(text.includes(row.reason), `${row.url} retains the original reason code`);
  return rendered;
}

test('synthetic 439 mixed URLs have disjoint actionable counts and working group filters', async () => {
  const ui = app(), scan = mixedReport();
  ui.call('setReport', scan);
  const model = ui.call('coverageModel');
  assert.equal(model.scope, 'batch');
  assert.equal(ui.call('discoveryCounts', scan).found, 440);
  assert.equal(model.summary.total, 439, 'the action view counts only URLs without a completed HTML audit');
  assert.equal(model.summary.notAudited, 439);
  assert.deepEqual(JSON.parse(JSON.stringify(model.summary.counts)), {
    pending: 30, review: 8, outside: 400, unknown: 1, audited: 0,
  });
  assert.equal(Object.values(model.summary.counts).reduce((sum, value) => sum + value, 0), model.summary.total);
  assert.equal(model.summary.groups.reduce((sum, group) => sum + group.count, 0), model.summary.total);

  await ui.click({ 'data-open-coverage': '' });
  assert.equal(ui.state.explorer, 'coverage');
  await ui.click({ 'data-coverage-filter': 'group:review' });
  assert.equal(ui.state.coverageFilter, 'group:review');
  const review = ui.node('#workbench-results').innerHTML;
  assert.equal(bodyRows(review).length, 8);
  for (const row of model.rows.filter(row => row.group === 'review')) assertExplained(review, row);
  assert.ok(!review.includes('photo-0.jpg'), 'normal image responses are not listed as repairs');

  await ui.click({ 'data-coverage-filter': 'group:outside' });
  const outside = ui.node('#workbench-results').innerHTML;
  assert.equal(bodyRows(outside).length, 100, 'large inventories keep table pagination');
  const asset = model.rows.find(row => row.state === 'not-html');
  const assetRow = assertExplained(outside, asset);
  assert.match(textOf(assetRow), /修正不要/);
  assert.equal(descendants(assetRow, node => 'data-coverage-recheck' in attributes(node)).length, 0, 'normal assets have no unnecessary repair/retry button');

  await ui.click({ 'data-coverage-filter': 'group:unknown' });
  const unknown = ui.node('#workbench-results').innerHTML;
  assert.equal(bodyRows(unknown).length, 1);
  assertExplained(unknown, model.rows.find(row => row.url === target('unknown')));
});

test('the saved-session coverage button opens actual diagnostics when the old details section is absent', async () => {
  const ui = app(), scan = mixedReport('coverage-navigation');
  await ui.call('saveCrawlBatch', scan, config, true);
  await ui.call('openSession', 'coverage-navigation');
  assert.equal(ui.state.reportScope, 'session');
  assert.match(ui.node('#report-content').innerHTML, /data-open-coverage/);
  assert.ok(!ui.node('#report-content').innerHTML.includes('id="coverage-details"'));
  const originalQuery = ui.document.querySelector;
  ui.document.querySelector = selector => selector === '#coverage-details' ? null : originalQuery(selector);
  await ui.click({ 'data-open-coverage': '' });
  assert.equal(ui.state.explorer, 'coverage');
  const model = ui.call('coverageModel');
  assert.equal(model.scope, 'session');
  assert.equal(model.summary.notAudited, 439);
  assert.ok(ui.node('#workbench-results').innerHTML.includes(target('missing')));
});

function twoBatches() {
  const first = report('coverage-persistence', 1);
  const stillPending = target('still-pending'), nowAudited = target('later-audited');
  const timeout = { url: target('older-timeout'), state: 'unavailable', reason: 'timeout', sources: ['link'] };
  const nonHtml = { url: 'https://example.com/manual.pdf', state: 'not-html', reason: 'non-html', status: 200, contentType: 'application/pdf', sources: ['link'] };
  first.checks = [checkFor(timeout), checkFor(nonHtml)];
  first.discovery.sitemaps = [
    { url: 'https://example.com/default-map.xml', source: 'default', state: 'missing', reason: 'http-404' },
    { url: 'https://example.com/declared-map.xml', source: 'robots', state: 'unavailable', reason: 'http-404' },
  ];
  finishFixture(first, [
    { url: nowAudited, state: 'unvisited', reason: 'page-limit', sources: ['sitemap'] },
    { url: stillPending, state: 'unvisited', reason: 'check-limit', sources: ['sitemap'] }, timeout, nonHtml,
  ]);
  const second = report('coverage-persistence', 2);
  second.checks = [{ requestedUrl: nowAudited, finalUrl: nowAudited, status: 200, contentType: 'text/html', reason: null, outcome: 'ok', redirectChain: [] }];
  second.pages = [{ url: nowAudited, finalUrl: nowAudited, status: 200, title: 'Later inspected', ids: [], referenceIds: [], parseState: 'complete' }];
  second.seoAudit.pagesEvaluated = [nowAudited];
  finishFixture(second, [{ url: nowAudited, state: 'audited', reason: null, sources: ['sitemap'] }], {
    audited: [config.startUrl, nowAudited], pending: [stillPending], other: first.continuation.processedOther,
  });
  return { first, second, stillPending, nowAudited, timeout, nonHtml };
}

test('latest checkpoint retires stale pending explanations while retaining earlier unavailable evidence', async () => {
  const ui = app(), fixture = twoBatches();
  for (const scan of [fixture.first, fixture.second]) await ui.call('saveCrawlBatch', scan, config, true);
  await ui.call('openSession', 'coverage-persistence');
  await ui.click({ 'data-open-coverage': '' });
  const model = ui.call('coverageModel');
  assert.equal(model.summary.counts.pending, 1);
  assert.ok(!model.rows.some(row => row.url === fixture.nowAudited && row.state !== 'audited'));
  const pending = model.rows.find(row => row.url === fixture.stillPending);
  assert.equal(pending.state, 'unvisited');
  assert.ok(!['page-limit', 'check-limit', 'cancelled'].includes(pending.reason), 'an old batch stop reason is not invented for the latest reasonless queue');
  const timeout = model.rows.find(row => row.url === fixture.timeout.url);
  assert.equal(timeout.reason, 'timeout');
  assert.equal(diagnoseCoverage(timeout).action, 'retry', 'a terminal failure requires a fresh inspection, not continuation');
  const asset = model.rows.find(row => row.url === fixture.nonHtml.url);
  assert.equal(asset.contentType, 'application/pdf', 'compact earlier HTTP evidence remains available');
  assert.equal(model.auxiliary.length, 2, 'earlier sitemap evidence survives the clean latest batch');
  await ui.click({ 'data-coverage-filter': 'group:pending' });
  const html = ui.node('#workbench-results').innerHTML;
  assert.ok(html.includes(fixture.stillPending));
  assert.ok(!html.includes(fixture.nowAudited));
});

test('portable JSON imported into a fresh browser retains compact diagnoses without old pending inventories', async () => {
  const original = app(), fixture = twoBatches();
  for (const scan of [fixture.first, fixture.second]) await original.call('saveCrawlBatch', scan, config, true);
  await original.call('openSession', 'coverage-persistence');
  await original.call('openSavedBatch', 'coverage-persistence', 1);
  const portable = await original.call('portableReport');
  assert.equal(portable.savedCrawl.checkpoint.batch, 2, 'exporting an older displayed batch still preserves the latest queue');
  for (const batch of portable.savedCrawl.batches) {
    assert.ok(batch.report.coverageDiagnostics, 'saved evidence includes compact coverage observations');
    assert.ok(!batch.report.discovery, 'the historical discovery frontier is not duplicated');
    assert.ok(!batch.report.continuation, 'only one full resume checkpoint is exported');
    assert.ok(batch.report.coverageDiagnostics.rows.every(row => row.state !== 'unvisited'), 'old pending lists are not retained in compact observations');
  }
  const fresh = app();
  await fresh.call('importReport', fresh.call('parseReport', JSON.stringify(portable)));
  await fresh.click({ 'data-open-coverage': '' });
  const model = fresh.call('coverageModel');
  assert.equal(model.summary.counts.pending, 1);
  assert.equal(model.rows.find(row => row.url === fixture.timeout.url).reason, 'timeout');
  assert.equal(model.rows.find(row => row.url === fixture.nonHtml.url).contentType, 'application/pdf');
  assert.equal(model.auxiliary.length, 2);
  const optional = model.auxiliary.find(row => row.url === 'https://example.com/default-map.xml');
  const declared = model.auxiliary.find(row => row.url === 'https://example.com/declared-map.xml');
  assert.equal(optional.source, 'default', 'JSON preserves why the sitemap was requested');
  assert.equal(declared.source, 'robots');
  assert.equal(diagnoseCoverage(optional, { kind: 'sitemap' }).action, 'none', 'a missing optional sitemap remains exempt from page repairs');
  assert.equal(diagnoseCoverage(declared, { kind: 'sitemap' }).owner, 'site');
  fresh.run('beginScan = async payload => { globalThis.__resumed = payload; };');
  await fresh.call('resumeSession', 'coverage-persistence');
  const resumed = fresh.context.__resumed.continuation;
  assert.equal(resumed.batch, 2);
  assert.deepEqual(Array.from(resumed.pending), [fixture.stillPending]);
  assert.ok(resumed.processedOther.some(row => row.url === fixture.timeout.url), 'resume preserves terminal results instead of falsely retrying them');
});

test('importing richer compact diagnostics upgrades old portable batches without replacing their findings', async () => {
  const source = app(), fixture = twoBatches();
  for (const scan of [fixture.first, fixture.second]) await source.call('saveCrawlBatch', scan, config, true);
  await source.call('openSession', 'coverage-persistence');
  const richer = await source.call('portableReport');
  const older = structuredClone(richer);
  for (const batch of older.savedCrawl.batches) {
    delete batch.report.coverageDiagnostics;
    batch.report.toolVersion = '0.6.1';
  }
  // The browser may already have finding evidence absent from another compact
  // copy. A coverage-only upgrade must add diagnostics, not replace that copy.
  const earlierFinding = report('coverage-persistence', 1, 1);
  const oldFirst = older.savedCrawl.batches.find(batch => batch.batch === 1).report;
  oldFirst.findings = earlierFinding.findings;
  oldFirst.references = earlierFinding.references;
  oldFirst.checks = earlierFinding.checks;

  const destination = app();
  await destination.call('importReport', older);
  assert.equal(destination.call('entriesForFilter').length, 1);
  assert.equal(destination.call('coverageModel').auxiliary.length, 0, 'the old compact copy did not contain sitemap evidence');
  await destination.call('importReport', structuredClone(richer));
  const saved = await destination.call('databaseGet', 'crawlBatches', ['coverage-persistence', 1]);
  assert.ok(saved.report.evidenceOnly);
  assert.ok(saved.report.coverageDiagnostics, 'the new coverage evidence upgrades the existing compact record');
  const model = destination.call('coverageModel');
  assert.equal(model.rows.find(row => row.url === fixture.nonHtml.url).contentType, 'application/pdf');
  const optional = model.auxiliary.find(row => row.url === 'https://example.com/default-map.xml');
  assert.equal(diagnoseCoverage(optional, { kind: 'sitemap' }).action, 'none');
  assert.equal(destination.call('entriesForFilter').length, 1, 'existing findings survive a coverage-only upgrade');
  assert.equal(saved.report.references[0].snippet, earlierFinding.references[0].snippet);
  assert.equal(destination.call('sessionFor', destination.state.report).batches.find(batch => batch.batch === 1).improvements, 1);
});

test('rendered actions resume queued URLs and start a fresh single-URL check for terminal failures', async () => {
  const ui = app(), scan = mixedReport('coverage-actions');
  await ui.call('saveCrawlBatch', scan, config, true);
  await ui.call('openSession', 'coverage-actions');
  await ui.click({ 'data-open-coverage': '' });
  const originalCheckpoint = JSON.stringify((await ui.call('databaseGet', 'crawlCheckpoints', 'coverage-actions')).checkpoint);
  ui.run('beginScan = async (payload, automatic) => { globalThis.__started = {payload, automatic}; };');

  await ui.click({ 'data-coverage-filter': 'group:pending' });
  const waiting = rowFor(ui.node('#workbench-results').innerHTML, target('pending-0'));
  const resume = descendants(waiting, node => attributes(node)['data-session-resume'] === 'coverage-actions');
  assert.equal(resume.length, 1, 'a queued page has an actual resume control');
  await ui.click({ 'data-session-resume': 'coverage-actions' });
  assert.equal(ui.context.__started.payload.continuation.sessionId, 'coverage-actions');
  assert.equal(ui.context.__started.payload.continuation.pending.length, 30);
  assert.equal(ui.context.__started.automatic, true);

  await ui.click({ 'data-coverage-filter': 'group:review' });
  const limited = rowFor(ui.node('#workbench-results').innerHTML, target('rate-limited'));
  assert.ok(limited);
  assert.equal(descendants(limited, node => 'data-session-resume' in attributes(node)).length, 0, 'terminal HTTP 429 is not advertised as retried by continuation');
  assert.equal(descendants(limited, node => attributes(node)['data-coverage-recheck'] === target('rate-limited')).length, 1);
  await ui.click({ 'data-coverage-recheck': target('rate-limited') });
  const retry = ui.context.__started;
  assert.equal(retry.payload.current.startUrl, target('rate-limited'));
  assert.equal(retry.payload.current.maxPages, 1);
  assert.equal(retry.payload.current.discoverSitemaps, false);
  assert.equal(retry.payload.current.checkExternal, false);
  assert.equal(retry.payload.continuation, undefined, 'retry starts a new inspection instead of reusing the queue that already skipped this URL');
  assert.equal(retry.payload.baseline, null);
  assert.equal(retry.automatic, false);
  assert.equal(ui.node('#auto-continue').checked, false);
  assert.equal(JSON.stringify((await ui.call('databaseGet', 'crawlCheckpoints', 'coverage-actions')).checkpoint), originalCheckpoint, 'the original crawl remains resumable after requesting an individual recheck');
  assert.ok(await ui.call('databaseGet', 'crawlBatches', ['coverage-actions', 1]));
});

test('coverage evidence search matches each URL final destination rather than a cached group example', async () => {
  const ui = app(), scan = report('coverage-search', 1);
  const rows = ['alpha', 'beta'].map(name => ({
    url: target(`source-${name}`), state: 'unavailable', reason: 'http-404', status: 404,
    contentType: 'text/html', finalUrl: target(`unique-final-${name}`), sources: ['link'],
  }));
  scan.checks = rows.map(row => ({ ...checkFor(row), finalUrl: row.finalUrl }));
  finishFixture(scan, rows);
  ui.call('setReport', scan);
  await ui.click({ 'data-open-coverage': '' });
  for (const row of rows) {
    ui.state.query = row.finalUrl;
    ui.call('renderResults');
    const html = ui.node('#workbench-results').innerHTML;
    assert.equal(bodyRows(html).length, 1);
    assert.ok(rowFor(html, row.url));
  }
});

test('unknown imported reasons remain exportable and raw URL or reason text cannot create executable HTML', async () => {
  const ui = app(), scan = report('coverage-unknown-import', 1);
  scan.discovery.pages = [
    { url: target('prototype'), state: 'unavailable', reason: '__proto__', sources: ['link'] },
    { url: target('constructor'), state: 'unavailable', reason: 'constructor', sources: ['link'] },
    { url: 'javascript:alert(1)', state: 'unavailable', reason: '"><img src=x onerror=alert(1)>', finalUrl: 'data:text/html,<script>alert(1)</script>', sources: ['link'] },
  ];
  ui.call('setReport', ui.call('parseReport', JSON.stringify(scan)));
  await ui.click({ 'data-open-coverage': '' });
  assert.equal(ui.call('coverageModel').summary.counts.unknown, 3);
  const outputs = [ui.node('#workbench-results').innerHTML, ui.call('makeHtml'), renderHtml(scan, { lang: 'ja' })];
  for (const html of outputs) {
    const unsafe = elements(html, node => ['script', 'img', 'iframe', 'object'].includes(node.tagName)
      || (node.attrs || []).some(attr => /^on/i.test(attr.name)
        || ['href', 'src'].includes(attr.name) && /^(javascript|data):/i.test(attr.value)));
    assert.equal(unsafe.length, 0, 'untrusted evidence is rendered as text and unsafe protocols are not linked');
    assert.ok(plainText(html).includes('__proto__'));
    assert.ok(plainText(html).includes('constructor'));
  }
  assert.ok(ui.call('makeMarkdown').includes('__proto__') || ui.call('makeMarkdown').includes('\\_\\_proto\\_\\_'));
});

test('HTML and Markdown exports carry practical causes and next steps for robots, assets, missing URLs and timeouts', async () => {
  const ui = app(), scan = mixedReport('coverage-export');
  ui.call('setReport', scan);
  const model = ui.call('coverageModel');
  const chosen = model.rows.filter(row => [target('private'), target('robots-unreadable'), target('missing'), target('slow'), 'https://example.com/images/photo-0.jpg'].includes(row.url));
  const outputs = [
    ['app HTML', plainText(ui.call('makeHtml'))],
    ['app Markdown', ui.call('makeMarkdown')],
    ['CLI HTML', plainText(renderHtml(scan, { lang: 'ja' }))],
    ['CLI Markdown', renderMarkdown(scan, { lang: 'ja' })],
  ];
  for (const [format, output] of outputs) {
    for (const row of chosen) {
      const diagnosis = diagnoseCoverage(row, { lang: 'ja' });
      assert.ok(output.includes(row.url), `${format} includes the affected URL`);
      assert.ok(output.includes(diagnosis.reason), `${format} explains ${row.reason}`);
      assert.ok(output.includes(diagnosis.nextStep), `${format} gives an action for ${row.reason}`);
    }
  }
});

test('saved-session exports retain earlier diagnostic causes and distinguish optional from declared missing sitemaps', async () => {
  const ui = app(), fixture = twoBatches();
  for (const scan of [fixture.first, fixture.second]) await ui.call('saveCrawlBatch', scan, config, true);
  await ui.call('openSession', 'coverage-persistence');
  await ui.click({ 'data-open-coverage': '' });
  const model = ui.call('coverageModel');
  const outputs = [plainText(ui.call('makeHtml')), ui.call('makeMarkdown')];
  for (const output of outputs) {
    for (const row of [...model.rows, ...model.auxiliary]) {
      if (row.state === 'audited') continue;
      const diagnosis = diagnoseCoverage(row, { lang: 'ja', kind: row.kind || 'page' });
      assert.ok(output.includes(row.url), `session export includes ${row.url}`);
      assert.ok(output.includes(diagnosis.nextStep), `session export retains the action for ${row.url}`);
    }
  }
  const optional = model.auxiliary.find(row => row.source === 'default');
  const declared = model.auxiliary.find(row => row.source === 'robots');
  assert.equal(diagnoseCoverage(optional, { kind: 'sitemap' }).action, 'none');
  assert.equal(diagnoseCoverage(declared, { kind: 'sitemap' }).owner, 'site');
});
