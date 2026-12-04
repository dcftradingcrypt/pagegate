import assert from 'node:assert/strict';
import test from 'node:test';
import http from 'node:http';
import { once } from 'node:events';
import { IDBFactory } from 'fake-indexeddb';
import { LEGACY_URL_LIMIT_WARNING, createLegacyUrlRecovery, legacyUrlLossStatus, validateCrawlRecovery } from '../web/crawl-recovery.js';
import { validateContinuation } from '../src/continuation.mjs';
import { createCrawlSession, exportCrawlCheckpoint, scanSite } from '../src/crawler.mjs';
import { openCrawlDatabase, storageTransaction } from '../web/session-store.js';
import { CHECKPOINT_JOURNAL_STORES, prepareCheckpointWrite, readCheckpointHead, readJournalCheckpoint, validateCheckpointDelta } from '../web/checkpoint-journal.js';

const origin = 'https://recovery.example';
const url = path => `${origin}${path}`;
function checkpoint(overrides = {}) {
  return validateContinuation({ version: 1, sessionId: 'lost-candidates', batch: 4, startUrl: url('/'), origin, basePath: '/',
    audited: [url('/old')], processedOther: [{ url: url('/broken'), state: 'unavailable', reason: 'http-404' }],
    pending: [], pendingResources: [], checkedResources: [], pendingSitemaps: [], reviewedSitemaps: [url('/sitemap.xml')],
    discoveryIssues: [LEGACY_URL_LIMIT_WARNING], discoveryComplete: false, canContinue: false, ...overrides });
}
function report(cp, batch = cp.batch, { references = [], maps = [], compact = false, progress = true, notes = [] } = {}) {
  return { schemaVersion: 1, kind: 'scan', startUrl: cp.startUrl, effectiveOrigin: cp.origin, config: { basePath: cp.basePath },
    references, pages: [], checks: [], findings: [], ...(compact ? { evidenceOnly: true } : {}),
    ...(progress ? { crawlProgress: { version: 1, sessionId: cp.sessionId, batch, startUrl: cp.startUrl, origin: cp.origin, basePath: cp.basePath, discoveryIssues: [...cp.discoveryIssues] } } : {}),
    discovery: { version: 1, inventoryScope: 'batch', pages: [], sitemaps: maps, excluded: [], notes } };
}
function ref(target, kind = 'link') { return { id: `${kind}:${target}`, sourceUrl: url('/old'), targetUrl: target, kind }; }

test('recovery keeps completed identities, correct URL roles, and exact batch provenance', () => {
  const cp = checkpoint({ pending: [url('/waiting-asset')], pendingResources: [url('/waiting-asset')], checkedResources: [url('/checked-asset')] });
  const before = structuredClone(cp), builder = createLegacyUrlRecovery(cp);
  builder.addReport(report(cp, 4, { references: [ref(url('/new#part')), ref(url('/image'), 'image'), ref(url('/old')), ref(url('/broken')), ref(url('/checked-asset')), ref(url('/waiting-asset')), ref('https://elsewhere.example/page'), ref('file:///private'), ref(url('/credential').replace('https://', 'https://user:password@'))], maps: [{ url: url('/sitemap.xml'), state: 'read' }] }));
  builder.addReport(report(cp, 3, { references: [ref(url('/image')), ref(url('/new'))] }));
  const result = builder.finish({ historyComplete: true, boundaryBatch: 2 });
  assert.deepEqual(cp, before, 'the original checkpoint is not mutated');
  assert.deepEqual(result.checkpoint.audited, cp.audited);
  assert.deepEqual(result.checkpoint.processedOther, cp.processedOther);
  assert.deepEqual(result.checkpoint.pending, [url('/waiting-asset'), url('/new'), url('/image'), url('/checked-asset')]);
  assert.deepEqual(result.checkpoint.pendingResources, []);
  assert.deepEqual(result.checkpoint.checkedResources, []);
  assert.deepEqual(result.checkpoint.pendingSitemaps, [url('/sitemap.xml')]);
  assert.deepEqual(result.checkpoint.reviewedSitemaps, []);
  assert.deepEqual(result.checkpoint.discoveryIssues, [LEGACY_URL_LIMIT_WARNING]);
  assert.equal(result.checkpoint.discoveryComplete, false);
  assert.equal(result.crawlRecovery.counts.addedPages, 2);
  assert.equal(result.crawlRecovery.counts.addedResources, 0, 'a recovered resource later linked as a page counts once');
  assert.equal(result.crawlRecovery.counts.promotedPages, 2);
  assert.equal(result.crawlRecovery.counts.invalidReferences, 2);
  assert.equal(result.crawlRecovery.historyComplete, false, 'unsafe source records leave evidence incomplete');
  assert.deepEqual(result.crawlRecovery.provenance, [
    { batch: 3, addedPages: 1, addedResources: 0, promotedPages: 0, requeuedSitemaps: 0 },
    { batch: 4, addedPages: 1, addedResources: 0, promotedPages: 2, requeuedSitemaps: 1 },
  ]);
  assert.deepEqual(validateContinuation(result.checkpoint), result.checkpoint);
});

test('missing and compact evidence stays explicit and sitemap fallback is one-time', () => {
  const cp = checkpoint({ batch: 1000000, reviewedSitemaps: [url('/one.xml'), url('/two.xml')] });
  const builder = createLegacyUrlRecovery(cp);
  builder.addRecord({ type: 'gap', firstBatch: 1, lastBatch: 999998 });
  builder.addReport(report(cp, 999999, { compact: true, references: [ref(url('/known-from-evidence'))] }));
  builder.addRecord({ batch: 1000000, report: null, evidenceState: 'invalid' });
  const result = builder.finish({ historyComplete: false });
  assert.equal(result.crawlRecovery.counts.missingBatches, 999998);
  assert.deepEqual(result.crawlRecovery.batches.missing, [{ firstBatch: 1, lastBatch: 999998 }]);
  assert.equal(result.crawlRecovery.counts.compactBatches, 1);
  assert.equal(result.crawlRecovery.counts.invalidBatches, 1);
  assert.equal(result.crawlRecovery.requeuedAllReviewedSitemaps, true);
  assert.equal(result.crawlRecovery.unknownOmittedUrls, true);
  assert.deepEqual(result.checkpoint.pendingSitemaps, cp.reviewedSitemaps);
  const again = createLegacyUrlRecovery(result.checkpoint);
  assert.equal(again.required, false);
  assert.equal(again.finish().checkpoint, result.checkpoint);
  const after = { ...result.checkpoint, batch: 1000001, pendingSitemaps: [], reviewedSitemaps: cp.reviewedSitemaps };
  const resumed = createLegacyUrlRecovery(after).finish();
  assert.equal(resumed.changed, false);
  assert.deepEqual(resumed.checkpoint.pendingSitemaps, [], 'completed recovery sources are not requeued on another resume');
});

test('warning absence requires recorded issues and foreign reports cannot add URLs', () => {
  const cp = checkpoint(), builder = createLegacyUrlRecovery(cp);
  const old = report(cp, 4, { progress: false, references: [ref(url('/legacy-target'))], notes: [LEGACY_URL_LIMIT_WARNING] });
  assert.equal(legacyUrlLossStatus(old), 'present');
  assert.equal(legacyUrlLossStatus({ ...old, discovery: { notes: [] } }), 'unknown');
  assert.equal(legacyUrlLossStatus({ coverage: { notes: [LEGACY_URL_LIMIT_WARNING] } }), 'present');
  assert.equal(legacyUrlLossStatus({ crawlProgress: { discoveryIssues: [null] } }), 'unknown');
  assert.equal(legacyUrlLossStatus({ continuation: { discoveryIssues: [] }, crawlProgress: { discoveryIssues: [LEGACY_URL_LIMIT_WARNING] } }), 'present');
  builder.addReport(old, { batch: 4 });
  const foreign = report(cp, 3, { references: [ref(url('/must-not-add'))] });
  foreign.crawlProgress.sessionId = 'different-crawl';
  builder.addReport(foreign, { batch: 3 });
  const result = builder.finish({ historyComplete: false });
  assert.deepEqual(result.checkpoint.pending, [url('/legacy-target')]);
  assert.equal(result.crawlRecovery.counts.invalidBatches, 1);
  assert.equal(result.crawlRecovery.historyComplete, false);
});

test('recovery receipts reject forged counts, scope changes, and lost-warning completion', () => {
  const cp = checkpoint(), builder = createLegacyUrlRecovery(cp);
  builder.addReport(report(cp));
  const result = builder.finish({ historyComplete: true, boundaryBatch: 3 }), receipt = result.crawlRecovery;
  assert.throws(() => validateCrawlRecovery({ ...receipt, counts: { ...receipt.counts, missingBatches: -1 } }, cp), /counts/);
  assert.throws(() => validateCrawlRecovery({ ...receipt, sessionId: 'another' }, cp), /different saved crawl/);
  assert.throws(() => validateCrawlRecovery({ ...receipt, appliedBatch: cp.batch }, cp), /receipt/);
  const normalized = validateContinuation({ ...result.checkpoint, discoveryIssues: [], discoveryComplete: true });
  assert.equal(normalized.discoveryComplete, false);
  assert.deepEqual(normalized.discoveryIssues, [LEGACY_URL_LIMIT_WARNING]);
  assert.deepEqual(normalized.crawlRecovery, receipt);
});

async function fixture(t) {
  const hits = new Map(); let actualOrigin;
  const server = http.createServer((req, res) => {
    hits.set(req.url, (hits.get(req.url) || 0) + 1);
    if (req.url === '/sitemap.xml') { res.writeHead(200, { 'Content-Type': 'application/xml' }); res.end(`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${actualOrigin}/old</loc></url><url><loc>${actualOrigin}/sitemap-only</loc></url></urlset>`); return; }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`<!doctype html><html lang="en"><head><title>${req.url}</title></head><body><h1>Page</h1>${req.url === '/asset' ? '<a href="/not-a-navigation">Fallback</a>' : ''}</body></html>`);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); actualOrigin = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { origin: actualOrigin, hits };
}

test('repaired identities, raw warning, and receipt survive live batches and atomic journal replay', async t => {
  const site = await fixture(t), u = path => site.origin + path;
  const cp = checkpoint({ startUrl: u('/'), origin: site.origin, audited: [u('/old')], processedOther: [], reviewedSitemaps: [u('/sitemap.xml')] });
  const builder = createLegacyUrlRecovery(cp);
  builder.addReport(report(cp, cp.batch, { references: [ref(u('/lost')), ref(u('/asset'), 'image')], maps: [{ url: u('/sitemap.xml'), state: 'read' }] }));
  const { checkpoint: repaired, crawlRecovery } = builder.finish({ historyComplete: true, boundaryBatch: 3 });
  const config = { startUrl: u('/'), basePath: '/', allowPrivate: true, respectRobots: false, discoverSitemaps: true, maxPages: 1, maxChecks: 10, concurrency: 1 };
  const session = createCrawlSession(config, repaired), db = await openCrawlDatabase(new IDBFactory());
  t.after(() => db.close());
  const save = (scan, input) => storageTransaction(db, ['crawlBatches', ...CHECKPOINT_JOURNAL_STORES], 'readwrite', (tx, controls) => {
    const batch = scan.continuation?.batch ?? scan.crawlProgress.batch;
    tx.objectStore('crawlBatches').add({ sessionId: cp.sessionId, batch, report: scan });
    prepareCheckpointWrite(tx, controls, input);
  });
  let scan = await scanSite(config, { session, checkpointMode: 'full' });
  assert.equal(scan.continuation.crawlRecovery.appliedBatch, scan.continuation.batch);
  await save(scan, { checkpoint: scan.continuation });
  while (exportCrawlCheckpoint(session).canContinue) {
    scan = await scanSite(config, { session, checkpointMode: 'delta' });
    assert.deepEqual(scan.crawlProgress.crawlRecovery, crawlRecovery);
    await save(scan, { delta: scan.continuationDelta });
  }
  const saved = await readJournalCheckpoint(db, cp.sessionId), head = await readCheckpointHead(db, cp.sessionId);
  assert.deepEqual(saved.crawlRecovery, crawlRecovery);
  assert.deepEqual(head.summary.crawlRecovery, crawlRecovery);
  assert.deepEqual(head.summary.discoveryIssues, [LEGACY_URL_LIMIT_WARNING]);
  assert.equal(saved.discoveryComplete, false);
  assert.deepEqual(saved.pending, []);
  assert.equal(site.hits.get('/old'), undefined);
  assert.equal(site.hits.get('/not-a-navigation'), undefined);
  for (const path of ['/lost', '/asset', '/sitemap-only', '/sitemap.xml']) assert.equal(site.hits.get(path), 1, path);
  assert.equal(createLegacyUrlRecovery(saved).required, false);
  const changed = structuredClone(scan.continuationDelta); changed.summary.discoveryComplete = true;
  assert.throws(() => validateCheckpointDelta(changed), /does not prove complete/);
});

test('recovery does not override an explicit disabled sitemap setting', async t => {
  const site = await fixture(t), cp = checkpoint({ startUrl: site.origin + '/', origin: site.origin, audited: [site.origin + '/old'], processedOther: [], reviewedSitemaps: [site.origin + '/sitemap.xml'] });
  const builder = createLegacyUrlRecovery(cp);
  builder.addReport(report(cp, cp.batch, { maps: [{ url: site.origin + '/sitemap.xml', state: 'read' }] }));
  const repaired = builder.finish({ historyComplete: true, boundaryBatch: 3 }).checkpoint;
  const config = { startUrl: cp.startUrl, basePath: '/', allowPrivate: true, respectRobots: false, discoverSitemaps: false, maxPages: 1, maxChecks: 1 };
  const scan = await scanSite(config, { continuation: repaired });
  assert.equal(site.hits.size, 0);
  assert.deepEqual(scan.continuation.pendingSitemaps, [site.origin + '/sitemap.xml']);
  assert.equal(scan.continuation.canContinue, true);
  assert.equal(scan.continuation.discoveryComplete, false);
  assert.deepEqual(scan.continuation.crawlRecovery, repaired.crawlRecovery);
});
