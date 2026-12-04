import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionFindingsCache, querySessionFindings, isImprovementFinding, findingCategory } from '../web/session-findings.js';

function finding(batch, index, extra = {}) {
  return {
    stableKey: `seo-title|${batch}:${index}`, rule: 'seo-title', category: 'seo', severity: 'warning',
    title: `Suggestion ${batch}:${index}`, detail: 'Review the page title', fix: 'Give the page a useful title',
    sourceUrl: `https://example.test/${batch}/${index}`, targetUrl: `https://example.test/${batch}/${index}`,
    evidenceIds: [`ref:${index}`], ...extra,
  };
}

function scan(batch, findings) {
  return {
    schemaVersion: 1, kind: 'scan', toolVersion: '0.6.5', startUrl: 'https://example.test/',
    startedAt: '2026-12-04T00:00:00Z', finishedAt: '2026-12-04T00:01:00Z',
    config: { basePath: '/' }, coverage: { complete: true, notes: [] }, findings,
    references: findings.map((item, index) => ({ id: `ref:${index}`, sourceUrl: item.sourceUrl, snippet: `batch ${batch}, evidence ${index}` })),
    checks: findings.map(item => ({ requestedUrl: item.targetUrl, finalUrl: item.targetUrl, status: 200, contentType: 'text/html' })),
    pages: [{ url: 'https://example.test/unrelated/', body: 'unrelated page body' }],
    continuation: { pending: ['https://example.test/do-not-read-or-copy'] },
    discovery: { pages: [{ url: 'https://example.test/large-inventory/' }] },
  };
}

test('749,294 recorded suggestions are reachable beyond the first ten batches without reading the whole history', async () => {
  const batches = Array.from({ length: 7494 }, (_, index) => ({ batch: index + 1, improvements: index < 7492 ? 100 : index === 7492 ? 94 : 0 }));
  const reads = [];
  const readBatch = async batch => { reads.push(batch); return scan(batch, Array.from({ length: 100 }, (_, index) => finding(batch, index))); };
  const result = await querySessionFindings({ batches, readBatch, offset: 1200, limit: 50 });
  assert.equal(result.total, 749294);
  assert.equal(result.totalExact, true);
  assert.equal(result.hasMore, true);
  assert.equal(result.nextOffset, 1250);
  assert.deepEqual(reads, [13], 'the global page reads its intersecting batch only');
  assert.equal(result.scannedBatches, 1);
  assert.equal(result.entries.length, 50);
  assert.equal(result.entries[0].batch, 13);
  assert.equal(result.entries[0].index, 0);
  assert.equal(result.entries.at(-1).index, 49);
  assert.equal(batches.at(-1).improvements, 0, 'the empty latest batch does not erase older suggestions');
});

test('unfiltered pages cross batch boundaries and keep only selected evidence from each source batch', async () => {
  const reports = new Map([1, 2, 3].map(batch => [batch, scan(batch, Array.from({ length: 4 }, (_, index) => finding(batch, index)))]));
  const reads = [];
  const result = await querySessionFindings({
    batches: [1, 2, 3].map(batch => ({ batch, improvements: 4 })), offset: 3, limit: 3,
    readBatch: async batch => { reads.push(batch); return { report: reports.get(batch) }; },
  });
  assert.deepEqual(reads, [1, 2]);
  assert.deepEqual(result.entries.map(row => [row.batch, row.index]), [[1, 3], [2, 0], [2, 1]]);
  const first = result.entries[0].scan, second = result.entries[1].scan;
  assert.notEqual(first, reports.get(1));
  assert.equal(first.findings.length, 1);
  assert.deepEqual(first.references.map(ref => ref.snippet), ['batch 1, evidence 3']);
  assert.deepEqual(second.references.map(ref => ref.snippet), ['batch 2, evidence 0', 'batch 2, evidence 1']);
  assert.equal(result.entries[1].scan, result.entries[2].scan, 'rows from one batch share a compact context');
  assert.equal(second.checks.length, 2);
  assert.equal(first.continuation, undefined);
  assert.equal(first.discovery, undefined);
  assert.deepEqual(first.pages, []);
  assert.equal(reports.get(1).findings.length, 4, 'the original saved report is untouched');
  assert.equal(result.nextOffset, 6);
});

test('sparse result rows do not retain large seed or other config inventories', async () => {
  const sources = new Map();
  const result = await querySessionFindings({
    batches: [{ batch: 1, improvements: 1 }, { batch: 2, improvements: 1 }],
    readBatch: batch => {
      const report = scan(batch, [finding(batch, 0, { stableKey: 'critical-link-missing|keep', category: 'usability' })]);
      report.config = {
        startUrl: 'https://example.test/', basePath: '/docs/', maxPages: 250, maxChecks: 2500, respectRobots: true,
        seedUrls: Array.from({ length: 50000 }, (_, index) => `https://example.test/${batch}/seed/${index}`),
        otherInventory: { urls: ['https://example.test/also-not-finding-evidence'] },
        criticalLinks: [
          { id: 'keep', label: 'Required link', sourcePath: '/docs/', destination: '/help/', minOccurrences: 1 },
          { id: 'unrelated', label: 'Unrelated rule', sourcePath: '/', destination: '/unrelated/', minOccurrences: 1 },
        ],
      };
      sources.set(batch, report); return report;
    },
  });
  assert.equal(result.entries.length, 2);
  for (const entry of result.entries) {
    const config = entry.scan.config;
    assert.equal(config.seedUrls, undefined);
    assert.equal(config.otherInventory, undefined);
    assert.equal(config.basePath, '/docs/');
    assert.equal(config.maxPages, 250);
    assert.equal(config.maxChecks, 2500);
    assert.equal(config.respectRobots, true);
    assert.deepEqual(config.criticalLinks, [{ id: 'keep', label: 'Required link', sourcePath: '/docs/', destination: '/help/', minOccurrences: 1 }]);
    assert.notEqual(config, sources.get(entry.batch).config);
    assert.equal(sources.get(entry.batch).config.seedUrls.length, 50000, 'the saved source is unchanged');
  }
  assert.ok(JSON.stringify(result.entries).length < 10000, 'result rows retain small evidence contexts, not seed inventories');
});

test('only improvement kinds are included and original finding indexes survive filtering', async () => {
  const findings = [
    finding(1, 0, { rule: 'link-http', category: 'links', severity: 'error' }),
    finding(1, 1, { category: undefined }),
    finding(1, 2, { rule: 'image-alt', category: 'accessibility' }),
    finding(1, 3, { rule: 'viewport', category: 'usability' }),
    finding(1, 4, { rule: 'check-unverified', category: 'unknown' }),
  ];
  assert.equal(isImprovementFinding(findings[0]), false);
  assert.equal(isImprovementFinding(findings[1]), true);
  assert.equal(findingCategory(findings[1]), 'seo');
  assert.equal(findingCategory(findings[2]), 'accessibility');
  const result = await querySessionFindings({ batches: [{ batch: 1, improvements: 3 }], readBatch: () => scan(1, findings) });
  assert.deepEqual(result.entries.map(row => row.index), [1, 2, 3]);
  const selected = await querySessionFindings({ batches: [{ batch: 1, improvements: 3 }], readBatch: () => scan(1, findings), category: 'accessibility' });
  assert.deepEqual(selected.entries.map(row => row.index), [2]);
  assert.equal(selected.total, 1);
  assert.equal(selected.totalExact, true);
});

test('global text search reaches later batches and lets the UI match displayed Japanese wording', async () => {
  const batches = Array.from({ length: 23 }, (_, index) => ({ batch: index + 1, improvements: 1 }));
  const reads = [], matchedKinds = [];
  const result = await querySessionFindings({
    batches, query: '説明文', category: 'seo',
    readBatch: batch => { reads.push(batch); return scan(batch, [finding(batch, 0, { title: batch === 18 ? 'Description is missing' : 'Title is missing' })]); },
    matches: (item, source) => { matchedKinds.push(source.kind); return (item.title.includes('Description') ? '説明文がありません' : 'タイトルがありません').includes('説明文'); },
  });
  assert.equal(result.entries[0].batch, 18);
  assert.equal(result.total, 1);
  assert.equal(result.totalExact, true);
  assert.equal(result.hasMore, false);
  assert.equal(reads.length, 23);
  assert.ok(matchedKinds.every(kind => kind === 'scan'));
});

test('filtered queries stop after the requested page and one lookahead, with an honest lower-bound total', async () => {
  const batches = Array.from({ length: 100 }, (_, index) => ({ batch: index + 1, improvements: 1 }));
  const reads = [];
  const result = await querySessionFindings({ batches, offset: 2, limit: 3, query: 'needle', readBatch: batch => {
    reads.push(batch); return scan(batch, [finding(batch, 0, { title: 'Needle to review' })]);
  } });
  assert.deepEqual(reads, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(result.entries.map(row => row.batch), [3, 4, 5]);
  assert.equal(result.total, 6);
  assert.equal(result.totalExact, false);
  assert.equal(result.hasMore, true);
  assert.equal(result.nextOffset, 5);
});

test('unknown legacy counts are read instead of being treated as zero', async () => {
  const result = await querySessionFindings({
    batches: [{ batch: 1 }, { batch: 2, improvements: 'unknown' }, { batch: 3, improvements: -1 }],
    readBatch: batch => scan(batch, [finding(batch, 0)]),
  });
  assert.equal(result.entries.length, 3);
  assert.equal(result.total, 3);
  assert.equal(result.totalExact, true);
  assert.equal(result.scannedBatches, 3);
});

test('missing reports leave explicit page gaps and cannot trap pagination or claim zero recorded suggestions', async () => {
  const batches = [1, 2, 3].map(batch => ({ batch, improvements: 2 }));
  const readBatch = batch => batch === 2 ? null : scan(batch, [finding(batch, 0), finding(batch, 1)]);
  const first = await querySessionFindings({ batches, readBatch, limit: 3 });
  assert.equal(first.total, 6);
  assert.equal(first.totalExact, false);
  assert.deepEqual(first.missingBatches, [2]);
  assert.deepEqual(first.entries.map(row => [row.batch, row.index]), [[1, 0], [1, 1]]);
  assert.equal(first.hasMore, true);
  assert.equal(first.nextOffset, 3, 'advance the missing slot too');
  const next = await querySessionFindings({ batches, readBatch, offset: first.nextOffset, limit: 3 });
  assert.deepEqual(next.entries.map(row => [row.batch, row.index]), [[3, 0], [3, 1]]);
  assert.equal(next.hasMore, false);
  assert.equal(next.totalExact, false);
  const missing = await querySessionFindings({ batches: [{ batch: 1, improvements: 400 }], readBatch: () => null });
  assert.equal(missing.total, 400);
  assert.equal(missing.totalExact, false);
  assert.deepEqual(missing.entries, []);
  assert.deepEqual(missing.missingBatches, [1]);
  assert.equal(missing.nextOffset, 50);
});

test('filtered search reports unreadable batches as incomplete even when there are no observed matches', async () => {
  const result = await querySessionFindings({ batches: [{ batch: 1, improvements: 4 }], readBatch: () => null, query: 'needle' });
  assert.equal(result.total, 0);
  assert.equal(result.totalExact, false);
  assert.deepEqual(result.missingBatches, [1]);
  assert.deepEqual(result.entries, []);
});

test('corrupt findings are marked incomplete instead of reaching the rendered detail view', async () => {
  const result = await querySessionFindings({ batches: [{ batch: 1, improvements: 1 }], readBatch: () => scan(1, [{ category: 'seo', rule: 'seo-title' }]) });
  assert.equal(result.total, 1);
  assert.equal(result.totalExact, false);
  assert.deepEqual(result.entries, []);
  assert.deepEqual(result.missingBatches, [1]);
});

test('a database failure propagates after one read instead of retrying every saved batch', async () => {
  const batches = Array.from({ length: 7494 }, (_, index) => ({ batch: index + 1, improvements: 100 }));
  for (const query of ['', 'needle']) {
    const failure = Object.assign(new Error('Browser storage timed out'), { code: 'PAGEGATE_STORAGE_TIMEOUT' });
    let reads = 0;
    await assert.rejects(querySessionFindings({ batches, query, readBatch: () => { reads++; throw failure; } }), error => error === failure);
    assert.equal(reads, 1, 'a broken storage connection is not a missing report record');
  }
});

test('a discovered metadata count mismatch falls back to actual report findings', async () => {
  const result = await querySessionFindings({
    batches: [{ batch: 1, improvements: 1 }, { batch: 2, improvements: 0 }],
    readBatch: batch => scan(batch, [finding(batch, 0), finding(batch, 1)]),
  });
  assert.equal(result.total, 4);
  assert.equal(result.totalExact, true);
  assert.deepEqual(result.entries.map(row => [row.batch, row.index]), [[1, 0], [1, 1], [2, 0], [2, 1]]);
  assert.equal(result.scannedBatches, 2, 'rechecking a batch is not another batch in the progress count');
  assert.equal(result.metadataCountsReliable, false);
});

test('after a metadata mismatch, later pages keep streaming offsets and show all six findings exactly once', async () => {
  const batches = [{ batch: 1, improvements: 1 }, { batch: 2, improvements: 3 }];
  const readBatch = batch => scan(batch, Array.from({ length: 3 }, (_, index) => finding(batch, index)));
  const shown = [], pages = [];
  let offset = 0, ignoreMetadataCounts = false;
  for (let page = 0; page < 4; page++) {
    const result = await querySessionFindings({ batches, readBatch, offset, limit: 2, ignoreMetadataCounts });
    pages.push(result);
    shown.push(...result.entries.map(row => `${row.batch}:${row.index}`));
    ignoreMetadataCounts ||= result.metadataCountsReliable === false;
    if (!result.hasMore) break;
    offset = result.nextOffset;
  }
  assert.deepEqual(shown, ['1:0', '1:1', '1:2', '2:0', '2:1', '2:2']);
  assert.deepEqual(pages.map(page => page.nextOffset), [2, 4, null]);
  assert.ok(pages.every(page => page.metadataCountsReliable === false));
  assert.equal(pages.at(-1).total, 6);
  assert.equal(pages.at(-1).totalExact, true);
});

test('cancellation stops before reading, after a read, and while a reader is pending', async () => {
  const before = new AbortController(); before.abort();
  let reads = 0;
  await assert.rejects(querySessionFindings({ batches: [{ batch: 1, improvements: 1 }], signal: before.signal, readBatch: () => { reads++; } }), { name: 'AbortError' });
  assert.equal(reads, 0);
  const after = new AbortController();
  await assert.rejects(querySessionFindings({ batches: [{ batch: 1, improvements: 1 }], signal: after.signal, readBatch: () => { after.abort(); return scan(1, [finding(1, 0)]); } }), { name: 'AbortError' });
  const pending = new AbortController();
  const search = querySessionFindings({ batches: [{ batch: 1, improvements: 1 }], signal: pending.signal, readBatch: () => new Promise(() => {}) });
  pending.abort();
  await assert.rejects(search, { name: 'AbortError' });
});

test('progress callbacks can cancel a long streamed search before the next batch is read', async () => {
  const controller = new AbortController(), reads = [];
  await assert.rejects(querySessionFindings({
    batches: Array.from({ length: 50 }, (_, index) => ({ batch: index + 1 })), query: 'not present', signal: controller.signal,
    readBatch: batch => { reads.push(batch); return scan(batch, [finding(batch, 0)]); },
    onProgress: progress => { if (progress.scannedBatches === 2) controller.abort(); },
  }), { name: 'AbortError' });
  assert.deepEqual(reads, [1, 2]);
});

test('filtered next pages resume at the lookahead instead of rereading every preceding batch', async () => {
  const cache = createSessionFindingsCache();
  const batches = Array.from({ length: 7494 }, (_, index) => ({ batch: index + 1, improvements: 1 }));
  const reads = [], shown = [];
  const readBatch = batch => { reads.push(batch); return scan(batch, [finding(batch, 0, { title: 'Needle' })]); };
  let offset = 0;
  for (let page = 0; page < 4; page++) {
    reads.length = 0;
    const result = await querySessionFindings({ batches, cache, query: 'needle', readBatch, offset });
    assert.equal(result.entries.length, 50);
    assert.equal(reads.length, 51, 'each new page reads only its 50 reports and one lookahead');
    assert.equal(reads[0], offset + 1);
    shown.push(...result.entries.map(row => row.batch));
    offset = result.nextOffset;
  }
  assert.deepEqual(shown, Array.from({ length: 200 }, (_, index) => index + 1));
  reads.length = 0;
  const previous = await querySessionFindings({ batches, cache, query: 'needle', readBatch, offset: 50 });
  assert.equal(reads[0], 51, 'returning to an earlier cached page also avoids restarting');
  assert.equal(previous.entries[0].batch, 51);
  assert.deepEqual(Object.keys(cache), [], 'the public cache never exposes or copies saved reports');
});

test('search positions resume within a batch and preserve exact totals at the end', async () => {
  const cache = createSessionFindingsCache(), batches = [{ batch: 1, improvements: 120 }];
  let matches = 0;
  const options = { batches, cache, query: 'needle', matchKey: 'ja',
    readBatch: () => scan(1, Array.from({ length: 120 }, (_, index) => finding(1, index))),
    matches: () => { matches++; return true; } };
  const first = await querySessionFindings(options);
  assert.equal(matches, 51);
  matches = 0;
  const second = await querySessionFindings({ ...options, offset: first.nextOffset });
  assert.equal(matches, 51, 'already matched rows in this batch are not matched again');
  assert.deepEqual(second.entries.map(row => row.index), Array.from({ length: 50 }, (_, i) => i + 50));
  matches = 0;
  const last = await querySessionFindings({ ...options, offset: second.nextOffset });
  assert.equal(matches, 20);
  assert.equal(last.total, 120);
  assert.equal(last.totalExact, true);
  assert.equal(last.hasMore, false);
});

test('search cache resets for changed query, category, language, matcher, or metadata snapshot', async () => {
  const cases = [
    options => ({ ...options, query: 'suggestion' }),
    options => ({ ...options, category: 'seo' }),
    options => ({ ...options, matchKey: 'en' }),
    options => ({ ...options, batches: options.batches.map(item => ({ ...item })) }),
  ];
  for (const changed of cases) {
    const cache = createSessionFindingsCache(), reads = [];
    const options = { cache, batches: [1, 2, 3, 4].map(batch => ({ batch, improvements: 1 })),
      query: 'suggestion', matchKey: 'ja', limit: 1,
      readBatch: batch => { reads.push(batch); return scan(batch, [finding(batch, 0)]); }, matches: () => true };
    // Use a distinct initial text so the query case really changes it.
    const first = await querySessionFindings({ ...options, query: 'needle' });
    reads.length = 0;
    const next = await querySessionFindings(changed({ ...options, query: 'needle', offset: first.nextOffset }));
    assert.equal(reads[0], 1);
    assert.equal(next.entries[0].batch, 2);
  }
  const cache = createSessionFindingsCache(), batches = [1, 2, 3].map(batch => ({ batch, improvements: 1 })), reads = [];
  const options = { cache, batches, query: 'needle', limit: 1,
    readBatch: batch => { reads.push(batch); return scan(batch, [finding(batch, 0)]); }, matches: () => true };
  const first = await querySessionFindings(options);
  reads.length = 0;
  await querySessionFindings({ ...options, offset: first.nextOffset, matches: () => true });
  assert.equal(reads[0], 1, 'without a named context, a different matcher invalidates positions');
});

test('cached streaming pages retain missing-batch warnings and a metadata mismatch coordinate system', async () => {
  const cache = createSessionFindingsCache(), batches = [{ batch: 1, improvements: 1 }, { batch: 2, improvements: 1 }, { batch: 3, improvements: 2 }];
  const readBatch = batch => batch === 1 ? null : scan(batch, [finding(batch, 0), finding(batch, 1)]);
  const first = await querySessionFindings({ cache, batches, readBatch, query: 'suggestion', limit: 2 });
  assert.equal(first.metadataCountsReliable, false);
  const next = await querySessionFindings({ cache, batches, readBatch, query: 'suggestion', limit: 2, offset: first.nextOffset, ignoreMetadataCounts: true });
  assert.deepEqual(next.entries.map(row => [row.batch, row.index]), [[3, 0], [3, 1]]);
  assert.deepEqual(next.missingBatches, [1]);
  assert.equal(next.total, 4);
  assert.equal(next.totalExact, false);
  assert.equal(next.metadataCountsReliable, false);
});

test('a cancelled page does not publish a partial search position', async () => {
  const cache = createSessionFindingsCache(), batches = [1, 2, 3, 4, 5].map(batch => ({ batch, improvements: 1 })), reads = [];
  const options = { cache, batches, query: 'suggestion', limit: 1,
    readBatch: batch => { reads.push(batch); return scan(batch, [finding(batch, 0)]); } };
  const first = await querySessionFindings(options), controller = new AbortController();
  await assert.rejects(querySessionFindings({ ...options, offset: first.nextOffset, signal: controller.signal,
    onProgress: () => controller.abort() }), { name: 'AbortError' });
  reads.length = 0;
  const next = await querySessionFindings({ ...options, offset: 2 });
  assert.equal(reads[0], 2, 'only the earlier fully completed page supplies a position');
  assert.equal(next.entries[0].batch, 3);
});
