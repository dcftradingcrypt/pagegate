import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { once } from 'node:events';
import { IDBFactory } from 'fake-indexeddb';
import { createCrawlSession, exportCrawlCheckpoint, scanSite } from '../src/crawler.mjs';
import { validateContinuation } from '../src/continuation.mjs';
import { CHECKPOINT_JOURNAL_STORES, prepareCheckpointWrite, readCheckpointHead, readJournalCheckpoint } from '../web/checkpoint-journal.js';
import { openCrawlDatabase, readCrawlRecord, storageTransaction } from '../web/session-store.js';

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

function save(db, report) {
  const checkpoint = report.continuation, delta = checkpoint ? null : report.continuationDelta, progress = checkpoint || report.crawlProgress;
  return storageTransaction(db, ['crawlSessions', 'crawlBatches', ...CHECKPOINT_JOURNAL_STORES], 'readwrite', (tx, controls) => {
    tx.objectStore('crawlSessions').put({ id: progress.sessionId, latestBatch: progress.batch });
    tx.objectStore('crawlBatches').add({ sessionId: progress.sessionId, batch: progress.batch, report });
    prepareCheckpointWrite(tx, controls, { checkpoint, delta });
  });
}

test('real diagnostic deltas replay their inspection roles and can become a full-mode snapshot without losing evidence', async t => {
  const site = await fixture(t), { config, url, hits } = site;
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const session = createCrawlSession(config);
  const first = await scanSite(config, { session, checkpointMode: 'delta' });
  assert.equal(first.continuation, undefined, 'ordinary diagnostic batches emit changes, not a full URL ledger');
  assert.equal(first.continuationDelta.baseBatch, 0);
  assert.equal(first.crawlProgress.batch, 1);
  assert.deepEqual(first.crawlProgress.inspectionPolicy, first.inspectionPolicy);
  await save(db, first);
  const initial = validateContinuation(await readJournalCheckpoint(db, first.crawlProgress.sessionId));
  assert.deepEqual(initial.inspectionPolicy, first.inspectionPolicy);
  assert.deepEqual(initial.inspectionGroups[0].selected, [1, 2, 8].map(id => url(`/catalog/p${id}.html`)));
  assert.deepEqual(new Set(initial.omitted), new Set([4, 5, 6, 7].map(id => url(`/catalog/p${id}.html`))));
  assert.deepEqual(new Set(initial.linkOnlyPending), new Set([3, 9].map(id => url(`/catalog/p${id}.html`))));
  assert.deepEqual(initial.linkOnlyChecked, []);
  assert.equal(initial.inspectionGroups[0].total, 9);
  assert.equal(initial.inspection.planComplete, false);
  assert.ok(initial.linkOnlyPending.every(target => initial.pendingResources.includes(target) && initial.pending.includes(target)));

  const second = await scanSite({ ...config, maxPages: 20 }, { session, checkpointMode: 'delta' });
  assert.equal(second.continuation, undefined);
  assert.equal(second.continuationDelta.baseBatch, 1);
  await save(db, second);
  const restored = validateContinuation(await readJournalCheckpoint(db, first.crawlProgress.sessionId));
  assert.deepEqual(restored, validateContinuation(exportCrawlCheckpoint(session)), 'stored changes reconstruct the exact live checkpoint');
  assert.deepEqual(restored.inspectionPolicy, initial.inspectionPolicy);
  assert.deepEqual(restored.inspectionGroups[0].selected, initial.inspectionGroups[0].selected);
  assert.equal(restored.inspectionGroups[0].total, 10, 'the existing closed group is updated rather than duplicated');
  assert.deepEqual(restored.omitted, initial.omitted);
  assert.deepEqual(restored.linkOnlyPending, []);
  assert.deepEqual(new Set(restored.linkOnlyChecked), new Set([3, 9, 10].map(id => url(`/catalog/p${id}.html`))));
  assert.equal(restored.inspection.planComplete, true);
  assert.equal(restored.discoveryComplete, false);
  assert.equal(restored.canContinue, false);
  assert.equal(restored.counts.known, 14);
  assert.equal(hits.has('/catalog/p11.html'), false, 'response-only navigation is not expanded');
  for (const target of restored.linkOnlyChecked) assert.equal(second.checks.find(row => row.requestedUrl === target).readMode, 'headers');
  const head = await readCheckpointHead(db, restored.sessionId);
  assert.deepEqual(head.summary.inspectionPolicy, restored.inspectionPolicy);
  assert.deepEqual(head.summary.inspection, restored.inspection);
  assert.equal(head.base.kind, 'empty');
  assert.equal(await readCrawlRecord(db, 'crawlCheckpointBases', [restored.sessionId, 1]), undefined);

  const fullConfig = { ...config, inspectionMode: 'full' }, fullSession = createCrawlSession(fullConfig, restored);
  const full = await scanSite(fullConfig, { session: fullSession, checkpointMode: 'delta' });
  assert.ok(full.continuation, 'changing inspection method requires one full snapshot');
  await save(db, full);
  const reopened = validateContinuation(await readJournalCheckpoint(db, restored.sessionId));
  assert.deepEqual(reopened, validateContinuation(exportCrawlCheckpoint(fullSession)));
  for (const key of ['inspectionPolicy', 'inspectionGroups', 'inspection', 'omitted', 'linkOnlyPending', 'linkOnlyChecked']) assert.equal(reopened[key], undefined, key);
  assert.equal(reopened.counts.known, restored.counts.known);
  assert.equal(reopened.canContinue, true, 'the full scan retains work beyond this deliberately small batch');
  for (const target of [...restored.omitted, ...restored.linkOnlyChecked]) assert.ok(reopened.pending.includes(target) || reopened.audited.includes(target), `${target} remains available for full HTML inspection`);
  assert.deepEqual(reopened.checkedResources, [url('/asset.svg')], 'an actual asset keeps its response-check role');
  assert.deepEqual((await readCheckpointHead(db, restored.sessionId)).base, { kind: 'snapshot', batch: 3 });
  for (const report of [first, second]) assert.deepEqual((await readCrawlRecord(db, 'crawlBatches', [restored.sessionId, report.crawlProgress.batch])).report, report);
  for (const target of restored.audited) assert.equal(hits.get(new URL(target).pathname), 1, 'full-mode switching does not refetch completed HTML');
  assert.equal(hits.get('/asset.svg'), 1);
  assert.equal(hits.get('/sitemap.xml'), 1);
});
