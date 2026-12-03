import test from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { exportAiFindings } from '../web/ai-findings-export.js';

const sessionId = 'export-session', startUrl = 'https://example.test/';
const finding = (batch, overrides = {}) => ({ stableKey: `seo-title-missing|${batch}`, rule: 'seo-title-missing', severity: 'warning', category: 'seo', priority: 'medium', sourceUrl: `${startUrl}${batch}`, targetUrl: `${startUrl}${batch}`, title: `Missing title ${batch}`, detail: 'The page has no title.', fix: 'Add a descriptive title.', evidenceIds: ['ref-1'], relatedPages: [`${startUrl}${batch}`], ...overrides });
const scan = (batch, findings = [finding(batch)]) => ({ schemaVersion: 1, kind: 'scan', startUrl, crawlProgress: { version: 1, sessionId, batch }, findings, references: [{ id: 'ref-1', sourceUrl: `${startUrl}${batch}`, snippet: `<head data-batch="${batch}"></head>`, tag: 'head', attribute: '', text: '', line: batch, column: 1 }], pages: [{ raw: 'not exported' }], checks: [], continuationDelta: { secretInventory: 'not exported' } });
const decode = async blob => gunzipSync(Buffer.from(await blob.arrayBuffer())).toString('utf8').trim().split('\n').map(line => JSON.parse(line));

test('AI export streams all saved batches with original batch-specific evidence and human guidance', async () => {
  const read = [], reports = new Map([[1, scan(1)], [11, scan(11, [finding(11, { titleJa: '保存した日本語の指摘', relatedPageCount: 60, relatedPagesTruncated: true, observationCount: 60, scope: 'site', observations: [{ sourceUrl: `${startUrl}11`, tag: 'HTTP', text: 'noindex', snippet: 'X-Robots-Tag: noindex' }] })])]]);
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 11, findings: 1 }, { batch: 1, findings: 1 }], readBatch: async batch => { read.push(batch); return { sessionId, batch, report: reports.get(batch) }; }, describeFinding: (_finding, { batch }) => ({ problem: `問題${batch}`, why: '理由', action: '修正手順' }) });
  const records = await decode(result.blob);
  assert.deepEqual(read, [1, 11]);
  assert.equal(records[0].type, 'header'); assert.equal(records[0].expected.findings, 2);
  assert.equal(records[0].expected.savedBatches, 2); assert.equal(records[0].expected.totalBatches, 2);
  assert.equal(records[0].source.scope, 'saved-batches');
  assert.deepEqual(records.slice(1, -1).map(row => [row.batch, row.index]), [[1, 0], [11, 0]]);
  assert.deepEqual(records.slice(1, -1).map(row => row.source), ['saved', 'saved']);
  assert.equal(records[1].evidenceReferences[0].line, 1);
  assert.equal(records[2].evidenceReferences[0].line, 11);
  assert.equal(records[2].evidenceReferences[1].snippet, 'X-Robots-Tag: noindex');
  assert.equal(records[2].finding.titleJa, '保存した日本語の指摘');
  assert.equal(records[2].finding.relatedPagesTruncated, true); assert.equal(records[2].finding.relatedPageCount, 60);
  assert.equal(records[2].finding.observationCount, 60); assert.equal(records[2].finding.scope, 'site');
  assert.deepEqual(records[2].description, { problem: '問題11', why: '理由', action: '修正手順' });
  assert.equal(records.at(-1).findings, 2); assert.equal(records.at(-1).byRule['seo-title-missing'], 2);
  assert.equal(result.summary.complete, true); assert.equal(result.summary.compressedBytes, result.blob.size);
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
  assert.deepEqual(records.slice(1, -1).map(row => [row.batch, row.source]), [[1, 'saved'], [11, 'memory']]);
  assert.deepEqual(footer.unsavedBatches, [11]); assert.deepEqual(result.summary.unsavedBatches, [11]);
  assert.equal(footer.complete, true); assert.equal(footer.findings, 2);

  const currentOnly = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 1, source: 'memory' }], readBatch: async () => scan(1) });
  const currentRecords = await decode(currentOnly.blob);
  assert.equal(currentRecords[0].expected.savedBatches, 0); assert.equal(currentRecords[0].expected.totalBatches, 1);
  assert.equal(currentRecords[1].source, 'memory'); assert.equal(currentOnly.summary.complete, true);
});

test('improvement-only export is explicit and does not include errors or unknown checks', async () => {
  const report = scan(1, [finding(1), finding(1, { rule: 'http-error', category: undefined, severity: 'error' }), finding(1, { rule: 'check-unverified', category: undefined })]);
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 3, improvements: 1 }], readBatch: async () => report, kind: 'improvements' });
  const records = await decode(result.blob);
  assert.equal(records[0].kind, 'improvements'); assert.equal(records[0].expected.findings, 1);
  assert.equal(records.length, 3); assert.equal(result.summary.byType.improvement, 1); assert.equal(result.summary.complete, true);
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
  assert.equal(footer.findingsWithMissingEvidence, 1); assert.deepEqual(records.find(row => row.batch === 4).missingEvidenceIds, ['ref-1']);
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

test('verified zero-result reports still export a truthful complete summary', async () => {
  const result = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 0 }], expectedTotals: { improvements: 0 }, readBatch: async () => scan(1, []) });
  const records = await decode(result.blob);
  assert.deepEqual(records.map(row => row.type), ['header', 'summary']);
  assert.equal(records[0].expected.findings, 0); assert.equal(records.at(-1).findings, 0);
  assert.equal(result.summary.complete, true); assert.equal(result.summary.scannedBatches, 1);

  const errorOnly = scan(1, [finding(1, { rule: 'http-error', category: 'links', severity: 'error' })]);
  const improvements = await exportAiFindings({ sessionId, startUrl, batches: [{ batch: 1, findings: 1, improvements: 0 }], readBatch: async () => errorOnly, kind: 'improvements' });
  assert.equal(improvements.summary.findings, 0); assert.equal(improvements.summary.complete, true);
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
  assert.equal((await decode(result.blob)).length, 22);
});

test('separately encoded chunks preserve Unicode characters across boundaries', async () => {
  const detail = 'あ'.repeat(32750) + '🐦'.repeat(9000) + '終わり';
  const result = await exportAiFindings({ sessionId, startUrl, batches: [1], readBatch: async () => scan(1, [finding(1, { detail })]) });
  assert.equal((await decode(result.blob))[1].finding.detail, detail);
});
