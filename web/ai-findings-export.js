// A portable, line-oriented evidence export. Only one saved batch is read at
// a time; raw page inventories and continuation checkpoints never enter it.
export const MAX_AI_EXPORT_BYTES = 100 * 1024 * 1024;
const WRITE_CHARACTERS = 32 * 1024;
const MAX_SUMMARY_RULES = 1024;
const SEVERITIES = new Set(['error', 'warning', 'info']);
const FINDING_FIELDS = ['stableKey', 'rule', 'severity', 'category', 'priority', 'sourceUrl', 'targetUrl', 'title', 'detail', 'fix', 'titleJa', 'detailJa', 'fixJa', 'guideUrl', 'auditVersion', 'scope', 'relatedPageCount', 'relatedPagesTruncated', 'observationCount'];

const improvement = finding => ['seo', 'accessibility', 'usability'].includes(finding.category) || finding.rule.startsWith('seo-');
const validCount = value => Number.isSafeInteger(value) && value >= 0;
const error = (code, message) => Object.assign(new Error(message), { code });
const abortError = () => Object.assign(error('PAGEGATE_EXPORT_ABORTED', 'Export cancelled.'), { name: 'AbortError' });

function metadataFor(batches, kind) {
  if (!Array.isArray(batches)) throw new TypeError('Saved batch metadata is required.');
  const seen = new Set();
  return batches.map(value => {
    const batch = typeof value === 'number' ? value : value?.batch;
    if (!Number.isSafeInteger(batch) || batch < 1 || seen.has(batch)) throw new TypeError('Saved batch numbers must be unique positive integers.');
    seen.add(batch);
    const expected = typeof value === 'object' ? value[kind === 'improvements' ? 'improvements' : 'findings'] : null;
    const source = typeof value === 'object' && value.source !== undefined ? value.source : 'saved';
    if (!['saved', 'memory'].includes(source)) throw new TypeError('Batch sources must be saved or memory.');
    return { batch, expected: validCount(expected) ? expected : null, source };
  }).sort((left, right) => left.batch - right.batch);
}

function scanFrom(value, sessionId, batch, startUrl) {
  const report = value?.report ?? value;
  const scan = report?.kind === 'comparison' ? report.current : report;
  if (!scan || scan.schemaVersion !== 1 || scan.kind !== 'scan' || typeof scan.startUrl !== 'string' || !Array.isArray(scan.findings) || !Array.isArray(scan.references)) return null;
  const progress = scan.crawlProgress ?? scan.continuation;
  if (progress ? progress.sessionId !== sessionId || progress.batch !== batch : value?.sessionId !== sessionId || value?.batch !== batch) return null;
  try {
    const observed = new URL(scan.startUrl), expected = new URL(startUrl);
    observed.hash = ''; expected.hash = '';
    if (observed.href !== expected.href) return null;
  } catch { return null; }
  return scan;
}

function validFinding(finding) {
  return !!finding && typeof finding === 'object' && SEVERITIES.has(finding.severity) &&
    ['rule', 'sourceUrl', 'targetUrl', 'title', 'detail', 'fix'].every(key => typeof finding[key] === 'string') &&
    Array.isArray(finding.evidenceIds) && finding.evidenceIds.every(id => typeof id === 'string') &&
    (finding.relatedPages === undefined || Array.isArray(finding.relatedPages) && finding.relatedPages.every(url => typeof url === 'string')) &&
    (finding.observations === undefined || Array.isArray(finding.observations) && finding.observations.every(item => item && typeof item === 'object' && typeof item.sourceUrl === 'string'));
}

function findingType(finding) {
  return improvement(finding) ? 'improvement' : finding.rule === 'check-unverified' ? 'unverified' : finding.severity === 'error' ? 'error' : 'other';
}

function countFinding(summary, finding) {
  summary.findings++;
  summary.byType[findingType(finding)]++;
  summary.bySeverity[finding.severity]++;
  const category = ['seo', 'accessibility', 'usability', 'links', 'unknown'].includes(finding.category) ? finding.category
    : finding.rule.startsWith('seo-') ? 'seo' : finding.rule === 'check-unverified' ? 'unknown' : finding.category ? 'other' : 'links';
  summary.byCategory[category]++;
  if (Object.hasOwn(summary.byRule, finding.rule)) summary.byRule[finding.rule]++;
  else if (Object.keys(summary.byRule).length < MAX_SUMMARY_RULES) summary.byRule[finding.rule] = 1;
  else summary.ruleCountsOmitted++;
}

/**
 * readBatch(batchNumber, {sessionId, signal}) returns a scan, comparison, or
 * stored {sessionId, batch, report} record. Pass the complete saved metadata,
 * not the ten-batch navigation sample. Unknown counts remain explicitly null.
 * expectedTotals.improvements can independently verify the stored session
 * total, including when older batches do not have their own count metadata.
 * Metadata source defaults to saved; source: memory includes a current result
 * that has not been saved, without describing it as a durable saved batch.
 *
 * The returned blob is available only after gzip has closed successfully.
 * Missing/corrupt records yield an explicitly incomplete footer and summary;
 * no readable findings despite expected/unavailable results, storage failures,
 * cancellation, and output-limit failures yield no blob.
 */
export async function exportAiFindings({ sessionId, startUrl, batches, readBatch, signal, onProgress, describeFinding, expectedTotals, kind = 'all', maxCompressedBytes = MAX_AI_EXPORT_BYTES } = {}) {
  if (typeof sessionId !== 'string' || !/^[A-Za-z\d_-]{1,100}$/u.test(sessionId)) throw new TypeError('A saved crawl session is required.');
  const start = new URL(startUrl);
  if (!['http:', 'https:'].includes(start.protocol) || start.username || start.password) throw new TypeError('An HTTP site URL without credentials is required.');
  if (!['all', 'improvements'].includes(kind)) throw new TypeError('Export kind must be all or improvements.');
  if (expectedTotals !== undefined && (!expectedTotals || typeof expectedTotals !== 'object' || Array.isArray(expectedTotals) || expectedTotals.improvements !== undefined && !validCount(expectedTotals.improvements))) throw new TypeError('Expected improvement totals must be nonnegative safe integers.');
  if (typeof readBatch !== 'function' || describeFinding !== undefined && typeof describeFinding !== 'function') throw new TypeError('A saved-batch reader is required.');
  if (!Number.isSafeInteger(maxCompressedBytes) || maxCompressedBytes < 1 || maxCompressedBytes > MAX_AI_EXPORT_BYTES) throw new TypeError('The compressed export limit must be between 1 byte and 100 MiB.');
  if (signal?.aborted) throw abortError();
  if (typeof CompressionStream !== 'function') throw error('PAGEGATE_EXPORT_COMPRESSION_UNAVAILABLE', 'This browser cannot create the compressed AI export. Use a current browser with gzip CompressionStream support.');

  const metadata = metadataFor(batches, kind), knownCounts = metadata.filter(item => item.expected !== null);
  const unsavedBatches = metadata.filter(item => item.source === 'memory').map(item => item.batch);
  const expected = { savedBatches: metadata.length - unsavedBatches.length, totalBatches: metadata.length, firstBatch: metadata[0]?.batch ?? null, lastBatch: metadata.at(-1)?.batch ?? null,
    findings: knownCounts.length === metadata.length ? knownCounts.reduce((sum, item) => sum + item.expected, 0) : null,
    recordedFindings: knownCounts.reduce((sum, item) => sum + item.expected, 0), improvements: expectedTotals?.improvements ?? null,
    batchesWithoutCounts: metadata.filter(item => item.expected === null).map(item => item.batch) };
  const summary = { sessionId, startUrl: start.href, kind, expected, unsavedBatches, findings: 0, scannedBatches: 0, attemptedBatches: 0,
    missingBatches: [], corruptBatches: [], countMismatches: [], aggregateMismatches: [], findingsWithMissingEvidence: 0,
    byType: { improvement: 0, error: 0, unverified: 0, other: 0 }, bySeverity: { error: 0, warning: 0, info: 0 },
    byCategory: { seo: 0, accessibility: 0, usability: 0, links: 0, unknown: 0, other: 0 }, byRule: Object.create(null), ruleCountsOmitted: 0, complete: false };
  const compressed = new CompressionStream('gzip'), writer = compressed.writable.getWriter(), reader = compressed.readable.getReader();
  const chunks = [], encoder = new TextEncoder();
  let compressedBytes = 0, failure = null;
  const waiting = new Set();
  const fail = cause => {
    if (failure) return;
    failure = cause;
    for (const reject of waiting) reject(cause);
    waiting.clear();
    void reader.cancel(cause).catch(() => {});
    void writer.abort(cause).catch(() => {});
  };
  const onAbort = () => fail(abortError());
  signal?.addEventListener('abort', onAbort, { once: true });
  // Remove each completed waiter. Racing every write against one never-settled
  // abort promise would itself retain one promise per finding until the end.
  const wait = promise => new Promise((resolve, reject) => {
    if (failure) { Promise.resolve(promise).catch(() => {}); reject(failure); return; }
    waiting.add(reject);
    Promise.resolve(promise).then(value => { waiting.delete(reject); resolve(value); }, cause => { waiting.delete(reject); reject(cause); });
  });
  const check = () => { if (signal?.aborted) fail(abortError()); if (failure) throw failure; };
  const notify = batch => {
    if (typeof onProgress === 'function') try { onProgress({ batch, kind, findings: summary.findings, scannedBatches: summary.scannedBatches, attemptedBatches: summary.attemptedBatches, totalBatches: metadata.length, compressedBytes }); } catch { /* observational callback */ }
  };
  const collecting = (async () => {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (compressedBytes + value.byteLength > maxCompressedBytes) throw error('PAGEGATE_EXPORT_TOO_LARGE', 'The compressed AI export exceeds its size limit. No partial export was created.');
        compressedBytes += value.byteLength; chunks.push(value);
      }
    } catch (cause) { fail(cause); }
  })();
  async function writeRecord(value) {
    check();
    const line = `${JSON.stringify(value)}\n`;
    for (let begin = 0; begin < line.length;) {
      let end = Math.min(begin + WRITE_CHARACTERS, line.length);
      // A UTF-16 surrogate pair must not straddle separately encoded chunks.
      if (end < line.length && /[\uD800-\uDBFF]/u.test(line[end - 1])) end--;
      await wait(writer.write(encoder.encode(line.slice(begin, end))));
      begin = end; check();
    }
  }
  async function writeBatch(item) {
    check();
    const saved = await wait(Promise.resolve().then(() => readBatch(item.batch, { sessionId, signal })));
    check(); summary.attemptedBatches++;
    if (saved == null) { summary.missingBatches.push(item.batch); notify(item.batch); return; }
    const scan = scanFrom(saved, sessionId, item.batch, start.href);
    if (!scan || !scan.findings.every(validFinding)) { summary.corruptBatches.push(item.batch); notify(item.batch); return; }
    const references = new Map();
    for (const reference of scan.references) if (reference && typeof reference.id === 'string' && !references.has(reference.id)) references.set(reference.id, reference);
    let exported = 0;
    for (let index = 0; index < scan.findings.length; index++) {
      check(); const finding = scan.findings[index];
      if (kind === 'improvements' && !improvement(finding)) continue;
      const original = {};
      for (const field of FINDING_FIELDS) if (finding[field] !== undefined) original[field] = finding[field];
      original.evidenceIds = finding.evidenceIds;
      if (finding.relatedPages !== undefined) original.relatedPages = finding.relatedPages;
      const evidenceReferences = [], missingEvidenceIds = [];
      for (const id of new Set(finding.evidenceIds)) {
        const reference = references.get(id);
        if (reference) evidenceReferences.push(reference); else missingEvidenceIds.push(id);
      }
      for (const observation of finding.observations ?? []) evidenceReferences.push(observation);
      const human = describeFinding ? await wait(Promise.resolve(describeFinding(finding, { scan, batch: item.batch, index }))) : null;
      const description = {};
      for (const field of ['problem', 'why', 'action']) if (typeof human?.[field] === 'string') description[field] = human[field];
      await writeRecord({ type: 'finding', sessionId, batch: item.batch, source: item.source, index, finding: original, ...(Object.keys(description).length ? { description } : {}), evidenceReferences, ...(missingEvidenceIds.length ? { missingEvidenceIds } : {}) });
      countFinding(summary, finding); exported++;
      if (missingEvidenceIds.length) summary.findingsWithMissingEvidence++;
      if (exported % 128 === 0) { notify(item.batch); await wait(new Promise(resolve => setTimeout(resolve, 0))); }
    }
    summary.scannedBatches++;
    if (item.expected !== null && item.expected !== exported) summary.countMismatches.push({ batch: item.batch, expected: item.expected, exported });
    notify(item.batch);
  }
  try {
    await writeRecord({ type: 'header', schemaVersion: 1, format: 'pagegate-findings-jsonl', compression: 'gzip', kind,
      source: { tool: 'PageGate', sessionId, startUrl: start.href, scope: unsavedBatches.length ? 'saved-batches-and-current' : 'saved-batches', batchOrder: 'ascending' }, expected,
      contents: 'Findings and their original served-HTML/HTTP evidence. Findings in different batches remain separate. Page inventories, resume checkpoints, and raw response bodies are not included.' });
    for (const item of metadata) await writeBatch(item);
    check();
    if (expected.improvements !== null && expected.improvements !== summary.byType.improvement) summary.aggregateMismatches.push({ kind: 'improvements', expected: expected.improvements, exported: summary.byType.improvement });
    summary.complete = summary.missingBatches.length === 0 && summary.corruptBatches.length === 0 && summary.countMismatches.length === 0 && summary.aggregateMismatches.length === 0 && summary.findingsWithMissingEvidence === 0;
    if (summary.findings === 0 && (expected.findings > 0 || expected.recordedFindings > 0 || expected.improvements > 0 || summary.missingBatches.length || summary.corruptBatches.length || summary.countMismatches.length || summary.aggregateMismatches.length)) {
      throw error('PAGEGATE_EXPORT_EMPTY', 'No findings could be read even though results are recorded or some batches are unavailable. No export was created. Reload the saved results and try again.');
    }
    await writeRecord({ type: 'summary', ...summary });
    await wait(writer.close()); await collecting; check();
    const blob = new Blob(chunks, { type: 'application/gzip' });
    return { blob, filename: `pagegate-${kind === 'improvements' ? 'improvements' : 'findings'}-${sessionId}.jsonl.gz`, summary: { ...summary, compressedBytes: blob.size } };
  } catch (cause) {
    fail(cause); await collecting; chunks.length = 0; throw failure;
  } finally {
    signal?.removeEventListener('abort', onAbort);
    try { writer.releaseLock(); } catch {}
    try { reader.releaseLock(); } catch {}
  }
}
