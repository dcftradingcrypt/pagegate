const MAX_ITEMS = 150000;
export const VERSION = '0.3.0';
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
    for (const page of r.pages) if (!page || typeof page.url !== 'string' || typeof page.parseState !== 'string') throw new Error('Invalid page record.');
    for (const ref of r.references) if (!ref || typeof ref.id !== 'string' || typeof ref.sourceUrl !== 'string' || typeof ref.targetUrl !== 'string') throw new Error('Invalid link reference.');
    for (const check of r.checks) if (!check || typeof check.requestedUrl !== 'string' || !['ok', 'broken', 'unverified', 'skipped'].includes(check.outcome)) throw new Error('Invalid HTTP check.');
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
export function coverageComplete(report) { return currentScan(report).coverage.complete && (report.kind !== 'comparison' || report.baseline.coverage.complete); }
export function findingsForGate(report) { return report.kind === 'comparison' ? report.delta.added : report.findings; }
export function gateExitCode(report) {
  if (findingsForGate(report).some(f => f.severity === 'error')) return 1;
  const scan = currentScan(report);
  if (!scan.coverage.complete || scan.coverage.unverified > 0 || (report.kind === 'comparison' && (!report.baseline.coverage.complete || report.delta.notRechecked.length))) return 2;
  return 0;
}
function isAudit(finding) { return Boolean(finding.auditVersion) || ['seo', 'accessibility', 'usability'].includes(finding.category); }
export function reportSummary(report) {
  const scan = currentScan(report), target = findingsForGate(report), errors = target.filter(f => f.severity === 'error').length;
  const improvements = scan.findings.filter(isAudit).length;
  const code = gateExitCode(report);
  return {
    errors, improvements, pages: scan.pages.length, checks: scan.checks.length, complete: coverageComplete(report), exitCode: code,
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
function evidence(finding, scan) {
  const ids = new Set(finding.evidenceIds), seen = new Set();
  return [...scan.references.filter(r => ids.has(r.id)), ...(finding.observations ?? [])].filter(item => {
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
export function renderMarkdown(report, { lang = 'en' } = {}) {
  const scan = currentScan(report), summary = reportSummary(report), t = (en, ja) => choose(lang, en, ja);
  const lines = [t('# PageGate website audit', '# PageGate サイト検査報告'), '', `**${summaryTitle(report, lang)}**`, '', `${t('Current site', '検査したサイト')}: ${inline(scan.startUrl)}`, `${t('Checked', '検査日時')}: ${inline(scan.finishedAt)}`, `${scan.pages.length} ${t('page records', 'ページ')} · ${scan.checks.length} ${t('destination records', 'URL')} · ${summary.improvements} ${t('improvement suggestions', '改善候補')}`, '', t('Scope: HTTP responses and served HTML. Technical SEO suggestions are review items, not a prediction of search ranking. JavaScript execution, Core Web Vitals, logins, forms, and completed purchases are not tested.', '対象はHTTP応答と配信されたHTMLです。SEOの指摘は見直し候補であり、検索順位の予測ではありません。JavaScriptの実行、Core Web Vitals、ログイン、フォーム送信、購入完了は検査していません。'), ''];
  if (report.kind === 'comparison') {
    lines.push(`${t('Baseline', '比較元')}: ${inline(report.baseline.startUrl)}`, `Baseline coverage: ${report.baseline.coverage.complete ? 'complete' : 'incomplete'}; current coverage: ${scan.coverage.complete ? 'complete' : 'incomplete'}.`, '');
    for (const note of report.baseline.coverage.notes || []) lines.push(`Baseline coverage note: ${inline(note)}`);
  }
  if (scan.seoAudit) lines.push(`${t('Pages evaluated for SEO', 'SEOを確認できたページ')}: ${scan.seoAudit.pagesEvaluated?.length ?? 0}`, '');
  for (const note of scan.coverage.notes || []) lines.push(`${t('Current coverage note', '検査範囲の補足')}: ${inline(note)}`);
  for (const section of sections(report, lang)) {
    lines.push('', `## ${section.label} (${section.findings.length})`, '');
    if (!section.findings.length) lines.push(t('None in this category.', '該当する指摘はありません。'), '');
    for (const finding of section.findings) {
      lines.push(`### ${str(local(finding, 'title', lang) || finding.rule).replace(/[\r\n]/g, ' ')}`, '', `${category(finding, lang)} · ${priority(finding, lang)} · ${inline(finding.rule)}`, `${t('Target', '対象URL')}: ${inline(finding.targetUrl)}`, '', str(local(finding, 'detail', lang)), '', `${t('Suggested fix', '直し方')}: ${str(local(finding, 'fix', lang))}`, '');
      const refs = evidence(finding, section.scan);
      if (!refs.length) lines.push(`${t('Source', '該当ページ')}: ${inline(finding.sourceUrl || section.scan.startUrl)}`, '');
      for (const ref of refs) lines.push(`${t('Source', '該当ページ')}: ${inline(ref.sourceUrl || finding.sourceUrl)}${ref.line ? ` · ${t('served HTML line', '配信HTMLの行')} ${ref.line}, ${t('column', '列')} ${ref.column || 1}` : ''}`, `${t('Observed', '確認した内容')}: ${inline(ref.text || ref.attribute || ref.tag)}`, ...(ref.snippet ? [codeblock(ref.snippet)] : []), '');
      if (finding.relatedPages?.length) lines.push(`${t('Related pages', '関連ページ')}:`, ...finding.relatedPages.map(url => `- ${inline(url)}`), '');
      if (href(finding.guideUrl)) lines.push(`${t('Official guidance', '公式の解説')}: ${href(finding.guideUrl)}`, '');
    }
  }
  return lines.join('\n');
}
export function renderHtml(report, { lang = 'en' } = {}) {
  const scan = currentScan(report), summary = reportSummary(report), t = (en, ja) => choose(lang, en, ja);
  const issueHtml = sections(report, lang).map(section => `<section><h2>${escapeHtml(section.label)} <span>${section.findings.length}</span></h2>${section.findings.length ? section.findings.map(finding => {
    const refs = evidence(finding, section.scan), check = section.scan.checks.find(c => c.requestedUrl === str(finding.targetUrl).split('#')[0]);
    return `<article><div class="issue-head"><span class="pill ${escapeHtml(finding.severity)}">${escapeHtml(priority(finding, lang))}</span><span>${escapeHtml(category(finding, lang))}</span><code>${escapeHtml(finding.rule)}</code></div><h3>${escapeHtml(local(finding, 'title', lang) || finding.rule)}</h3><p class="url">${urlHtml(finding.targetUrl)}</p><p>${escapeHtml(local(finding, 'detail', lang))}</p>${check ? `<p class="muted">HTTP ${escapeHtml(check.status ?? t('unconfirmed', '未確認'))} · ${escapeHtml(check.outcome)}${check.reason ? ' · ' + escapeHtml(check.reason) : ''}</p>` : ''}<div class="fix"><strong>${t('Suggested fix', '直し方')}</strong><p>${escapeHtml(local(finding, 'fix', lang))}</p></div>${refs.length ? refs.map(ref => `<details><summary>${escapeHtml(ref.text || ref.attribute || ref.tag || t('Source evidence', '根拠'))} · ${ref.line ? `${t('served HTML line', 'HTMLの行')} ${ref.line}` : t('source page', '該当ページ')}</summary><p class="url">${urlHtml(ref.sourceUrl || finding.sourceUrl)}</p>${ref.snippet ? `<pre><code>${escapeHtml(ref.snippet)}</code></pre>` : ''}</details>`).join('') : `<p>${t('Source', '該当ページ')}: ${urlHtml(finding.sourceUrl || section.scan.startUrl)}</p>`}${finding.relatedPages?.length ? `<details><summary>${t('Related pages', '関連ページ')} (${finding.relatedPages.length})</summary><ul>${finding.relatedPages.map(url => `<li class="url">${urlHtml(url)}</li>`).join('')}</ul></details>` : ''}${href(finding.guideUrl) ? `<p class="guide">${t('Official guidance', '公式の解説')}: ${urlHtml(finding.guideUrl)}</p>` : ''}</article>`;
  }).join('') : `<p class="muted">${t('None in this category.', '該当する指摘はありません。')}</p>`}</section>`).join('');
  const scope = t('HTTP responses and served HTML. SEO suggestions do not predict search ranking. JavaScript execution, Core Web Vitals, logins, forms, and completed purchases are not tested.', 'HTTP応答と配信されたHTMLを調べた結果です。SEOの指摘は検索順位の予測ではありません。JavaScriptの実行、Core Web Vitals、ログイン、フォーム送信、購入完了は検査していません。');
  return `<!doctype html><html lang="${lang === 'ja' ? 'ja' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><title>PageGate — ${escapeHtml(summaryTitle(report, lang))}</title><style>
  :root{font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#172032;background:#f4f6fa;line-height:1.7}*{box-sizing:border-box}body{margin:0}header{background:#14213a;color:#fff;padding:32px max(24px,calc((100% - 1080px)/2))}header b{font-size:24px;letter-spacing:-1px}header p{color:#c1cbe0;margin:6px 0}main{max-width:1128px;margin:32px auto;padding:0 24px}h1{font-size:32px;line-height:1.4}h2{margin-top:36px;font-size:23px}h2 span{color:#68748b;font-size:18px}h3{font-size:20px;margin:12px 0}a{color:#224cbd}p{margin:10px 0}.muted{color:#5e6d85}.summary{background:#fff;border:1px solid #dce2ec;border-radius:14px;padding:24px}.counts{display:flex;gap:24px;flex-wrap:wrap}.counts b{font-size:24px}.url,.guide{overflow-wrap:anywhere}article{background:white;border:1px solid #dce2ec;border-radius:12px;padding:24px;margin:16px 0;break-inside:avoid}.issue-head{display:flex;gap:12px;align-items:center;flex-wrap:wrap;font-size:13px}.pill{padding:3px 9px;border-radius:5px;font-size:13px;font-weight:700;background:#eef2f7}.error{background:#fff0ed;color:#b43624}.warning{background:#fff5d6;color:#795615}.fix{background:#edf3ff;padding:12px 16px;border-radius:8px;margin:18px 0}.fix p{margin:4px 0}details{border-top:1px solid #e6ebf3;padding-top:12px;margin-top:12px}summary{cursor:pointer;font-weight:600;overflow-wrap:anywhere}pre{padding:14px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f5f9;border-radius:6px;font-size:13px}.table-wrap{overflow:auto}table{width:100%;border-collapse:collapse;font-size:14px;background:white}th,td{text-align:left;padding:10px;border-bottom:1px solid #e3e8f0;overflow-wrap:anywhere;min-width:90px}td:first-child{max-width:500px}footer{color:#65728a;font-size:14px;margin:36px 0}@media print{body{background:white}header{background:white;color:#172032;padding:0}header p{color:#65728a}main{margin:16px 0;padding:0}article{break-inside:avoid}a{color:inherit}details::details-content{display:block}}@media(max-width:600px){h1{font-size:25px}article,.summary{padding:18px}main{padding:0 14px}td:first-child{max-width:180px}}</style><header><b>PageGate</b><p>${t('Website audit · portable report', 'サイト検査・改善候補の報告書')}</p></header><main><section class="summary"><h1>${escapeHtml(summaryTitle(report, lang))}</h1><p class="url">${urlHtml(scan.startUrl)}</p>${report.kind === 'comparison' ? `<p class="muted">${t('Baseline', '比較元')}: ${urlHtml(report.baseline.startUrl)}</p>` : ''}<div class="counts"><div><b>${scan.pages.length}</b> ${t('pages', 'ページ')}</div><div><b>${scan.checks.length}</b> ${t('URL records', 'URL')}</div><div><b>${summary.improvements}</b> ${t('improvements', '改善候補')}</div><div><b>${coverageComplete(report) ? t('Complete', '完了') : t('Incomplete', '一部未確認')}</b> ${t('chosen scope', '指定した検査範囲')}</div></div><p class="muted">${escapeHtml(scan.finishedAt)}. ${scope}</p>${scan.seoAudit ? `<p>${t('Pages evaluated for SEO', 'SEOを確認できたページ')}: ${scan.seoAudit.pagesEvaluated?.length ?? 0}</p>` : ''}${report.kind === 'comparison' ? `<p><strong>Baseline:</strong> ${report.baseline.coverage.complete ? 'complete' : 'incomplete'} · <strong>Current:</strong> ${scan.coverage.complete ? 'complete' : 'incomplete'}</p>${(report.baseline.coverage.notes || []).map(note => `<p class="muted">Baseline: ${escapeHtml(note)}</p>`).join('')}` : ''}${(scan.coverage.notes || []).map(note => `<p class="muted">Current: ${escapeHtml(note)}</p>`).join('')}</section>${issueHtml}<section><h2>${t('Pages checked', '検査したページ')}</h2><div class="table-wrap"><table><thead><tr><th>${t('Page', 'ページ')}</th><th>${t('Title', 'タイトル')}</th><th>HTTP</th><th>${t('HTML coverage', 'HTMLの取得')}</th><th>SEO</th></tr></thead><tbody>${scan.pages.map(page => `<tr><td>${urlHtml(page.url)}</td><td>${escapeHtml(page.title || '—')}</td><td>${escapeHtml(page.status ?? '—')}</td><td>${escapeHtml(page.parseState)}</td><td>${page.parseState === 'complete' && page.seo ? t('Evaluated', '確認済み') : t('Not evaluated', '未確認')}</td></tr>`).join('')}</tbody></table></div></section><footer>PageGate ${VERSION}. ${t('A completed scan describes the configured scope, not every website feature. External checks', '完了は指定範囲の検査完了を指し、サイト全機能の動作を保証するものではありません。外部URLの検査')}: ${scan.config.checkExternal ? t('enabled', 'あり') : t('disabled', 'なし')}.</footer></main></html>`;
}
