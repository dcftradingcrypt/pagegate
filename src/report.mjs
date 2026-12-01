const MAX_ITEMS = 150000;
export const VERSION = '0.1.0';
export const GROUPS = ['added', 'existing', 'resolved', 'notRechecked'];
const labels = { added: 'New problems', existing: 'Still present', resolved: 'Confirmed resolved', notRechecked: 'Not rechecked' };
export function validateReport(value) {
  function scan(r) {
    if (!r || r.schemaVersion !== 1 || r.kind !== 'scan' || typeof r.startUrl !== 'string' || !r.coverage || !r.config) throw new Error('Expected a PageGate v1 scan report.');
    for (const k of ['pages', 'checks', 'references', 'findings']) if (!Array.isArray(r[k]) || r[k].length > MAX_ITEMS) throw new Error(`Invalid report array: ${k}`);
    if (typeof r.coverage.complete !== 'boolean') throw new Error('Report coverage is missing.');
    for (const page of r.pages) if (!page || typeof page.url !== 'string' || typeof page.parseState !== 'string') throw new Error('Invalid page record.');
    for (const ref of r.references) if (!ref || typeof ref.id !== 'string' || typeof ref.sourceUrl !== 'string' || typeof ref.targetUrl !== 'string') throw new Error('Invalid link reference.');
    for (const check of r.checks) if (!check || typeof check.requestedUrl !== 'string' || !['ok','broken','unverified','skipped'].includes(check.outcome)) throw new Error('Invalid HTTP check.');
    for (const f of r.findings) finding(f);
  }
  function finding(f) { if (!f || typeof f.stableKey !== 'string' || typeof f.rule !== 'string' || !['error','warning','info'].includes(f.severity) || !Array.isArray(f.evidenceIds)) throw new Error('Invalid finding.'); }
  if (value?.kind === 'comparison' && value.schemaVersion === 1) {
    scan(value.baseline); scan(value.current);
    for (const k of GROUPS) { if (!Array.isArray(value.delta?.[k]) || value.delta[k].length > MAX_ITEMS) throw new Error(`Invalid comparison group: ${k}`); value.delta[k].forEach(finding); }
  } else scan(value);
  return value;
}
export function currentScan(report) { return report.kind === 'comparison' ? report.current : report; }
export function coverageComplete(report) { return currentScan(report).coverage.complete && (report.kind !== 'comparison' || report.baseline.coverage.complete); }
export function findingsForGate(report) { return report.kind === 'comparison' ? report.delta.added : report.findings; }
export function gateExitCode(report) {
  if (findingsForGate(report).some(f => f.severity === 'error')) return 1;
  const s = currentScan(report);
  if (!s.coverage.complete || s.coverage.unverified > 0 || (report.kind === 'comparison' && (!report.baseline.coverage.complete || report.delta.notRechecked.length))) return 2;
  return 0;
}
export function reportSummary(report) {
  const s = currentScan(report), target = findingsForGate(report), errors = target.filter(f => f.severity === 'error').length;
  const code = gateExitCode(report);
  return { errors, pages: s.pages.length, checks: s.checks.length, complete: coverageComplete(report), exitCode: code,
    title: errors ? `${errors} ${report.kind === 'comparison' ? 'new ' : ''}problem${errors === 1 ? '' : 's'} need attention` : code === 2 ? 'Checks are incomplete' : report.kind === 'comparison' ? 'No new confirmed errors' : 'No confirmed errors in the checked scope' };
}
const str = v => String(v ?? '');
export function escapeHtml(value) { return str(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function safeHref(value) { try { const u = new URL(value); return ['https:','http:'].includes(u.protocol) && !u.username && !u.password ? escapeHtml(u.href) : ''; } catch { return ''; } }
function urlHtml(url) { const href = safeHref(url); return href ? `<a href="${href}" rel="noopener noreferrer">${escapeHtml(url)}</a>` : escapeHtml(url); }
function evidence(finding, scan) { const ids = new Set(finding.evidenceIds); return scan.references.filter(r => ids.has(r.id)); }
function sections(report) { return report.kind === 'comparison' ? GROUPS.map(k => ({label:labels[k], findings:report.delta[k],scan:['resolved','notRechecked'].includes(k)?report.baseline:report.current})) : [{label:'Problems found',findings:report.findings,scan:report}]; }
function inline(v) { const value = str(v).replace(/\s+/g, ' '), fence = '`'.repeat(Math.max(1, ...(value.match(/`+/g)||[]).map(s=>s.length+1))); return `${fence} ${value} ${fence}`; }
function codeblock(v) { const value=str(v), fence='`'.repeat(Math.max(3,...(value.match(/`+/g)||[]).map(s=>s.length+1))); return `${fence}html\n${value}\n${fence}`; }
export function renderMarkdown(report) {
  const s = currentScan(report), summary = reportSummary(report);
  const lines = ['# PageGate release check', '', `**${summary.title}.**`, '', `Current site: ${inline(s.startUrl)}`, `Checked: ${inline(s.finishedAt)}`, `${s.pages.length} page records · ${s.checks.length} destination checks · ${s.coverage.complete ? 'chosen scope completed' : 'incomplete scope'}`, '', 'Scope: HTTP responses and served HTML. JavaScript execution, logins, forms, and completed purchases are not tested.', ''];
  if(report.kind === 'comparison') {
    lines.push(`Baseline: ${inline(report.baseline.startUrl)}`, `Baseline coverage: ${report.baseline.coverage.complete?'complete':'incomplete'}; current coverage: ${s.coverage.complete?'complete':'incomplete'}.`, '');
    for(const note of report.baseline.coverage.notes||[]) lines.push(`Baseline coverage note: ${inline(note)}`);
  }
  for (const note of s.coverage.notes||[]) lines.push(`Current coverage note: ${inline(note)}`);
  for (const section of sections(report)) {
    lines.push('', `## ${section.label} (${section.findings.length})`, '');
    if(!section.findings.length) lines.push('None in this category.', '');
    for(const f of section.findings) {
      lines.push(`### ${str(f.title||f.rule).replace(/[\r\n]/g,' ')}`, '', `Rule: ${inline(f.rule)} · Severity: ${inline(f.severity)}`, `Target: ${inline(f.targetUrl)}`, '', str(f.detail), '', `Suggested fix: ${str(f.fix)}`, '');
      const refs=evidence(f,section.scan);
      if(!refs.length) lines.push(`Source: ${inline(f.sourceUrl||section.scan.startUrl)}`, '');
      for(const r of refs) lines.push(`Source: ${inline(r.sourceUrl)}${r.line ? ` · served HTML line ${r.line}, column ${r.column||1}` : ''}`, `Text: ${inline(r.text||r.attribute)}`, codeblock(r.snippet), '');
    }
  }
  return lines.join('\n');
}
export function renderHtml(report) {
  const s=currentScan(report), summary=reportSummary(report);
  const issueHtml = sections(report).map(section => `<section><h2>${escapeHtml(section.label)} <span>${section.findings.length}</span></h2>${section.findings.length ? section.findings.map(f=>{
    const refs=evidence(f,section.scan), check=section.scan.checks.find(c=>c.requestedUrl===str(f.targetUrl).split('#')[0]);
    return `<article><div class="issue-head"><span class="pill ${escapeHtml(f.severity)}">${escapeHtml(f.severity)}</span><code>${escapeHtml(f.rule)}</code></div><h3>${escapeHtml(f.title||f.rule)}</h3><p class="url">${urlHtml(f.targetUrl)}</p><p>${escapeHtml(f.detail)}</p>${check?`<p class="muted">HTTP ${escapeHtml(check.status??'unconfirmed')} · ${escapeHtml(check.outcome)}${check.reason?' · '+escapeHtml(check.reason):''}</p>`:''}<div class="fix"><strong>Suggested fix</strong><p>${escapeHtml(f.fix)}</p></div>${refs.length ? refs.map(r=>`<details open><summary>${escapeHtml(r.text||r.attribute||'Reference')} · ${r.line ? `served HTML line ${r.line}` : 'source page'}</summary><p class="url">${urlHtml(r.sourceUrl)}</p><pre><code>${escapeHtml(r.snippet)}</code></pre></details>`).join('') : `<p>Source: ${urlHtml(f.sourceUrl||section.scan.startUrl)}</p>`}</article>`;
  }).join(''):'<p class="muted">None in this category.</p>'}</section>`).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><title>PageGate — ${escapeHtml(summary.title)}</title><style>
  :root{font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#172032;background:#f4f6fa;line-height:1.6}*{box-sizing:border-box}body{margin:0}header{background:#14213a;color:#fff;padding:32px max(24px,calc((100% - 1080px)/2))}header b{font-size:24px;letter-spacing:-1px}header p{color:#c1cbe0;margin:6px 0}main{max-width:1128px;margin:32px auto;padding:0 24px}h1{font-size:34px;line-height:1.2;letter-spacing:-1px}h2{margin-top:36px;font-size:23px}h2 span{color:#68748b;font-size:18px}h3{font-size:20px;margin:12px 0}a{color:#224cbd}p{margin:10px 0}.muted{color:#5e6d85}.summary{background:#fff;border:1px solid #dce2ec;border-radius:14px;padding:24px}.counts{display:flex;gap:24px;flex-wrap:wrap}.counts b{font-size:24px}.url{overflow-wrap:anywhere}article{background:white;border:1px solid #dce2ec;border-radius:12px;padding:24px;margin:16px 0;break-inside:avoid}.issue-head{display:flex;gap:12px;align-items:center}.pill{padding:3px 9px;border-radius:5px;font-size:13px;font-weight:700;background:#eef2f7}.error{background:#fff0ed;color:#b43624}.warning{background:#fff5d6;color:#795615}.fix{background:#edf3ff;padding:12px 16px;border-radius:8px;margin:18px 0}.fix p{margin:4px 0}details{border-top:1px solid #e6ebf3;padding-top:12px;margin-top:12px}summary{cursor:pointer;font-weight:600}pre{padding:14px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;background:#f3f5f9;border-radius:6px;font-size:13px}table{width:100%;border-collapse:collapse;font-size:14px;background:white}th,td{text-align:left;padding:10px;border-bottom:1px solid #e3e8f0;overflow-wrap:anywhere}td:first-child{max-width:500px}footer{color:#65728a;font-size:14px;margin:36px 0}@media print{body{background:white}header{background:white;color:#172032;padding:0}header p{color:#65728a}main{margin:16px 0;padding:0}article{break-inside:avoid}a{color:inherit}}@media(max-width:600px){h1{font-size:27px}article,.summary{padding:18px}main{padding:0 14px}td:first-child{max-width:180px}}</style><header><b>PageGate</b><p>Website release check · portable report</p></header><main><section class="summary"><h1>${escapeHtml(summary.title)}</h1><p class="url">${urlHtml(s.startUrl)}</p>${report.kind==='comparison'?`<p class="muted">Baseline: ${urlHtml(report.baseline.startUrl)}</p>`:''}<div class="counts"><div><b>${s.pages.length}</b> pages</div><div><b>${s.checks.length}</b> destination checks</div><div><b>${coverageComplete(report)?'Complete':'Incomplete'}</b> chosen scope</div></div><p class="muted">${escapeHtml(s.finishedAt)}. HTTP responses and served HTML; no JavaScript execution or form submission.</p>${report.kind==='comparison'?`<p><strong>Baseline:</strong> ${report.baseline.coverage.complete?'complete':'incomplete'} · <strong>Current:</strong> ${s.coverage.complete?'complete':'incomplete'}</p>${(report.baseline.coverage.notes||[]).map(n=>`<p class="muted">Baseline: ${escapeHtml(n)}</p>`).join('')}`:''}${(s.coverage.notes||[]).map(n=>`<p class="muted">Current: ${escapeHtml(n)}</p>`).join('')}</section>${issueHtml}<section><h2>Pages checked</h2><table><thead><tr><th>Page</th><th>HTTP</th><th>HTML coverage</th></tr></thead><tbody>${s.pages.map(p=>`<tr><td>${urlHtml(p.url)}</td><td>${escapeHtml(p.status??'—')}</td><td>${escapeHtml(p.parseState)}</td></tr>`).join('')}</tbody></table></section><footer>Generated by PageGate ${VERSION}. A completed check is evidence about this scan's scope, not proof that every website feature works. External checks ${s.config.checkExternal?'enabled':'disabled'}.</footer></main></html>`;
}
