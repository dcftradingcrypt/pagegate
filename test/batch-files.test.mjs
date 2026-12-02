import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runBatches } from '../src/batch-files.mjs';

async function fixture(t, { broken = true } = {}) {
  let origin;
  const hits = [];
  const server = createServer((request, response) => {
    hits.push(request.url);
    const pathname = new URL(request.url, origin).pathname;
    if ((pathname === '/missing' && broken) || pathname === '/robots.txt') { response.writeHead(404).end('Missing'); return; }
    const links = pathname === '/' ? ['/missing', '/one', '/two', '/three'].map(url => `<a href="${url}">${url}</a>`).join('') : '';
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end(`<!doctype html><html lang="en"><head><title>Page ${pathname}</title><meta name="description" content="Specific description for ${pathname}"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="canonical" href="${origin}${pathname}"></head><body><h1>${pathname}</h1>${links}</body></html>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
  const directory = await mkdtemp(path.join(tmpdir(), 'pagegate-batches-'));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(directory, { recursive: true, force: true }); });
  return { origin, directory, hits, current: { startUrl: `${origin}/`, allowPrivate: true, respectRobots: false, discoverSitemaps: false, maxPages: 2, maxChecks: 20, concurrency: 1 } };
}

test('saved batches resume without overlapping audits or overwriting the first bundle, retaining prior errors', async t => {
  const { current, directory, origin, hits } = await fixture(t);
  const controller = new AbortController();
  const first = await runBatches({ current, directory, signal: controller.signal, onBatch: () => controller.abort() });
  assert.equal(first.manifest.batches.length, 1);
  assert.equal(first.manifest.stopReason, 'cancelled');
  assert.ok(first.checkpoint.canContinue);
  const firstFiles = first.manifest.batches[0];
  const firstPath = path.join(first.manifest.directory, firstFiles.json);
  const firstBytes = await readFile(firstPath);
  assert.equal(JSON.parse(firstBytes).continuation, undefined, 'the large frontier is stored only in the latest checkpoint');
  assert.deepEqual(JSON.parse(firstBytes).crawlProgress.counts, first.checkpoint.counts);
  assert.equal(JSON.parse(firstBytes).crawlProgress.pending, undefined);
  assert.equal((await readFile(path.join(first.manifest.directory, 'checkpoint.json'), 'utf8')).includes(first.checkpoint.sessionId), true);
  assert.deepEqual(JSON.parse(await readFile(path.join(directory, 'checkpoint.json'), 'utf8')), first.checkpoint);
  assert.match(await readFile(path.join(directory, 'index.html'), 'utf8'), /href="session-[a-f\d-]+\/index\.html"/u);
  const diskManifest = JSON.parse(await readFile(path.join(first.manifest.directory, 'manifest.json'), 'utf8'));
  diskManifest.batches[0].html = 'javascript:alert(1)';
  diskManifest.batches[0].finishedAt = '<img src=x onerror=alert(1)>';
  await writeFile(path.join(first.manifest.directory, 'manifest.json'), JSON.stringify(diskManifest));
  const second = await runBatches({ current, continuation: first.checkpoint, directory });
  assert.equal(second.manifest.directory, first.manifest.directory);
  assert.deepEqual(await readFile(firstPath), firstBytes, 'the first saved batch is never overwritten');
  assert.ok(second.manifest.batches.length > 1);
  assert.equal(second.checkpoint.canContinue, false);
  assert.equal(second.checkpoint.counts.audited, 4);
  assert.ok(second.manifest.confirmedErrors > 0);
  assert.equal(second.manifest.exitCode, 1, 'earlier errors still fail the cumulative gate even after a clean final batch');
  assert.equal(second.report.findings.some(finding => finding.severity === 'error'), false);
  const audited = [];
  for (const batch of second.manifest.batches) {
    const report = JSON.parse(await readFile(path.join(second.manifest.directory, batch.json), 'utf8'));
    audited.push(...report.seoAudit.pagesEvaluated);
  }
  assert.equal(new Set(audited).size, audited.length);
  assert.deepEqual([...new Set(audited)].sort(), ['/', '/one', '/three', '/two'].map(url => origin + url).sort());
  assert.equal(hits.filter(url => url === '/').length, 1);
  const index = await readFile(path.join(second.manifest.directory, 'index.html'), 'utf8');
  assert.ok(!index.includes('javascript:'));
  assert.ok(!index.includes('<script'));
  assert.ok(!index.includes('<img'));
  assert.match(index, /&lt;img src=x onerror=alert\(1\)&gt;/u);
  assert.match(index, /別の回をまたぐタイトル・説明文の重複は検査していません/u);
  for (const batch of second.manifest.batches) assert.ok(index.includes(`href="${batch.html}"`));
  assert.ok(!(await readdir(second.manifest.directory)).some(name => name.endsWith('.tmp')));
});

test('overall request budgets save the pending frontier and an already cancelled resume makes no requests', async t => {
  const { current, directory, hits } = await fixture(t);
  const first = await runBatches({ current, directory, maxChecks: 1 });
  assert.equal(first.manifest.stopReason, 'check-budget');
  assert.equal(first.manifest.batches.reduce((sum, batch) => sum + batch.checks, 0), 1);
  assert.equal(first.manifest.exitCode, 2);
  assert.ok(first.checkpoint.canContinue);
  const count = hits.length;
  const controller = new AbortController(); controller.abort();
  const stopped = await runBatches({ current, directory, continuation: first.checkpoint, signal: controller.signal });
  assert.equal(hits.length, count);
  assert.equal(stopped.checkpoint.sessionId, first.checkpoint.sessionId);
  assert.equal(stopped.manifest.batches.length, 1);
  assert.equal(stopped.manifest.stopReason, 'cancelled');
  await assert.rejects(() => runBatches({ current, directory, signal: controller.signal }), /No batch was started/u);
});

test('automatic no-progress stops after one batch while the saved queue remains manually resumable', { timeout: 5000 }, async t => {
  const { current, directory, origin, hits } = await fixture(t, { broken: false });
  const continuation = {
    version: 1, sessionId: 'retry-paused-discovery', batch: 1, startUrl: `${origin}/`, origin, basePath: '/',
    audited: [`${origin}/`], processedOther: [], pending: [], pendingSitemaps: [`${origin}/sitemap.xml`], reviewedSitemaps: [],
    discoveryComplete: false, discoveryIssues: [], canContinue: true,
  };
  let completedBatches = 0;
  const paused = await runBatches({ current, continuation, directory, onBatch: () => { completedBatches++; } });
  assert.equal(completedBatches, 1, 'a non-advancing automatic run must not repeat');
  assert.equal(paused.manifest.stopReason, 'no-progress');
  assert.equal(paused.checkpoint.canContinue, true);
  assert.equal(paused.checkpoint.pendingSitemaps.length, 1);
  assert.equal(hits.length, 0);
  const resumed = await runBatches({ current: { ...current, discoverSitemaps: true }, continuation: paused.checkpoint, directory });
  assert.equal(resumed.checkpoint.sessionId, continuation.sessionId);
  assert.equal(resumed.checkpoint.pendingSitemaps.length, 0);
  assert.equal(resumed.checkpoint.canContinue, false);
  assert.equal(hits.filter(url => url === '/sitemap.xml').length, 1);
  assert.equal(hits.filter(url => url === '/').length, 0, 'resume does not redo the audited entry');
});

test('cancellation during a batch persists its completed pages and pending continuation before returning', async t => {
  const { current, directory } = await fixture(t);
  const controller = new AbortController();
  const result = await runBatches({
    current: { ...current, maxPages: 10 }, directory, signal: controller.signal,
    onProgress: event => { if (event.auditedPages >= 1) controller.abort(); },
  });
  assert.equal(result.report.coverage.cancelled, true);
  assert.equal(result.manifest.stopReason, 'cancelled');
  assert.equal(result.checkpoint.counts.audited, 1);
  assert.ok(result.checkpoint.counts.pending > 0);
  assert.deepEqual(JSON.parse(await readFile(path.join(directory, 'checkpoint.json'), 'utf8')), result.checkpoint);
  const saved = JSON.parse(await readFile(path.join(result.manifest.directory, result.manifest.batches[0].json), 'utf8'));
  assert.equal(saved.coverage.cancelled, true);
  assert.equal(saved.seoAudit.pagesEvaluated.length, 1);
});

test('a clean multi-batch session completes only after all deferred pages are audited', async t => {
  const { current, directory } = await fixture(t, { broken: false });
  const result = await runBatches({ current, directory });
  assert.equal(result.checkpoint.counts.audited, 5);
  assert.equal(result.checkpoint.counts.pending, 0);
  assert.ok(result.manifest.batches.length > 1);
  assert.equal(result.manifest.confirmedErrors, 0);
  assert.equal(result.manifest.complete, true);
  assert.equal(result.manifest.exitCode, 0);
  assert.equal(result.manifest.stopReason, 'finished');
});
