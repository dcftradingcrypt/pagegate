import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { buildHostedAssets } from '../scripts/build-hosted.mjs';
import { createWorker } from '../hosted/worker.mjs';
import { readJournalCheckpoint } from '../web/checkpoint-journal.js';
import { storageTransaction } from '../web/session-store.js';
import { LEGACY_URL_LIMIT_WARNING } from '../web/crawl-recovery.js';
import { app, report } from './helpers/ui-app.mjs';

const target = 'https://example.com', service = 'https://pagegate-test.chatgpt.site';
const oldUrl = `${target}/old/`, mapUrl = `${target}/sitemap.xml`;
const lossTitle = 'PageGateの旧版で、一部のURLが保存されていません';
const unknownCount = '未登録分の件数は分かりません';
const current = { startUrl: `${target}/`, basePath: '/', maxPages: 1, maxChecks: 25, concurrency: 1, discoverSitemaps: true, respectRobots: true };
const html = path => `<!doctype html><html lang="en"><head><title>${path}</title><meta name="description" content="${path}"></head><body><h1>${path}</h1><a href="/old/">Earlier page</a></body></html>`;
let runnerSequence = 0;

function legacyReport(id, batch, { lost = true, candidates = true, sitemap = true, compact = false } = {}) {
  const scan = report(id, batch, 1, { done: true });
  scan.toolVersion = '0.6.10'; scan.config = { ...current, discoverSitemaps: sitemap };
  scan.references = [{ ...scan.references[0], sourceUrl: oldUrl, targetUrl: oldUrl, kind: 'link', tag: 'a', attribute: 'href', snippet: '<a href="/old/">Earlier page</a>' }];
  if (lost && candidates) scan.references.push(
    { id: 'omitted-page', sourceUrl: oldUrl, targetUrl: `${target}/lost-page/`, kind: 'link', tag: 'a', attribute: 'href', snippet: '<a href="/lost-page/">Lost page</a>', line: 2 },
    { id: 'omitted-image', sourceUrl: oldUrl, targetUrl: `${target}/lost-image.svg`, kind: 'image', tag: 'img', attribute: 'src', snippet: '<img src="/lost-image.svg">', line: 3 },
  );
  scan.pages = compact ? [] : [{ ...scan.pages[0], url: oldUrl, finalUrl: oldUrl, referenceIds: scan.references.map(row => row.id) }];
  scan.checks = compact ? [] : [{ ...scan.checks[0], requestedUrl: oldUrl, finalUrl: oldUrl }];
  scan.findings[0].sourceUrl = oldUrl; scan.findings[0].targetUrl = oldUrl;
  scan.continuation = {
    version: 1, sessionId: id, batch, startUrl: current.startUrl, origin: target, basePath: '/',
    audited: [current.startUrl, oldUrl], processedOther: [], pending: [], pendingResources: [], checkedResources: [],
    pendingSitemaps: [], reviewedSitemaps: sitemap && lost ? [mapUrl] : [],
    discoveryIssues: lost ? [LEGACY_URL_LIMIT_WARNING] : [], discoveryComplete: !lost, canContinue: false,
    counts: { audited: 2, processedOther: 0, pending: 0, checkedResources: 0, known: 2 },
  };
  scan.coverage = { ...scan.coverage, complete: !lost, pageLimitReached: false, notes: lost ? [LEGACY_URL_LIMIT_WARNING] : [] };
  scan.discovery = { ...scan.discovery, status: lost ? 'limited' : 'complete', notes: lost ? [LEGACY_URL_LIMIT_WARNING] : [],
    sitemaps: sitemap && lost ? [{ url: mapUrl, state: 'read', source: 'robots', status: 200, urlsFound: 1 }] : [] };
  if (compact) scan.evidenceOnly = true;
  return scan;
}

async function seed(ui, id, options = {}) {
  await ui.call('saveCrawlBatch', legacyReport(id, 1, { ...options, lost: false }), { ...current, discoverSitemaps: options.sitemap !== false }, true);
  const last = legacyReport(id, 2, options);
  await ui.call('saveCrawlBatch', last, last.config, true);
  // Existing v0.6.11 session metadata did not retain discovery issue details.
  // The last saved report still has them, and lazy opening must surface them.
  const db = await ui.call('openHistoryDb');
  await storageTransaction(db, 'crawlSessions', 'readwrite', (tx, { guard }) => {
    const store = tx.objectStore('crawlSessions'), request = store.get(id);
    request.onsuccess = guard(() => { const saved = request.result; delete saved.discoveryIssues; delete saved.crawlRecovery; store.put(saved); });
  });
  await ui.call('loadHistory');
  return last;
}

async function fixture(ui = app()) {
  const assets = await buildHostedAssets(), hits = new Map(), calls = { batches: 0, modes: [], contexts: [] };
  const worker = createWorker({}, { fetchImpl: async url => {
    const path = new URL(url).pathname;
    hits.set(path, (hits.get(path) || 0) + 1);
    if (path === '/robots.txt') return new Response(`User-agent: *\nAllow: /\nSitemap: ${mapUrl}`, { headers: { 'Content-Type': 'text/plain' } });
    if (path === '/sitemap.xml') return new Response(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${oldUrl}</loc></url><url><loc>${target}/lost-page/</loc></url><url><loc>${target}/sitemap-only/</loc></url></urlset>`, { headers: { 'Content-Type': 'application/xml' } });
    if (path === '/lost-image.svg') return new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', { headers: { 'Content-Type': 'image/svg+xml' } });
    return new Response(html(path), { headers: { 'Content-Type': 'text/html' } });
  } });
  const originalFetch = globalThis.fetch;
  let runner;
  try {
    globalThis.fetch = (path, options) => {
      assert.equal(path, '/api/fetch');
      return worker.fetch(new Request(`${service}${path}`, { ...options, headers: { ...options.headers, Origin: service } }));
    };
    runner = await import(`data:text/javascript;base64,${Buffer.from(assets['/runner.js'].body).toString('base64')}#omission-${++runnerSequence}`);
  } finally { globalThis.fetch = originalFetch; }
  const attach = (next, { stopAfter = Infinity } = {}) => {
    let batches = 0;
    next.context.__shippedRunner = {
      createHostedCrawlSession(...args) { calls.contexts.push(args[1]); return runner.createHostedCrawlSession(...args); },
      async runHostedCheck(payload, options) {
        calls.batches++; calls.modes.push(options.checkpointMode);
        const result = await runner.runHostedCheck(payload, options);
        if (++batches === stopAfter) next.state.stopRequested = true;
        return result;
      },
      exportHostedCrawlCheckpoint: runner.exportHostedCrawlCheckpoint,
    };
    next.run('hostedRunnerPromise = Promise.resolve(__shippedRunner);');
  };
  attach(ui);
  return { ui, hits, calls, attach };
}

const decode = async blob => gunzipSync(Buffer.from(await blob.arrayBuffer())).toString('utf8').trim().split('\n').map(row => JSON.parse(row));

test('legacy URL loss is explicit in lazy report and improvement views and accompanies the AI file', async () => {
  const ui = app(), id = 'visible-legacy-loss';
  await seed(ui, id);
  await ui.call('openSession', id);
  assert.equal(ui.state.coverageCheckpoint, null, 'showing the warning must not replay the full ledger');
  assert.ok(ui.node('#report-content').innerHTML.includes(lossTitle));
  assert.ok(ui.node('#report-content').innerHTML.includes(unknownCount));
  await ui.call('openImprovements', id);
  assert.ok(ui.node('#report-content').innerHTML.includes(lossTitle), 'the improvements view must not hide lost discovery records');
  assert.ok(ui.node('#report-content').innerHTML.includes(unknownCount));
  await ui.call('exportAiResults');
  assert.equal(ui.downloads.length, 1);
  const rows = await decode(ui.downloads[0].blob), footer = rows.at(-1);
  assert.equal(footer.exportComplete, true);
  assert.equal(footer.crawlComplete, false);
  assert.equal(footer.complete, false);
  assert.ok(rows.some(row => row.type === 'inspection-context' && row.progress?.discoveryIssues.includes(LEGACY_URL_LIMIT_WARNING)));
  assert.equal(rows.filter(row => row.type === 'finding').length, 2);
  const message = ui.call('aiExportMessage', footer);
  assert.ok(message.includes(ui.call('t', 'aiExportDone', { n: '2', batches: '2', improvements: '2' })), 'the file can be complete even when the crawl is incomplete');
  assert.ok(message.includes(ui.call('t', 'aiCrawlLoss')), 'download success retains the explicit lost-URL limitation');
});

test('zero known pending URLs with a legacy loss warning never becomes scanDone', async () => {
  const { ui, hits } = await fixture(), id = 'empty-known-queue-loss';
  await seed(ui, id, { candidates: false, sitemap: false });
  ui.context.__messages = [];
  ui.run('const originalNotify = notify; notify = (message, error) => { __messages.push(message); originalNotify(message, error); };');
  await ui.call('resumeSession', id);
  assert.notEqual(ui.state.job?.state, 'done');
  assert.equal(ui.context.__messages.includes(ui.call('t', 'scanDone')), false);
  assert.equal(hits.has('/'), false);
  assert.equal(hits.has('/old/'), false);
  await ui.call('openSession', id);
  assert.ok(ui.node('#report-content').innerHTML.includes(lossTitle));
  assert.ok(ui.node('#report-content').innerHTML.includes(unknownCount));
});

test('shipped resume restores recorded links and sitemap candidates, commits its receipt with the report, and never repeats recovery', async () => {
  const { ui, hits, calls, attach } = await fixture(), id = 'resume-recorded-omissions';
  const original = await seed(ui, id);
  attach(ui, { stopAfter: 1 });
  ui.run(`
    const originalRecoveryTransaction = storageTransaction;
    let failRecoverySave = true;
    storageTransaction = (...args) => {
      if (failRecoverySave && args[2] === 'readwrite' && Array.isArray(args[1]) && args[1].includes('crawlBatches') && progressOf(currentScan())?.batch === 3) {
        failRecoverySave = false;
        return Promise.reject(Object.assign(new Error('Synthetic recovery save failure'), {code:'PAGEGATE_STORAGE_TIMEOUT'}));
      }
      return originalRecoveryTransaction(...args);
    };
  `);
  await ui.call('resumeSession', id);
  assert.equal(ui.state.persistenceError, true, ui.state.pauseReason);
  const db = await ui.call('openHistoryDb'), before = await readJournalCheckpoint(db, id);
  assert.equal(before.batch, 2);
  assert.equal(before.crawlRecovery, undefined, 'recovery must not be committed before its report');
  assert.equal(await ui.call('databaseGet', 'crawlBatches', [id, 3]), undefined);
  assert.equal(ui.state.pendingSave.report.continuation.crawlRecovery.status, 'recovered-recorded-candidates');
  const requestsBeforeRetry = JSON.stringify([...hits]);
  await ui.call('retryCurrentSave');
  assert.equal(ui.state.persistenceError, false, ui.state.pauseReason);
  assert.equal(JSON.stringify([...hits]), requestsBeforeRetry, 'save retry never repeats network work');
  const saved = await readJournalCheckpoint(db, id), receipt = saved.crawlRecovery;
  assert.equal(saved.batch, 3);
  assert.equal(receipt.sourceBatch, 2); assert.equal(receipt.appliedBatch, 3);
  assert.equal(receipt.counts.addedPages, 1); assert.equal(receipt.counts.addedResources, 1);
  assert.equal(receipt.counts.requeuedSitemaps, 1); assert.equal(receipt.boundaryBatch, 1);
  assert.equal(receipt.historyComplete, true); assert.equal(receipt.unknownOmittedUrls, true);
  const savedReport = await ui.call('databaseGet', 'crawlBatches', [id, 3]);
  assert.deepEqual(savedReport.report.crawlProgress.crawlRecovery, receipt);
  assert.deepEqual((await ui.call('databaseGet', 'crawlBatches', [id, 2])).report.references, original.references, 'the old evidence stays unchanged');
  assert.ok(saved.audited.includes(oldUrl));
  assert.equal(hits.get('/sitemap.xml'), 1);
  assert.equal(hits.has('/'), false); assert.equal(hits.has('/old/'), false);
  assert.ok(calls.contexts[0].pending.includes(`${target}/lost-page/`));
  assert.ok(calls.contexts[0].pendingResources.includes(`${target}/lost-image.svg`));
  assert.ok(calls.contexts[0].pendingSitemaps.includes(mapUrl));

  const fresh = app(ui.database);
  attach(fresh);
  await fresh.call('loadHistory');
  await fresh.call('resumeSession', id);
  assert.equal(fresh.state.persistenceError, false, fresh.state.pauseReason);
  assert.notEqual(fresh.state.job?.state, 'done', 'unknown lost targets cannot be reported as a completed crawl');
  const completed = await readJournalCheckpoint(await fresh.call('openHistoryDb'), id);
  assert.deepEqual([...completed.audited].sort(), [current.startUrl, oldUrl, `${target}/lost-page/`, `${target}/sitemap-only/`].sort());
  assert.deepEqual(completed.checkedResources, [`${target}/lost-image.svg`]);
  assert.deepEqual(completed.pending, []);
  assert.deepEqual(completed.crawlRecovery, receipt);
  assert.deepEqual(completed.discoveryIssues, [LEGACY_URL_LIMIT_WARNING]);
  assert.equal(completed.discoveryComplete, false);
  for (const path of ['/lost-page/', '/lost-image.svg', '/sitemap.xml']) assert.equal(hits.get(path), 1, `${path} was already completed before the reload`);
  assert.deepEqual(saved.pending, [`${target}/sitemap-only/`]);
  const earlierHits = new Map(JSON.parse(requestsBeforeRetry));
  assert.equal(hits.get('/sitemap-only/'), (earlierHits.get('/sitemap-only/') || 0) + 1, 'an uninspected pending page is fetched once when the new UI resumes it');
  assert.equal(hits.has('/'), false); assert.equal(hits.has('/old/'), false);
  const fetched = JSON.stringify([...hits]);
  await fresh.call('resumeSession', id);
  assert.equal(JSON.stringify([...hits]), fetched, 'a recorded recovery is not requeued on another resume');
});

test('missing and finding-only recovery evidence stays explicit after resuming', async () => {
  const { ui } = await fixture(), id = 'recovery-evidence-gaps';
  for (const batch of [1, 3, 4]) {
    const scan = legacyReport(id, batch, { lost: batch > 1, compact: batch === 3 });
    await ui.call('saveCrawlBatch', scan, scan.config, true);
  }
  await ui.call('resumeSession', id);
  assert.equal(ui.state.persistenceError, false, ui.state.pauseReason);
  const saved = await readJournalCheckpoint(await ui.call('openHistoryDb'), id);
  assert.equal(saved.crawlRecovery.counts.missingBatches, 1);
  assert.equal(saved.crawlRecovery.counts.compactBatches, 1);
  assert.equal(saved.crawlRecovery.historyComplete, false);
  assert.equal(saved.crawlRecovery.unknownOmittedUrls, true);
  await ui.call('openSession', id);
  assert.ok(ui.node('#report-content').innerHTML.includes(lossTitle));
  assert.ok(ui.node('#report-content').innerHTML.includes('欠落1回'));
  assert.ok(ui.node('#report-content').innerHTML.includes('指摘だけの保存1回'));
  assert.ok(ui.node('#report-content').innerHTML.includes('当時の全リンクを確認できません'));
});

test('opening a different clean crawl never attaches the earlier crawl loss warning or recovery action', async () => {
  const ui = app(), lostId = 'selected-loss-a', cleanId = 'selected-clean-b';
  await seed(ui, lostId);
  for (const batch of [1, 2, 3]) {
    const scan = legacyReport(cleanId, batch, { lost: false });
    await ui.call('saveCrawlBatch', scan, scan.config, true);
  }
  await ui.call('openSession', lostId);
  assert.ok(ui.node('#report-content').innerHTML.includes(lossTitle));
  const earlierScan = ui.state.report, cleanSession = await ui.call('databaseGet', 'crawlSessions', cleanId);
  const mixed = ui.call('renderCrawlIntegrity', earlierScan, cleanSession);
  assert.equal(mixed.includes(lossTitle), false, 'a report from A cannot supply a loss warning for metadata from B');
  assert.equal(mixed.includes(`data-session-resume="${cleanId}"`), false);

  const opening = ui.call('openImprovements', cleanId);
  assert.equal(ui.state.improvements.sessionId, cleanId);
  assert.equal(ui.state.improvements.loading, true);
  assert.equal(ui.node('#report-content').innerHTML.includes(lossTitle), false, 'the loading frame must not reuse the previously selected crawl warning');
  assert.equal(ui.node('#report-content').innerHTML.includes('data-session-resume='), false);
  await opening;
  assert.equal(ui.node('#report-content').innerHTML.includes(lossTitle), false);
  assert.equal(ui.node('#report-content').innerHTML.includes('data-session-resume='), false);
  assert.equal(ui.state.improvements.metadata.id, cleanId);
});

test('a malformed recovery property cannot pass import validation or silently suppress recovery on resume', async () => {
  const ui = app(), id = 'invalid-recovery-receipt', malformed = legacyReport(id, 2);
  malformed.continuation.crawlRecovery = {};
  await assert.rejects(ui.call('importReport', malformed), error => error.message === ui.call('t', 'invalidReport') || /recovery/i.test(error.message));
  assert.equal(await ui.call('databaseGet', 'crawlSessions', id), undefined);
  ui.state.importedCheckpoint = { checkpoint: malformed.continuation, current: malformed.config };
  let failure = null;
  try { await ui.call('resumeSession', id); } catch (error) { failure = error.message; }
  failure ||= ui.state.job?.error;
  assert.ok(failure, 'an unvalidated property must not turn the loss case into a normal no-work notification');
  assert.ok(failure === ui.call('t', 'resumeUnavailable') || /recovery|invalid/i.test(failure));
  assert.equal(ui.state.running, false);
  assert.equal(await ui.call('databaseGet', 'crawlSessions', id), undefined);
});

test('Markdown and static HTML exports keep the loss warning and unknown count without a recovery button', async () => {
  const ui = app(), id = 'portable-loss-explanation';
  await seed(ui, id);
  await ui.call('openSession', id);
  const markdown = ui.call('makeMarkdown'), htmlReport = ui.call('makeHtml');
  for (const exported of [markdown, htmlReport]) {
    assert.ok(exported.includes(lossTitle));
    assert.ok(exported.includes(unknownCount));
    assert.ok(exported.includes(LEGACY_URL_LIMIT_WARNING));
  }
  assert.equal(htmlReport.includes('data-session-resume='), false, 'a static export cannot run recovery');
  assert.equal(htmlReport.includes('記録からURLを戻して再開'), false);
});
