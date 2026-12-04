import assert from 'node:assert/strict';
import test from 'node:test';
import { rekeySavedCrawl } from '../web/history-identity.js';
import { createLegacyUrlRecovery, LEGACY_URL_LIMIT_WARNING, validateCrawlRecovery } from '../web/crawl-recovery.js';

const originalId = 'deleted-session', restoredId = 'restored-session';
const urls = ['https://example.test/one/', 'https://example.test/two/'];
const progress = (batch = 2, sessionId = originalId) => ({
  version: 1, sessionId, batch, startUrl: 'https://example.test/',
  origin: 'https://example.test', basePath: '/',
  counts: { audited: 1, processedOther: 0, pending: 1, known: 2 }, canContinue: true,
});
const checkpoint = () => ({
  ...progress(), audited: [urls[0]], processedOther: [], pending: [urls[1]],
  pendingResources: [], checkedResources: [], pendingSitemaps: [], reviewedSitemaps: [],
  discoveryComplete: false, discoveryIssues: [],
});
const scan = (batch = 2, sessionId = originalId) => ({
  schemaVersion: 1, kind: 'scan', startUrl: 'https://example.test/',
  config: { basePath: '/', seedUrls: urls }, crawlProgress: progress(batch, sessionId),
  findings: [{ stableKey: `seo-title-missing|${urls[0]}`, evidenceIds: ['ref-1'], relatedPages: urls, detail: originalId }],
  references: [{ id: 'ref-1', sourceUrl: urls[0], snippet: '<head></head>' }],
  pages: [{ url: urls[0], parseState: 'complete' }], checks: [{ requestedUrl: urls[0], status: 200 }],
});
const portable = () => {
  const selected = scan();
  return { ...selected, continuation: checkpoint(), savedCrawl: {
    version: 1, sessionId: originalId, latestBatch: 2, checkpoint: checkpoint(),
    config: selected.config, autoContinue: true,
    batches: [{ batch: 1, report: scan(1) }, { batch: 2, report: selected }],
  } };
};
function freezeTree(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeTree(child);
    Object.freeze(value);
  }
  return value;
}

test('restoring a portable crawl changes all session headers without mutating its original backup', () => {
  const original = freezeTree(portable()), before = JSON.stringify(original);
  const restored = rekeySavedCrawl(original, restoredId);
  assert.notEqual(restored, original);
  assert.notEqual(restored.savedCrawl, original.savedCrawl);
  assert.notEqual(restored.savedCrawl.batches, original.savedCrawl.batches);
  assert.equal(restored.crawlProgress.sessionId, restoredId);
  assert.equal(restored.continuation.sessionId, restoredId);
  assert.equal(restored.savedCrawl.sessionId, restoredId);
  assert.equal(restored.savedCrawl.checkpoint.sessionId, restoredId);
  assert.deepEqual(restored.savedCrawl.batches.map(item => [item.batch, item.report.crawlProgress.sessionId]), [[1, restoredId], [2, restoredId]]);
  assert.equal(restored.savedCrawl.latestBatch, original.savedCrawl.latestBatch);
  assert.equal(restored.continuation.batch, original.continuation.batch);
  assert.equal(restored.savedCrawl.checkpoint.counts, original.savedCrawl.checkpoint.counts);
  assert.equal(restored.startUrl, original.startUrl);
  assert.equal(JSON.stringify(original), before);
});

test('the URL ledger and every evidence inventory remain shared rather than being copied', () => {
  const original = portable(), restored = rekeySavedCrawl(original, restoredId);
  for (const key of ['audited', 'processedOther', 'pending', 'pendingResources', 'checkedResources', 'pendingSitemaps', 'reviewedSitemaps', 'discoveryIssues']) {
    assert.equal(restored.continuation[key], original.continuation[key], `selected checkpoint ${key} stays shared`);
    assert.equal(restored.savedCrawl.checkpoint[key], original.savedCrawl.checkpoint[key], `saved checkpoint ${key} stays shared`);
  }
  for (const key of ['findings', 'references', 'pages', 'checks', 'config']) {
    assert.equal(restored[key], original[key], `selected report ${key} stays shared`);
    for (let i = 0; i < original.savedCrawl.batches.length; i++) {
      assert.equal(restored.savedCrawl.batches[i].report[key], original.savedCrawl.batches[i].report[key], `batch ${i + 1} ${key} stays shared`);
    }
  }
  assert.equal(restored.savedCrawl.config, original.savedCrawl.config);
  assert.equal(restored.findings[0].detail, originalId, 'identity-like evidence text is not rewritten');
});

test('delta identities and their summaries change while added and removed URL arrays remain shared', () => {
  const original = portable();
  const delta = { kind: 'crawl-checkpoint-delta', ...progress(), baseBatch: 1, summary: progress(), auditedAdded: [urls[0]], pendingRemoved: [urls[0]], pendingAdded: [urls[1]] };
  original.continuationDelta = delta;
  original.savedCrawl.batches[1].report.continuation = checkpoint();
  original.savedCrawl.batches[1].report.continuationDelta = delta;
  freezeTree(original);
  const restored = rekeySavedCrawl(original, restoredId);
  for (const item of [restored, restored.savedCrawl.batches[1].report]) {
    assert.equal(item.continuationDelta.sessionId, restoredId);
    assert.equal(item.continuationDelta.summary.sessionId, restoredId);
    assert.equal(item.continuationDelta.baseBatch, 1);
    assert.equal(item.continuationDelta.auditedAdded, delta.auditedAdded);
    assert.equal(item.continuationDelta.pendingRemoved, delta.pendingRemoved);
    assert.equal(item.continuationDelta.pendingAdded, delta.pendingAdded);
    assert.equal(item.continuation.sessionId, restoredId);
  }
  assert.equal(delta.sessionId, originalId);
  assert.equal(delta.summary.sessionId, originalId);
});

test('restoring diagnostic history retains its policy, individual omissions, and representative records without copying the ledger', () => {
  const original = portable();
  const inspectionPolicy = { version: 1, mode: 'diagnostic', focusPath: '/blog/', strategy: 'section-and-url-patterns' };
  const inspection = { version: 1, mode: 'diagnostic', focusPath: '/blog/', groupCount: 1, omitted: 1, linkChecks: 1, activePending: 1, planComplete: false };
  const candidates = [1, 2, 3, 4].map(id => `https://example.test/catalog/p${id}.html`), selected = [candidates[0], candidates[1], candidates[3]];
  const checkedLink = 'https://example.test/navigation/checked';
  const fields = { inspectionPolicy, inspectionGroups: [{ key: '["default","/catalog/{id}.html"]', pattern: '/catalog/{id}.html', language: 'default', total: 4,
    first: candidates[0], second: candidates[1], last: candidates[3], selected, closed: true }],
    audited: [urls[0], ...selected], pendingResources: [urls[1]], checkedResources: [checkedLink], omitted: [candidates[2]],
    linkOnlyPending: [urls[1]], linkOnlyChecked: [checkedLink], inspection,
    counts: { audited: 4, processedOther: 0, pending: 1, checkedResources: 1, omitted: 1, known: 7 } };
  Object.assign(original.continuation, fields);
  Object.assign(original.savedCrawl.checkpoint, fields);
  original.inspection = { ...inspection, groups: fields.inspectionGroups, groupScope: 'batch' };
  original.crawlProgress.inspection = inspection;
  original.continuationDelta = { kind: 'crawl-checkpoint-delta', ...progress(), summary: { ...progress(), inspection }, omittedAdded: fields.omitted, inspectionGroupsAdded: fields.inspectionGroups };
  freezeTree(original);
  const restored = rekeySavedCrawl(original, restoredId);
  assert.equal(restored.continuation.sessionId, restoredId);
  assert.equal(restored.continuationDelta.summary.sessionId, restoredId);
  for (const key of Object.keys(fields)) {
    assert.equal(restored.continuation[key], original.continuation[key], key);
    assert.equal(restored.savedCrawl.checkpoint[key], original.savedCrawl.checkpoint[key], key);
  }
  assert.equal(restored.crawlProgress.inspection, inspection);
  assert.equal(restored.inspection, original.inspection);
  assert.equal(restored.continuationDelta.omittedAdded, fields.omitted);
  assert.equal(restored.continuationDelta.inspectionGroupsAdded, fields.inspectionGroups);
});

test('comparison restore keeps an unrelated baseline and its evidence unchanged', () => {
  const portableScan = portable(), baseline = scan(1, 'unrelated-session');
  baseline.continuationDelta = { kind: 'crawl-checkpoint-delta', ...progress(1, 'unrelated-session'), summary: progress(1, 'unrelated-session') };
  const original = freezeTree({ schemaVersion: 1, kind: 'comparison', baseline, current: portableScan, delta: { added: portableScan.findings, existing: [], resolved: [], notRechecked: [] }, savedCrawl: portableScan.savedCrawl });
  const restored = rekeySavedCrawl(original, restoredId);
  assert.equal(restored.current.crawlProgress.sessionId, restoredId);
  assert.equal(restored.current.continuation.sessionId, restoredId);
  assert.equal(restored.baseline, baseline);
  assert.equal(restored.delta, original.delta);
  assert.equal(restored.current.findings, original.current.findings);
});

test('a comparison baseline from the same restored session receives the matching new identity', () => {
  const selected = portable(), baseline = scan(1);
  const original = freezeTree({ schemaVersion: 1, kind: 'comparison', baseline, current: selected, savedCrawl: selected.savedCrawl });
  const restored = rekeySavedCrawl(original, restoredId);
  assert.equal(restored.baseline.crawlProgress.sessionId, restoredId);
  assert.equal(restored.baseline.findings, baseline.findings);
  assert.equal(baseline.crawlProgress.sessionId, originalId);
});

test('absent optional headers stay absent and extension identity fields are left untouched', () => {
  const original = portable();
  delete original.continuation;
  delete original.savedCrawl.checkpoint;
  original.extension = { sessionId: originalId, summary: progress() };
  freezeTree(original);
  const restored = rekeySavedCrawl(original, restoredId);
  assert.equal(Object.hasOwn(restored, 'continuation'), false);
  assert.equal(Object.hasOwn(restored, 'continuationDelta'), false);
  assert.equal(Object.hasOwn(restored.savedCrawl, 'checkpoint'), false);
  assert.equal(restored.extension, original.extension);
});

test('a fresh valid session identity and a portable backup are required', () => {
  for (const id of [undefined, null, '', originalId, 'bad/id', 'a'.repeat(101)]) {
    assert.throws(() => rekeySavedCrawl(portable(), id), /different valid session ID/);
  }
  for (const value of [null, scan(), { savedCrawl: { version: 1, sessionId: originalId } }]) {
    assert.throws(() => rekeySavedCrawl(value, restoredId), /validated saved crawl backup/);
  }
});

function recoveryReceipt() {
  const cp = { ...checkpoint(), batch: 1, discoveryIssues: [LEGACY_URL_LIMIT_WARNING] };
  const builder = createLegacyUrlRecovery(cp);
  builder.addReport({ ...scan(1), references: [{ id: 'lost', kind: 'link', sourceUrl: urls[0], targetUrl: 'https://example.test/lost/' }],
    crawlProgress: { ...progress(1), discoveryIssues: [LEGACY_URL_LIMIT_WARNING] } });
  return builder.finish({ historyComplete: true }).crawlRecovery;
}

test('restored recovery receipts follow every known header while retaining provenance and inventories by reference', () => {
  const original = portable(), receipt = recoveryReceipt();
  original.crawlRecovery = receipt;
  original.continuation.crawlRecovery = receipt;
  original.crawlProgress.crawlRecovery = receipt;
  original.continuationDelta = { kind: 'crawl-checkpoint-delta', ...progress(), baseBatch: 1, crawlRecovery: receipt,
    summary: { ...progress(), crawlRecovery: receipt }, auditedAdded: [urls[0]] };
  original.savedCrawl.crawlRecovery = receipt;
  original.savedCrawl.checkpoint.crawlRecovery = receipt;
  original.savedCrawl.batches[1].crawlRecovery = receipt;
  original.savedCrawl.batches[1].report.crawlRecovery = receipt;
  original.savedCrawl.batches[1].report.crawlProgress.crawlRecovery = receipt;
  original.extension = { crawlRecovery: receipt };
  freezeTree(original);
  const before = JSON.stringify(original), restored = rekeySavedCrawl(original, restoredId);
  const receipts = [restored.crawlRecovery, restored.continuation.crawlRecovery, restored.crawlProgress.crawlRecovery,
    restored.continuationDelta.crawlRecovery, restored.continuationDelta.summary.crawlRecovery,
    restored.savedCrawl.crawlRecovery, restored.savedCrawl.checkpoint.crawlRecovery,
    restored.savedCrawl.batches[1].crawlRecovery, restored.savedCrawl.batches[1].report.crawlRecovery,
    restored.savedCrawl.batches[1].report.crawlProgress.crawlRecovery];
  for (const value of receipts) {
    assert.equal(value.sessionId, restoredId);
    assert.equal(validateCrawlRecovery(value, { ...progress(), sessionId: restoredId }).sessionId, restoredId);
    for (const key of ['counts', 'batches', 'provenance']) assert.equal(value[key], receipt[key], `${key} is evidence, not a new identity`);
    assert.equal(value.sourceBatch, receipt.sourceBatch);
    assert.equal(value.appliedBatch, receipt.appliedBatch);
  }
  assert.equal(restored.continuation.audited, original.continuation.audited);
  assert.equal(restored.continuation.pending, original.continuation.pending);
  assert.equal(restored.continuationDelta.auditedAdded, original.continuationDelta.auditedAdded);
  assert.equal(restored.findings, original.findings);
  assert.equal(restored.references, original.references);
  assert.equal(restored.extension, original.extension, 'unknown extension payloads remain untouched');
  assert.equal(JSON.stringify(original), before);
});

test('comparison receipts rekey with their session and preserve unrelated baseline recovery', () => {
  const current = portable(), receipt = recoveryReceipt(), baseline = scan(2, 'unrelated-session');
  current.crawlRecovery = receipt;
  baseline.crawlRecovery = { ...receipt, sessionId: 'unrelated-session' };
  baseline.crawlProgress.crawlRecovery = baseline.crawlRecovery;
  const original = freezeTree({ schemaVersion: 1, kind: 'comparison', current, baseline, crawlRecovery: receipt, savedCrawl: current.savedCrawl });
  const restored = rekeySavedCrawl(original, restoredId);
  assert.equal(restored.crawlRecovery.sessionId, restoredId);
  assert.equal(restored.current.crawlRecovery.sessionId, restoredId);
  assert.equal(restored.baseline, baseline);
  assert.equal(restored.baseline.crawlRecovery, baseline.crawlRecovery);
  assert.equal(restored.baseline.crawlProgress.crawlRecovery, baseline.crawlRecovery);
});
