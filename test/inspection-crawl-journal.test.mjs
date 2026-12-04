import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { once } from 'node:events';
import { IDBFactory } from 'fake-indexeddb';
import { createCrawlSession, exportCrawlCheckpoint, scanSite } from '../src/crawler.mjs';
import { validateContinuation } from '../src/continuation.mjs';
import { CHECKPOINT_JOURNAL_STORES, prepareCheckpointWrite, readCheckpointHead, readJournalCheckpoint } from '../web/checkpoint-journal.js';
import { openCrawlDatabase, readCrawlRecord, storageTransaction } from '../web/session-store.js';
import { classifyInspectionUrl, createInspectionPolicy, newInspectionGroup, selectInspectionGroup, updateInspectionGroup } from '../web/inspection-plan.js';
import { createRetiredInspectionRecovery, INSPECTION_RESOURCE_HISTORY_WARNING } from '../web/inspection-recovery.js';

const html = (response, content = '') => {
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end(`<!doctype html><html lang="en"><head><title>Inspection fixture</title><meta name="description" content="Inspection fixture"><meta name="viewport" content="width=device-width"></head><body><h1>Fixture</h1>${content}</body></html>`);
};
const link = path => `<a href="${path}">${path}</a>`;

async function fixture(t) {
  const hits = new Map(); let origin;
  const server = http.createServer((request, response) => {
    hits.set(request.url, (hits.get(request.url) || 0) + 1);
    if (request.url === '/robots.txt' || request.url === '/sitemap_index.xml') { response.writeHead(404); response.end(); return; }
    if (request.url === '/sitemap.xml') {
      response.writeHead(200, { 'Content-Type': 'application/xml' });
      response.end(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${Array.from({ length: 8 }, (_, index) => `<url><loc>${origin}/catalog/p${index + 1}.html</loc></url>`).join('')}</urlset>`);
      return;
    }
    if (request.url === '/blog/') return html(response, link('/blog/first.html') + '<img src="/asset.svg" alt="Fixture">');
    if (request.url === '/blog/first.html') return html(response, ['/catalog/p3.html', '/catalog/p9.html', '/blog/second.html'].map(link).join(''));
    if (request.url === '/blog/second.html') return html(response, link('/catalog/p10.html'));
    if (request.url === '/catalog/p9.html') return html(response, link('/catalog/p11.html'));
    if (request.url === '/asset.svg') { response.writeHead(200, { 'Content-Type': 'image/svg+xml' }); response.end('<svg xmlns="http://www.w3.org/2000/svg"/>'); return; }
    html(response);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  origin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { hits, url: path => `${origin}${path}`, config: { startUrl: `${origin}/blog/`, basePath: '/', inspectionMode: 'diagnostic', allowPrivate: true,
    respectRobots: false, discoverSitemaps: true, maxPages: 2, maxChecks: 100, concurrency: 1 } };
}

function save(db, report, { fail = false } = {}) {
  const checkpoint = report.continuation, delta = checkpoint ? null : report.continuationDelta, progress = checkpoint || report.crawlProgress;
  return storageTransaction(db, ['crawlSessions', 'crawlBatches', ...CHECKPOINT_JOURNAL_STORES], 'readwrite', (tx, controls) => {
    tx.objectStore('crawlSessions').put({ id: progress.sessionId, latestBatch: progress.batch });
    tx.objectStore('crawlBatches').add({ sessionId: progress.sessionId, batch: progress.batch, report });
    prepareCheckpointWrite(tx, controls, { checkpoint, delta, onStored() { if (fail) throw new Error('Injected migration save failure'); } });
  });
}

function legacyCheckpoint(site) {
  const { url } = site, inspectionPolicy = createInspectionPolicy(url('/blog/'));
  let group = newInspectionGroup(classifyInspectionUrl(url('/catalog/p1.html'), inspectionPolicy), url('/catalog/p1.html'));
  for (let id = 2; id <= 8; id++) group = updateInspectionGroup(group, url(`/catalog/p${id}.html`));
  group = updateInspectionGroup(selectInspectionGroup(group), url('/catalog/p9.html'));
  return validateContinuation({ version: 1, sessionId: 'retired-live-journal', batch: 7, startUrl: url('/blog/'), origin: new URL(url('/')).origin, basePath: '/',
    audited: [url('/blog/'), ...group.selected], processedOther: [], pending: [url('/blog/second.html'), url('/catalog/p3.html')],
    pendingResources: [url('/catalog/p3.html')], checkedResources: [url('/catalog/p9.html'), url('/asset.svg'), url('/blog/article.svg')],
    linkOnlyPending: [url('/catalog/p3.html')], linkOnlyChecked: [url('/catalog/p9.html')], omitted: [4, 5, 6, 7].map(id => url(`/catalog/p${id}.html`)),
    inspectionPolicy, inspectionGroups: [group], pendingSitemaps: [], reviewedSitemaps: [url('/sitemap.xml')], discoveryIssues: [], discoveryComplete: false, canContinue: true });
}
function oldReport(checkpoint) {
  const origin = checkpoint.origin;
  return { schemaVersion: 1, kind: 'scan', toolVersion: '0.6.13', startUrl: checkpoint.startUrl, effectiveOrigin: checkpoint.origin,
    config: { basePath: checkpoint.basePath, inspectionMode: 'diagnostic' }, continuation: checkpoint,
    references: [{ kind: 'image', targetUrl: `${origin}/asset.svg` }, { kind: 'link', targetUrl: `${origin}/blog/article.svg` }],
    checks: [{ requestedUrl: `${origin}/asset.svg`, status: 200, contentType: 'image/svg+xml' }, { requestedUrl: `${origin}/blog/article.svg`, status: 200, contentType: 'text/html' }],
    pages: [], findings: [], discovery: { resources: [{ url: `${origin}/blog/article.svg`, sources: ['sitemap'] }] } };
}
function prepared(checkpoint, reports) {
  const builder = createRetiredInspectionRecovery(checkpoint);
  for (const report of reports) builder.addReport(report);
  return builder.finish().checkpoint;
}

test('retired diagnostic snapshots and deltas migrate atomically into full inspection and then resume ordinary delta saving', async t => {
  const site = await fixture(t), { config, url, hits } = site;
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const initial = legacyCheckpoint(site), first = oldReport(initial);
  await save(db, first);
  const latest = validateContinuation({ ...initial, batch: 8, inspection: undefined,
    audited: [...initial.audited, url('/blog/second.html')], pending: [], pendingResources: [], linkOnlyPending: [],
    checkedResources: [...initial.checkedResources, url('/catalog/p3.html'), url('/catalog/p10.html')],
    linkOnlyChecked: [...initial.linkOnlyChecked, url('/catalog/p3.html'), url('/catalog/p10.html')],
    inspectionGroups: [updateInspectionGroup(initial.inspectionGroups[0], url('/catalog/p10.html'))] });
  const progress = { ...latest, pendingSitemapCount: 0, reviewedSitemapCount: 1, pendingResourceCount: 0, checkedResourceCount: latest.checkedResources.length };
  for (const key of ['audited', 'processedOther', 'pending', 'pendingResources', 'checkedResources', 'omitted', 'linkOnlyPending', 'linkOnlyChecked', 'inspectionGroups', 'pendingSitemaps', 'reviewedSitemaps']) delete progress[key];
  const second = { ...oldReport(latest), continuation: undefined, crawlProgress: progress,
    continuationDelta: { kind: 'crawl-checkpoint-delta', version: 1, sessionId: latest.sessionId, startUrl: latest.startUrl, origin: latest.origin, basePath: latest.basePath,
      batch: 8, baseBatch: 7, summary: progress, auditedAdded: [url('/blog/second.html')], pendingRemoved: initial.pending,
      pendingResourcesRemoved: initial.pendingResources, linkOnlyPendingRemoved: initial.linkOnlyPending,
      checkedResourcesAdded: [url('/catalog/p3.html'), url('/catalog/p10.html')], linkOnlyCheckedAdded: [url('/catalog/p3.html'), url('/catalog/p10.html')],
      inspectionGroupsAdded: latest.inspectionGroups } };
  await save(db, second);
  const restored = validateContinuation(await readJournalCheckpoint(db, initial.sessionId));
  assert.deepEqual(restored, latest);
  assert.equal(restored.inspection.planComplete, true);
  const recovered = prepared(restored, [first, second]);
  assert.deepEqual(recovered.pending, [url('/blog/article.svg')]);
  assert.equal(recovered.inspectionResourceRecovery.unresolvedResources, 0);
  const fullSession = createCrawlSession(config, recovered);
  const full = await scanSite(config, { session: fullSession, checkpointMode: 'delta' });
  assert.equal(full.config.inspectionMode, 'full', 'the retired config value cannot reactivate representative selection');
  assert.ok(full.continuation, 'retiring the old partition requires one full snapshot');
  await assert.rejects(save(db, full, { fail: true }), /Injected migration save failure/);
  assert.equal((await readCheckpointHead(db, restored.sessionId)).batch, 8);
  assert.equal(await readCrawlRecord(db, 'crawlCheckpointBases', [restored.sessionId, 9]), undefined);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', [restored.sessionId, 9]), undefined);
  assert.deepEqual(validateContinuation(await readJournalCheckpoint(db, restored.sessionId)), restored);
  await save(db, full);
  let reopened = validateContinuation(await readJournalCheckpoint(db, restored.sessionId));
  assert.deepEqual(reopened, validateContinuation(exportCrawlCheckpoint(fullSession)));
  for (const key of ['inspectionPolicy', 'inspectionGroups', 'inspection', 'omitted', 'linkOnlyPending', 'linkOnlyChecked', 'inspectionResourceRecovery']) assert.equal(reopened[key], undefined, key);
  assert.equal(reopened.counts.known, restored.counts.known);
  for (const target of [...restored.omitted, ...restored.linkOnlyChecked, url('/blog/article.svg')]) assert.ok(reopened.pending.includes(target) || reopened.audited.includes(target), `${target} remains available for HTML inspection`);
  assert.deepEqual(reopened.checkedResources, [url('/asset.svg')]);
  assert.deepEqual((await readCheckpointHead(db, restored.sessionId)).base, { kind: 'snapshot', batch: 9 });
  const next = await scanSite(config, { session: fullSession, checkpointMode: 'delta' });
  assert.equal(next.continuation, undefined, 'later batches return to small delta saves');
  await save(db, next);
  reopened = validateContinuation(await readJournalCheckpoint(db, restored.sessionId));
  assert.deepEqual(reopened, validateContinuation(exportCrawlCheckpoint(fullSession)));
  assert.equal(reopened.discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING), false, 'the CLI boundary respects the browser evidence preparation');
  for (const [batch, report] of [[7, first], [8, second]]) assert.deepEqual((await readCrawlRecord(db, 'crawlBatches', [restored.sessionId, batch])).report, report);
  for (const target of restored.audited) assert.equal(hits.has(new URL(target).pathname), false, 'completed HTML is not refetched');
  assert.equal(hits.get('/blog/article.svg'), 1, 'a sitemap page with an asset suffix receives its missing HTML inspection');
  assert.equal(hits.has('/asset.svg'), false);
  assert.equal(hits.has('/sitemap.xml'), false);
});

test('cancelling immediately after retiring a diagnostic policy still saves every restored HTML candidate', async t => {
  const site = await fixture(t), original = legacyCheckpoint(site), old = oldReport(original), ready = prepared(original, [old]);
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close()); await save(db, old);
  const controller = new AbortController(); controller.abort();
  const result = await scanSite(site.config, { continuation: ready, signal: controller.signal, checkpointMode: 'delta' });
  assert.ok(result.continuation);
  assert.equal(site.hits.size, 0);
  await save(db, result);
  const reopened = validateContinuation(await readJournalCheckpoint(db, original.sessionId));
  assert.equal(reopened.counts.known, original.counts.known);
  assert.deepEqual(reopened.audited, original.audited);
  for (const target of [...original.pending, ...original.omitted, ...original.linkOnlyChecked, site.url('/blog/article.svg')]) assert.ok(reopened.pending.includes(target));
  assert.deepEqual(reopened.pendingResources, []);
  assert.deepEqual(reopened.checkedResources, [site.url('/asset.svg')]);
  assert.equal(reopened.inspectionPolicy, undefined);
});

test('a standalone retired checkpoint cannot turn ambiguous resource roles into a complete full scan', async t => {
  const site = await fixture(t), base = legacyCheckpoint(site);
  const original = validateContinuation({ ...base, inspection: undefined, audited: [site.url('/blog/')], pending: [], pendingResources: [],
    checkedResources: [site.url('/blog/article.svg')], omitted: [], linkOnlyPending: [], linkOnlyChecked: [], inspectionGroups: [] });
  const result = await scanSite(site.config, { continuation: original, checkpointMode: 'delta' });
  assert.equal(result.continuation.canContinue, false);
  assert.equal(result.continuation.discoveryComplete, false);
  assert.equal(result.coverage.complete, false);
  assert.ok(result.continuation.discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING));
  assert.deepEqual(result.continuation.checkedResources, original.checkedResources);
});
