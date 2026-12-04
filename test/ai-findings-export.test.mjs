import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { exportAiFindings } from '../web/ai-findings-export.js';

const sessionId = 'export-session', startUrl = 'https://example.test/';
const finding = (batch, overrides = {}) => ({ stableKey: `seo-title-missing|${batch}`, rule: 'seo-title-missing', severity: 'warning', category: 'seo', priority: 'medium', sourceUrl: `${startUrl}${batch}`, targetUrl: `${startUrl}${batch}`, title: `Missing title ${batch}`, detail: 'The page has no title.', fix: 'Add a descriptive title.', evidenceIds: ['ref-1'], relatedPages: [`${startUrl}${batch}`], ...overrides });
const scan = (batch, findings = [finding(batch)]) => ({ schemaVersion: 1, kind: 'scan', startUrl, crawlProgress: { version: 1, sessionId, batch }, findings, references: [{ id: 'ref-1', sourceUrl: `${startUrl}${batch}`, snippet: `<head data-batch="${batch}"></head>`, tag: 'head', attribute: '', text: '', line: batch, column: 1 }], pages: [{ raw: 'not exported' }], checks: [], continuationDelta: { secretInventory: 'not exported' } });
const decode = async blob => gunzipSync(Buffer.from(await blob.arrayBuffer())).toString('utf8').trim().split('\n').map(line => JSON.parse(line));
const findingRecords = records => records.filter(row => row.type === 'finding');

test('AI export streams all saved batches with original batch-specific evidence and human guidance', async () => {
  const read = [], reports = new Map([[1, scan(1)], [11, scan(11, [finding(11, { titleJa: '保存した日本語の指摘', relatedPageCount: 60, relatedPagesTruncated: true, observationCount: 60, scope: 'site', observations: [{ sourceUrl: `${startUrl}11`, tag: 'HTTP', text: 'noindex', snippet: 'X-Robots-Tag: noindex' }] })])]]);
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 11, findings: 1 }, { batch: 1, findings: 1 }], readBatch: async batch => { read.push(batch); return { sessionId, batch, report: reports.get(batch) }; }, describeFinding: (_finding, { batch }) => ({ problem: `問題${batch}`, why: '理由', action: '修正手順' }) });
  const records = await decode(result.blob), findings = findingRecords(records);
  assert.deepEqual(read, [1, 11]);
  assert.equal(records[0].type, 'header'); assert.equal(records[0].expected.findings, 2);
  assert.equal(records[0].schemaVersion, 2);
  assert.equal(records[0].expected.savedBatches, 2); assert.equal(records[0].expected.totalBatches, 2);
  assert.equal(records[0].source.scope, 'saved-batches');
  assert.deepEqual(findings.map(row => [row.batch, row.index]), [[1, 0], [11, 0]]);
  assert.deepEqual(findings.map(row => row.source), ['saved', 'saved']);
  assert.equal(findings[0].evidenceReferences[0].line, 1);
  assert.equal(findings[1].evidenceReferences[0].line, 11);
  assert.equal(findings[1].evidenceReferences[1].snippet, 'X-Robots-Tag: noindex');
  assert.equal(findings[1].finding.titleJa, '保存した日本語の指摘');
  assert.equal(findings[1].finding.relatedPagesTruncated, true); assert.equal(findings[1].finding.relatedPageCount, 60);
  assert.equal(findings[1].finding.observationCount, 60); assert.equal(findings[1].finding.scope, 'site');
  assert.deepEqual(findings[1].description, { problem: '問題11', why: '理由', action: '修正手順' });
  assert.equal(records.at(-1).findings, 2); assert.equal(records.at(-1).byRule['seo-title-missing'], 2);
  assert.equal(result.summary.exportComplete, true); assert.equal(result.summary.compressedBytes, result.blob.size);
  assert.equal(result.summary.crawlComplete, null, 'missing completion evidence stays unknown');
  assert.equal(result.summary.complete, false);
  assert.deepEqual(result.summary.unsavedBatches, []);
  assert.equal(result.filename, 'pagegate-findings-export-session.jsonl.gz');
  assert.equal(JSON.stringify(records).includes('not exported'), false);
});

test('an unsaved current batch is exported with explicit memory provenance and separate durable counts', async () => {
  const read = [];
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 11, findings: 1, source: 'memory' }, { batch: 1, findings: 1 }], expectedTotals: { improvements: 2 }, readBatch: async batch => { read.push(batch); return scan(batch); } });
  const records = await decode(result.blob), header = records[0], footer = records.at(-1);
  assert.deepEqual(read, [1, 11]);
  assert.equal(header.source.scope, 'saved-batches-and-current');
  assert.equal(header.expected.savedBatches, 1); assert.equal(header.expected.totalBatches, 2);
  assert.equal(header.expected.findings, 2);
  assert.deepEqual(findingRecords(records).map(row => [row.batch, row.source]), [[1, 'saved'], [11, 'memory']]);
  assert.deepEqual(footer.unsavedBatches, [11]); assert.deepEqual(result.summary.unsavedBatches, [11]);
  assert.equal(footer.exportComplete, true); assert.equal(footer.findings, 2);

  const currentOnly = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 1, source: 'memory' }], readBatch: async () => scan(1) });
  const currentRecords = await decode(currentOnly.blob);
  assert.equal(currentRecords[0].expected.savedBatches, 0); assert.equal(currentRecords[0].expected.totalBatches, 1);
  assert.equal(findingRecords(currentRecords)[0].source, 'memory'); assert.equal(currentOnly.summary.exportComplete, true);
});

test('improvement-only export is explicit and does not include errors or unknown checks', async () => {
  const report = scan(1, [finding(1), finding(1, { rule: 'http-error', category: undefined, severity: 'error' }), finding(1, { rule: 'check-unverified', category: undefined })]);
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 3, improvements: 1 }], readBatch: async () => report, kind: 'improvements' });
  const records = await decode(result.blob);
  assert.equal(records[0].kind, 'improvements'); assert.equal(records[0].expected.findings, 1);
  assert.equal(records.length, 4); assert.equal(result.summary.byType.improvement, 1); assert.equal(result.summary.exportComplete, true);
  assert.match(result.filename, /improvements/);
});

test('missing, corrupt, mismatched, and missing-evidence records are disclosed instead of claiming complete export', async () => {
  const missingEvidence = scan(4); missingEvidence.references = [];
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 1 }, { batch: 2, findings: 1 }, { batch: 3, findings: 2 }, { batch: 4, findings: 1 }, { batch: 5 }], readBatch: async batch => batch === 1 ? null : batch === 2 ? scan(9) : batch === 4 ? missingEvidence : scan(batch) });
  const records = await decode(result.blob), footer = records.at(-1);
  assert.equal(records[0].expected.findings, null); assert.deepEqual(records[0].expected.batchesWithoutCounts, [5]);
  assert.deepEqual(footer.missingBatches, [1]); assert.deepEqual(footer.corruptBatches, [2]);
  assert.deepEqual(footer.countMismatches, [{ batch: 3, expected: 2, exported: 1 }]);
  assert.equal(footer.findings, 3); assert.equal(footer.scannedBatches, 3); assert.equal(footer.attemptedBatches, 5);
  assert.equal(footer.findingsWithMissingEvidence, 1); assert.deepEqual(findingRecords(records).find(row => row.batch === 4).missingEvidenceIds, ['ref-1']);
  assert.deepEqual(records.filter(row => row.type === 'inspection-context').map(row => [row.batch, row.availability]), [[1, 'missing'], [2, 'corrupt'], [3, 'readable'], [4, 'readable'], [5, 'readable']]);
  assert.equal(footer.exportComplete, false);
  assert.equal(footer.complete, false); assert.equal(result.summary.complete, false);
});

test('session improvement totals detect omissions even when individual batch counts are unknown', async () => {
  const result = await exportAiFindings({ sessionId, startUrl, batches: [1], expectedTotals: { improvements: 6 }, readBatch: async () => scan(1, Array.from({ length: 5 }, () => finding(1))) });
  const records = await decode(result.blob), footer = records.at(-1);
  assert.equal(records[0].expected.findings, null);
  assert.equal(records[0].expected.improvements, 6);
  assert.equal(footer.findings, 5); assert.equal(footer.byType.improvement, 5);
  assert.deepEqual(footer.aggregateMismatches, [{ kind: 'improvements', expected: 6, exported: 5 }]);
  assert.deepEqual(result.summary.aggregateMismatches, footer.aggregateMismatches);
  assert.equal(footer.complete, false); assert.equal(result.summary.complete, false);
});

test('no readable findings despite expected, missing, or corrupt results rejects instead of returning a header-only file', async () => {
  const cases = [
    { name: 'positive count with missing report', batches: [{ batch: 1, findings: 1 }], readBatch: async () => null },
    { name: 'unknown count with missing report', batches: [1], readBatch: async () => null },
    { name: 'zero count with unavailable report', batches: [{ batch: 1, findings: 0 }], readBatch: async () => null },
    { name: 'corrupt identity with unknown count', batches: [1], readBatch: async () => scan(9) },
    { name: 'positive count with empty actual report', batches: [{ batch: 1, findings: 1 }], readBatch: async () => scan(1, []) },
    { name: 'positive aggregate with unknown per-batch count', batches: [1], expectedTotals: { improvements: 1 }, readBatch: async () => scan(1, []) },
    { name: 'positive aggregate without any indexed batches', batches: [], expectedTotals: { improvements: 1 }, readBatch: async () => null },
    { name: 'unavailable unsaved current result', batches: [{ batch: 1, findings: 1, source: 'memory' }], readBatch: async () => null }
  ];
  for (const { name, ...options } of cases) {
    await assert.rejects(exportAiFindings({ sessionId, startUrl, ...options }), cause => cause.code === 'PAGEGATE_EXPORT_EMPTY' && /No export was created/.test(cause.message), name);
  }
});

test('verified zero-result reports export their findings completely without inventing crawl completion', async () => {
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 0 }], expectedTotals: { improvements: 0 }, readBatch: async () => scan(1, []) });
  const records = await decode(result.blob);
  assert.deepEqual(records.map(row => row.type), ['header', 'inspection-context', 'summary']);
  assert.equal(records[0].expected.findings, 0); assert.equal(records.at(-1).findings, 0);
  assert.equal(result.summary.exportComplete, true); assert.equal(result.summary.scannedBatches, 1);
  assert.equal(result.summary.crawlComplete, null); assert.equal(result.summary.complete, false);

  const errorOnly = scan(1, [finding(1, { rule: 'http-error', category: 'links', severity: 'error' })]);
  const improvements = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 1, improvements: 0 }], readBatch: async () => errorOnly, kind: 'improvements' });
  assert.equal(improvements.summary.findings, 0); assert.equal(improvements.summary.exportComplete, true);
});

test('cancellation rejects without a downloadable partial blob or another batch read', async () => {
  const controller = new AbortController(), read = [];
  await assert.rejects(exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1 }, { batch: 2 }], signal: controller.signal, readBatch: async batch => { read.push(batch); return scan(batch); }, onProgress: progress => { if (progress.scannedBatches === 1) controller.abort(); } }), error => error.name === 'AbortError');
  assert.deepEqual(read, [1]);
  await assert.rejects(exportAiFindings({ sessionId, startUrl, batches: [], readBatch: async () => null, signal: AbortSignal.abort() }), error => error.name === 'AbortError');
});

test('cancellation releases an export whose batch reader does not observe the abort signal', async () => {
  const controller = new AbortController();
  const result = exportAiFindings({ sessionId, startUrl, batches: [1], signal: controller.signal, readBatch: () => new Promise(() => {}) });
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(result, error => error.name === 'AbortError');
});

test('compressed output cap and storage failure reject rather than returning partial exports', async () => {
  await assert.rejects(exportAiFindings({ sessionId, startUrl, batches: [1], readBatch: async () => scan(1), maxCompressedBytes: 16 }), error => error.code === 'PAGEGATE_EXPORT_TOO_LARGE');
  await assert.rejects(exportAiFindings({ sessionId, startUrl, batches: [1], readBatch: async () => { throw new Error('storage failed'); } }), /storage failed/);
});

test('batch reads are sequential and inventories or checkpoints are never inspected or serialized', async () => {
  const batches = Array.from({ length: 20 }, (_, index) => ({ batch: index + 1, findings: 1 }));
  let finished = 0, described = 0, active = 0, maxActive = 0;
  const result = await exportAiFindings({ sessionId, startUrl, batches, readBatch: async batch => {
    assert.equal(finished, batch - 1, 'previous batch must have been fully written before reading another');
    active++; maxActive = Math.max(maxActive, active);
    await new Promise(resolve => setTimeout(resolve, 0));
    active--; const report = scan(batch);
    for (const field of ['pages', 'checks', 'continuation']) Object.defineProperty(report, field, { get() { throw new Error(`Unexpected inventory read: ${field}`); } });
    return report;
  }, describeFinding: () => { described++; }, onProgress: progress => { finished = progress.scannedBatches; } });
  assert.equal(maxActive, 1); assert.equal(described, 20); assert.equal(result.summary.findings, 20);
  assert.equal((await decode(result.blob)).length, 42);
});

test('separately encoded chunks preserve Unicode characters across boundaries', async () => {
  const detail = 'あ'.repeat(32750) + '🐦'.repeat(9000) + '終わり';
  const result = await exportAiFindings({ sessionId, startUrl, batches: [1], readBatch: async () => scan(1, [finding(1, { detail })]) });
  assert.equal(findingRecords(await decode(result.blob))[0].finding.detail, detail);
});

test('AI output retains old lost-URL warnings, incomplete coverage, compact evidence, and recovery provenance', async () => {
  const warning = 'The discovered-URL record limit was reached. Additional URLs were not retained or followed.';
  const report = scan(8);
  report.toolVersion = '0.6.10';
  report.evidenceOnly = true;
  report.coverage = { complete: false, cancelled: false, pagesFetched: 117, notes: [warning] };
  report.discovery = { status: 'limited', method: 'links+sitemaps', notes: [warning], excludedCount: 31, exclusionsTruncated: true };
  report.crawlProgress = { ...report.crawlProgress, counts: { known: 1_000_000, audited: 900_000, pending: 0, processedOther: 100_000 }, canContinue: false, discoveryComplete: false, discoveryIssues: [warning], unavailable: 7, pendingSitemapCount: 0,
    crawlRecovery: { version: 1, status: 'recovered-recorded-candidates', sourceBatch: 8, recoveredPages: 17, missingBatches: [2], evidenceOnlyBatches: [3] } };
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 8, findings: 1 }], readBatch: async () => report });
  const records = await decode(result.blob), context = records.find(row => row.type === 'inspection-context'), footer = records.at(-1);
  assert.equal(context.toolVersion, '0.6.10');
  assert.deepEqual(context.progress.discoveryIssues, [warning]);
  assert.deepEqual(context.discovery.notes, [warning]);
  assert.deepEqual(context.coverage, report.coverage);
  assert.deepEqual(context.crawlRecovery, report.crawlProgress.crawlRecovery);
  assert.equal(context.evidence.findingSnapshot, true);
  assert.equal(context.discovery.excludedCount, 31);
  assert.equal(context.discovery.exclusionsTruncated, true);
  assert.equal(findingRecords(records).length, 1, 'context does not replace any finding');
  assert.equal(footer.exportComplete, true, 'all recorded findings were delivered');
  assert.equal(footer.crawlComplete, false, 'an empty known queue does not erase lost candidates');
  assert.equal(footer.complete, false);
  assert.deepEqual(footer.inspection.discoveryIssueBatches, [8]);
  assert.deepEqual(footer.inspection.evidenceOnlyBatches, [8]);
  assert.equal(footer.inspection.latestContext.batch, 8);
  assert.match(records[0].completeness.complete, /Export success alone does not mean the crawl finished/);
});

test('latest cumulative completion can supersede earlier batch boundaries without hiding those contexts', async () => {
  const reports = new Map([1, 2].map(batch => {
    const report = scan(batch);
    report.coverage = { complete: batch === 2, cancelled: false, pageLimitReached: batch === 1, notes: batch === 1 ? ['This batch reached its page limit.'] : [] };
    report.crawlProgress = { ...report.crawlProgress, counts: { audited: batch, pending: batch === 1 ? 1 : 0, known: 2, processedOther: 0 }, canContinue: batch === 1, discoveryComplete: batch === 2, discoveryIssues: [], unavailable: 0, pendingSitemapCount: 0 };
    return [batch, report];
  }));
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 1 }, { batch: 2, findings: 1 }], readBatch: async batch => reports.get(batch) });
  const records = await decode(result.blob), contexts = records.filter(row => row.type === 'inspection-context');
  assert.equal(contexts.length, 2);
  assert.equal(contexts[0].coverage.complete, false);
  assert.deepEqual(result.summary.inspection.incompleteBatches, [1]);
  assert.equal(result.summary.inspection.latestBatch, 2);
  assert.equal(result.summary.exportComplete, true);
  assert.equal(result.summary.crawlComplete, true);
  assert.equal(result.summary.complete, true);

  for (const latest of [null, scan(9)]) {
    const unavailable = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 1 }, { batch: 2, findings: 1 }], readBatch: async batch => batch === 1 ? reports.get(2) && { ...reports.get(2), crawlProgress: { ...reports.get(2).crawlProgress, batch: 1 } } : latest });
    assert.equal(unavailable.summary.exportComplete, false);
    assert.equal(unavailable.summary.crawlComplete, null, 'an unavailable latest batch must not borrow an earlier completion flag');
    assert.equal(unavailable.summary.complete, false);
  }
});

test('cumulative unavailable pages and incomplete latest coverage prevent a false complete flag', async () => {
  for (const override of [{ unavailable: 1 }, { pendingSitemapCount: 1 }, { counts: { pending: 1 } }, { coverage: { complete: false } }]) {
    const report = scan(1);
    report.coverage = { complete: true };
    report.crawlProgress = { ...report.crawlProgress, counts: { pending: 0 }, canContinue: false, discoveryComplete: true, discoveryIssues: [], unavailable: 0, pendingSitemapCount: 0, ...override };
    if (override.coverage) { report.coverage = override.coverage; delete report.crawlProgress.coverage; }
    const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 1 }], readBatch: async () => report });
    assert.equal(result.summary.exportComplete, true);
    assert.equal(result.summary.crawlComplete, false);
    assert.equal(result.summary.complete, false);
  }
});
