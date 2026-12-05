import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { runCheck } from './run.mjs';
import { validateContinuation } from './continuation.mjs';
import { renderHtml, renderMarkdown, validateReport } from './report.mjs';
import { crawlUrlCounts, resourceProgressCounts, holdProgressCounts } from '../web/crawl-integrity.js';

const MANIFEST_KIND = 'pagegate-batch-manifest';
const URL_GROWTH_PAUSE_JA = '戻り先URLが入れ子になり、別URLが増える構造のあるリンクを見つけたため、自動継続を一時停止しました。改善候補で原因のリンクを確認してください。保存済みの結果と残りのURLは保持しています。';
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/gu, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const batchFiles = batch => {
  const stem = `batch-${String(batch).padStart(6, '0')}`;
  return { json: `${stem}.json`, html: `${stem}.html`, markdown: `${stem}.md` };
};
const total = (values, key) => values.reduce((sum, value) => sum + (Number(value[key]) || 0), 0);
const isAudit = finding => Boolean(finding.auditVersion) || ['seo', 'accessibility', 'usability'].includes(finding.category);
const unique = values => [...new Set(values)];
const temporaryReasons = new Set(['page-limit', 'check-limit', 'cancelled', 'not-visited', 'batch-limit', 'reference-limit', 'report-size-limit', 'checkpoint-save']);

function positiveLimit(value, fallback, label) {
  const limit = value ?? fallback;
  if (!Number.isInteger(limit) || limit < 1) throw new TypeError(`${label} must be a positive integer.`);
  return limit;
}
function runLimit(value, label) {
  if (value !== Infinity && (!Number.isInteger(value) || value < 0)) throw new TypeError(`${label} must be a non-negative integer or Infinity.`);
  return value;
}
async function exists(file) {
  try { await stat(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}
async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT' || error instanceof SyntaxError) return null; throw error; }
}

/** Each published file is complete; older batch files are never replaced. */
async function atomicWrite(file, content, { replace = true } = {}) {
  if (!replace && await exists(file)) throw new Error(`A saved batch already exists: ${path.basename(file)}. Resume from the latest checkpoint instead of overwriting it.`);
  const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { flag: 'wx' });
    if (!replace && await exists(file)) throw new Error(`A saved batch already exists: ${path.basename(file)}.`);
    await rename(temporary, file);
  } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}

function validManifest(value, sessionId) {
  return value?.schemaVersion === 1 && value.kind === MANIFEST_KIND && value.sessionId === sessionId &&
    Array.isArray(value.batches) && value.batches.every(batch => Number.isInteger(batch?.batch) && batch.batch > 0 &&
      ['pages', 'audited', 'processedOther', 'checks', 'confirmedErrors', 'improvementCount'].every(key => Number.isInteger(batch[key]) && batch[key] >= 0));
}

async function openSession(root, checkpoint, current, priorBatch) {
  const stem = `session-${createHash('sha256').update(checkpoint.sessionId).digest('hex').slice(0, 24)}`;
  let directory = path.join(root, stem);
  let manifest = await readJson(path.join(directory, 'manifest.json'));
  if (validManifest(manifest, checkpoint.sessionId)) {
    // If the caller saved an older copy, the successfully persisted checkpoint
    // is the furthest safe position in this same session.
    const saved = await readJson(path.join(directory, 'checkpoint.json'));
    if (saved?.sessionId === checkpoint.sessionId && saved.batch > checkpoint.batch) checkpoint = validateContinuation(saved, current);
    manifest.batches = manifest.batches.map(batch => ({ ...batch, ...batchFiles(batch.batch) }));
    // A crash after checkpoint.json but before manifest.json can leave one or
    // more complete batch bundles. Their embedded summary repairs the index.
    const known = new Set(manifest.batches.map(batch => batch.batch));
    for (const filename of await readdir(directory)) {
      const match = /^batch-(\d{6,})\.json$/u.exec(filename);
      const batch = match ? Number(match[1]) : 0;
      if (!batch || batch > checkpoint.batch || known.has(batch)) continue;
      const savedReport = await readJson(path.join(directory, filename));
      const summary = savedReport?.batchSession?.summary;
      if (savedReport?.batchSession?.sessionId === checkpoint.sessionId && summary?.batch === batch && validManifest({ schemaVersion: 1, kind: MANIFEST_KIND, sessionId: checkpoint.sessionId, batches: [summary] }, checkpoint.sessionId)) {
        manifest.batches.push({ ...summary, ...batchFiles(batch) }); known.add(batch);
      }
    }
    manifest.batches.sort((left, right) => left.batch - right.batch);
    manifest.coverageIssues = unique(manifest.batches.flatMap(batch => batch.coverageIssues ?? []));
    if (manifest.batches.length < checkpoint.batch) manifest.previousBatchesUnavailable = true;
    manifest.directory = directory;
    return { root, directory, checkpoint, manifest };
  }
  // A different or damaged session is retained for review, never overwritten.
  if (await exists(directory)) directory = path.join(root, `${stem}-${randomUUID().slice(0, 8)}`);
  await mkdir(directory, { recursive: true });
  const now = new Date().toISOString();
  manifest = {
    schemaVersion: 1, kind: MANIFEST_KIND, sessionId: checkpoint.sessionId,
    startUrl: checkpoint.startUrl, origin: checkpoint.origin, basePath: checkpoint.basePath,
    createdAt: now, updatedAt: now, directory, checkpointFile: 'checkpoint.json',
    previousBatchesUnavailable: priorBatch > 0, batches: [], coverageIssues: [],
  };
  return { root, directory, checkpoint, manifest };
}

function coverageIssues(report) {
  const issues = [];
  if (report.pages.some(page => page.evidenceTruncated)) issues.push('Some link evidence was omitted from a completed page.');
  for (const check of report.checks) {
    if (check.outcome === 'unverified' && !temporaryReasons.has(check.reason)) issues.push(`An HTTP check remains unverified: ${check.reason || 'unknown reason'}.`);
    if (check.outcome === 'skipped' && check.reason !== 'external-not-checked' && !temporaryReasons.has(check.reason)) issues.push(`A requested check was skipped: ${check.reason || 'unknown reason'}.`);
  }
  return unique(issues);
}

function updateManifest(manifest, checkpoint, { report = null, stopReason = null } = {}) {
  const unavailable = checkpoint.processedOther.filter(item => item.state === 'unavailable').length;
  const issues = unique([...(manifest.coverageIssues ?? []), ...(checkpoint.discoveryIssues ?? [])]);
  const confirmedErrors = total(manifest.batches, 'confirmedErrors');
  const complete = !checkpoint.canContinue && checkpoint.discoveryComplete && !unavailable && !issues.length &&
    !manifest.previousBatchesUnavailable && !['cancelled', 'no-progress', 'error'].includes(stopReason) &&
    (report ? report.coverage.complete : manifest.complete === true);
  Object.assign(manifest, {
    batch: checkpoint.batch, counts: { ...checkpoint.counts }, ...resourceProgressCounts(checkpoint), ...holdProgressCounts(checkpoint), ...(checkpoint.urlGrowth ? { urlGrowth: checkpoint.urlGrowth } : {}), discoveryComplete: checkpoint.discoveryComplete,
    canContinue: checkpoint.canContinue, unavailable, coverageIssues: issues,
    confirmedErrors, improvementCount: total(manifest.batches, 'improvementCount'),
    complete, exitCode: confirmedErrors ? 1 : complete ? 0 : 2,
    stopReason, updatedAt: new Date().toISOString(),
  });
  return manifest;
}

function renderIndex(manifest) {
  const counts = manifest.counts, urls = crawlUrlCounts(manifest);
  const status = manifest.complete ? '見つかった検査範囲の処理が完了しました' : manifest.canContinue ? '続きの検査が残っています' : urls.heldPageUrls > 0 ? '自動検査を終了しました。未確認の範囲があります。' : '確認できない範囲があります';
  const items = [
    ['HTMLを検査したURL', counts.audited], ['判明済み全URL', counts.known],
    ['通常のページ検査待ち', urls.runnablePageUrls ?? '内訳未記録'], ['追加巡回を保留・未検査', urls.heldPageUrls ?? '内訳未記録'], ['ファイル確認待ち', urls.pendingResourceUrls ?? '内訳未記録'],
    ['未確認の全URL', counts.pending], ['ファイル通信確認済み', urls.checkedResourceUrls ?? '内訳未記録'], ['その他の処理済みURL', counts.processedOther],
    ['確認済みエラーの延べ件数', manifest.confirmedErrors], ['改善候補の延べ件数', manifest.improvementCount],
  ];
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PageGate — 分割検査の結果</title><style>body{font:16px/1.7 system-ui,sans-serif;color:#172033;background:#f4f6fa;margin:0}main{max-width:1100px;margin:32px auto;padding:0 20px}section{background:#fff;padding:24px;border-radius:12px;margin:20px 0}h1{font-size:28px}h2{font-size:21px}dl{display:flex;flex-wrap:wrap;gap:20px}dl div{min-width:160px}dt{color:#526073;font-size:14px}dd{font-size:25px;font-weight:700;margin:0}code,.url{overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:10px;border-bottom:1px solid #dce2ec}a{color:#2154aa}.table{overflow:auto}.note{color:#526073}.status{font-weight:700}</style></head><body><main><h1>PageGate — 分割検査の結果</h1><p class="url">${escapeHtml(manifest.startUrl)}</p><section><p class="status">${escapeHtml(status)}</p>${manifest.stopReason === 'url-growth-held' ? '<p>移動履歴を重ねるリンクを再現し、その経路の追加巡回を保留しました。保留URLのHTML・SEOは未検査です。原因と元のリンクは各回のレポートに残しています。</p>' : ''}${manifest.stopReason === 'url-growth-review' ? `<p class="note">${URL_GROWTH_PAUSE_JA}</p>` : ''}<dl>${items.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('')}</dl><p class="note">商品や記事の数ではなく、URLの数です。同じ内容でもURLが異なれば別に数えます。判明済み全URLにはファイルも含みますが、ファイル確認はHTMLを検査した数に含みません。内訳未記録は0件という意味ではありません。</p><p>保存済みレポート：${manifest.batches.length} 回分。停止理由：<code>${escapeHtml(manifest.stopReason || 'running')}</code>。</p><p><a href="checkpoint.json">続きから検査するための記録（JSON）</a> · <a href="manifest.json">集計データ（JSON）</a></p>${manifest.previousBatchesUnavailable ? '<p>この保存先には以前の回のレポートがありません。以前の指摘を含めた全体の合否は確定できません。</p>' : ''}<p class="note">各レポートのSEO判定は、その回で読んだページ同士の比較です。別の回をまたぐタイトル・説明文の重複は検査していません。指摘の件数は各回の延べ件数です。同じリンク先への指摘が複数回に含まれることがあります。</p><p class="note">完了は発見できた範囲の処理完了です。リンクにもサイトマップにもないURL、ログイン内、JavaScriptでのみ現れるページの発見を保証しません。</p></section>${manifest.coverageIssues.length ? `<section><h2>確認できていない範囲</h2><ul>${manifest.coverageIssues.slice(0, 20).map(issue => `<li>${escapeHtml(issue)}</li>`).join('')}</ul>${manifest.coverageIssues.length > 20 ? '<p>補足の全件は集計データに保存しています。</p>' : ''}</section>` : ''}<section><h2>各回のレポート</h2><div class="table"><table><thead><tr><th>回</th><th>終了日時</th><th>ページ記録</th><th>URL確認</th><th>エラー</th><th>レポート</th></tr></thead><tbody>${manifest.batches.map(batch => {
    const files = batchFiles(batch.batch);
    return `<tr><td>${batch.batch}</td><td>${escapeHtml(batch.finishedAt)}</td><td>${batch.pages}</td><td>${batch.checks}</td><td>${batch.confirmedErrors}</td><td><a href="${files.html}">HTML</a> · <a href="${files.markdown}">Markdown</a> · <a href="${files.json}">JSON</a></td></tr>`;
  }).join('')}</tbody></table></div></section></main></body></html>`;
}

async function saveIndex(session, checkpoint) {
  const checkpointJson = JSON.stringify(checkpoint, null, 2);
  const manifestJson = JSON.stringify(session.manifest, null, 2);
  await atomicWrite(path.join(session.directory, 'checkpoint.json'), checkpointJson);
  await atomicWrite(path.join(session.directory, 'manifest.json'), manifestJson);
  await atomicWrite(path.join(session.directory, 'index.html'), renderIndex(session.manifest));
  // Stable entry points make downloaded CI artifacts and CLI resumes usable
  // without knowing the generated session directory. Older sessions stay put.
  await atomicWrite(path.join(session.root, 'checkpoint.json'), checkpointJson);
  await atomicWrite(path.join(session.root, 'manifest.json'), manifestJson);
  const sessionPath = `${path.basename(session.directory)}/index.html`;
  const manifest = session.manifest, urls = crawlUrlCounts(manifest);
  await atomicWrite(path.join(session.root, 'index.html'), `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PageGate — 保存した検査結果</title><style>body{font:18px/1.8 system-ui,sans-serif;color:#172033;max-width:800px;margin:50px auto;padding:0 24px}a{color:#2154aa}p{overflow-wrap:anywhere}</style></head><body><h1>PageGate — 保存した検査結果</h1><p>${escapeHtml(manifest.startUrl)}</p><p>HTMLを検査したURL：${manifest.counts.audited}件 ／ 確認待ちページURL：${urls.pendingPageUrls ?? '内訳未記録'} ／ ファイル確認待ち：${urls.pendingResourceUrls ?? '内訳未記録'} ／ 未確認の全URL：${manifest.counts.pending}件 ／ 判明済み全URL：${manifest.counts.known}件</p><p>URLの件数であり、商品や記事の実数ではありません。同じ内容でもURLが異なれば別に数えます。</p><p><strong><a href="${escapeHtml(sessionPath)}">今回の検査全体と、各回のレポートを開く</a></strong></p><p><a href="checkpoint.json">続きから検査するための記録（JSON）</a> · <a href="manifest.json">集計データ（JSON）</a></p><p>各回のファイルは個別に保存しています。以前の検査フォルダーもそのまま残っています。</p></body></html>`);
}

function progressKey(checkpoint) {
  if (!checkpoint) return null;
  return JSON.stringify({
    ...checkpoint.counts, heldPageCount: checkpoint.heldPageCount ?? checkpoint.heldPageUrls?.length ?? 0, discoveryComplete: checkpoint.discoveryComplete,
    pendingSitemaps: [...checkpoint.pendingSitemaps].sort(), reviewedSitemaps: [...checkpoint.reviewedSitemaps].sort(),
  });
}

/** Run bounded batches, publishing each completed bundle before requesting more. */
export async function runBatches({ current, continuation = null, directory, maxPages = Infinity, maxChecks = Infinity, signal, onProgress, onBatch }) {
  if (!current || typeof current !== 'object' || typeof directory !== 'string' || !directory) throw new TypeError('A current scan configuration and output directory are required.');
  if (current.baseline) throw new Error('Batch continuation cannot be combined with a baseline comparison.');
  const perBatchPages = positiveLimit(current.maxPages, 250, 'current.maxPages');
  const perBatchChecks = positiveLimit(current.maxChecks, 2500, 'current.maxChecks');
  let remainingPages = runLimit(maxPages, 'maxPages'), remainingChecks = runLimit(maxChecks, 'maxChecks');
  const root = path.resolve(directory);
  let checkpoint = continuation ? validateContinuation(continuation, current) : null;
  let session = checkpoint ? await openSession(root, checkpoint, current, checkpoint.batch) : null;
  if (session) checkpoint = session.checkpoint;
  let report = null;
  if (session?.manifest.batches.length) {
    const last = session.manifest.batches.at(-1);
    const stored = await readJson(path.join(session.directory, batchFiles(last.batch).json));
    if (stored) { validateReport(stored); report = { ...stored, continuation: checkpoint }; }
  }
  let stopReason;
  while (true) {
    if (signal?.aborted) { stopReason = 'cancelled'; break; }
    if (remainingPages <= 0) { stopReason = 'page-budget'; break; }
    if (remainingChecks <= 0) { stopReason = 'check-budget'; break; }
    if (checkpoint && !checkpoint.canContinue && !(current.releaseUrlGrowthHolds && (holdProgressCounts(checkpoint).heldPageCount || 0) > 0)) { stopReason = checkpoint.discoveryComplete ? 'finished' : (holdProgressCounts(checkpoint).heldPageCount || 0) > 0 ? 'url-growth-held' : 'discovery-incomplete'; break; }
    const before = checkpoint;
    const beforeKey = progressKey(before);
    const result = await runCheck({ current: { ...current, maxPages: Math.min(perBatchPages, remainingPages), maxChecks: Math.min(perBatchChecks, remainingChecks) }, continuation: checkpoint }, { signal, onProgress });
    validateReport(result);
    if (result.kind !== 'scan' || !result.continuation) throw new Error('A batch scan did not return a continuation checkpoint.');
    const next = validateContinuation(result.continuation, current);
    if (before && (next.sessionId !== before.sessionId || next.batch <= before.batch)) throw new Error('The batch did not advance its saved session.');
    if (!session) session = await openSession(root, next, current, before?.batch ?? 0);
    const files = batchFiles(next.batch);
    const summary = {
      batch: next.batch, finishedAt: result.finishedAt, pages: result.pages.length,
      audited: Math.max(0, next.counts.audited - (before?.counts.audited ?? 0)),
      processedOther: Math.max(0, next.counts.processedOther - (before?.counts.processedOther ?? 0)),
      checks: result.coverage.checksPerformed, confirmedErrors: result.findings.filter(finding => finding.severity === 'error').length,
      improvementCount: result.findings.filter(isAudit).length, coverageIssues: coverageIssues(result), ...files,
    };
    const growthHeld = (holdProgressCounts(next).heldPageCount || 0) > 0 && !next.canContinue;
    const { continuation: omitted, ...storedReport } = result;
    storedReport.crawlProgress = {
      version: next.version, sessionId: next.sessionId, batch: next.batch,
      startUrl: next.startUrl, origin: next.origin, basePath: next.basePath,
      counts: { ...next.counts }, ...resourceProgressCounts(next), ...holdProgressCounts(next), ...(next.urlGrowth ? { urlGrowth: next.urlGrowth } : {}), pendingSitemapCount: next.pendingSitemaps.length, canContinue: next.canContinue,
      discoveryComplete: next.discoveryComplete, discoveryIssues: [...next.discoveryIssues],
      unavailable: next.processedOther.filter(item => item.state === 'unavailable').length,
      nonHtml: next.processedOther.filter(item => item.state === 'not-html').length,
    };
    storedReport.batchSession = { sessionId: next.sessionId, batch: next.batch, summary, ...(growthHeld ? { stopReason: 'url-growth-held' } : {}) };
    result.batchSession = storedReport.batchSession;
    // Finish every batch format before making its checkpoint the newest one.
    await atomicWrite(path.join(session.directory, files.json), JSON.stringify(storedReport, null, 2), { replace: false });
    await atomicWrite(path.join(session.directory, files.html), renderHtml(storedReport, { lang: 'ja' }), { replace: false });
    await atomicWrite(path.join(session.directory, files.markdown), renderMarkdown(storedReport, { lang: 'ja' }), { replace: false });
    session.manifest.batches.push(summary);
    session.manifest.coverageIssues = unique([...session.manifest.batches.flatMap(batch => batch.coverageIssues ?? [])]);
    checkpoint = next; report = result;
    remainingPages -= result.pages.length;
    remainingChecks -= result.coverage.checksPerformed;
    stopReason = signal?.aborted ? 'cancelled' : beforeKey !== null && beforeKey === progressKey(next) && next.canContinue ? 'no-progress' :
      !next.canContinue ? next.discoveryComplete ? 'finished' : growthHeld ? 'url-growth-held' : 'discovery-incomplete' :
      current.releaseUrlGrowthHolds ? 'released-holds-batch' : remainingPages <= 0 ? 'page-budget' : remainingChecks <= 0 ? 'check-budget' : null;
    updateManifest(session.manifest, checkpoint, { report, stopReason });
    await saveIndex(session, checkpoint);
    await onBatch?.({ report, checkpoint, manifest: session.manifest, directory: session.directory, files });
    if (stopReason) break;
  }
  if (!session || !checkpoint) throw new Error('No batch was started and no saved checkpoint is available.');
  updateManifest(session.manifest, checkpoint, { report, stopReason });
  await saveIndex(session, checkpoint);
  return { report, checkpoint, manifest: session.manifest };
}
