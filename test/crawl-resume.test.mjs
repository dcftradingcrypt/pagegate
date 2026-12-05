import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { IDBFactory } from 'fake-indexeddb';
import { createCrawlSession, createCrawlSessionAsync, exportCrawlCheckpoint, getCrawlSessionProgress, scanSite } from '../src/crawler.mjs';
import { validateContinuation } from '../src/continuation.mjs';
import { createHostedCrawlSession } from '../hosted/browser-runner.mjs';
import { CHECKPOINT_JOURNAL_STORES, prepareCheckpointWrite, readJournalCheckpoint } from '../web/checkpoint-journal.js';
import { openCrawlDatabase, storageTransaction } from '../web/session-store.js';

function checkpoint(origin, { audited = [], pending = [], ...extra } = {}) {
  return {
    version: 1, sessionId: 'cooperative-resume', batch: 7, startUrl: `${origin}/`, origin, basePath: '/',
    audited, processedOther: [], pending, pendingResources: [], checkedResources: [], pendingSitemaps: [], reviewedSitemaps: [],
    discoveryIssues: [], discoveryComplete: !pending.length, canContinue: Boolean(pending.length),
    counts: { audited: audited.length, processedOther: 0, pending: pending.length, known: audited.length + pending.length }, ...extra,
  };
}

async function fixture(t) {
  const hits = [];
  const server = http.createServer((request, response) => {
    hits.push(request.url);
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(`<!doctype html><html lang="en"><head><title>${request.url}</title><meta name="description" content="${request.url}"></head><body><h1>${request.url}</h1><a href="/done">Done</a></body></html>`);
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, hits, config: { startUrl: `${origin}/`, basePath: '/', allowPrivate: true, respectRobots: false, discoverSitemaps: false, maxPages: 1, maxChecks: 10, concurrency: 1 } };
}

test('ordinary full ledgers yield throughout validation and preserve every independent URL', async () => {
  const origin = 'https://resume.example';
  const input = checkpoint(origin, {
    audited: Array.from({ length: 20000 }, (_, index) => `${origin}/done/${index}`),
    pending: Array.from({ length: 50000 }, (_, index) => `${origin}/pending/${index}?page=${index}`),
  });
  const observed = [];
  let controls = 0;
  const timer = setInterval(() => { controls++; }, 0);
  let session;
  try {
    session = await createCrawlSessionAsync({ startUrl: `${origin}/`, basePath: '/' }, input, {
      onProgress: progress => observed.push({ ...progress, controls }),
    });
  } finally { clearInterval(timer); }
  assert.ok(observed.some(progress => progress.processed > 0 && progress.processed < progress.total && progress.controls > 0), 'browser controls run while the ordinary full ledger is still being validated');
  assert.equal(observed[0].processed, 0);
  assert.equal(observed.at(-1).processed, 70000);
  assert.equal(observed.at(-1).total, 70000);
  for (let index = 1; index < observed.length; index++) assert.ok(observed[index].processed >= observed[index - 1].processed);
  const exported = exportCrawlCheckpoint(session);
  assert.deepEqual(exported.pending, input.pending);
  assert.deepEqual(exported.audited, input.audited);
  input.pending[0] = `${origin}/changed-after-validation`;
  input.audited.length = 0;
  assert.equal(exportCrawlCheckpoint(session).pending[0], `${origin}/pending/0?page=0`);
  assert.equal(getCrawlSessionProgress(session).counts.audited, 20000);
});

test('cancellation during full restore leaves the saved ledger reusable and never refetches completed pages', async t => {
  const site = await fixture(t);
  const input = checkpoint(site.origin, {
    audited: [`${site.origin}/done`, ...Array.from({ length: 40000 }, (_, index) => `${site.origin}/done/${index}`)],
    pending: [`${site.origin}/remaining`],
  });
  const controller = new AbortController();
  let cancelledAt = null;
  await assert.rejects(createCrawlSessionAsync(site.config, input, {
    signal: controller.signal,
    onProgress: progress => {
      if (cancelledAt === null && progress.processed > 0 && progress.processed < progress.total) {
        cancelledAt = progress.processed;
        setTimeout(() => controller.abort(), 0);
      }
    },
  }), { name: 'AbortError' });
  assert.ok(cancelledAt > 0 && cancelledAt < 40002);
  assert.deepEqual(site.hits, []);
  assert.equal(input.audited.length, 40001);
  assert.deepEqual(input.pending, [`${site.origin}/remaining`]);
  const session = await createCrawlSessionAsync(site.config, input);
  const result = await scanSite(site.config, { session, checkpointMode: 'delta' });
  assert.equal(result.continuation, undefined, 'canonical resumption appends a bounded delta');
  assert.deepEqual(result.continuationDelta.auditedAdded, [`${site.origin}/remaining`]);
  assert.deepEqual(site.hits, ['/remaining']);
  assert.equal(getCrawlSessionProgress(session).counts.audited, 40002);
});

test('hosted restore forwards cancellation and progress before allocating a full session', async () => {
  const origin = 'https://resume.example', input = checkpoint(origin, { pending: [`${origin}/next`] });
  const alreadyCancelled = new AbortController(); alreadyCancelled.abort();
  let observed = false;
  await assert.rejects(createHostedCrawlSession({ startUrl: `${origin}/` }, input, { signal: alreadyCancelled.signal, onProgress() { observed = true; } }), { name: 'AbortError' });
  assert.equal(observed, false);
  const controller = new AbortController();
  await assert.rejects(createHostedCrawlSession({ startUrl: `${origin}/` }, input, {
    signal: controller.signal,
    onProgress(progress) { observed = true; assert.equal(progress.phase, 'resuming'); controller.abort(); },
  }), { name: 'AbortError' });
  assert.equal(observed, true);
  assert.deepEqual(input.pending, [`${origin}/next`]);
});

test('cooperative validation still rejects an out-of-scope URL at the end of a large ledger', async () => {
  const origin = 'https://resume.example';
  const input = checkpoint(origin, { pending: [...Array.from({ length: 30000 }, (_, index) => `${origin}/${index}`), 'https://outside.example/private'] });
  let partial = false;
  await assert.rejects(createCrawlSessionAsync({ startUrl: `${origin}/`, basePath: '/' }, input, {
    onProgress(progress) { partial ||= progress.processed > 0 && progress.processed < progress.total; },
  }), /outside the continued crawl scope/);
  assert.equal(partial, true);
  assert.equal(input.pending.at(-1), 'https://outside.example/private');
});

test('canonical restored checkpoints append deltas against their existing saved baseline', async t => {
  const site = await fixture(t), db = await openCrawlDatabase(new IDBFactory()); t.after(() => db.close());
  const input = checkpoint(site.origin, { audited: [`${site.origin}/done`], pending: [`${site.origin}/next`, `${site.origin}/later`] });
  const commit = options => storageTransaction(db, CHECKPOINT_JOURNAL_STORES, 'readwrite', (tx, controls) => prepareCheckpointWrite(tx, controls, options));
  await commit({ checkpoint: input });
  let saved = await readJournalCheckpoint(db, input.sessionId);
  for (let index = 0; index < 2; index++) {
    const session = await createCrawlSessionAsync(site.config, saved);
    const result = await scanSite(site.config, { session, checkpointMode: 'delta' });
    assert.equal(result.continuation, undefined, 'restarting a canonical saved crawl does not rewrite its baseline');
    await commit({ delta: result.continuationDelta });
    saved = await readJournalCheckpoint(db, input.sessionId);
    assert.deepEqual(validateContinuation(saved), validateContinuation(exportCrawlCheckpoint(session)));
  }
  assert.deepEqual(site.hits, ['/next', '/later']);
});

test('normalizing imported identities or saved totals establishes exactly one replacement baseline', async t => {
  const site = await fixture(t);
  const make = () => checkpoint(site.origin, { audited: [`${site.origin}/done`], pending: [`${site.origin}/next`, `${site.origin}/later`] });
  const variants = [
    input => ({ ...input, pending: [`${site.origin}/next#fragment`, ...input.pending] }),
    input => ({ ...input, pending: [...input.pending, `${site.origin}/done`] }),
    input => ({ ...input, counts: { ...input.counts, pending: 8, known: 9 } }),
    input => ({ ...input, counts: { audited: 1, pending: 2, known: 3 } }),
    input => ({ ...input, discoveryIssues: ['The earlier full-crawl checkpoint does not identify which pending URLs came from HTML links. Unselected URL patterns from that checkpoint remain individually unverified; only links observed during this diagnostic inspection receive response checks.'] }),
  ];
  for (const variant of variants) {
    const input = variant(make());
    const session = createCrawlSession(site.config, input);
    const first = await scanSite(site.config, { session, checkpointMode: 'delta' });
    assert.ok(first.continuation, 'a changed baseline cannot silently become a delta against unnormalized records');
    assert.equal(first.continuationDelta, undefined);
    assert.equal(first.continuation.counts.known, 3);
    assert.deepEqual(first.continuation.discoveryIssues, []);
    const second = await scanSite(site.config, { session, checkpointMode: 'delta' });
    assert.equal(second.continuation, undefined, 'normalization forces a snapshot only once');
    assert.deepEqual(second.continuationDelta.auditedAdded, [`${site.origin}/later`]);
  }
});
