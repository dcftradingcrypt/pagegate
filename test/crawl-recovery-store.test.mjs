import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openCrawlDatabase, readCrawlRecord, storageTransaction } from '../web/session-store.js';
import { readLegacyRecoveryRecords, recoverLegacyStoredCrawl } from '../web/crawl-recovery-store.js';
import { LEGACY_URL_LIMIT_WARNING } from '../web/crawl-recovery.js';

const origin = 'https://saved.example';
const target = path => origin + path;
const options = { keyRange: IDBKeyRange };
function checkpoint(batch = 7) {
  return { version: 1, sessionId: 'legacy-omission', batch, startUrl: target('/'), origin, basePath: '/',
    audited: [target('/')], processedOther: [], pending: [target('/waiting')], pendingResources: [], checkedResources: [],
    pendingSitemaps: [], reviewedSitemaps: [target('/sitemap.xml')], discoveryIssues: [LEGACY_URL_LIMIT_WARNING],
    counts: { audited: 1, processedOther: 0, pending: 1, checkedResources: 0, known: 2 }, canContinue: true, discoveryComplete: false };
}
function report(cp, batch, { warning = true, compact = false, progress = true, refs = [] } = {}) {
  const value = { schemaVersion: 1, kind: 'scan', startUrl: cp.startUrl, effectiveOrigin: cp.origin, config: { basePath: cp.basePath },
    references: refs, pages: [], checks: [], findings: [], discovery: { notes: [], sitemaps: [] },
    ...(compact ? { evidenceOnly: true } : {}) };
  if (progress) value.crawlProgress = { version: 1, sessionId: cp.sessionId, batch, startUrl: cp.startUrl, origin: cp.origin, basePath: cp.basePath,
    counts: cp.counts, discoveryIssues: warning ? [LEGACY_URL_LIMIT_WARNING] : [], canContinue: true, discoveryComplete: false };
  return value;
}
async function seed(db, cp, rows) {
  await storageTransaction(db, ['crawlSessions', 'crawlBatches', 'crawlCheckpoints'], 'readwrite', tx => {
    tx.objectStore('crawlSessions').put({ id: cp.sessionId, latestBatch: cp.batch, updatedAt: '2026-12-05T00:00:00.000Z' });
    tx.objectStore('crawlCheckpoints').put({ id: cp.sessionId, checkpoint: cp });
    for (const [batch, value] of rows) tx.objectStore('crawlBatches').put({ sessionId: cp.sessionId, batch, report: value });
  });
}
function instrument(db) {
  const reads = [], writes = [], original = db.transaction.bind(db);
  db.transaction = (...args) => {
    const tx = original(...args), objectStore = tx.objectStore.bind(tx);
    tx.objectStore = name => {
      const store = objectStore(name);
      if (name === 'crawlBatches') {
        const cursor = store.openCursor.bind(store);
        store.openCursor = (...values) => { reads.push(values[0].upper[1]); return cursor(...values); };
      }
      for (const method of ['add', 'put', 'delete', 'clear']) {
        const original = store[method].bind(store);
        store[method] = (...values) => { writes.push({ name, method }); return original(...values); };
      }
      return store;
    };
    return tx;
  };
  return { reads, writes };
}
async function collect(db, cp, overrides) {
  const records = [];
  for await (const record of readLegacyRecoveryRecords(db, cp, { ...options, ...overrides })) records.push(record);
  return records;
}

test('recovery reads only the warning suffix and preserves untouched reports/checkpoint', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint(7000);
  await seed(db, cp, [
    [1, report(cp, 1, { warning: false })],
    [6997, report(cp, 6997, { warning: false })],
    [6998, report(cp, 6998)], [6999, report(cp, 6999)], [7000, report(cp, 7000)],
  ]);
  const events = instrument(db), records = await collect(db, cp);
  assert.deepEqual(events.reads, [7000, 6999, 6998, 6997]);
  assert.deepEqual(records.filter(row => row.type === 'report').map(row => row.batch), [7000, 6999, 6998]);
  assert.deepEqual(records.at(-1), { type: 'summary', boundaryBatch: 6997, historyComplete: true,
    firstInspectedBatch: 7000, lastInspectedBatch: 6998, inspectedBatches: 3, readReports: 4, missingBatchRanges: [], unknownWarningBatches: [] });
  assert.deepEqual(events.writes, []);
  assert.deepEqual((await readCrawlRecord(db, 'crawlCheckpoints', cp.sessionId)).checkpoint, cp);
  assert.equal((await readCrawlRecord(db, 'crawlBatches', [cp.sessionId, 1])).report.crawlProgress.discoveryIssues.length, 0);
});

test('missing spans stay exact ranges; compact and unknown warnings do not conceal gaps', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint(1_000_000);
  await seed(db, cp, [[999_999, report(cp, 999_999)], [8, report(cp, 8, { compact: true, progress: false })],
    [7, report(cp, 7, { compact: true })], [6, report(cp, 6, { warning: false })]]);
  const events = instrument(db), records = await collect(db, cp), summary = records.at(-1);
  assert.deepEqual(events.reads, [1_000_000, 999_998, 7, 6]);
  assert.deepEqual(summary.missingBatchRanges, [{ firstBatch: 1_000_000, lastBatch: 1_000_000 }, { firstBatch: 9, lastBatch: 999_998 }]);
  assert.equal(records.filter(row => row.type === 'gap').length, 2, 'huge gaps do not become a million temporary entries');
  assert.deepEqual(records.filter(row => row.type === 'report').map(row => [row.batch, row.evidenceState, row.warningState]),
    [[999_999, 'full', 'present'], [8, 'compact', 'unknown'], [7, 'compact', 'present']]);
  assert.equal(summary.boundaryBatch, 6);
  assert.equal(summary.historyComplete, false);
  assert.deepEqual(summary.unknownWarningBatches, [8]);
  assert.deepEqual(events.writes, []);
  const result = await recoverLegacyStoredCrawl(db, cp, options);
  assert.equal(result.crawlRecovery.counts.missingBatches, 999_991);
  assert.equal(result.crawlRecovery.counts.compactBatches, 2);
  assert.equal(result.crawlRecovery.counts.unknownWarningBatches, 1);
  assert.equal(result.crawlRecovery.historyComplete, false);
  assert.equal(result.crawlRecovery.requeuedAllReviewedSitemaps, true);
  assert.deepEqual(result.checkpoint.pendingSitemaps, cp.reviewedSitemaps);
});

test('scope or batch identity mismatch cannot become a clean boundary', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint(4), foreign = report(cp, 4, { warning: false });
  foreign.crawlProgress.sessionId = 'different-session';
  const wrongBatch = report(cp, 9, { warning: false });
  await seed(db, cp, [[4, foreign], [3, wrongBatch], [2, report(cp, 2)], [1, report(cp, 1, { warning: false })]]);
  const records = await collect(db, cp);
  assert.deepEqual(records.slice(0, 2).map(row => [row.batch, row.evidenceState, row.warningState]), [[4, 'invalid', 'unknown'], [3, 'invalid', 'unknown']]);
  assert.equal(records.at(-1).boundaryBatch, 1);
  assert.equal(records.at(-1).historyComplete, false);
  const result = await recoverLegacyStoredCrawl(db, cp, options);
  assert.equal(result.crawlRecovery.counts.invalidBatches, 2);
  assert.equal(result.crawlRecovery.counts.missingBatches, 0, 'corrupt evidence is distinguished from an absent saved batch');
});

test('both progress headers and contradictory clean latest reports are checked before stopping', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint(6), mixed = report(cp, 4, { warning: false });
  mixed.continuation = { ...mixed.crawlProgress };
  mixed.crawlProgress = { ...mixed.crawlProgress, sessionId: 'another-session' };
  const malformed = report(cp, 3, { warning: false });
  malformed.crawlProgress.discoveryIssues = [null];
  await seed(db, cp, [[6, report(cp, 6, { warning: false })], [5, report(cp, 5, { warning: false })],
    [4, mixed], [3, malformed], [2, report(cp, 2)], [1, report(cp, 1, { warning: false })]]);
  const records = await collect(db, cp), affected = records.filter(row => row.type === 'report');
  assert.deepEqual(affected.map(row => row.batch), [6, 5, 4, 3, 2]);
  assert.deepEqual(affected.slice(0, 3).map(row => row.evidenceState), ['invalid', 'invalid', 'invalid']);
  assert.equal(affected[3].warningState, 'unknown', 'a malformed issue list cannot prove the old limit was absent');
  assert.equal(records.at(-1).boundaryBatch, 1);
  assert.equal(records.at(-1).historyComplete, false);
});

test('cancellation, deletion, and concurrent advancement stop without writing recovery', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint(3);
  await seed(db, cp, [[1, report(cp, 1, { warning: false })], [2, report(cp, 2)], [3, report(cp, 3)]]);
  const controller = new AbortController(), events = instrument(db);
  await assert.rejects(collect(db, cp, { signal: controller.signal, onProgress: () => controller.abort() }), { name: 'AbortError' });
  assert.deepEqual(events.reads, [3]);
  assert.deepEqual(events.writes, []);
  await storageTransaction(db, 'crawlSessions', 'readwrite', tx => tx.objectStore('crawlSessions').put({ id: cp.sessionId, latestBatch: 4 }));
  events.writes.length = 0;
  await assert.rejects(collect(db, cp), { code: 'PAGEGATE_CRAWL_CONFLICT' });
  assert.deepEqual(events.writes, []);
  await storageTransaction(db, 'crawlSessions', 'readwrite', tx => tx.objectStore('crawlSessions').put({ id: cp.sessionId, deleted: true }));
  events.writes.length = 0;
  await assert.rejects(collect(db, cp), { code: 'PAGEGATE_SESSION_DELETED' });
  assert.deepEqual(events.writes, []);
});

test('orchestration restores recorded candidates and produces an idempotent next-save receipt', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const cp = checkpoint(3);
  const refs = [{ id: 'nav', sourceUrl: target('/'), targetUrl: target('/lost-page'), kind: 'link', tag: 'a', attribute: 'href' },
    { id: 'image', sourceUrl: target('/'), targetUrl: target('/lost-image.png'), kind: 'image', tag: 'img', attribute: 'src' }];
  await seed(db, cp, [[3, report(cp, 3, { refs })], [2, report(cp, 2, { warning: false })]]);
  const events = instrument(db), result = await recoverLegacyStoredCrawl(db, cp, options);
  assert.equal(result.required, true);
  assert.equal(result.changed, true);
  assert.equal(result.checkpoint.batch, cp.batch, 'recovery does not invent a completed crawl batch');
  assert.ok(result.checkpoint.pending.includes(target('/lost-page')));
  assert.ok(result.checkpoint.pendingResources.includes(target('/lost-image.png')));
  assert.equal(result.checkpoint.discoveryComplete, false);
  assert.equal(result.crawlRecovery.sourceBatch, cp.batch);
  assert.equal(result.crawlRecovery.appliedBatch, cp.batch + 1);
  assert.equal(result.crawlRecovery.unknownOmittedUrls, true);
  assert.deepEqual(events.reads, [3, 2]);
  assert.deepEqual(events.writes, []);
  assert.deepEqual((await readCrawlRecord(db, 'crawlCheckpoints', cp.sessionId)).checkpoint, cp, 'only the following full batch may commit the repaired queue');
  events.reads.length = 0;
  const committed = { ...result.checkpoint, batch: cp.batch + 1 };
  const again = await recoverLegacyStoredCrawl(db, committed, { ...options, previousRecovery: result.crawlRecovery });
  assert.equal(again.required, false);
  assert.deepEqual(events.reads, [], 'a valid saved receipt avoids rereading historical reports');
});
