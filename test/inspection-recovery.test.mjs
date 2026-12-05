import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { validateContinuation } from '../src/continuation.mjs';
import { createInspectionPolicy } from '../web/inspection-plan.js';
import { createRetiredInspectionRecovery, INSPECTION_RESOURCE_HISTORY_WARNING, validateInspectionResourceRecovery } from '../web/inspection-recovery.js';
import { recoverRetiredInspection } from '../web/crawl-recovery-store.js';
import { openCrawlDatabase, readCrawlRecord, storageTransaction } from '../web/session-store.js';

const origin = 'https://retired.example', url = path => origin + path;
function checkpoint(resources, overrides = {}) {
  return validateContinuation({ version: 1, sessionId: 'retired-inspection', batch: 3, startUrl: url('/blog/'), origin, basePath: '/',
    audited: [url('/blog/')], processedOther: [], pending: [], pendingResources: [], checkedResources: resources,
    omitted: [], linkOnlyPending: [], linkOnlyChecked: [], inspectionPolicy: createInspectionPolicy(url('/blog/')),
    inspectionGroups: [], pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [], discoveryComplete: false, canContinue: false, ...overrides });
}
function report(cp, batch, { references = [], checks = [], resources = [], compact = false } = {}) {
  return { schemaVersion: 1, kind: 'scan', startUrl: cp.startUrl, effectiveOrigin: cp.origin, config: { basePath: cp.basePath },
    crawlProgress: { version: 1, sessionId: cp.sessionId, batch, startUrl: cp.startUrl, origin: cp.origin, basePath: cp.basePath, discoveryIssues: [] },
    references, checks, pages: [], findings: [], discovery: { resources, sitemaps: [] }, ...(compact ? { evidenceOnly: true } : {}) };
}
const ref = (targetUrl, kind = 'link') => ({ targetUrl, kind, sourceUrl: url('/blog/') });
const check = (requestedUrl, contentType) => ({ requestedUrl, contentType, status: 200 });

test('saved navigation and sitemap evidence recover HTML hidden behind resource extensions, retaining real assets', () => {
  const paths = ['/blog/article.svg', '/blog/from-map.png', '/broken-image.svg', '/library.js', '/download.pdf', '/unknown.webp', '/pending.png'].map(url);
  const cp = checkpoint(paths.slice(0, 6), { pending: [paths[6]], pendingResources: [paths[6]] }), before = structuredClone(cp);
  const builder = createRetiredInspectionRecovery(cp);
  builder.addReport(report(cp, 3, { references: [ref(paths[0], 'image'), ref(paths[2], 'image'), ref(paths[3], 'script'), ref(paths[4]), ref(paths[6])],
    checks: [check(paths[0], 'text/html; charset=utf-8'), check(paths[1], 'application/xhtml+xml'), check(paths[2], 'text/html'), check(paths[3], 'text/javascript'), check(paths[4], 'application/pdf')],
    resources: [{ url: paths[1], sources: ['sitemap'] }] }));
  builder.addReport(report(cp, 2, { references: [ref(paths[0])] }));
  builder.addReport(report(cp, 1));
  const result = builder.finish({ historyComplete: true });
  assert.deepEqual(cp, before);
  assert.deepEqual(new Set(result.checkpoint.pending), new Set([paths[0], paths[1], paths[6]]));
  assert.deepEqual(result.checkpoint.pendingResources, []);
  assert.equal(result.checkpoint.runnablePendingCount, 3, 'promoting saved navigation updates the compact runnable total before the next crawl');
  assert.deepEqual(result.checkpoint.checkedResources, [paths[2], paths[3], paths[4], paths[5]]);
  assert.equal(result.promotedResources, 3);
  assert.equal(result.unresolvedResources, 1);
  assert.equal(result.historyComplete, true, 'all reports can be present while one resource still lacks role evidence');
  assert.equal(result.checkpoint.counts.known, cp.counts.known);
  assert.deepEqual(result.checkpoint.inspectionResourceRecovery, { version: 1, inspectedThroughBatch: 3, reviewedResources: 7,
    promotedResources: 3, retainedResources: 3, unresolvedResources: 1, historyComplete: true });
  assert.ok(result.checkpoint.discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING));
  assert.deepEqual(validateContinuation(result.checkpoint), result.checkpoint);
  const again = createRetiredInspectionRecovery(result.checkpoint);
  assert.equal(again.required, false);
  assert.equal(again.finish().checkpoint, result.checkpoint);
});

test('compact or missing history keeps unknown resource roles visible and never invents page intent', () => {
  const hidden = url('/blog/article.svg'), image = url('/logo.svg'), linkOnly = url('/catalog/p3.html');
  const cp = checkpoint([hidden, image, linkOnly], { linkOnlyChecked: [linkOnly] });
  const builder = createRetiredInspectionRecovery(cp);
  builder.addRecord({ type: 'gap', firstBatch: 1, lastBatch: 2 });
  builder.addReport(report(cp, 3, { compact: true, references: [ref(image, 'image')], checks: [check(hidden, 'text/html'), check(image, 'image/svg+xml')] }));
  const result = builder.finish({ historyComplete: false });
  assert.deepEqual(result.checkpoint.pending, []);
  assert.deepEqual(result.checkpoint.linkOnlyChecked, [linkOnly], 'the core handles explicitly recorded response-only pages separately');
  assert.equal(result.checkpoint.inspectionResourceRecovery.reviewedResources, 2);
  assert.equal(result.unresolvedResources, 1);
  assert.equal(result.historyComplete, false);
  assert.ok(result.checkpoint.discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING));
  const plain = createRetiredInspectionRecovery(cp).finish();
  assert.equal(plain.unresolvedResources, 2, 'a standalone checkpoint supplies no response or navigation evidence');
  assert.equal(plain.checkpoint.discoveryComplete, false);
  assert.equal(plain.checkpoint.checkedResources, cp.checkedResources, 'missing evidence does not require copying the resource ledger');
});

test('an HTML response used as an asset cannot conceal a missing batch with possible navigation evidence', () => {
  const target = url('/blog/article.svg'), cp = checkpoint([target], { batch: 2 });
  const builder = createRetiredInspectionRecovery(cp);
  builder.addReport(report(cp, 1, { references: [ref(target, 'image')], checks: [check(target, 'text/html')] }));
  builder.addRecord({ type: 'gap', firstBatch: 2, lastBatch: 2 });
  const result = builder.finish({ historyComplete: false });
  assert.equal(result.unresolvedResources, 1);
  assert.equal(result.checkpoint.inspectionResourceRecovery.retainedResources, 0);
  assert.ok(result.checkpoint.discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING));
});

test('resource recovery markers are bound to the old checkpoint and restore a removed uncertainty warning', () => {
  const cp = checkpoint([url('/unknown.svg')]), prepared = createRetiredInspectionRecovery(cp).finish().checkpoint;
  for (const mutation of [
    { inspectedThroughBatch: 2 }, { unresolvedResources: -1 }, { reviewedResources: 2 }, { retainedResources: 1 }, { historyComplete: 'yes' },
  ]) assert.throws(() => validateInspectionResourceRecovery({ ...prepared.inspectionResourceRecovery, ...mutation }, prepared), /marker|count|totals/);
  assert.throws(() => validateInspectionResourceRecovery(prepared.inspectionResourceRecovery, { ...prepared, inspectionPolicy: null }), /marker/);
  assert.throws(() => validateContinuation({ ...prepared, checkedResources: [] }), /totals/);
  const repaired = validateContinuation({ ...prepared, discoveryIssues: [], discoveryComplete: true });
  assert.equal(repaired.discoveryComplete, false);
  assert.ok(repaired.discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING));
  assert.ok(createRetiredInspectionRecovery({ ...prepared, discoveryIssues: [] }).finish().checkpoint.discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING));
  const { inspectionPolicy, inspection, inspectionGroups, omitted, linkOnlyPending, linkOnlyChecked, ...full } = cp;
  assert.equal(createRetiredInspectionRecovery(full).finish().checkpoint, full, 'ordinary full checkpoints are unchanged');
});

test('foreign evidence cannot promote an existing resource and compact positive navigation still can', () => {
  const target = url('/blog/article.svg'), cp = checkpoint([target]), builder = createRetiredInspectionRecovery(cp);
  const foreign = report(cp, 3, { references: [ref(target)] }); foreign.crawlProgress.sessionId = 'elsewhere';
  builder.addReport(foreign);
  builder.addReport(report(cp, 2, { compact: true, references: [ref(`${target}#section`)] }));
  const result = builder.finish();
  assert.equal(result.promotedResources, 1);
  assert.equal(result.unresolvedResources, 0);
  assert.equal(result.historyComplete, false);
  assert.deepEqual(result.checkpoint.pending, [target]);
  assert.equal(result.checkpoint.discoveryIssues.includes(INSPECTION_RESOURCE_HISTORY_WARNING), false);
});

async function seed(db, cp, reports) {
  await storageTransaction(db, ['crawlSessions', 'crawlBatches', 'crawlCheckpoints'], 'readwrite', tx => {
    tx.objectStore('crawlSessions').put({ id: cp.sessionId, latestBatch: cp.batch });
    tx.objectStore('crawlCheckpoints').put({ id: cp.sessionId, checkpoint: cp });
    for (const value of reports) tx.objectStore('crawlBatches').put({ sessionId: cp.sessionId, batch: value.crawlProgress.batch, report: value });
  });
}

test('retired inspection preparation reads all batches despite clean legacy-limit boundaries and writes nothing', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const target = url('/blog/article.svg'), cp = checkpoint([target]);
  await seed(db, cp, [report(cp, 1, { references: [ref(target)] }), report(cp, 2), report(cp, 3, { checks: [check(target, 'text/html')] })]);
  const progress = [], result = await recoverRetiredInspection(db, cp, { keyRange: IDBKeyRange, onProgress: value => progress.push(value.batch) });
  assert.deepEqual(progress, [3, 2, 1]);
  assert.equal(result.promotedResources, 1);
  assert.equal(result.historyComplete, true);
  assert.deepEqual((await readCrawlRecord(db, 'crawlCheckpoints', cp.sessionId)).checkpoint, cp);
  const repeated = await recoverRetiredInspection(db, result.checkpoint, { keyRange: IDBKeyRange, onProgress() { assert.fail('a prepared checkpoint must not reread history'); } });
  assert.equal(repeated.required, false);
  assert.equal(repeated.checkpoint, result.checkpoint);
});

test('retired inspection preparation stops on cancellation or a concurrently advanced session without changing storage', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint([url('/blog/article.svg')]);
  await seed(db, cp, [report(cp, 1), report(cp, 2), report(cp, 3)]);
  const controller = new AbortController();
  await assert.rejects(recoverRetiredInspection(db, cp, { keyRange: IDBKeyRange, signal: controller.signal, onProgress: () => controller.abort() }), { name: 'AbortError' });
  assert.deepEqual((await readCrawlRecord(db, 'crawlCheckpoints', cp.sessionId)).checkpoint, cp);
  await storageTransaction(db, 'crawlSessions', 'readwrite', tx => tx.objectStore('crawlSessions').put({ id: cp.sessionId, latestBatch: 4 }));
  await assert.rejects(recoverRetiredInspection(db, cp, { keyRange: IDBKeyRange }), { code: 'PAGEGATE_CRAWL_CONFLICT' });
  assert.deepEqual((await readCrawlRecord(db, 'crawlCheckpoints', cp.sessionId)).checkpoint, cp);
});
