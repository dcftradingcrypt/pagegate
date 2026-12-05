import test from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { createUrlGrowthMonitor } from '../web/url-growth-state.js';
import { validateContinuation } from '../src/continuation.mjs';
import { openCrawlDatabase, readCrawlRecord, storageTransaction } from '../web/session-store.js';
import { CHECKPOINT_JOURNAL_STORES, prepareCheckpointWrite, readCheckpointHead, readJournalCheckpoint, stageCheckpointWrite, validateCheckpointDelta } from '../web/checkpoint-journal.js';

const origin = 'https://catalog.example', url = path => `${origin}/${path}`;
const stores = ['crawlSessions', 'crawlBatches', ...CHECKPOINT_JOURNAL_STORES];

function reproducedGrowth() {
  const monitor = createUrlGrowthMonitor({ origin }), fetched = [];
  let current = url('a'), target;
  for (let step = 0; step < 12; step++) {
    target = new URL(url(new URL(current).pathname === '/a' ? 'b' : 'a'));
    target.searchParams.set('from', `${new URL(current).pathname}${new URL(current).search}`);
    fetched.push(current);
    monitor.observePage({ url: current, finalUrl: current, status: 200, parseState: 'complete', seo: { version: 1 } }, [
      { id: `growth-${step}`, kind: 'link', sourceUrl: current, targetUrl: target.href, raw: target.pathname + target.search, tag: 'a', attribute: 'href' },
    ]);
    if (monitor.snapshot().causes.length && monitor.matchUrl(target.href)) break;
    current = target.href;
  }
  assert.ok(monitor.snapshot().causes.length, 'the test fixture must reproduce its actual history-copy route');
  assert.ok(monitor.matchUrl(target.href), 'the final observed destination must match the reproduced route');
  return { urlGrowth: monitor.snapshot(), fetched, held: target.href };
}

function checkpoint({ sessionId = 'held-progress', batch = 1, audited = [], pending = [], pendingResources = [], checkedResources = [], heldPageUrls = [], growthExemptPageUrls = [], urlGrowth, ...extra } = {}) {
  const runnablePendingCount = pending.length - heldPageUrls.length;
  return {
    version: 1, sessionId, batch, startUrl: url(''), origin, basePath: '/',
    audited, processedOther: [], pending, pendingResources, checkedResources, heldPageUrls, growthExemptPageUrls,
    pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [],
    counts: { audited: audited.length, processedOther: 0, pending: pending.length, checkedResources: checkedResources.length, known: audited.length + pending.length + checkedResources.length },
    heldPageCount: heldPageUrls.length, growthExemptPageCount: growthExemptPageUrls.length, runnablePendingCount,
    urlGrowth, canContinue: Boolean(runnablePendingCount), discoveryComplete: !pending.length, ...extra,
  };
}

function changes(next, values = {}) {
  return {
    kind: 'crawl-checkpoint-delta', version: 1, sessionId: next.sessionId, startUrl: next.startUrl, origin, basePath: '/', baseBatch: next.batch - 1, batch: next.batch,
    summary: {
      counts: next.counts, canContinue: next.canContinue, discoveryComplete: next.discoveryComplete, unavailable: 0, nonHtml: 0,
      pendingSitemapCount: 0, reviewedSitemapCount: 0, pendingResourceCount: next.pendingResources.length, checkedResourceCount: next.checkedResources.length,
      heldPageCount: next.heldPageCount, growthExemptPageCount: next.growthExemptPageCount, runnablePendingCount: next.runnablePendingCount, urlGrowth: next.urlGrowth,
    }, ...values,
  };
}

async function commit(db, input, { staged = false, afterStored } = {}) {
  const stage = staged ? await stageCheckpointWrite(db, input) : null;
  const source = input.delta ?? input.checkpoint;
  return storageTransaction(db, stores, 'readwrite', (tx, controls) => {
    tx.objectStore('crawlSessions').put({ id: source.sessionId, latestBatch: source.batch });
    tx.objectStore('crawlBatches').add({ sessionId: source.sessionId, batch: source.batch, report: `original report ${source.batch}` });
    prepareCheckpointWrite(tx, controls, { ...input, staged: stage, onStored: head => { afterStored?.(tx, head); controls.setResult(head); } });
  });
}

test('held routes remain uninspected while normal pages and files finish, including after an IndexedDB reopen', async t => {
  const factory = new IDBFactory(), db = await openCrawlDatabase(factory), fixture = reproducedGrowth();
  const normal = url('article/other'), asset = url('assets/logo.svg');
  const first = checkpoint({ audited: fixture.fetched, pending: [fixture.held, normal, asset], pendingResources: [asset], heldPageUrls: [fixture.held], growthExemptPageUrls: [normal], urlGrowth: fixture.urlGrowth });
  await commit(db, { delta: changes(first, { auditedAdded: first.audited, pendingAdded: first.pending, pendingResourcesAdded: [asset], heldPageUrlsAdded: [fixture.held], growthExemptPageUrlsAdded: [normal] }) });
  const second = checkpoint({ batch: 2, audited: [...fixture.fetched, normal], pending: [fixture.held], heldPageUrls: [fixture.held], checkedResources: [asset], urlGrowth: fixture.urlGrowth });
  await commit(db, { delta: changes(second, { auditedAdded: [normal], pendingRemoved: [normal, asset], pendingResourcesRemoved: [asset], growthExemptPageUrlsRemoved: [normal], checkedResourcesAdded: [asset] }) });
  db.close();
  const reopened = await openCrawlDatabase(factory); t.after(() => reopened.close());
  const head = await readCheckpointHead(reopened, first.sessionId), restored = await readJournalCheckpoint(reopened, first.sessionId);
  assert.equal(head.summary.canContinue, false, 'held-only work must not launch empty batches');
  assert.equal(head.summary.discoveryComplete, false, 'a held branch does not establish complete discovery');
  assert.equal(head.summary.counts.pending, 1);
  assert.equal(head.summary.heldPageCount, 1);
  assert.equal(head.summary.runnablePendingCount, 0);
  assert.deepEqual(restored.heldPageUrls, [fixture.held]);
  assert.deepEqual(restored.pending, [fixture.held]);
  assert.deepEqual(restored.growthExemptPageUrls, []);
  assert.deepEqual(restored.urlGrowth, fixture.urlGrowth);
  assert.equal(restored.audited.includes(fixture.held), false);
  assert.deepEqual(validateContinuation(JSON.parse(JSON.stringify(restored))).urlGrowth, fixture.urlGrowth, 'portable checkpoint validation retains the proof');
  assert.equal((await readCrawlRecord(reopened, 'crawlBatches', [first.sessionId, 1])).report, 'original report 1');
});

test('chunked checkpoint imports retain proof, held roles and independent page provenance without storing the URL ledger in the head', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const fixture = reproducedGrowth(), normal = Array.from({ length: 2500 }, (_, i) => url(`article/${i}`));
  const cp = checkpoint({ batch: 7, audited: fixture.fetched, pending: [fixture.held, ...normal], heldPageUrls: [fixture.held], growthExemptPageUrls: normal, urlGrowth: fixture.urlGrowth });
  await commit(db, { checkpoint: cp }, { staged: true });
  const saved = await readCrawlRecord(db, 'crawlCheckpointBases', [cp.sessionId, 7]);
  assert.ok(saved.checkpointChunks, 'the import uses bounded IndexedDB records');
  const head = await readCheckpointHead(db, cp.sessionId);
  assert.equal(head.summary.heldPageCount, 1);
  assert.equal(head.summary.growthExemptPageCount, 2500);
  assert.equal(head.summary.pending, undefined);
  assert.equal(head.summary.heldPageUrls, undefined);
  const restored = await readJournalCheckpoint(db, cp.sessionId);
  assert.deepEqual(restored.heldPageUrls, cp.heldPageUrls);
  assert.deepEqual(restored.growthExemptPageUrls, normal);
  assert.deepEqual(restored.urlGrowth, fixture.urlGrowth);
  assert.equal(restored.counts.known, cp.counts.known);
});

test('new held progress rejects contradictory counts, completion and missing proof', () => {
  const fixture = reproducedGrowth(), cp = checkpoint({ pending: [fixture.held], heldPageUrls: [fixture.held], urlGrowth: fixture.urlGrowth });
  const valid = changes(cp, { pendingAdded: [fixture.held], heldPageUrlsAdded: [fixture.held] });
  assert.throws(() => validateCheckpointDelta({ ...valid, summary: { ...valid.summary, canContinue: true } }), /runnable work/);
  assert.throws(() => validateCheckpointDelta({ ...valid, summary: { ...valid.summary, discoveryComplete: true } }), /uninspected/);
  assert.throws(() => validateCheckpointDelta({ ...valid, summary: { ...valid.summary, heldPageCount: 2 } }), /held-page/);
  assert.throws(() => validateCheckpointDelta({ ...valid, summary: { ...valid.summary, urlGrowth: undefined } }), /growth evidence/);
  assert.throws(() => validateCheckpointDelta({ ...valid, heldPageUrlsAdded: [url('unrelated')] }), /growth evidence/);
});

test('imports reject held pages outside the pending queue, resource overlap and independent overlap', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const fixture = reproducedGrowth();
  const outside = checkpoint({ pending: [url('normal')], heldPageUrls: [fixture.held], urlGrowth: fixture.urlGrowth });
  await assert.rejects(commit(db, { checkpoint: outside }), /pending queue/);
  const resource = checkpoint({ pending: [fixture.held], heldPageUrls: [fixture.held], pendingResources: [fixture.held], urlGrowth: fixture.urlGrowth });
  await assert.rejects(commit(db, { checkpoint: resource }), /held-page/);
  const overlap = checkpoint({ pending: [fixture.held, url('normal')], heldPageUrls: [fixture.held], growthExemptPageUrls: [fixture.held], urlGrowth: fixture.urlGrowth });
  await assert.rejects(commit(db, { checkpoint: overlap }), /cannot be held/);
  assert.equal(await readCheckpointHead(db, outside.sessionId), undefined);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', [outside.sessionId, 1]), undefined);
});

test('release changes pending roles while preserving reproduced evidence and known URL totals', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const fixture = reproducedGrowth(), first = checkpoint({ pending: [fixture.held], heldPageUrls: [fixture.held], urlGrowth: fixture.urlGrowth });
  await commit(db, { checkpoint: first });
  const released = checkpoint({ batch: 2, pending: [fixture.held], growthExemptPageUrls: [fixture.held], urlGrowth: fixture.urlGrowth });
  await commit(db, { delta: changes(released, { heldPageUrlsRemoved: [fixture.held], growthExemptPageUrlsAdded: [fixture.held] }) });
  const restored = await readJournalCheckpoint(db, first.sessionId);
  assert.equal(restored.counts.known, first.counts.known);
  assert.equal(restored.canContinue, true);
  assert.equal(restored.discoveryComplete, false);
  assert.deepEqual(restored.heldPageUrls, []);
  assert.deepEqual(restored.growthExemptPageUrls, [fixture.held]);
  assert.deepEqual(restored.urlGrowth, fixture.urlGrowth);
  const lostProof = checkpoint({ ...released, batch: 3, urlGrowth: { version: 1, causes: [], evidenceEdges: [] } });
  await assert.rejects(commit(db, { delta: changes(lostProof) }), /cause cannot be removed/);
  assert.equal((await readCheckpointHead(db, first.sessionId)).batch, 2);
});

test('an interrupted hold save cannot expose the new role or lose the previous evidence', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const fixture = reproducedGrowth(), first = checkpoint({ pending: [fixture.held], urlGrowth: fixture.urlGrowth });
  await commit(db, { checkpoint: first });
  const held = checkpoint({ ...first, batch: 2, heldPageUrls: [fixture.held], heldPageCount: 1, runnablePendingCount: 0, canContinue: false });
  await assert.rejects(commit(db, { delta: changes(held, { heldPageUrlsAdded: [fixture.held] }) }, { afterStored() { throw new Error('Interrupted'); } }), /Interrupted/);
  assert.equal((await readCheckpointHead(db, first.sessionId)).batch, 1);
  const restored = await readJournalCheckpoint(db, first.sessionId);
  assert.deepEqual(restored.heldPageUrls, []);
  assert.equal(restored.canContinue, true);
  assert.deepEqual(restored.urlGrowth, fixture.urlGrowth);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', [first.sessionId, 2]), undefined);
});

test('diagnostic witness memory limitations survive reload and cannot be reset when URL discovery finishes', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const limitation = { reason: 'evidence-memory-budget', unretainedEdges: 7, byteBudget: 2 * 1024 * 1024 };
  const first = checkpoint({ pending: [url('next')], urlGrowth: { version: 1, causes: [], evidenceEdges: [], limitation } });
  await commit(db, { checkpoint: first });
  assert.deepEqual((await readJournalCheckpoint(db, first.sessionId)).urlGrowth.limitation, limitation);
  const completed = checkpoint({ batch: 2, audited: [url('next')], urlGrowth: first.urlGrowth });
  assert.equal(validateCheckpointDelta(changes(completed, { auditedAdded: [url('next')], pendingRemoved: [url('next')] })).summary.discoveryComplete, true, 'a diagnostic witness limit does not prevent ordinary URL discovery from finishing');
  for (const urlGrowth of [
    { version: 1, causes: [], evidenceEdges: [] },
    { ...first.urlGrowth, limitation: { ...limitation, unretainedEdges: 6 } },
  ]) await assert.rejects(commit(db, { delta: changes(checkpoint({ ...first, batch: 2, urlGrowth })) }), /limitation cannot be removed or reduced/);
  const next = checkpoint({ ...first, batch: 2, urlGrowth: { ...first.urlGrowth, limitation: { ...limitation, unretainedEdges: 9 } } });
  await commit(db, { delta: changes(next) });
  assert.equal((await readJournalCheckpoint(db, first.sessionId)).urlGrowth.limitation.unretainedEdges, 9);
  assert.equal((await readCheckpointHead(db, first.sessionId)).summary.discoveryComplete, false);
});
