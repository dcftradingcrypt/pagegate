import { assertCrawlSessionAvailable, storageTransaction } from './session-store.js';
import { createLegacyUrlRecovery, legacyUrlLossStatus } from './crawl-recovery.js';
import { createRetiredInspectionRecovery } from './inspection-recovery.js';

const abortError = () => Object.assign(new Error('Recovering saved URL candidates was cancelled.'), { name: 'AbortError', code: 'PAGEGATE_RECOVERY_ABORTED' });
const checkAbort = signal => { if (signal?.aborted) throw abortError(); };

function validateIdentity(checkpoint) {
  if (!checkpoint || typeof checkpoint.sessionId !== 'string' || !/^[A-Za-z\d_-]{1,100}$/u.test(checkpoint.sessionId) ||
      !Number.isSafeInteger(checkpoint.batch) || checkpoint.batch < 1 ||
      ['startUrl', 'origin', 'basePath'].some(key => typeof checkpoint[key] !== 'string')) {
    throw new TypeError('A saved checkpoint identity is required for URL recovery.');
  }
}

function classifyRecord(record, checkpoint) {
  const raw = record?.report, report = raw?.kind === 'comparison' ? raw.current : raw;
  const headers = [report?.continuation, report?.crawlProgress].filter(value => value != null);
  const identityMatches = headers.every(progress => progress.sessionId === checkpoint.sessionId && progress.batch === record.batch &&
    progress.startUrl === checkpoint.startUrl && progress.origin === checkpoint.origin && progress.basePath === checkpoint.basePath);
  const scopeMatches = report?.startUrl === checkpoint.startUrl &&
    (report.effectiveOrigin == null || report.effectiveOrigin === checkpoint.origin) &&
    (report.config?.basePath == null || report.config.basePath === checkpoint.basePath);
  const valid = record?.sessionId === checkpoint.sessionId && Number.isSafeInteger(record.batch) && record.batch >= 1 &&
    report?.schemaVersion === 1 && report.kind === 'scan' && identityMatches && scopeMatches &&
    ['references', 'checks', 'findings', 'pages'].every(key => Array.isArray(report[key]));
  if (!valid) return { type: 'report', batch: record.batch, report: null, evidenceState: 'invalid', warningState: 'unknown' };
  return { type: 'report', batch: record.batch, report,
    evidenceState: report.evidenceOnly ? 'compact' : 'full', warningState: legacyUrlLossStatus(report) };
}

function readPreviousRecord(db, checkpoint, lastBatch, options) {
  const keyRange = options.keyRange ?? globalThis.IDBKeyRange;
  if (typeof keyRange?.bound !== 'function') throw new TypeError('IndexedDB key ranges are unavailable.');
  return storageTransaction(db, ['crawlSessions', 'crawlBatches'], 'readonly', (tx, { guard, setResult }) => {
    const session = tx.objectStore('crawlSessions').get(checkpoint.sessionId);
    session.onsuccess = guard(() => {
      assertCrawlSessionAvailable(session.result);
      if (session.result?.latestBatch > checkpoint.batch) {
        throw Object.assign(new Error('The saved crawl advanced while recovering URL candidates. Resume its latest checkpoint.'), { code: 'PAGEGATE_CRAWL_CONFLICT' });
      }
    });
    // A key-range cursor skips missing batch stretches without allocating an
    // entry for every missing batch or reading any unrelated saved crawl.
    const request = tx.objectStore('crawlBatches').openCursor(keyRange.bound([checkpoint.sessionId, 1], [checkpoint.sessionId, lastBatch]), 'prev');
    request.onsuccess = guard(() => setResult(request.result?.value ?? null));
  }, options);
}

/**
 * Read only the affected suffix of saved reports, one body at a time. Missing
 * spans stay explicit ranges. Only a recorded, matching discoveryIssues array
 * without the old warning proves that earlier reports predate the defect.
 * Merely being a compact report, or lacking a notes field, supplies no proof.
 *
 * includeAllBatches reads the complete history for retired-inspection role
 * recovery; a clean URL-limit warning boundary is irrelevant to that task.
 * The final yielded item has type='summary'. No storage is changed here.
 */
export async function* readLegacyRecoveryRecords(db, checkpoint, options = {}) {
  validateIdentity(checkpoint); checkAbort(options.signal);
  const summary = { type: 'summary', boundaryBatch: null, historyComplete: true,
    firstInspectedBatch: checkpoint.batch, lastInspectedBatch: null, inspectedBatches: 0,
    readReports: 0, missingBatchRanges: [], unknownWarningBatches: [] };
  let upper = checkpoint.batch, distrustCleanBoundary = false;
  while (upper >= 1) {
    checkAbort(options.signal);
    let stored = await readPreviousRecord(db, checkpoint, upper, options);
    checkAbort(options.signal);
    if (!stored) {
      const gap = { type: 'gap', firstBatch: 1, lastBatch: upper, report: null, evidenceState: 'missing', warningState: 'unknown' };
      summary.missingBatchRanges.push({ firstBatch: gap.firstBatch, lastBatch: gap.lastBatch });
      summary.historyComplete = false; summary.lastInspectedBatch = 1;
      yield gap; break;
    }
    const batch = stored.batch;
    if (!Number.isSafeInteger(batch) || batch < 1 || batch > upper) throw new Error('A saved recovery batch has an invalid identity.');
    if (batch < upper) {
      const gap = { type: 'gap', firstBatch: batch + 1, lastBatch: upper, report: null, evidenceState: 'missing', warningState: 'unknown' };
      summary.missingBatchRanges.push({ firstBatch: gap.firstBatch, lastBatch: gap.lastBatch });
      summary.historyComplete = false;
      yield gap;
      checkAbort(options.signal);
    }
    let record = classifyRecord(stored, checkpoint);
    stored = null;
    summary.readReports++;
    if (record.warningState === 'present') distrustCleanBoundary = false;
    if (!options.includeAllBatches && record.warningState === 'absent' && (distrustCleanBoundary || batch === checkpoint.batch && legacyUrlLossStatus(checkpoint) === 'present')) {
      // A clean latest report contradicts this checkpoint's persistent loss
      // warning. Keep looking for the affected evidence rather than letting a
      // stale/contradictory clean prefix conceal earlier affected reports.
      distrustCleanBoundary = true;
      record = { ...record, report: null, evidenceState: 'invalid', warningState: 'unknown' };
    }
    if (!options.includeAllBatches && record.warningState === 'absent') {
      summary.boundaryBatch = batch;
      break;
    }
    summary.inspectedBatches++; summary.lastInspectedBatch = batch;
    if (record.evidenceState !== 'full' || !options.includeAllBatches && record.warningState === 'unknown') summary.historyComplete = false;
    if (!options.includeAllBatches && record.warningState === 'unknown') summary.unknownWarningBatches.push(batch);
    yield record;
    record = null;
    options.onProgress?.({ batch, latestBatch: checkpoint.batch, readReports: summary.readReports, inspectedBatches: summary.inspectedBatches });
    upper = batch - 1;
    // Leave control available for Stop and rendering between report reads.
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  checkAbort(options.signal);
  yield summary;
}

/**
 * Build a repaired resume input without writing it ahead of its report. The UI
 * commits it through the existing next full-batch save transaction. A crash or
 * cancelled recovery therefore leaves the old checkpoint and reports intact.
 */
export async function recoverLegacyStoredCrawl(db, checkpoint, options = {}) {
  validateIdentity(checkpoint); checkAbort(options.signal);
  const builder = createLegacyUrlRecovery(checkpoint, { previousRecovery: options.previousRecovery });
  if (!builder.required) return builder.finish({ historyComplete: true, boundaryBatch: null });
  let summary;
  for await (const record of readLegacyRecoveryRecords(db, checkpoint, options)) {
    if (record.type === 'summary') summary = record;
    else builder.addRecord(record);
  }
  checkAbort(options.signal);
  return builder.finish(summary);
}

/** Restore page intent from all saved batches before the retired policy is removed. */
export async function recoverRetiredInspection(db, checkpoint, options = {}) {
  validateIdentity(checkpoint); checkAbort(options.signal);
  const builder = createRetiredInspectionRecovery(checkpoint);
  if (!builder.required || !builder.requiresHistory) return builder.finish();
  let summary;
  for await (const record of readLegacyRecoveryRecords(db, checkpoint, { ...options, includeAllBatches: true })) {
    if (record.type === 'summary') summary = record;
    else builder.addRecord(record);
  }
  checkAbort(options.signal);
  return builder.finish(summary);
}
