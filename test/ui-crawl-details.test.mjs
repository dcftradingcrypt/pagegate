import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFragment } from 'parse5';
import { startFixture } from '../examples/fixture-server.mjs';
import { scanSite } from '../src/crawler.mjs';
import { crawlSettings, inspectCrawlUrl } from '../web/crawl-details.js';
import { app, report } from './helpers/ui-app.mjs';

// The UI consumes a real local HTTP inspection, including matched robots rules,
// response headers and HTML metadata. Viewing it uses the harness's network guard.
const fixture = await startFixture();
let recorded;
try {
  recorded = await scanSite({
    startUrl: fixture.url + 'crawl/', basePath: '/crawl/', allowPrivate: true,
    respectRobots: true, discoverSitemaps: false, maxPages: 20, maxChecks: 100,
    concurrency: 2, timeoutMs: 1234, maxHtmlBytes: 32768, maxRedirects: 3,
  });
} finally { await fixture.close(); }
const target = path => fixture.url + 'crawl/' + path;
const freshScan = id => {
  const scan = structuredClone(recorded);
  scan.continuation.sessionId = id;
  return scan;
};
const attrs = node => Object.fromEntries((node.attrs || []).map(item => [item.name, item.value]));
function descendants(root, predicate) {
  const found = [];
  const visit = node => { if (predicate(node)) found.push(node); for (const child of node.childNodes || []) visit(child); };
  visit(root); return found;
}
const elements = (html, predicate) => descendants(parseFragment(html), predicate);
const textOf = node => node.nodeName === '#text' ? node.value : (node.childNodes || []).map(textOf).join('');
const plain = html => textOf(parseFragment(html));
const choices = html => elements(html, node => 'data-crawl-url' in attrs(node));
const gate = (html, id) => elements(html, node => attrs(node)['data-crawl-gate'] === id)[0];
const assertStatus = (html, id, status) => {
  const item = gate(html, id);
  assert.ok(item, `the ${id} condition is rendered`);
  assert.ok(attrs(item).class.split(' ').includes(status), `${id} is ${status}`);
  return textOf(item);
};
function pending(scan, urls) {
  scan.continuation.pending = urls;
  scan.continuation.canContinue = urls.length > 0;
  scan.continuation.discoveryComplete = urls.length === 0;
  scan.continuation.counts.pending = urls.length;
  scan.continuation.runnablePendingCount = urls.length - scan.continuation.heldPageCount;
  scan.continuation.counts.known = scan.continuation.audited.length + scan.continuation.processedOther.length + urls.length;
}

async function portableSession(id) {
  const source = app(), first = freshScan(id), second = freshScan(id);
  first.findings = [];
  pending(first, [target('still-waiting/')]);
  first.discovery.pages.push({ url: target('still-waiting/'), state: 'unvisited', reason: 'page-limit', sources: ['link'] });
  second.continuation.batch = 2;
  second.pages = second.pages.filter(page => page.url === target(''));
  second.checks = second.checks.filter(check => check.requestedUrl === target(''));
  second.discovery.pages = second.discovery.pages.filter(row => row.url === target(''));
  second.references = [];
  second.findings = [];
  second.seoAudit.pagesEvaluated = [target('')];
  pending(second, [target('still-waiting/')]);
  for (const scan of [first, second]) await source.call('saveCrawlBatch', scan, scan.config, true);
  await source.call('openSession', id);
  return { source, first, second, portable: await source.call('portableReport') };
}

test('crawl details show actual recorded limits and are reachable from both audited pages and coverage', async () => {
  const ui = app(), scan = freshScan('crawl-ui-settings');
  ui.call('setReport', scan);
  assert.ok(ui.node('#report-workbench').innerHTML.includes('data-explorer="crawlDetails"'));
  await ui.click({ 'data-explorer': 'crawlDetails' });
  let html = ui.node('#workbench-results').innerHTML;
  const settings = crawlSettings(scan, { lang: 'ja' });
  for (const key of ['origin', 'basePath', 'maxPages', 'maxChecks', 'concurrency', 'timeoutMs', 'maxHtmlBytes', 'maxRedirects', 'discoverSitemaps']) {
    const expected = settings.settings.find(item => item.key === key);
    const field = elements(html, node => attrs(node).class === 'crawl-setting')
      .find(node => textOf(node.childNodes.find(child => child.tagName === 'dt')).includes(expected.label));
    assert.ok(field, `recorded ${key} is visible`);
    assert.ok(textOf(field).includes(expected.value), `${key} retains the saved value`);
  }
  assert.match(plain(html), /1234 ms/);
  assert.match(plain(html), /32768 bytes/);
  assert.match(plain(html), /JavaScript/);
  assert.match(plain(html), /ログイン/);
  assert.match(plain(html), /Crawl-delay/);

  await ui.click({ 'data-explorer': 'seoPages' });
  html = ui.node('#workbench-results').innerHTML;
  assert.ok(elements(html, node => attrs(node)['data-crawl-details'] === target('public/')).length);
  await ui.click({ 'data-crawl-details': target('public/') });
  assert.equal(ui.state.crawlUrl, target('public/'));
  html = ui.node('#workbench-results').innerHTML;
  assert.match(assertStatus(html, 'incoming-link-rel', 'warning'), /nofollow/);
  assert.match(plain(html), /rel="nofollow"/);
  assert.match(plain(html), /HTMLの行/);
  assertStatus(html, 'html', 'pass');

  await ui.click({ 'data-open-coverage': '' });
  html = ui.node('#workbench-results').innerHTML;
  assert.ok(elements(html, node => attrs(node)['data-crawl-details'] === target('private/')).length);
  await ui.click({ 'data-crawl-details': target('private/') });
  assert.equal(ui.state.crawlUrl, target('private/'));
  assert.match(assertStatus(ui.node('#workbench-results').innerHTML, 'robots', 'blocked'), /Disallow: \/crawl\/private\//);
});

test('PageGate access, Googlebot rule calculation and search directives stay visibly separate', async () => {
  const ui = app(); ui.call('setReport', freshScan('crawl-ui-separation'));
  await ui.click({ 'data-crawl-details': target('google-blocked/') });
  let html = ui.node('#workbench-results').innerHTML;
  assertStatus(html, 'robots', 'pass');
  const google = assertStatus(html, 'googlebot-robots', 'blocked');
  assert.match(google, /Disallow: \/crawl\/google-blocked\//);
  assert.match(google, /保存した設定から判定/);
  assert.match(google, /Googlebotとして通信しておらず/);
  assert.doesNotMatch(google, /この条件で検査を停止/);
  assert.match(assertStatus(html, 'response', 'pass'), /HTTP 200/);
  await ui.click({ 'data-crawl-url': target('noindex/') });
  html = ui.node('#workbench-results').innerHTML;
  assertStatus(html, 'robots', 'pass');
  assertStatus(html, 'html', 'pass');
  assert.match(assertStatus(html, 'indexing', 'warning'), /PageGateの取得は止めません/);
  assertStatus(html, 'nofollow', 'warning');
  await ui.click({ 'data-crawl-url': target('header/') });
  assert.match(textOf(gate(ui.node('#workbench-results').innerHTML, 'indexing')), /X-Robots-Tag: googlebot: noindex/);
  await ui.click({ 'data-crawl-url': target('canonical/') });
  assert.match(textOf(gate(ui.node('#workbench-results').innerHTML, 'canonical')), /巡回の禁止ではありません/);
  ui.state.lang = 'en'; ui.call('renderResults');
  assert.match(plain(ui.node('#workbench-results').innerHTML), /preferred URL is declared/);
});

test('large URL inventories paginate and state filters and full-inventory search select the right evidence', async () => {
  const ui = app(), scan = freshScan('crawl-ui-search');
  const waiting = Array.from({ length: 251 }, (_, i) => target(`waiting-${i}/`));
  pending(scan, waiting);
  ui.call('setReport', scan);
  await ui.click({ 'data-explorer': 'crawlDetails' });
  assert.equal(choices(ui.node('#workbench-results').innerHTML).length, 100);
  await ui.click({ 'data-crawl-filter': 'unvisited' });
  assert.equal(choices(ui.node('#workbench-results').innerHTML).length, 100);
  await ui.click({ 'data-table-page': '3' });
  assert.equal(choices(ui.node('#workbench-results').innerHTML).length, 51);
  ui.state.query = 'waiting-219/'; ui.state.tablePage = 1; ui.call('renderResults');
  assert.equal(choices(ui.node('#workbench-results').innerHTML).length, 1);
  assert.equal(ui.state.crawlUrl, waiting[219]);
  assertStatus(ui.node('#workbench-results').innerHTML, 'response', 'unknown');
  ui.state.query = ''; await ui.click({ 'data-crawl-filter': 'unavailable' });
  assert.deepEqual(choices(ui.node('#workbench-results').innerHTML).map(node => attrs(node)['data-crawl-url']), [target('private/')]);
  assert.equal(ui.state.crawlUrl, target('private/'));
});

test('compact JSON restores earlier finding-free page directives, rules, referrers and one latest resume queue', async () => {
  const { source, portable } = await portableSession('crawl-ui-portable');
  const first = portable.savedCrawl.batches.find(item => item.batch === 1).report;
  assert.equal(first.findings.length, 0);
  assert.equal(first.pages.length, 0, 'the old finding-only surface is not repopulated with full HTML');
  assert.ok(first.crawlDiagnostics.pages.some(page => page.url === target('noindex/')));
  assert.ok(first.crawlDiagnostics.discovery.pages.every(row => row.state !== 'unvisited'));
  for (const batch of portable.savedCrawl.batches) {
    assert.equal(batch.report.continuation, undefined);
    assert.equal(batch.report.discovery, undefined);
  }
  assert.equal(portable.savedCrawl.checkpoint.pending.length, 1);
  const fresh = app();
  await fresh.call('importReport', fresh.call('parseReport', JSON.stringify(portable)));
  await fresh.click({ 'data-crawl-details': target('noindex/') });
  const html = fresh.node('#workbench-results').innerHTML;
  assertStatus(html, 'html', 'pass');
  assertStatus(html, 'indexing', 'warning');
  assert.match(plain(html), /User-agent: Googlebot/);
  assert.ok(plain(html).includes(target('')));
  const row = fresh.call('crawlViewModel').indexed.get(target('noindex/'));
  assert.equal(row.batch, 1);
  assert.ok(row.scan.evidenceOnly, 'the result comes from an older compact finding-free batch');
  assert.equal(source.call('entriesForFilter').length, fresh.call('entriesForFilter').length);
  fresh.run('beginScan = async payload => { globalThis.__resume = payload; };');
  await fresh.call('resumeSession', 'crawl-ui-portable');
  assert.deepEqual(Array.from(fresh.context.__resume.continuation.pending), [target('still-waiting/')]);
  assert.equal(fresh.context.__resume.continuation.batch, 2);
});

test('importing new compact crawl evidence preserves earlier findings and conservative trace omission flags', async () => {
  const { portable } = await portableSession('crawl-ui-upgrade');
  const older = structuredClone(portable), oldFirst = older.savedCrawl.batches.find(item => item.batch === 1).report;
  const evidence = report('crawl-ui-upgrade', 1, 1);
  delete oldFirst.crawlDiagnostics;
  oldFirst.findings = evidence.findings; oldFirst.references = evidence.references; oldFirst.checks = evidence.checks;
  const ui = app(); await ui.call('importReport', older);
  await ui.click({ 'data-crawl-details': target('noindex/') });
  assertStatus(ui.node('#workbench-results').innerHTML, 'indexing', 'unknown');
  await ui.call('importReport', structuredClone(portable));
  const saved = await ui.call('databaseGet', 'crawlBatches', ['crawl-ui-upgrade', 1]);
  assert.equal(saved.report.findings.length, 1);
  assert.equal(saved.report.references[0].snippet, evidence.references[0].snippet);
  await ui.click({ 'data-crawl-details': target('noindex/') });
  assertStatus(ui.node('#workbench-results').innerHTML, 'indexing', 'warning');
  const before = structuredClone(saved.report.crawlDiagnostics), added = structuredClone(before);
  before.checks[0].robotsOmitted = 0; added.checks[0].robotsOmitted = 3;
  const merged = ui.call('mergeCrawlDiagnostics', before, added);
  assert.equal(merged.checks[0].robotsOmitted, 3, 'partial observations never become an apparently complete pass');
});

test('latest checkpoint state does not rewrite earlier observed HTTP evidence', async () => {
  const first = report('crawl-ui-latest', 1), second = report('crawl-ui-latest', 2, 0, { done: true });
  const denied = 'https://example.com/denied/';
  first.pages = [];
  first.checks = [{ requestedUrl: denied, finalUrl: denied, status: 403, contentType: 'text/html', outcome: 'unverified', reason: 'http-403', redirectChain: [] }];
  first.discovery.pages = [{ url: denied, state: 'unavailable', reason: 'http-403', sources: ['link'] }];
  first.continuation.processedOther = [{ url: denied, state: 'unavailable', reason: 'http-403' }];
  second.continuation.audited.push(denied);
  second.continuation.counts.audited = second.continuation.audited.length;
  second.continuation.counts.known = second.continuation.audited.length;
  const ui = app();
  for (const scan of [first, second]) await ui.call('saveCrawlBatch', scan, scan.config, true);
  // Saving and reloading both keep the complete URL ledger out of the ordinary
  // evidence view. The explicit inventory action loads its latest role state.
  for (const view of [ui, app(ui.database)]) {
    await view.call('openSession', 'crawl-ui-latest');
    await view.click({ 'data-crawl-details': denied });
    assert.equal(view.state.coverageCheckpoint, null, 'one URL detail does not replay the full ledger');
    assert.equal(view.call('crawlViewModel').indexed.get(denied).state, 'unavailable');
    assert.match(assertStatus(view.node('#workbench-results').innerHTML, 'response', 'blocked'), /HTTP 403/);
    assert.doesNotMatch(plain(view.node('#workbench-results').innerHTML), /最新の保存記録では/, 'a lazy historical detail does not claim to know the latest queue state');

    await view.call('openCoverage');
    await view.click({ 'data-crawl-details': denied });
    const row = view.call('crawlViewModel').indexed.get(denied), html = view.node('#workbench-results').innerHTML;
    assert.equal(row.state, 'audited', 'the explicitly loaded latest ledger updates the URL role');
    assert.equal(row.batch, 1, 'the HTTP observation still comes from its original batch');
    assert.match(plain(html), /最新の保存記録では/);
    assert.match(assertStatus(html, 'response', 'blocked'), /HTTP 403/);
    assert.doesNotMatch(textOf(gate(html, 'response')), /HTTP 200/);
    assertStatus(html, 'robots', 'unknown');
  }
});

test('reading exports keep a clear detail cap and imported raw evidence cannot create active HTML', async () => {
  const ui = app(), scan = freshScan('crawl-ui-export');
  pending(scan, Array.from({ length: 510 }, (_, i) => target(`remaining-${i}/`)));
  const payload = '</code></pre><img src=x onerror=alert(1)><script>alert(2)</script>';
  scan.crawlTrace.robots[0].rawText += '\n' + payload;
  ui.call('setReport', scan);
  const excerpt = ui.call('crawlDetailsExportRows');
  assert.equal(excerpt.rows.length, 500);
  assert.equal(excerpt.total, 520);
  const markdown = ui.call('crawlDetailsMarkdown');
  assert.match(markdown, /520件のうち500件/);
  assert.match(markdown, /noindex/);
  assert.ok(markdown.includes(target('google-blocked/')));
  assert.match(markdown, /1234 ms/);
  const html = ui.call('crawlUrlHtml', ui.call('crawlViewModel').indexed.get(target('public/')));
  assert.ok(plain(html).includes(payload), 'the saved raw file remains readable evidence');
  assert.equal(elements(html, node => ['script', 'img', 'iframe'].includes(node.tagName)
    || (node.attrs || []).some(attr => /^on/i.test(attr.name) || ['href', 'src'].includes(attr.name) && /^(javascript|data):/i.test(attr.value))).length, 0);
  assert.equal(ui.call('findingSnapshot', scan).crawlDiagnostics.discovery.pages.filter(row => row.state === 'unvisited').length, 0);
  assert.equal(scan.continuation.pending.length, 510, 'bounded reading exports do not truncate the resume queue');
});
