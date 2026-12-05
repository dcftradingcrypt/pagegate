import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { validateConfig } from '../src/config.mjs';
import { runCheck } from '../src/run.mjs';
import { runBatches } from '../src/batch-files.mjs';
import { validateContinuation, continuationFromReport } from '../src/continuation.mjs';
import { renderHtml, renderMarkdown, reportSummary, gateExitCode } from '../src/report.mjs';
import { crawlUrlCounts } from '../web/crawl-integrity.js';

async function main() {
  const maxPages = Number(process.env.PAGEGATE_MAX_PAGES || 5000);
  const maxChecks = Number(process.env.PAGEGATE_MAX_CHECKS || Math.min(100000, Math.max(3000, maxPages * 10)));
  let continuation = null;
  if (process.env.PAGEGATE_CONTINUATION) {
    const saved = JSON.parse(await readFile(process.env.PAGEGATE_CONTINUATION, 'utf8'));
    continuation = saved.kind ? continuationFromReport(saved) : validateContinuation(saved);
  }
  const shared = { basePath: continuation?.basePath || '/', maxPages, maxChecks, concurrency: 2, checkExternal: process.env.PAGEGATE_EXTERNAL === 'true' };
  const current = validateConfig({ ...shared, startUrl: process.env.PAGEGATE_CURRENT_URL });
  const baseline = process.env.PAGEGATE_BASELINE_URL ? validateConfig({ ...shared, startUrl: process.env.PAGEGATE_BASELINE_URL }) : null;
  if (baseline && continuation) throw new Error('A continued crawl cannot also be a baseline comparison.');
  const timeLimitMs = Number(process.env.PAGEGATE_TIME_LIMIT_MS || 28 * 60 * 1000);
  if (!Number.isFinite(timeLimitMs) || timeLimitMs < 50 || timeLimitMs > 28 * 60 * 1000) throw new Error('Invalid scan deadline.');
  const controller = new AbortController();
  const abort = () => controller.abort();
  process.once('SIGINT', abort); process.once('SIGTERM', abort);
  const deadline = setTimeout(() => { console.log('The run deadline was reached. Saving this batch and its continuation checkpoint.'); controller.abort(); }, timeLimitMs);
  let lastProgress = 0, report = null, manifest = null;
  const onProgress = event => {
    if (Date.now() - lastProgress < 10000) return;
    lastProgress = Date.now();
    console.log(`[${event.phase}] ${event.pages ?? 0} page records in this batch; ${event.auditedPages ?? 0} HTML/SEO audited; ${event.discoveredPages ?? 0} discovered; ${event.checks ?? 0} destinations`);
  };
  try {
    if (baseline) report = await runCheck({ current, baseline }, { signal: controller.signal, onProgress });
    else {
      const result = await runBatches({
        current: { ...current, maxPages: Math.min(250, maxPages), maxChecks: Math.min(2500, maxChecks) },
        continuation, directory: 'reports', maxPages, maxChecks, signal: controller.signal, onProgress,
        onBatch: ({ checkpoint }) => {
          const urls = crawlUrlCounts(checkpoint);
          console.log(`Saved batch ${checkpoint.batch}: ${checkpoint.counts.audited} HTML-inspected URLs; ${urls.pendingPageUrls ?? 'unknown'} page URLs and ${urls.pendingResourceUrls ?? 'unknown'} file URLs awaiting checks (${checkpoint.counts.pending} URLs total).`);
        },
      });
      report = result.report; manifest = result.manifest;
    }
  } finally {
    clearTimeout(deadline); process.removeListener('SIGINT', abort); process.removeListener('SIGTERM', abort);
  }
  await mkdir('reports', { recursive: true });
  if (report) {
    await Promise.all([
      writeFile('reports/pagegate.json', JSON.stringify(report, null, 2) + '\n'),
      writeFile('reports/pagegate.html', renderHtml(report)),
      writeFile('reports/pagegate.md', renderMarkdown(report)),
    ]);
    const scan = report.kind === 'comparison' ? report.current : report;
    console.log(JSON.stringify({ latestBatch: reportSummary(report), cumulative: scan.continuation?.counts, savedBatchErrors: manifest?.confirmedErrors, sessionExitCode: manifest?.exitCode, canContinue: scan.continuation?.canContinue, coverage: scan.coverage, discovery: scan.discovery?.counts }, null, 2));
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const scan = report?.kind === 'comparison' ? report.current : report;
    const counts = scan?.continuation?.counts;
    const urls = crawlUrlCounts(scan?.continuation);
    const lines = ['## PageGate website check', '', `Starting URL: ${current.startUrl}`, '',
      counts ? `Cumulative progress: **${counts.audited} HTML-inspected URLs**; **${urls.pendingPageUrls ?? 'unknown'} page URLs awaiting inspection**; **${urls.pendingResourceUrls ?? 'unknown'} file URLs awaiting checks**; ${counts.pending} pending URLs total; ${counts.known} known URLs including files. These are URL counts, not product, article, or unique-content counts.` : 'See the saved report for completed coverage.', '',
      manifest ? `Saved batch reports in this artifact contain **${manifest.confirmedErrors} confirmed error occurrences**. ${manifest.previousBatchesUnavailable ? 'Earlier batch evidence is in its earlier run artifact; this artifact cannot clear the whole session.' : ''}` : '', '',
      `This run is limited to ${maxPages} page records, ${maxChecks} HTTP checks, and 28 minutes. Results are saved after each bounded batch.`, '',
      'Download **pagegate-report** and open **index.html** for the batch list (or pagegate.html for the latest batch/comparison).', '',
      'Download **pagegate-checkpoint** to continue from a PC, or enter this workflow run ID as **resume_run_id** in the next run with the same starting URL.', '',
      'SEO findings and duplicate/anchor checks are for the displayed batch. Earlier batch findings remain in their saved reports; a continuation is not a before/after comparison.', ''];
    await appendFile(process.env.GITHUB_STEP_SUMMARY, lines.join('\n'));
  }
  process.exitCode = manifest?.exitCode ?? (report ? gateExitCode(report) : 2);
}

main().catch(error => { console.error(`PageGate: ${error.message}`); process.exitCode = 2; });
