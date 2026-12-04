import assert from 'node:assert/strict';
import test from 'node:test';
import { IDBFactory } from 'fake-indexeddb';
import { validateContinuation } from '../src/continuation.mjs';
import { CHECKPOINT_JOURNAL_STORES, prepareCheckpointWrite, readCheckpointHead, readJournalCheckpoint, validateCheckpointDelta } from '../web/checkpoint-journal.js';
import { openCrawlDatabase, readCrawlRecord, storageTransaction } from '../web/session-store.js';
import { classifyInspectionUrl, createInspectionPolicy, newInspectionGroup, selectInspectionGroup, updateInspectionGroup } from '../web/inspection-plan.js';

const origin = 'https://inspection.example', url = path => `${origin}/${path}`;
const policy = () => createInspectionPolicy(url('blog/'), '/');
function group(last = 100003) {
  let value = newInspectionGroup(classifyInspectionUrl(url('catalog/p1.html'), policy()), url('catalog/p1.html'));
  value = updateInspectionGroup(value, url('catalog/p2.html'));
  value = updateInspectionGroup(value, url(`catalog/p${last}.html`));
  return selectInspectionGroup({ ...value, total: last });
}
function checkpoint({ batch = 7, audited = [], pending = [], pendingResources = [], checkedResources = [], omitted = [], linkOnlyPending = [], linkOnlyChecked = [], inspectionGroups = [], pendingSitemaps = [], inspectionPolicy = policy(), ...extra } = {}) {
  const canContinue = Boolean(pending.length || pendingSitemaps.length);
  return {
    version: 1, sessionId: 'inspection-journal', batch, startUrl: url('blog/'), origin, basePath: '/',
    audited, processedOther: [], pending, pendingResources, checkedResources, pendingSitemaps, reviewedSitemaps: [], discoveryIssues: [],
    ...(inspectionPolicy ? { inspectionPolicy, inspectionGroups, omitted, linkOnlyPending, linkOnlyChecked,
      inspection: { version: 1, mode: 'diagnostic', focusPath: inspectionPolicy.focusPath, groupCount: inspectionGroups.length, omitted: omitted.length, linkChecks: linkOnlyChecked.length, activePending: pending.length, planComplete: !canContinue },
    } : {}),
    counts: { audited: audited.length, processedOther: 0, pending: pending.length, checkedResources: checkedResources.length, ...(omitted.length ? { omitted: omitted.length } : {}), known: audited.length + pending.length + checkedResources.length + omitted.length },
    discoveryComplete: !canContinue && !omitted.length, canContinue, ...extra,
  };
}
function delta(next, changes) {
  const { sessionId, batch, startUrl, origin, basePath, counts, canContinue, discoveryComplete, inspection } = next;
  return {
    kind: 'crawl-checkpoint-delta', version: 1, sessionId, batch, baseBatch: batch - 1, startUrl, origin, basePath,
    summary: { counts, canContinue, discoveryComplete, ...(inspection ? { inspection } : {}), pendingSitemapCount: next.pendingSitemaps.length, pendingResourceCount: next.pendingResources.length, checkedResourceCount: next.checkedResources.length },
    ...changes,
  };
}
function commit(db, input, afterStored) {
  const source = input.checkpoint || input.delta;
  return storageTransaction(db, ['crawlSessions', 'crawlBatches', ...CHECKPOINT_JOURNAL_STORES], 'readwrite', (tx, controls) => {
    tx.objectStore('crawlBatches').add({ sessionId: source.sessionId, batch: source.batch, report: { originalEvidence: true } });
    tx.objectStore('crawlSessions').put({ id: source.sessionId, latestBatch: source.batch });
    prepareCheckpointWrite(tx, controls, { ...input, onStored(head) { afterStored?.(tx, head); controls.setResult(head); } });
  });
}

test('diagnostic continuation preserves uninspected identities separately from completed and pending work', () => {
  const representative = updateInspectionGroup(group(3), url('catalog/p4.html'));
  const cp = checkpoint({ audited: [url('blog/'), ...representative.selected], omitted: [url('catalog/p4.html')], inspectionGroups: [representative] });
  const actual = validateContinuation(cp);
  assert.deepEqual(actual.omitted, cp.omitted);
  assert.deepEqual(actual.inspectionGroups, cp.inspectionGroups);
  assert.equal(actual.counts.known, 5);
  assert.equal(actual.counts.audited, 4);
  assert.equal(actual.counts.omitted, 1);
  assert.equal(actual.canContinue, false, 'individual omissions do not create an endless resume queue');
  assert.equal(actual.inspection.planComplete, true);
  assert.equal(actual.discoveryComplete, false, 'finishing the selected diagnosis does not inspect omitted URLs');
  for (const mutation of [
    { inspectionPolicy: undefined },
    { omitted: ['https://elsewhere.example/catalog/p2.html'] },
    { omitted: [url('blog/')] },
    { linkOnlyPending: [url('target')] },
    { linkOnlyChecked: [url('target')] },
    { inspection: { ...cp.inspection, omitted: 0 } },
    { inspectionGroups: [...cp.inspectionGroups, ...cp.inspectionGroups] },
  ]) assert.throws(() => validateContinuation({ ...cp, ...mutation }), /policy|scope|role|absent|summary|duplicate/);
  const linkChecked = checkpoint({ audited: [url('blog/')], checkedResources: [url('navigation/target')], linkOnlyChecked: [url('navigation/target')], discoveryComplete: true });
  assert.equal(validateContinuation(linkChecked).discoveryComplete, false, 'response-only links do not establish complete page discovery');
  assert.throws(() => validateCheckpointDelta(delta(linkChecked, {})), /complete discovery/);
});

test('the first diagnostic batch reconstructs its policy and groups from an empty journal without a full snapshot', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const selected = group(3), first = checkpoint({ batch: 1, audited: [url('blog/')], pending: selected.selected, inspectionGroups: [selected] });
  await commit(db, { delta: delta(first, { auditedAdded: first.audited, pendingAdded: first.pending, inspectionGroupsAdded: first.inspectionGroups }) });
  const saved = await readJournalCheckpoint(db, first.sessionId);
  assert.deepEqual(saved.inspectionPolicy, first.inspectionPolicy);
  assert.deepEqual(saved.inspectionGroups, first.inspectionGroups);
  assert.deepEqual(saved.pending, first.pending);
  assert.deepEqual(saved.inspection, first.inspection);
  assert.equal((await readCheckpointHead(db, first.sessionId)).base.kind, 'empty');
});

test('a large diagnostic ledger appends group and link-check changes without rewriting individually uninspected URLs', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const initialGroup = group(), omitted = Array.from({ length: 100000 }, (_, i) => url(`catalog/p${i + 3}.html`));
  const link = url('navigation/target'), article = url('blog/a.html');
  const first = checkpoint({
    audited: [url('blog/'), ...initialGroup.selected], omitted, inspectionGroups: [initialGroup],
    pending: [article, link], pendingResources: [link], linkOnlyPending: [link],
  });
  await commit(db, { checkpoint: first });
  const observed = [], transaction = db.transaction.bind(db);
  db.transaction = (...args) => {
    const tx = transaction(...args), objectStore = tx.objectStore.bind(tx), wrapped = new Map();
    tx.objectStore = name => {
      if (wrapped.has(name)) return wrapped.get(name);
      const store = objectStore(name);
      for (const method of ['get', 'getAll', 'openCursor', 'put', 'add']) {
        const original = store[method].bind(store);
        store[method] = (...values) => { observed.push({ name, method, bytes: ['put', 'add'].includes(method) ? Buffer.byteLength(JSON.stringify(values[0])) : 0 }); return original(...values); };
      }
      wrapped.set(name, store); return store;
    };
    return tx;
  };
  const newUrl = url('catalog/p100004.html'), nextGroup = updateInspectionGroup(initialGroup, newUrl);
  const next = checkpoint({ batch: 8, audited: [...first.audited, article], omitted: [...omitted, newUrl], inspectionGroups: [nextGroup], checkedResources: [link], linkOnlyChecked: [link] });
  const change = delta(next, {
    auditedAdded: [article], pendingRemoved: [article, link], pendingResourcesRemoved: [link], linkOnlyPendingRemoved: [link],
    checkedResourcesAdded: [link], linkOnlyCheckedAdded: [link], omittedAdded: [newUrl], inspectionGroupsAdded: [nextGroup],
  });
  await commit(db, { delta: change });
  assert.deepEqual(observed.filter(item => item.method === 'get').map(item => item.name), ['crawlCheckpointHeads']);
  assert.ok(observed.every(item => !['getAll', 'openCursor'].includes(item.method)));
  const writes = observed.filter(item => item.name.startsWith('crawlCheckpoint') && ['put', 'add'].includes(item.method));
  assert.equal(writes.length, 2);
  const bytes = writes.reduce((total, item) => total + item.bytes, 0);
  assert.ok(bytes < 6000, `small changes wrote ${bytes} bytes despite 100,000 retained uninspected identities`);
  const saved = await readJournalCheckpoint(db, first.sessionId);
  for (const key of ['audited', 'omitted', 'pending', 'pendingResources', 'checkedResources', 'linkOnlyPending', 'linkOnlyChecked', 'inspectionGroups', 'inspectionPolicy', 'inspection', 'counts']) assert.deepEqual(saved[key], next[key], key);
  assert.deepEqual(saved.inspectionGroups[0].selected, initialGroup.selected, 'new discoveries do not silently expand the frozen representatives');
  assert.equal(validateContinuation(saved).inspection.planComplete, true);
  assert.equal(saved.discoveryComplete, false);

  const nextFull = checkpoint({ batch: 9, audited: saved.audited, pending: [...saved.omitted, link], inspectionPolicy: null });
  await commit(db, { checkpoint: nextFull });
  const full = await readJournalCheckpoint(db, first.sessionId);
  assert.equal(full.inspection, undefined);
  assert.equal(full.omitted, undefined);
  assert.deepEqual(full.pending, nextFull.pending, 'a deliberate full snapshot can restore every uninspected destination');
  assert.deepEqual((await readCrawlRecord(db, 'crawlBatches', [first.sessionId, 7])).report, { originalEvidence: true });
});

test('classification changes roll back atomically and a delta cannot silently change the inspection purpose', async t => {
  const db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const first = checkpoint({ pending: [url('blog/a.html')] });
  await commit(db, { checkpoint: first });
  const next = checkpoint({ batch: 8, audited: first.pending });
  const change = delta(next, { auditedAdded: first.pending, pendingRemoved: first.pending });
  await assert.rejects(commit(db, { delta: change }, () => { throw new Error('Injected save failure'); }), /Injected save failure/);
  assert.equal((await readCheckpointHead(db, first.sessionId)).batch, 7);
  assert.equal(await readCrawlRecord(db, 'crawlCheckpointDeltas', [first.sessionId, 8]), undefined);
  assert.equal(await readCrawlRecord(db, 'crawlBatches', [first.sessionId, 8]), undefined);
  assert.deepEqual((await readJournalCheckpoint(db, first.sessionId)).pending, first.pending);
  const changedPurpose = { ...change, summary: { ...change.summary, inspection: { ...change.summary.inspection, focusPath: '/other/' } } };
  await assert.rejects(commit(db, { delta: changedPurpose }), /inspection policy requires its full checkpoint/);
  const missingPurpose = { ...change, summary: { ...change.summary, inspection: undefined } };
  await assert.rejects(commit(db, { delta: missingPurpose }), /inspection policy requires its full checkpoint/);
  const incompleteSnapshot = { ...next, pendingSitemaps: [url('sitemap.xml')], pendingSitemapCount: 0 };
  await assert.rejects(commit(db, { checkpoint: incompleteSnapshot }), /inspection completion/, 'a stale scalar count cannot hide a full checkpoint\'s remaining sitemap');
  assert.equal((await readCheckpointHead(db, first.sessionId)).batch, 7);
  await commit(db, { delta: change });
  assert.equal((await readJournalCheckpoint(db, first.sessionId)).inspection.planComplete, true);
});

test('cumulative omission counts have no million-URL cap and cannot be presented as inspected', () => {
  const count = 1_000_001;
  const cp = checkpoint({ audited: [url('blog/')] });
  const change = delta(cp, {});
  change.summary.counts = { ...change.summary.counts, omitted: count, known: count + 1 };
  change.summary.inspection = { ...change.summary.inspection, omitted: count };
  change.summary.discoveryComplete = false;
  assert.equal(validateCheckpointDelta(change).summary.counts.omitted, count);
  assert.throws(() => validateCheckpointDelta({ ...change, summary: { ...change.summary, discoveryComplete: true } }), /complete discovery/);
  assert.throws(() => validateCheckpointDelta({ ...change, summary: { ...change.summary, inspection: undefined } }), /inspection policy/);
  assert.throws(() => validateCheckpointDelta({ ...change, omittedAdded: ['https://outside.example/catalog/p2.html'] }), /scope/);
});
