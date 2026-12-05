import assert from 'node:assert/strict';
import test from 'node:test';
import { app, checkpoint, config, report, url } from './helpers/ui-app.mjs';
import { readCrawlRecord, storageTransaction } from '../web/session-store.js';

test('saving after 543814 audited pages and 2567 batches writes only this batch and bounded metadata', async t => {
  const ui = app(), id = 'large-incremental', db = await ui.call('openHistoryDb'); t.after(() => db.close());
  const audited = 543814, pending = 32780, batches = 2567;
  const original = { ...checkpoint(id, 1), batch: batches, audited: Array.from({ length: audited }, (_, index) => url(index)), pending: Array.from({ length: pending }, (_, index) => url(audited + index)), counts: { audited, processedOther: 0, pending, known: audited + pending } };
  const metadata = {
    id, startUrl: config.startUrl, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-03T00:00:00Z', latestBatch: batches,
    counts: original.counts, canContinue: true, discoveryComplete: false, unavailable: 0, nonHtml: 0, pendingSitemapCount: 0, config, autoContinue: true,
    batches: Array.from({ length: batches }, (_, index) => ({ batch: index + 1, finishedAt: '2026-12-03T00:00:00Z', pages: 250, audited: 250, errors: 0, improvements: index === 0 ? 19 : 0 })),
  };
  const originalEvidence = report(id, 1, 19);
  await storageTransaction(db, ['crawlSessions', 'crawlCheckpoints', 'crawlBatches'], 'readwrite', tx => {
    tx.objectStore('crawlSessions').put(metadata);
    tx.objectStore('crawlCheckpoints').put({ id, checkpoint: original });
    tx.objectStore('crawlBatches').put({ sessionId: id, batch: 1, report: originalEvidence });
  });
  const events = [], transaction = db.transaction.bind(db);
  db.transaction = (...args) => {
    const tx = transaction(...args), objectStore = tx.objectStore.bind(tx), wrapped = new Map();
    tx.objectStore = name => {
      if (wrapped.has(name)) return wrapped.get(name);
      const store = objectStore(name);
      for (const method of ['get', 'getAll', 'openCursor', 'put', 'add']) {
        const original = store[method].bind(store);
        store[method] = (...values) => {
          events.push({ name, method, bytes: ['put', 'add'].includes(method) ? Buffer.byteLength(JSON.stringify(values[0])) : 0 });
          return original(...values);
        };
      }
      wrapped.set(name, store); return store;
    };
    return tx;
  };
  const nextReport = offset => {
    const batch = batches + offset, completed = offset * 250, changed = original.pending.slice(completed - 250, completed);
    const summary = {
      version: 1, sessionId: id, batch, startUrl: config.startUrl, origin: original.origin, basePath: '/',
      counts: { audited: audited + completed, processedOther: 0, checkedResources: 0, pending: pending - completed, known: audited + pending },
      canContinue: true, discoveryComplete: false, unavailable: 0, nonHtml: 0, pendingSitemapCount: 0, pendingResourceCount: 0, checkedResourceCount: 0,
    };
    const value = report(id, 1, 1); delete value.continuation;
    value.finishedAt = `2026-12-03T00:0${offset}:00Z`;
    value.crawlProgress = summary;
    value.continuationDelta = { kind: 'crawl-checkpoint-delta', version: 1, sessionId: id, baseBatch: batch - 1, batch, startUrl: config.startUrl, origin: original.origin, basePath: '/', summary, auditedAdded: changed, pendingRemoved: changed };
    return value;
  };
  ui.state.running = true;
  await ui.call('saveCrawlBatch', nextReport(1), config, true);
  assert.equal(events.filter(item => item.name === 'crawlCheckpoints' && item.method === 'get').length, 1);
  assert.equal(events.filter(item => item.name === 'crawlBatchMetadata' && ['put', 'add'].includes(item.method)).length, batches + 1, 'legacy batch metadata migrates once');
  assert.ok(ui.state.sessions[0].batches.length <= 10);
  assert.equal(ui.state.sessions[0].savedBatchCount, batches + 1);
  events.length = 0;
  const started = performance.now();
  await ui.call('saveCrawlBatch', nextReport(2), config, true);
  const elapsed = performance.now() - started;
  const reads = events.filter(item => item.method === 'get').map(item => item.name);
  assert.ok(reads.length <= 4 && reads.every(name => ['crawlSessions', 'crawlCheckpointHeads'].includes(name)), 'only small commit leases and session headers may be read during an ordinary save');
  assert.equal(reads.filter(name => name === 'crawlCheckpointHeads').length, 2, 'the head is captured before staging and checked again under the atomic commit lock');
  assert.ok(events.every(item => !['getAll', 'openCursor'].includes(item.method)), 'ordinary saving does not enumerate saved history');
  const writes = events.filter(item => ['put', 'add'].includes(item.method));
  assert.deepEqual(writes.map(item => item.name).sort(), ['crawlBatchMetadata', 'crawlBatches', 'crawlCheckpointDeltas', 'crawlCheckpointHeads', 'crawlSessions']);
  const bytes = writes.reduce((sum, item) => sum + item.bytes, 0), sessionBytes = writes.find(item => item.name === 'crawlSessions').bytes;
  assert.ok(bytes < 50000, `${bytes} bytes written for this 250-page change`);
  assert.ok(sessionBytes < 6000, 'session header must not contain thousands of batch records');
  assert.equal(ui.state.sessions[0].savedBatchCount, batches + 2);
  assert.equal(ui.state.sessions[0].findingTotals.improvements, 21);
  assert.ok(ui.state.sessions[0].batches.length <= 10);
  assert.ok(ui.state.sessions[0].problemBatches.length <= 10);
  const savedFirst = await readCrawlRecord(db, 'crawlBatches', [id, 1]);
  assert.deepEqual(savedFirst.report, originalEvidence, 'the original 19 findings and their evidence stay unchanged');
  const resumed = await ui.call('latestCheckpoint', id);
  assert.equal(resumed.audited.length, audited + 500);
  assert.equal(resumed.pending.length, pending - 500);
  assert.equal(resumed.pending[0], original.pending[500]);
  assert.equal((await readCrawlRecord(db, 'crawlCheckpoints', id)).checkpoint.batch, batches, 'the old full checkpoint stays untouched as the journal baseline');
  t.diagnostic(`543814 audited + 32780 pending + 2567 prior batches: second save wrote ${bytes} bytes total (${sessionBytes} session metadata bytes); fake IndexedDB wall time ${elapsed.toFixed(2)} ms.`);
});
