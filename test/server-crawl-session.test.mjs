import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';
import { startServer } from '../src/server.mjs';

async function setup(t, { links = 3, hold = null } = {}) {
  const hits = new Map();
  const fixture = http.createServer(async (request, response) => {
    hits.set(request.url, (hits.get(request.url) || 0) + 1);
    if (hold) await hold;
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<!doctype html><html lang="en"><head><title>A page</title></head><body><h1>A page</h1>${request.url === '/' ? Array.from({ length: links }, (_, index) => `<a href="/page-${index + 1}">Next</a>`).join('') : ''}</body></html>`);
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  const app = await startServer({ port: 0 });
  t.after(async () => {
    await app.close();
    fixture.closeAllConnections();
    await new Promise(resolve => fixture.close(resolve));
  });
  const { token } = await fetch(`${app.url}api/status`).then(response => response.json());
  const headers = { 'Content-Type': 'application/json', 'X-PageGate-Token': token };
  const current = {
    startUrl: `http://127.0.0.1:${fixture.address().port}/`, basePath: '/',
    maxPages: 1, maxChecks: 1, concurrency: 1, timeoutMs: 1000,
    allowPrivate: true, respectRobots: false, discoverSitemaps: false,
  };
  const start = body => fetch(`${app.url}api/jobs`, { method: 'POST', headers, body: JSON.stringify(body) });
  const get = id => fetch(`${app.url}api/jobs/${id}`).then(response => response.json());
  const finish = async id => {
    for (let n = 0; n < 300; n++) {
      const job = await get(id);
      if (job.state !== 'running') {
        assert.equal(job.state, 'done', job.error || 'The check did not complete.');
        return job;
      }
      await pause(10);
    }
    assert.fail('The check did not complete in time.');
  };
  const exportJson = id => fetch(`${app.url}api/jobs/${id}/export?format=json`).then(response => response.json());
  return { app, headers, current, hits, start, get, finish, exportJson };
}

test('incremental jobs reuse the frontier, reject stale/configuration tokens, and export only the matching checkpoint', async t => {
  const site = await setup(t, { links: 2000 });
  const initial = await site.start({ current: site.current, baseline: null, checkpointMode: 'delta' });
  assert.equal(initial.status, 202);
  const accepted = await initial.json();
  assert.equal(accepted.crawlSession.batch, 0);
  const first = await site.finish(accepted.id);
  assert.equal(first.crawlSession.id, accepted.crawlSession.id);
  assert.equal(first.crawlSession.batch, 1);
  assert.equal(first.report.continuation, undefined);
  assert.ok(first.report.continuationDelta);

  const response = await site.start({ current: site.current, baseline: null, checkpointMode: 'delta', crawlSession: first.crawlSession });
  assert.equal(response.status, 202);
  const second = await site.finish((await response.json()).id);
  assert.deepEqual(second.crawlSession, { id: first.crawlSession.id, batch: 2 });
  assert.equal(second.report.continuation, undefined);
  assert.ok(second.report.continuationDelta);
  assert.ok(JSON.stringify(second.report.continuationDelta).length < 4000, 'The second batch must not resend the 2000-URL frontier.');
  assert.equal(site.hits.get('/'), 1, 'The resumed batch must not fetch the starting page again.');
  assert.equal([...site.hits.values()].reduce((sum, count) => sum + count, 0), 2);

  for (const body of [
    { current: site.current, crawlSession: first.crawlSession },
    { current: { ...site.current, maxPages: 2 }, crawlSession: second.crawlSession },
    { current: { ...site.current, basePath: '/elsewhere/' }, crawlSession: second.crawlSession },
    { current: { ...site.current, startUrl: `${site.current.startUrl}another` }, crawlSession: second.crawlSession },
  ]) {
    const rejected = await site.start({ ...body, checkpointMode: 'delta' });
    assert.equal(rejected.status, 409, await rejected.text());
  }
  assert.equal([...site.hits.values()].reduce((sum, count) => sum + count, 0), 2, 'Rejected requests must not advance the runtime.');

  const oldExport = await site.exportJson(first.id);
  assert.equal(oldExport.continuation, undefined, 'An old report must never receive the later checkpoint.');
  assert.deepEqual(oldExport.continuationDelta, first.report.continuationDelta);
  const latestExport = await site.exportJson(second.id);
  assert.equal(latestExport.continuation.batch, 2);
  assert.equal(latestExport.continuation.pending.length, 1999);
  assert.equal(latestExport.continuationDelta, undefined);
  assert.equal((await site.get(second.id)).report.continuation, undefined, 'Export must not retain a full checkpoint in normal polling responses.');
});

test('default/full jobs and importing an initial checkpoint retain their API behavior', async t => {
  const site = await setup(t);
  const initial = await site.start({ current: site.current });
  assert.equal(initial.status, 202);
  const accepted = await initial.json();
  assert.equal(accepted.crawlSession, undefined);
  const first = await site.finish(accepted.id);
  assert.equal(first.report.continuation.batch, 1);
  assert.equal(first.report.continuationDelta, undefined);
  const imported = await site.start({ current: site.current, continuation: first.report.continuation, checkpointMode: 'delta' });
  assert.equal(imported.status, 202);
  const importing = await imported.json();
  assert.equal(importing.crawlSession.batch, 1);
  const second = await site.finish(importing.id);
  assert.equal(second.crawlSession.batch, 2);
  assert.equal(second.report.continuation, undefined, 'resuming a canonical saved crawl must not resend its entire ledger');
  assert.equal(second.report.continuationDelta.baseBatch, 1);
  const checkpoint = (await site.exportJson(second.id)).continuation;
  const full = await site.start({ current: site.current, continuation: checkpoint, checkpointMode: 'full' });
  assert.equal(full.status, 202);
  const third = await site.finish((await full.json()).id);
  assert.equal(third.crawlSession, undefined);
  assert.equal(third.report.continuation.batch, 3);
  assert.equal(third.report.continuationDelta, undefined);
  assert.equal(site.hits.get('/'), 1);
});

test('incremental sessions are bounded and expired tokens cannot silently restart a crawl', async t => {
  const site = await setup(t);
  const saved = [];
  for (let n = 0; n < 3; n++) {
    const response = await site.start({ current: site.current, checkpointMode: 'delta' });
    assert.equal(response.status, 202);
    saved.push(await site.finish((await response.json()).id));
  }
  const expired = await site.start({ current: site.current, checkpointMode: 'delta', crawlSession: saved[0].crawlSession });
  assert.equal(expired.status, 409);
  assert.match((await expired.json()).error, /saved browser checkpoint/);
  const resumed = await site.start({ current: site.current, checkpointMode: 'delta', crawlSession: saved[1].crawlSession });
  assert.equal(resumed.status, 202);
  assert.equal((await site.finish((await resumed.json()).id)).crawlSession.batch, 2);
});

test('incremental requests reject ambiguous checkpoint sources and comparison baselines', async t => {
  const site = await setup(t);
  for (const body of [
    { current: site.current, checkpointMode: 'other' },
    { current: site.current, crawlSession: { id: 'unknown', batch: 1 } },
    { current: site.current, checkpointMode: 'delta', baseline: site.current },
    { current: site.current, checkpointMode: 'delta', crawlSession: { id: 'unknown', batch: 1 }, continuation: {} },
    { current: site.current, checkpointMode: 'delta', crawlSession: { id: 'unknown', batch: '1' } },
  ]) {
    const response = await site.start(body);
    assert.equal(response.status, 400, await response.text());
  }
  assert.equal(site.hits.size, 0);
});

test('two bodies arriving together cannot start concurrent jobs against a shared frontier', async t => {
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  const site = await setup(t, { hold });
  t.after(release);
  let headersSeen = 0, bothHeaders;
  const headersReady = new Promise(resolve => { bothHeaders = resolve; });
  site.app.server.on('request', request => {
    if (request.method === 'POST' && request.url === '/api/jobs' && ++headersSeen === 2) bothHeaders();
  });
  const body = JSON.stringify({ current: site.current, checkpointMode: 'delta' });
  const pending = Array.from({ length: 2 }, () => {
    let request;
    const result = new Promise((resolve, reject) => {
      request = http.request(`${site.app.url}api/jobs`, { method: 'POST', headers: { ...site.headers, 'Content-Length': Buffer.byteLength(body) } }, response => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { text += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(text) }));
      });
      request.on('error', reject);
      request.setTimeout(3000, () => request.destroy(new Error('Concurrent request timed out.')));
      request.flushHeaders();
    });
    return { request, result };
  });
  await headersReady;
  for (const pendingRequest of pending) pendingRequest.request.end(body);
  const results = await Promise.all(pending.map(value => value.result));
  assert.deepEqual(results.map(value => value.status).sort(), [202, 409]);
  release();
  const done = await site.finish(results.find(value => value.status === 202).body.id);
  assert.equal(done.crawlSession.batch, 1);
  assert.equal(site.hits.get('/'), 1);
});

test('a large saved frontier is accepted before restoration finishes and can be cancelled without fetching pages', async t => {
  const site = await setup(t);
  const audited = Array.from({ length: 250_000 }, (_, index) => `${site.current.startUrl}saved-${index}`);
  const continuation = {
    version: 1, sessionId: 'large-restorable-server-crawl', batch: 70,
    startUrl: site.current.startUrl, origin: new URL(site.current.startUrl).origin, basePath: '/',
    audited, processedOther: [], pending: [`${site.current.startUrl}next`],
    pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [],
    counts: { audited: audited.length, processedOther: 0, pending: 1, checkedResources: 0, known: audited.length + 1 },
    canContinue: true, discoveryComplete: false,
  };
  const response = await site.start({ current: site.current, continuation, checkpointMode: 'delta' });
  assert.equal(response.status, 202);
  const accepted = await response.json();
  assert.equal(accepted.crawlSession.batch, 70);
  const cancelled = await fetch(`${site.app.url}api/jobs/${accepted.id}/cancel`, {
    method: 'POST', headers: site.headers, body: '{}',
  });
  assert.equal(cancelled.status, 200);
  let job;
  for (let attempts = 0; attempts < 300; attempts++) {
    job = await site.get(accepted.id);
    if (job.state !== 'running') break;
    await pause(10);
  }
  assert.equal(job.state, 'cancelled', job.error);
  assert.equal(job.report, null, 'cancelling restoration cannot publish a partly restored checkpoint');
  assert.equal(job.crawlSession, undefined, 'the cancelled runtime cannot be reused');
  assert.equal(site.hits.size, 0, 'cancellation is processed while the saved collections are being restored');
  const resumed = await site.start({ current: site.current, checkpointMode: 'delta' });
  assert.equal(resumed.status, 202, 'a cancelled restore releases the active job');
  assert.equal((await site.finish((await resumed.json()).id)).crawlSession.batch, 1);
});
