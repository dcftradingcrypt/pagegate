import { VERSION } from './version.mjs';
import { validateContinuation } from './continuation.mjs';
import { diagnoseCoverage, summarizeCoverage } from '../web/coverage-diagnosis.js';
import { crawlSettings, inspectCrawlUrl, crawlDetailRows, clearCrawlDetailsCache, validCrawlDiagnostics, CRAWL_DETAILS_EXPORT_LIMIT } from '../web/crawl-details.js';
import { validateInspectionPolicy, validateInspectionGroup, validateInspectionSummary } from '../web/inspection-plan.js';
import { renderUrlGrowth, urlGrowthMarkdown } from '../web/url-growth-view.js';
import { validateUrlGrowthState } from '../web/url-growth-state.js';
import { crawlUrlCounts, crawlStopReason } from '../web/crawl-integrity.js';

const MAX_ITEMS = 1000000;
export { VERSION };
export const GROUPS = ['added', 'existing', 'resolved', 'notRechecked'];
const str = value => String(value ?? '');
const choose = (lang, en, ja) => lang === 'ja' ? ja : en;
const groupLabels = {
  en: { added: 'New findings', existing: 'Still present', resolved: 'Confirmed resolved', notRechecked: 'Not rechecked' },
  ja: { added: '今回見つかった指摘', existing: '前回から残っている指摘', resolved: '改善を確認した指摘', notRechecked: '再確認できなかった指摘' },
};
export function validateReport(value) {
  function scan(r) {
    if (!r || r.schemaVersion !== 1 || r.kind !== 'scan' || typeof r.startUrl !== 'string' || !r.coverage || !r.config) throw new Error('Expected a PageGate v1 scan report.');
    for (const key of ['pages', 'checks', 'references', 'findings']) if (!Array.isArray(r[key]) || r[key].length > MAX_ITEMS) throw new Error(`Invalid report array: ${key}`);
    if (typeof r.coverage.complete !== 'boolean') throw new Error('Report coverage is missing.');
    if (r.continuation !== undefined) validateContinuation(r.continuation, { ...r.config, startUrl: r.startUrl });
    if (r.crawlProgress !== undefined) {
      const progress = r.crawlProgress;
      if (!progress || progress.version !== 1 || typeof progress.sessionId !== 'string' || !Number.isInteger(progress.batch) || progress.batch < 1 || typeof progress.canContinue !== 'boolean' || typeof progress.discoveryComplete !== 'boolean' || !progress.counts || ['audited', 'processedOther', 'pending', 'known'].some(key => !Number.isInteger(progress.counts[key]) || progress.counts[key] < 0)) throw new Error('Invalid saved crawl progress.');
      if (progress.urlGrowth !== undefined) validateUrlGrowthState(progress.urlGrowth, { origin: progress.origin ?? new URL(r.effectiveOrigin ?? r.startUrl).origin });
      if (progress.urlGrowth?.limitation && r.coverage.complete) throw new Error('URL-generation reproduction is incomplete.');
      if (progress.heldPageCount !== undefined) {
        if (!Number.isSafeInteger(progress.heldPageCount) || progress.heldPageCount < 0 || progress.heldPageCount > progress.counts.pending - (progress.pendingResourceCount ?? 0) || progress.runnablePendingCount !== progress.counts.pending - progress.heldPageCount) throw new Error('Invalid saved hold counts.');
        if (progress.heldPageCount && (!progress.urlGrowth?.causes?.length || progress.discoveryComplete || r.coverage.complete)) throw new Error('Held URLs remain uninspected.');
        if (Number.isSafeInteger(progress.pendingSitemapCount) && progress.canContinue !== Boolean(progress.runnablePendingCount || progress.pendingSitemapCount)) throw new Error('Invalid runnable crawl progress.');
      }
      if (progress.inspection !== undefined) validateInspectionSummary(progress.inspection);
    }
    if (r.inspection !== undefined || r.inspectionPolicy !== undefined) {
      const policy = validateInspectionPolicy(r.inspectionPolicy), summary = validateInspectionSummary(r.inspection);
      if (!policy || !summary || policy.focusPath !== summary.focusPath || r.inspection.groupScope !== 'batch' || !Array.isArray(r.inspection.groups)) throw new Error('Invalid saved inspection plan.');
      const keys = new Set();
      for (const record of r.inspection.groups) {
        const group = validateInspectionGroup(record);
        if (!group || keys.has(group.key)) throw new Error('Invalid saved inspection groups.');
        keys.add(group.key);
      }
      if (keys.size > summary.groupCount || (summary.omitted || summary.linkChecks) && r.coverage.complete) throw new Error('Uninspected URLs cannot have complete HTML coverage.');
      const progress = r.continuation || r.crawlProgress;
      if (progress?.inspection && Object.entries(summary).some(([key, value]) => progress.inspection[key] !== value)) throw new Error('Inspection progress does not match the report.');
    }
    for (const page of r.pages) if (!page || typeof page.url !== 'string' || typeof page.parseState !== 'string') throw new Error('Invalid page record.');
    if (!validCrawlDiagnostics(r.crawlDiagnostics)) throw new Error('Invalid saved crawler diagnostics.');
    for (const ref of r.references) if (!ref || typeof ref.id !== 'string' || typeof ref.sourceUrl !== 'string' || typeof ref.targetUrl !== 'string') throw new Error('Invalid link reference.');
    for (const check of r.checks) if (!check || typeof check.requestedUrl !== 'string' || !['ok', 'broken', 'unverified', 'skipped'].includes(check.outcome)) throw new Error('Invalid HTTP check.');
    if (r.discovery !== undefined) {
      const discovery = r.discovery;
      if (!discovery || discovery.version !== 1 || !['complete', 'limited', 'cancelled'].includes(discovery.status)) throw new Error('Invalid discovery coverage.');
      for (const key of ['pages', 'sitemaps']) if (!Array.isArray(discovery[key]) || discovery[key].length > MAX_ITEMS) throw new Error(`Invalid discovery array: ${key}`);
      for (const page of discovery.pages) if (!page || typeof page.url !== 'string' || !['audited', 'unavailable', 'not-html', 'unvisited', 'not-selected'].includes(page.state) || !Array.isArray(page.sources) || page.sources.some(source => typeof source !== 'string')) throw new Error('Invalid discovered page.');
      if (discovery.resources !== undefined && (!Array.isArray(discovery.resources) || discovery.resources.length > MAX_ITEMS || discovery.resources.some(row => !row || typeof row.url !== 'string' || !['resource', 'link'].includes(row.role) || !['checked-resource', 'unavailable', 'unvisited'].includes(row.state) || row.reason != null && typeof row.reason !== 'string' || row.finalUrl != null && typeof row.finalUrl !== 'string' || row.sources !== undefined && (!Array.isArray(row.sources) || row.sources.some(source => typeof source !== 'string'))))) throw new Error('Invalid discovered resource.');
      for (const sitemap of discovery.sitemaps) if (!sitemap || typeof sitemap.url !== 'string' || typeof sitemap.state !== 'string') throw new Error('Invalid sitemap record.');
      if (discovery.sitemapObservations !== undefined && (!Array.isArray(discovery.sitemapObservations) || discovery.sitemapObservations.length > MAX_ITEMS || discovery.sitemapObservations.some(row => !row || typeof row.url !== 'string' || typeof row.sitemapSourceUrl !== 'string'))) throw new Error('Invalid sitemap evidence.');
      if (discovery.excluded !== undefined && (!Array.isArray(discovery.excluded) || discovery.excluded.length > MAX_ITEMS || discovery.excluded.some(item => !item || typeof item.url !== 'string' || typeof item.reason !== 'string'))) throw new Error('Invalid discovery exclusions.');
    }
    for (const f of r.findings) finding(f);
  }
  function finding(f) {
    if (!f || typeof f.stableKey !== 'string' || typeof f.rule !== 'string' || !['error', 'warning', 'info'].includes(f.severity) || !Array.isArray(f.evidenceIds)) throw new Error('Invalid finding.');
    if (f.observations !== undefined && (!Array.isArray(f.observations) || f.observations.length > MAX_ITEMS || f.observations.some(o => !o || typeof o !== 'object'))) throw new Error('Invalid audit observations.');
    if (f.relatedPages !== undefined && (!Array.isArray(f.relatedPages) || f.relatedPages.length > MAX_ITEMS || f.relatedPages.some(url => typeof url !== 'string'))) throw new Error('Invalid related pages.');
  }
  if (value?.kind === 'comparison' && value.schemaVersion === 1) {
    scan(value.baseline); scan(value.current);
    for (const key of GROUPS) {
      if (!Array.isArray(value.delta?.[key]) || value.delta[key].length > MAX_ITEMS) throw new Error(`Invalid comparison group: ${key}`);
      value.delta[key].forEach(finding);
    }
  } else scan(value);
  return value;
}
export function currentScan(report) { return report.kind === 'comparison' ? report.current : report; }
function scanComplete(scan) {
  if (!scan.coverage.complete) return false;
  const progress = scan.continuation || scan.crawlProgress;
  if (!progress) return true;
  if (progress.canContinue || !progress.discoveryComplete) return false;
  // The last batch can succeed while an earlier URL remains unavailable.
  // New checkpoints carry the cumulative count; old full checkpoints retain
  // the same evidence in their URL records. Non-HTML and redirect aliases do
  // not themselves mean that a requested check was unavailable.
  const unavailable = Number.isSafeInteger(progress.unavailable) && progress.unavailable >= 0
    ? progress.unavailable > 0
    : Array.isArray(progress.processedOther) && progress.processedOther.some(item => item?.state === 'unavailable');
  return !unavailable;
}
export function coverageComplete(report) { return scanComplete(currentScan(report)) && (report.kind !== 'comparison' || scanComplete(report.baseline)); }
export function findingsForGate(report) { return report.kind === 'comparison' ? report.delta.added : report.findings; }
export function gateExitCode(report) {
  if (findingsForGate(report).some(f => f.severity === 'error')) return 1;
  const scan = currentScan(report);
  if (!coverageComplete(report) || scan.coverage.unverified > 0 || (report.kind === 'comparison' && report.delta.notRechecked.length)) return 2;
  return 0;
}
function isAudit(finding) { return Boolean(finding.auditVersion) || ['seo', 'accessibility', 'usability'].includes(finding.category); }
export function reportSummary(report) {
  const scan = currentScan(report), target = findingsForGate(report), errors = target.filter(f => f.severity === 'error').length;
  const improvements = scan.findings.filter(isAudit).length;
  const code = gateExitCode(report);
  return {
    errors, improvements, pages: scan.pages.length, checks: scan.checks.length, complete: coverageComplete(report), exitCode: code,
    ...((scan.continuation || scan.crawlProgress) ? { cumulative: { ...(scan.continuation || scan.crawlProgress).counts }, batch: (scan.continuation || scan.crawlProgress).batch, findingsScope: 'batch' } : {}),
    ...(scan.discovery ? { discoveredPages: scan.discovery.pages.length, auditedPages: scan.discovery.pages.filter(page => page.state === 'audited').length, unvisitedPages: scan.discovery.pages.filter(page => page.state === 'unvisited').length } : {}),
    title: errors ? `${errors} ${report.kind === 'comparison' ? 'new ' : ''}problem${errors === 1 ? '' : 's'} need attention`
      : code === 2 ? 'Checks are incomplete'
      : improvements ? `${improvements} website improvement suggestion${improvements === 1 ? '' : 's'} to review`
      : report.kind === 'comparison' ? 'No new confirmed errors' : 'No confirmed errors in the checked scope',
  };
}
function summaryTitle(report, lang) {
  const summary = reportSummary(report);
  if (lang !== 'ja') return summary.title;
  if (summary.errors) return `${report.kind === 'comparison' ? '新たな' : ''}不具合が${summary.errors}件あります`;
  if (summary.exitCode === 2) return '確認できていない項目があります';
  if (summary.improvements) return `サイトの改善候補が${summary.improvements}件あります`;
  return report.kind === 'comparison' ? '新たな不具合は確認されませんでした' : '検査した範囲で不具合は確認されませんでした';
}
export function escapeHtml(value) { return str(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function href(value) { try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : ''; } catch { return ''; } }
function urlHtml(url) { const target = href(url); return target ? `<a href="${escapeHtml(target)}" rel="noopener noreferrer">${escapeHtml(url)}</a>` : escapeHtml(url); }
const reportIndexes = new WeakMap();
function reportIndex(scan) {
  if (!reportIndexes.has(scan)) reportIndexes.set(scan, {
    references: new Map(scan.references.map(ref => [ref.id, ref])),
    checks: new Map(scan.checks.map(check => [check.requestedUrl, check])),
    pages: new Map(scan.pages.map(page => [page.url, page])),
  });
  return reportIndexes.get(scan);
}
function evidence(finding, scan) {
  const index = reportIndex(scan), seen = new Set();
  return [...finding.evidenceIds.map(id => index.references.get(id)).filter(Boolean), ...(finding.observations ?? [])].filter(item => {
    const key = JSON.stringify([item.sourceUrl, item.line, item.column, item.attribute, item.snippet, item.text]);
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
function sections(report, lang) {
  const labels = groupLabels[lang === 'ja' ? 'ja' : 'en'];
  return report.kind === 'comparison'
    ? GROUPS.map(key => ({ label: labels[key], findings: report.delta[key], scan: ['resolved', 'notRechecked'].includes(key) ? report.baseline : report.current }))
    : [{ label: choose(lang, 'Findings and improvement suggestions', '不具合と改善候補'), findings: report.findings, scan: report }];
}
function local(f, key, lang) { return lang === 'ja' ? f[`${key}Ja`] || f[key] : f[key]; }
function category(f, lang) {
  const names = { seo: ['Search / SEO', '検索・SEO'], accessibility: ['Accessibility', '読みやすさ・使いやすさ'], usability: ['Usability', '使いやすさ'] };
  return names[f.category] ? choose(lang, ...names[f.category]) : choose(lang, 'Links / availability', 'リンク・表示');
}
function priority(f, lang) {
  const key = f.priority || (f.severity === 'error' ? 'high' : f.severity === 'warning' ? 'medium' : 'low');
  return choose(lang, { high: 'High', medium: 'Medium', low: 'Low' }[key] || key, { high: '優先して確認', medium: '改善を検討', low: '必要に応じて' }[key] || key);
}
function inline(value) { const text = str(value).replace(/\s+/g, ' '), fence = '`'.repeat(Math.max(1, ...(text.match(/`+/g) || []).map(s => s.length + 1))); return `${fence} ${text} ${fence}`; }
function codeblock(value) { const text = str(value), fence = '`'.repeat(Math.max(3, ...(text.match(/`+/g) || []).map(s => s.length + 1))); return `${fence}html\n${text}\n${fence}`; }
function discoveredState(state, lang) {
  const labels = { audited: ['HTML + SEO audited', 'HTML・SEO確認済み'], unavailable: ['HTML not audited', 'HTML未確認'], 'not-html': ['Not an HTML page', 'HTML以外'], unvisited: ['HTML not audited', 'HTML未検査'], read: ['Read', '読み取り済み'], missing: ['Not found', 'なし'], invalid: ['Invalid format', '形式不正'], blocked: ['Blocked', '巡回不可'], unverified: ['Unverified', '確認不能'], skipped: ['Skipped', '省略'] };
  return labels[state] ? choose(lang, ...labels[state]) : str(state);
}
function discoveredSources(sources, lang) {
  const labels = { entry: ['Start URL', '開始URL'], link: ['Internal link', '内部リンク'], sitemap: ['Sitemap', 'サイトマップ'], baseline: ['Previous scan / seed URL', '前回の結果・指定URL'], contract: ['Required link', '必須リンク'], robots: ['robots.txt', 'robots.txt'], default: ['Default location', '標準の場所'], index: ['Sitemap index', 'サイトマップ一覧'] };
  return sources.map(source => labels[source] ? choose(lang, ...labels[source]) : str(source)).join(' / ');
}
function discoverySummary(scan, lang) {
  const pages = scan.discovery.pages;
  const audited = pages.filter(page => page.state === 'audited').length;
  const remaining = pages.filter(page => ['unvisited', 'unavailable', 'not-selected'].includes(page.state)).length;
  const scope = scan.discovery.inventoryScope === 'batch' ? choose(lang, 'This batch: ', '今回分：') : '';
  return scope + choose(lang, `${pages.length} page candidates found · ${audited} HTML + SEO audited · ${remaining} not fully audited`, `見つかったページ候補 ${pages.length}件 · HTML・SEO確認済み ${audited}件 · HTML未確認 ${remaining}件`);
}
function progressText(scan, lang) {
  const progress = scan.continuation || scan.crawlProgress;
  if (!progress) return null;
  const c = progress.counts, t = (en, ja) => choose(lang, en, ja), inspection = progress.inspection || scan.inspection;
  const urls = crawlUrlCounts(progress), count = value => value === null ? t('not recorded', '内訳未記録') : String(value);
  return {
    title: t(`Cumulative crawl through batch ${progress.batch}`, `${progress.batch}回目までの巡回の累計`),
    pause: crawlStopReason(scan) === 'url-growth-held' ? t('Automatic work ended with held, uninspected URLs. Review the reproduced link-generation cause; the pending records and evidence remain saved.', '自動検査を終了しました。未確認の範囲があります。再現したリンクの生成原因を確認してください。保留したURLは未検査のまま、根拠とともに保存しています。') : crawlStopReason(scan) === 'url-growth-review' ? t('Automatic checking paused because a link nests a return URL repeatedly and may generate more URL variants. Review the source link in the improvement findings. Saved results and remaining URLs are retained.', '戻り先URLが入れ子になり、別URLが増える構造のあるリンクを見つけたため、自動継続を一時停止しました。改善候補で原因のリンクを確認してください。保存済みの結果と残りのURLは保持しています。') : '',
    counts: t(`HTML-inspected URLs: ${c.audited}; page URLs waiting for inspection: ${count(urls.runnablePageUrls)}; held uninspected page URLs: ${count(urls.heldPageUrls)}; file URLs awaiting checks: ${count(urls.pendingResourceUrls)}; all URLs awaiting checks: ${c.pending}; file URLs checked: ${count(urls.checkedResourceUrls)}; other processed URLs: ${c.processedOther}; ${c.omitted?`${c.omitted} URLs retained without an individual request; `:''}all known URLs: ${c.known}.`, `HTMLを検査したURL ${c.audited}件／通常のページ検査待ち ${count(urls.runnablePageUrls)}／追加巡回を保留・未検査 ${count(urls.heldPageUrls)}／ファイル確認待ち ${count(urls.pendingResourceUrls)}／未確認の全URL ${c.pending}件／ファイル通信確認済み ${count(urls.checkedResourceUrls)}／その他の処理済みURL ${c.processedOther}件／${c.omitted?`個別に取得せず記録 ${c.omitted}件／`:''}判明済み全URL ${c.known}件。`),
    state: inspection ? t('This is a saved result of the retired representative inspection. URLs it omitted or only response-checked still need individual HTML and SEO checks. Resume to restore that work; completion of the old selection is not completion of the site audit.', 'これは旧版の代表検査で保存した結果です。省いたURLと通信だけ確認したページのHTML・SEOは未検査です。「省いたURLを戻して検査」で引き継げます。旧版が選んだ対象の処理完了は、サイト全体のSEO検査完了ではありません。') : progress.canContinue ? t('Work remains. Continue from the latest checkpoint; completed pages are skipped.', '続きの検査が残っています。最新の再開用記録から、検査済みのページを飛ばして続けられます。') : progress.discoveryComplete ? t('The discovered queue was processed. This is not proof that every existing URL was found.', '発見できたURLの処理が終わりました。存在するすべてのURLを発見したという意味ではありません。') : t('Some discovery or access could not be completed. Review the coverage notes.', 'ページの発見や取得を完了できない範囲があります。検査範囲の補足を確認してください。'),
    scope: t('Counts refer to URLs, not products, articles, or unique content. Different URLs count separately even when their content is the same. All known URLs include files and redirects; file checks are excluded from the HTML-inspected total. A missing page/file breakdown is not zero. Findings, HTTP evidence, and duplicate metadata checks below belong to this batch. Cross-batch metadata duplication is not checked. Earlier batch reports retain their findings.', '商品や記事の数ではなく、URLの数です。同じ内容でもURLが異なれば別に数えます。判明済み全URLにはファイルや転送も含みますが、ファイル確認はHTMLを検査した数に含みません。内訳未記録は0件という意味ではありません。以下の指摘・HTTPの根拠・重複判定は今回の検査分です。別の回に分かれたページ同士の重複は判定していません。以前の指摘は各回の報告書に残ります。'),
    inventory: t('The inventory below contains URLs attempted or discovered in this batch. The latest checkpoint contains the full remaining queue; it is stored separately in multi-batch exports.', '下の一覧は今回取得を試みた、または新しく発見したURLです。残りのURL全件は最新の再開用記録にあります。分割保存では各回の報告書と別に保存します。'),
  };
}
function progressMarkdown(scan, lang) { const p = progressText(scan, lang); return p ? ['', `## ${p.title}`, '', p.counts, ...(p.pause ? ['', p.pause] : []), '', p.state, '', p.scope, '', p.inventory, urlGrowthMarkdown(scan.continuation || scan.crawlProgress, { lang }), ''] : []; }
function progressHtml(scan, lang) { const p = progressText(scan, lang); return p ? `<section class="summary"><h2>${escapeHtml(p.title)}</h2><p><strong>${escapeHtml(p.counts)}</strong></p>${p.pause ? `<p>${escapeHtml(p.pause)}</p>` : ''}<p>${escapeHtml(p.state)}</p><p class="muted">${escapeHtml(p.scope)}</p><p class="muted">${escapeHtml(p.inventory)}</p></section>${renderUrlGrowth(scan.continuation || scan.crawlProgress, { lang, actions: false })}` : ''; }
function discoveryScope(scan, lang) {
  let origin = scan.effectiveOrigin;
  if (!origin) { try { origin = new URL(scan.startUrl).origin; } catch { origin = scan.startUrl; } }
  return choose(lang, `Crawl scope: ${origin}${scan.config.basePath || '/'}`, `巡回範囲：${origin}${scan.config.basePath || '/'}`);
}
const COVERAGE_DETAIL_LIMIT = 5000;
function coverageDiagnosis(row, scan, lang, kind = 'page') {
  const index = reportIndex(scan), key = str(row.url).split('#')[0];
  return diagnoseCoverage(row, { check: index.checks.get(key), page: index.pages.get(key), lang, kind });
}
function coverageSummary(scan, lang) {
  const index = reportIndex(scan);
  return summarizeCoverage(scan.discovery.pages, { checks: index.checks, pages: index.pages, lang });
}
function coverageDisplayRows(rows) {
  // Give unexplained/uninspected URLs room before completed pages when capped.
  const selected = [];
  for (const audited of [false, true]) {
    for (const row of rows) {
      if ((row.state === 'audited') !== audited) continue;
      selected.push(row);
      if (selected.length >= COVERAGE_DETAIL_LIMIT) return selected;
    }
  }
  return selected;
}
function coverageLimitText(total, shown, lang, reasonCounts = true) {
  if (total <= shown) return '';
  return choose(lang, `Showing ${shown} of ${total} URL details. ${reasonCounts ? 'Reason counts include all URLs. ' : ''}The original JSON report retains the full inventory.`, `${total}件中${shown}件のURL詳細を表示しています。${reasonCounts ? '理由別の件数は全件を集計しています。' : ''}全URLは元のJSONレポートで確認できます。`);
}
function coverageCountText(summary, lang) {
  const c = summary.counts;
  return choose(lang, `${c.pending} waiting for inspection · ${c.review} needing review or action · ${c.outside} outside scope or not HTML · ${c.unknown} without an identified reason. These categories do not all represent website defects.`, `検査の続き待ち ${c.pending}件 · 確認・対応が必要 ${c.review}件 · 対象外・HTML以外 ${c.outside}件 · 理由を要確認 ${c.unknown}件。すべてがサイトの不具合という意味ではありません。`);
}
function markdownText(value) { return escapeHtml(value).replace(/[\\`*_{}\[\]#|]/g, '\\$&').replace(/[\r\n]+/g, ' '); }
function diagnosisMarkdown(row, scan, lang, kind = 'page') {
  const d = coverageDiagnosis(row, scan, lang, kind), t = (en, ja) => choose(lang, en, ja);
  return [
    `**${inline(row.url)}** — ${markdownText(d.title)}`, '',
    `${t('Why', '理由')}: ${markdownText(d.reason)}`, '',
    `${t('Next step', '次にすること')}: ${markdownText(d.nextStep)}`, '',
    `${t('Who acts', '対応する人')}: ${markdownText(d.ownerLabel)}`, '',
    `${t('Recorded evidence', '記録された根拠')}: ${inline(d.evidenceText)}`,
    ...(row.sources?.length ? ['', `${t('Found through', '見つけた場所')}: ${markdownText(discoveredSources(row.sources, lang))}`] : []),
    ...(row.sourceUrl || row.parentUrl ? ['', `${t('Source', '記載元')}: ${inline(row.sourceUrl || row.parentUrl)}`] : []), '',
  ];
}
function diagnosisHtmlRow(row, scan, lang, kind = 'page') {
  const d = coverageDiagnosis(row, scan, lang, kind), t = (en, ja) => choose(lang, en, ja);
  return `<tr><td class="url">${urlHtml(row.url)}<p class="muted">${escapeHtml(d.groupLabel)}</p>${row.sources?.length ? `<p>${escapeHtml(discoveredSources(row.sources, lang))}</p>` : ''}${row.sourceUrl || row.parentUrl ? `<p>${t('Source', '記載元')}: ${urlHtml(row.sourceUrl || row.parentUrl)}</p>` : ''}</td><td><strong>${escapeHtml(d.title)}</strong><p>${escapeHtml(d.reason)}</p></td><td><p>${escapeHtml(d.nextStep)}</p><p class="muted">${t('Who acts', '対応する人')}: ${escapeHtml(d.ownerLabel)}</p></td><td>${escapeHtml(d.evidenceText)}</td></tr>`;
}
function diagnosisHtmlTable(rows, scan, lang, kind = 'page') {
  const t = (en, ja) => choose(lang, en, ja);
  return `<div class="table-wrap"><table><thead><tr><th>URL</th><th>${t('Reason', '理由')}</th><th>${t('Next step / who acts', '次にすること・対応する人')}</th><th>${t('Recorded evidence', '記録された根拠')}</th></tr></thead><tbody>${rows.map(row => diagnosisHtmlRow(row, scan, lang, kind)).join('')}</tbody></table></div>`;
}

function crawlEvidenceRows(scan) {
  const rows = crawlDetailRows(scan), selected = [];
  for (const priority of [0, 1, 2]) for (const row of rows) {
    if ((row.observed ? 0 : row.state === 'unvisited' ? 1 : 2) !== priority) continue;
    if (selected.length < CRAWL_DETAILS_EXPORT_LIMIT) selected.push(row);
  }
  return { total: rows.length, selected };
}
function crawlBasisLabel(basis, lang) {
  return choose(lang, { observed: 'Recorded observation', derived: 'Derived from saved facts', unknown: 'Unknown' }[basis] || 'Unknown', { observed: '実際の記録', derived: '記録からの判定', unknown: '未確認' }[basis] || '未確認');
}
function crawlExportLimit(total, lang) {
  return total > CRAWL_DETAILS_EXPORT_LIMIT ? choose(lang, 'Detailed crawler conditions are shown for ' + CRAWL_DETAILS_EXPORT_LIMIT + ' of ' + total + ' recorded URLs, with response or parsing evidence first. The full saved evidence remains in JSON.', total + '件中' + CRAWL_DETAILS_EXPORT_LIMIT + '件の巡回条件を、通信・解析の記録があるURLから表示しています。全件の保存記録はJSONに残ります。') : '';
}
function crawlDetailsMarkdown(scan, lang) {
  const overview = crawlSettings(scan, { lang }), t = (en, ja) => choose(lang, en, ja), rows = crawlEvidenceRows(scan);
  const lines = ['', '## ' + overview.title, '', overview.summary, ''];
  for (const item of overview.settings) lines.push('**' + markdownText(item.label) + ': ' + markdownText(item.value) + '**', '', markdownText(item.detail), '');
  if (overview.stopReasons.length) lines.push('**' + t('Recorded stopping conditions', '記録された停止条件') + '**: ' + markdownText(overview.stopReasons.join(' / ')), '');
  lines.push(...overview.behavior.map(value => '- ' + markdownText(value)), '', ...overview.limitations.map(value => '- ' + markdownText(value)), '');
  for (const policy of overview.policies) {
    lines.push('### robots.txt — ' + inline(policy.url || policy.origin), '', t('Recorded response', '記録された応答') + ': ' + inline('HTTP ' + (policy.status ?? 'unknown') + ' / ' + (policy.mode || 'unknown')), '', t('Fetched at', '取得日時') + ': ' + inline(policy.fetchedAt || t('Not recorded', '記録なし')), '');
    if (policy.reason) lines.push(t('Reason', '理由') + ': ' + inline(policy.reason), '');
    if (policy.rawText) lines.push(codeblock(policy.rawText), '');
    if (policy.rawTextTruncated || policy.rulesOmitted || policy.crawlDelayOmitted) lines.push(t('Some robots text or rule evidence was truncated. The complete document is not retained here.', 'robots.txtの本文またはルールの記録を一部省略しています。完全な本文の保存ではありません。'), '');
    if (policy.crawlDelay?.length) lines.push(t('Crawl-delay is recorded but is not enforced by PageGate: ', 'Crawl-delayは記録していますが、PageGateの待ち時間には適用していません: ') + inline(policy.crawlDelay.map(value => value.value).join(', ')), '');
  }
  const limit = crawlExportLimit(rows.total, lang);
  if (limit) lines.push(limit, '');
  for (const row of rows.selected) {
    const detail = inspectCrawlUrl(scan, row.url, { lang });
    lines.push('### ' + inline(detail.url), '');
    if (detail.currentStateDiffers) lines.push(t('The latest checkpoint has a different state; the response evidence below belongs to this saved batch.', '最新の再開用記録では状況が変わっています。以下の応答は、この保存回の記録です。'), '');
    for (const gate of detail.gates) lines.push('**' + markdownText(gate.label) + '** — ' + markdownText(crawlBasisLabel(gate.basis, lang)), '', markdownText(gate.summary), '', markdownText(gate.detail), '', ...gate.evidence.map(value => '- ' + inline(value)), '');
  }
  lines.push(t('Official guidance', '公式の解説') + ':', ...overview.guides.map(guide => '- ' + guide.label + ': ' + guide.url), '');
  return lines;
}
function crawlDetailsHtml(scan, lang) {
  const overview = crawlSettings(scan, { lang }), t = (en, ja) => choose(lang, en, ja), rows = crawlEvidenceRows(scan);
  const settings = '<div class="table-wrap"><table><thead><tr><th>' + t('Condition', '条件') + '</th><th>' + t('Saved value', '保存された値') + '</th><th>' + t('Meaning', '条件の意味') + '</th></tr></thead><tbody>' + overview.settings.map(item => '<tr><td>' + escapeHtml(item.label) + '</td><td>' + escapeHtml(item.value) + '</td><td>' + escapeHtml(item.detail) + '</td></tr>').join('') + '</tbody></table></div>';
  const policies = overview.policies.map(policy => '<details><summary>robots.txt: ' + escapeHtml(policy.url || policy.origin) + '</summary><p>' + urlHtml(policy.url) + '</p><p>HTTP ' + escapeHtml(policy.status ?? t('unknown', '未確認')) + ' · ' + escapeHtml(policy.mode) + ' · ' + escapeHtml(policy.fetchedAt || t('Time not recorded', '日時の記録なし')) + '</p>' + (policy.reason ? '<p>' + escapeHtml(policy.reason) + '</p>' : '') + (policy.rawText ? '<pre><code>' + escapeHtml(policy.rawText) + '</code></pre>' : '') + (policy.rawTextTruncated || policy.rulesOmitted || policy.crawlDelayOmitted ? '<p>' + t('Some document or rule evidence was truncated.', '本文またはルールの記録を一部省略しています。') + '</p>' : '') + (policy.crawlDelay?.length ? '<p>' + t('Crawl-delay is not enforced by PageGate: ', 'Crawl-delayはPageGateの待ち時間に適用していません: ') + escapeHtml(policy.crawlDelay.map(value => value.value).join(', ')) + '</p>' : '') + '</details>').join('');
  const detailHtml = rows.selected.map(row => {
    const detail = inspectCrawlUrl(scan, row.url, { lang });
    return '<details class="crawl-url-detail"><summary>' + escapeHtml(detail.url) + '</summary>' + (detail.currentStateDiffers ? '<p>' + t('The latest checkpoint differs; these response observations belong to this saved batch.', '最新の再開用記録では状況が変わっています。ここに示す応答は、この保存回の記録です。') + '</p>' : '') + detail.gates.map(gate => '<section><h4>' + escapeHtml(gate.label) + '</h4><p class="muted">' + escapeHtml(crawlBasisLabel(gate.basis, lang)) + '</p><p><strong>' + escapeHtml(gate.summary) + '</strong></p><p>' + escapeHtml(gate.detail) + '</p>' + (gate.evidence.length ? '<pre><code>' + escapeHtml(gate.evidence.join('\n')) + '</code></pre>' : '') + '</section>').join('') + '</details>';
  }).join('');
  const limit = crawlExportLimit(rows.total, lang);
  return '<section class="crawl-conditions"><h2>' + escapeHtml(overview.title) + '</h2><p>' + escapeHtml(overview.summary) + '</p>' + settings + (overview.stopReasons.length ? '<p><b>' + t('Recorded stopping conditions', '記録された停止条件') + '</b>: ' + escapeHtml(overview.stopReasons.join(' / ')) + '</p>' : '') + '<ul>' + [...overview.behavior, ...overview.limitations].map(value => '<li>' + escapeHtml(value) + '</li>').join('') + '</ul>' + policies + (limit ? '<p><b>' + escapeHtml(limit) + '</b></p>' : '') + detailHtml + '<p>' + t('Official guidance', '公式の解説') + ': ' + overview.guides.map(guide => urlHtml(guide.url)).join(' · ') + '</p></section>';
}
function discoveryMarkdown(scan, lang) {
  if (!scan.discovery) return [];
  const t = (en, ja) => choose(lang, en, ja), summary = coverageSummary(scan, lang), pages = coverageDisplayRows(scan.discovery.pages);
  const lines = ['', `## ${t('Site discovery and coverage', 'サイト内のページと検査範囲')}`, '', discoverySummary(scan, lang), '', inline(discoveryScope(scan, lang)), '', t('This inventory covers URLs found through links, sitemaps, and known routes. Pages with no discoverable link or sitemap entry, login-only pages, and JavaScript-only navigation may remain unknown.', '内部リンク・サイトマップ・既知のURLから発見した範囲です。どこにも記載されていないURL、ログイン内、JavaScriptでのみ現れるリンクは発見できない場合があります。'), '', `### ${t('Incomplete and excluded URLs: reasons and next steps', '未確認・対象外の理由と対応')}`, '', coverageCountText(summary, lang), ''];
  for (const group of summary.groups.filter(group => group.group !== 'audited')) lines.push(`- **${markdownText(group.title)} (${group.count})** — ${markdownText(group.nextStep)} (${markdownText(group.ownerLabel)})`);
  lines.push('', `### ${t('URL details', 'URLごとの理由と対応')}`, '', coverageLimitText(scan.discovery.pages.length, pages.length, lang), '');
  for (const page of pages) lines.push(...diagnosisMarkdown(page, scan, lang));
  for (const section of [
    { rows: scan.discovery.sitemaps, kind: 'sitemap', title: t('Sitemaps inspected', '調べたサイトマップ') },
    { rows: scan.discovery.excluded || [], kind: 'page', title: t('Excluded sitemap entries', '検査対象に入らなかったサイトマップの記載') },
  ]) {
    if (!section.rows.length) continue;
    const shown = section.rows.slice(0, COVERAGE_DETAIL_LIMIT);
    lines.push('', `### ${section.title}`, '', coverageLimitText(section.rows.length, shown.length, lang, false), '');
    for (const row of shown) lines.push(...diagnosisMarkdown(row, scan, lang, section.kind));
  }
  return lines;
}
function discoveryHtml(scan, lang) {
  if (!scan.discovery) return '';
  const t = (en, ja) => choose(lang, en, ja), summary = coverageSummary(scan, lang), pages = coverageDisplayRows(scan.discovery.pages);
  const groups = summary.groups.filter(group => group.group !== 'audited');
  const causes = groups.length ? `<ul>${groups.map(group => `<li><strong>${escapeHtml(group.title)} (${group.count})</strong> — ${escapeHtml(group.nextStep)} <span class="muted">(${escapeHtml(group.ownerLabel)})</span></li>`).join('')}</ul>` : '';
  const auxiliary = [
    { rows: scan.discovery.sitemaps, kind: 'sitemap', title: t('Sitemaps inspected', '調べたサイトマップ') },
    { rows: scan.discovery.excluded || [], kind: 'page', title: t('Excluded sitemap entries', '検査対象に入らなかったサイトマップの記載') },
  ].filter(section => section.rows.length).map(section => {
    const shown = section.rows.slice(0, COVERAGE_DETAIL_LIMIT), limit = coverageLimitText(section.rows.length, shown.length, lang, false);
    return `<details><summary>${section.title} (${section.rows.length})</summary>${limit ? `<p>${escapeHtml(limit)}</p>` : ''}${diagnosisHtmlTable(shown, scan, lang, section.kind)}</details>`;
  }).join('');
  const limit = coverageLimitText(scan.discovery.pages.length, pages.length, lang);
  return `<section><h2>${t('Site discovery and coverage', 'サイト内のページと検査範囲')}</h2><p><strong>${escapeHtml(discoverySummary(scan, lang))}</strong></p><p class="url">${escapeHtml(discoveryScope(scan, lang))}</p><p class="muted">${t('Known URLs are listed below, including pages that could not be audited. A processed frontier is not proof that every URL on the site was discovered.', '発見したURLを、検査できなかったページも含めて一覧にしています。発見済みURLの処理完了は、サイトに存在するすべてのURLを発見したという意味ではありません。')}</p><h3>${t('Incomplete and excluded URLs: reasons and next steps', '未確認・対象外の理由と対応')}</h3><p>${escapeHtml(coverageCountText(summary, lang))}</p>${causes}${limit ? `<p>${escapeHtml(limit)}</p>` : ''}${diagnosisHtmlTable(pages, scan, lang)}${auxiliary}</section>`;
}
function renderMarkdownBody(report, { lang = 'en' } = {}) {
  const scan = currentScan(report), summary = reportSummary(report), t = (en, ja) => choose(lang, en, ja);
  const lines = [t('# PageGate website audit', '# PageGate サイト検査報告'), '', `**${summaryTitle(report, lang)}**`, '', `${t('Current site', '検査したサイト')}: ${inline(scan.startUrl)}`, `${t('Checked', '検査日時')}: ${inline(scan.finishedAt)}`, `${scan.pages.length} ${t('page records', 'ページ')} · ${scan.checks.length} ${t('destination records', 'URL')} · ${summary.improvements} ${t('improvement suggestions', '改善候補')}`, '', t('Scope: HTTP responses and served HTML. Technical SEO suggestions are review items, not a prediction of search ranking. JavaScript execution, Core Web Vitals, logins, forms, and completed purchases are not tested.', '対象はHTTP応答と配信されたHTMLです。SEOの指摘は見直し候補であり、検索順位の予測ではありません。JavaScriptの実行、Core Web Vitals、ログイン、フォーム送信、購入完了は検査していません。'), ''];
  if (report.kind === 'comparison') {
    lines.push(`${t('Baseline', '比較元')}: ${inline(report.baseline.startUrl)}`, `Baseline coverage: ${report.baseline.coverage.complete ? 'complete' : 'incomplete'}; current coverage: ${scan.coverage.complete ? 'complete' : 'incomplete'}.`, '');
    for (const note of report.baseline.coverage.notes || []) lines.push(`Baseline coverage note: ${inline(note)}`);
  }
  if (scan.seoAudit) lines.push(`${t('Pages evaluated for SEO', 'SEOを確認できたページ')}: ${scan.seoAudit.pagesEvaluated?.length ?? 0}`, '');
  for (const note of scan.coverage.notes || []) lines.push(`${t('Current coverage note', '検査範囲の補足')}: ${inline(note)}`);
  lines.push(...progressMarkdown(scan, lang), ...crawlDetailsMarkdown(scan, lang), ...discoveryMarkdown(scan, lang));
  for (const section of sections(report, lang)) {
    lines.push('', `## ${section.label} (${section.findings.length})`, '');
    if (!section.findings.length) lines.push(t('None in this category.', '該当する指摘はありません。'), '');
    for (const finding of section.findings) {
      lines.push(`### ${str(local(finding, 'title', lang) || finding.rule).replace(/[\r\n]/g, ' ')}`, '', `${category(finding, lang)} · ${priority(finding, lang)} · ${inline(finding.rule)}`, `${t('Target', '対象URL')}: ${inline(finding.targetUrl)}`, '', str(local(finding, 'detail', lang)), '', `${t('Suggested fix', '直し方')}: ${str(local(finding, 'fix', lang))}`, '');
      const refs = evidence(finding, section.scan);
      if (!refs.length) lines.push(`${t('Source', '該当ページ')}: ${inline(finding.sourceUrl || section.scan.startUrl)}`, '');
      for (const ref of refs) lines.push(`${t('Source', '該当ページ')}: ${inline(ref.sourceUrl || finding.sourceUrl)}${ref.line ? ` · ${t('served HTML line', '配信HTMLの行')} ${ref.line}, ${t('column', '列')} ${ref.column || 1}` : ''}`, `${t('Observed', '確認した内容')}: ${inline(ref.text || ref.attribute || ref.tag)}`, ...(ref.snippet ? [codeblock(ref.snippet)] : []), '');
      if (finding.relatedPages?.length) lines.push(`${t('Related pages', '関連ページ')}${finding.relatedPagesTruncated ? t(` (showing ${finding.relatedPages.length} of ${finding.relatedPageCount})`, `（${finding.relatedPageCount}件中${finding.relatedPages.length}件を表示）`) : ''}:`, ...finding.relatedPages.map(url => `- ${inline(url)}`), '');
      if (href(finding.guideUrl)) lines.push(`${t('Official guidance', '公式の解説')}: ${href(finding.guideUrl)}`, '');
    }
  }
  return lines.join('\n');
}
function renderHtmlBody(report, { lang = 'en' } = {}) {
  const scan = currentScan(report), summary = reportSummary(report), t = (en, ja) => choose(lang, en, ja);
  const issueHtml = sections(report, lang).map(section => `<section><h2>${escapeHtml(section.label)} <span>${section.findings.length}</span></h2>${section.findings.length ? section.findings.map(finding => {
    const refs = evidence(finding, section.scan), check = reportIndex(section.scan).checks.get(str(finding.targetUrl).split('#')[0]);
    return `<article><div class="issue-head"><span class="pill ${escapeHtml(finding.severity)}">${escapeHtml(priority(finding, lang))}</span><span>${escapeHtml(category(finding, lang))}</span><code>${escapeHtml(finding.rule)}</code></div><h3>${escapeHtml(local(finding, 'title', lang) || finding.rule)}</h3><p class="url">${urlHtml(finding.targetUrl)}</p><p>${escapeHtml(local(finding, 'detail', lang))}</p>${check ? `<p class="muted">HTTP ${escapeHtml(check.status ?? t('unconfirmed', '未確認'))} · ${escapeHtml(check.outcome)}${check.reason ? ' · ' + escapeHtml(check.reason) : ''}</p>` : ''}<div class="fix"><strong>${t('Suggested fix', '直し方')}</strong><p>${escapeHtml(local(finding, 'fix', lang))}</p></div>${refs.length ? refs.map(ref => `<details><summary>${escapeHtml(ref.text || ref.attribute || ref.tag || t('Source evidence', '根拠'))} · ${ref.line ? `${t('served HTML line', 'HTMLの行')} ${ref.line}` : t('source page', '該当ページ')}</summary><p class="url">${urlHtml(ref.sourceUrl || finding.sourceUrl)}</p>${ref.snippet ? `<pre><code>${escapeHtml(ref.snippet)}</code></pre>` : ''}</details>`).join('') : `<p>${t('Source', '該当ページ')}: ${urlHtml(finding.sourceUrl || section.scan.startUrl)}</p>`}${finding.relatedPages?.length ? `<details><summary>${t('Related pages', '関連ページ')} (${finding.relatedPagesTruncated ? escapeHtml(t(`${finding.relatedPages.length} of ${finding.relatedPageCount}`, `${finding.relatedPageCount}件中${finding.relatedPages.length}件`)) : finding.relatedPages.length})</summary><ul>${finding.relatedPages.map(url => `<li class="url">${urlHtml(url)}</li>`).join('')}</ul></details>` : ''}${href(finding.guideUrl) ? `<p class="guide">${t('Official guidance', '公式の解説')}: ${urlHtml(finding.guideUrl)}</p>` : ''}</article>`;
  }).join('') : `<p class="muted">${t('None in this category.', '該当する指摘はありません。')}</p>`}</section>`).join('');
  const scope = t('HTTP responses and served HTML. SEO suggestions do not predict search ranking. JavaScript execution, Core Web Vitals, logins, forms, and completed purchases are not tested.', 'HTTP応答と配信されたHTMLを調べた結果です。SEOの指摘は検索順位の予測ではありません。JavaScriptの実行、Core Web Vitals、ログイン、フォーム送信、購入完了は検査していません。');
  return `<!doctype html><html lang="${lang === 'ja' ? 'ja' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><title>PageGate — ${escapeHtml(summaryTitle(report, lang))}</title><style>
  :root{font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#172032;background:#f4f6fa;line-height:1.7}*{box-sizing:border-box}body{margin:0}header{background:#14213a;color:#fff;padding:32px max(24px,calc((100% - 1080px)/2))}header b{font-size:24px;letter-spacing:-1px}header p{color:#c1cbe0;margin:6px 0}main{max-width:1128px;margin:32px auto;padding:0 24px}h1{font-size:32px;line-height:1.4}h2{margin-top:36px;font-size:23px}h2 span{color:#68748b;font-size:18px}h3{font-size:20px;margin:12px 0}a{color:#224cbd}p{margin:10px 0}.muted{color:#5e6d85}.summary{background:#fff;border:1px solid #dce2ec;border-radius:14px;padding:24px}.counts{display:flex;gap:24px;flex-wrap:wrap}.counts b{font-size:24px}.url,.guide{overflow-wrap:anywhere}article{background:white;border:1px solid #dce2ec;border-radius:12px;padding:24px;margin:16px 0;break-inside:avoid}.issue-head{display:flex;gap:12px;align-items:center;flex-wrap:wrap;font-size:13px}.pill{padding:3px 9px;border-radius:5px;font-size:13px;font-weight:700;background:#eef2f7}.error{background:#fff0ed;color:#b43624}.warning{background:#fff5d6;color:#795615}.fix{background:#edf3ff;padding:12px 16px;border-radius:8px;margin:18px 0}.fix p{margin:4px 0}details{border-top:1px solid #e6ebf3;padding-top:12px;margin-top:12px}summary{cursor:pointer;font-weight:600;overflow-wrap:anywhere}pre{padding:14px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f5f9;border-radius:6px;font-size:13px}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px;background:white}th,td{text-align:left;padding:10px;border-bottom:1px solid #e3e8f0;overflow-wrap:anywhere;min-width:90px}td:first-child{max-width:500px}footer{color:#65728a;font-size:14px;margin:36px 0}@media print{body{background:white}header{background:white;color:#172032;padding:0}header p{color:#65728a}main{margin:16px 0;padding:0}article{break-inside:avoid}a{color:inherit}details::details-content{display:block}}@media(max-width:600px){h1{font-size:25px}article,.summary{padding:18px}main{padding:0 14px}td:first-child{max-width:180px}}</style><header><b>PageGate</b><p>${t('Website audit · portable report', 'サイト検査・改善候補の報告書')}</p></header><main><section class="summary"><h1>${escapeHtml(summaryTitle(report, lang))}</h1><p class="url">${urlHtml(scan.startUrl)}</p>${report.kind === 'comparison' ? `<p class="muted">${t('Baseline', '比較元')}: ${urlHtml(report.baseline.startUrl)}</p>` : ''}<div class="counts"><div><b>${scan.pages.length}</b> ${t('pages', 'ページ')}</div><div><b>${scan.checks.length}</b> ${t('URL records', 'URL')}</div><div><b>${summary.improvements}</b> ${t('improvements', '改善候補')}</div><div><b>${coverageComplete(report) ? t('Complete', '完了') : t('Incomplete', '一部未確認')}</b> ${t('chosen scope', '指定した検査範囲')}</div></div><p class="muted">${escapeHtml(scan.finishedAt)}. ${scope}</p>${scan.seoAudit ? `<p>${t('Pages evaluated for SEO', 'SEOを確認できたページ')}: ${scan.seoAudit.pagesEvaluated?.length ?? 0}</p>` : ''}${report.kind === 'comparison' ? `<p><strong>Baseline:</strong> ${report.baseline.coverage.complete ? 'complete' : 'incomplete'} · <strong>Current:</strong> ${scan.coverage.complete ? 'complete' : 'incomplete'}</p>${(report.baseline.coverage.notes || []).map(note => `<p class="muted">Baseline: ${escapeHtml(note)}</p>`).join('')}` : ''}${(scan.coverage.notes || []).map(note => `<p class="muted">Current: ${escapeHtml(note)}</p>`).join('')}</section>${progressHtml(scan, lang)}${crawlDetailsHtml(scan, lang)}${discoveryHtml(scan, lang)}${issueHtml}<section><h2>${t('Pages checked', '検査したページ')}</h2><div class="table-wrap"><table><thead><tr><th>${t('Page', 'ページ')}</th><th>${t('Title', 'タイトル')}</th><th>HTTP</th><th>${t('HTML coverage', 'HTMLの取得')}</th><th>SEO</th></tr></thead><tbody>${scan.pages.map(page => `<tr><td>${urlHtml(page.url)}</td><td>${escapeHtml(page.title || '—')}</td><td>${escapeHtml(page.status ?? '—')}</td><td>${escapeHtml(page.parseState)}</td><td>${page.parseState === 'complete' && page.seo ? t('Evaluated', '確認済み') : t('Not evaluated', '未確認')}</td></tr>`).join('')}</tbody></table></div></section><footer>PageGate ${VERSION}. ${t('A completed scan describes the configured scope, not every website feature. External checks', '完了は指定範囲の検査完了を指し、サイト全機能の動作を保証するものではありません。外部URLの検査')}: ${scan.config.checkExternal ? t('enabled', 'あり') : t('disabled', 'なし')}.</footer></main></html>`;
}

// Report objects may be edited between exports. Keep indexes only for the
// current render rather than retaining stale maps with saved report history.
function renderWithIndexes(report, render, options) {
  try { return render(report, options); }
  finally {
    reportIndexes.delete(currentScan(report));
    clearCrawlDetailsCache(currentScan(report));
    if (report.kind === 'comparison') { reportIndexes.delete(report.baseline); clearCrawlDetailsCache(report.baseline); }
  }
}
export function renderMarkdown(report, options = {}) { return renderWithIndexes(report, renderMarkdownBody, options); }
export function renderHtml(report, options = {}) { return renderWithIndexes(report, renderHtmlBody, options); }
