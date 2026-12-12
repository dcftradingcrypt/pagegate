import { GSC_MAX_BYTES, GscEvidenceError, parseGscPages, joinGscPages } from './gsc-evidence.js';

const PAGE_SIZE = 25;

export const gscStrings = {
  en: {
    gscTitle: 'Google Search evidence', gscSummary: 'Compare exported traffic with the current check without mixing the results',
    gscHelp: 'In Search Console, open Search results, select a single period, then export as CSV. Extract the Pages CSV from the downloaded ZIP. Import only that file, in English or Japanese.',
    gscPrivacy: 'Files stay in this tab. Nothing is sent to Google or PageGate servers, saved in history, or included in exports.',
    gscProperty: 'Search Console property', gscPropertyHelp: 'Copy the URL prefix, including its protocol and a trailing slash, or enter sc-domain:example.com',
    gscFrom: 'Start date', gscThrough: 'End date', gscSearchType: 'Search type', gscSearchPick: 'Select search type',
    gscWeb: 'Web', gscImage: 'Image', gscVideo: 'Video', gscNews: 'News',
    gscFilters: 'Export filters', gscFilterPick: 'Select filters', gscFilterAll: 'No additional filters', gscFilterSome: 'Filters applied',
    gscFilterDetails: 'Filters used', gscFilterExample: 'For example, country: Japan; query contains: subtitle',
    gscMetaHelp: 'Use the dates and filters shown in Search Console. The selected Pages CSV does not carry these settings.',
    gscFile: 'Pages CSV', gscLoad: 'Read CSV', gscClear: 'Clear imported evidence', gscReading: 'Reading the file…',
    gscLoadingError: 'Could not read the file', gscDone: 'Search Console evidence loaded', gscCleared: 'Search Console evidence cleared',
    gscSource: 'Imported file', gscScope: 'Scope entered at import', gscRange: 'Period (Pacific time)',
    gscLimit: 'The export has 1,000 rows. Other URLs may not be included.',
    gscCaveat: 'This is a historical Search Console export, not a live index check. A missing row does not mean zero traffic or an unindexed page. Filters, privacy and export limits can omit data. The export can also show unavailable values as zero.',
    gscTechnicalHint: 'Only exact URLs are matched to the displayed PageGate check. Current technical results can differ from the export period. No PageGate totals or findings were changed.',
    gscNoScan: 'No PageGate check is open. Google data is still available below.',
    gscForScan: 'Displayed PageGate check', gscNoMatch: 'No exact URLs match the displayed PageGate check',
    gscMatches: '{count} exact URLs match the displayed PageGate check',
    gscSearchRows: 'Filter imported URLs', gscTableName: 'Imported Search Console page rows',
    gscUrl: 'Page URL', gscClicks: 'Clicks', gscImpressions: 'Impressions', gscCtr: 'CTR', gscPosition: 'Avg. position',
    gscTechnical: 'PageGate evidence', gscRow: 'CSV row {line}', gscUnknown: 'Not recorded',
    gscUnmatched: 'Not in this check', gscHttpUnrecorded: 'Response not recorded', gscHtmlComplete: 'HTML read',
    gscHtmlTruncated: 'HTML truncated', gscHtmlUnavailable: 'HTML not read', gscHtmlNonHtml: 'Not HTML',
    gscTechnicalFinal: 'Reached via redirect', gscTechnicalRedirected: 'Final response after redirect', gscResponseOnly: 'Response only',
    gscNoRows: 'This file has no page rows. Check the export settings if you expected data.',
    gscNoRowsFilter: 'No imported URLs match the filter.',
    gscRowsOf: 'Rows {start}–{end} of {filtered} shown ({total} in file)',
    gscPrev: 'Previous rows', gscNext: 'Next rows',
    gscErr_size: 'Select a nonempty CSV file of at most 2 MB',
    gscErr_encoding: 'This CSV is not UTF-8. Export CSV again from Search Console.',
    gscErr_property: 'Enter a valid URL-prefix property or a domain property as sc-domain:example.com',
    gscErr_dates: 'Enter a valid start and end date in order',
    gscErr_searchType: 'Select the search type used for this export',
    gscErr_filters: 'Record the filters used for this export',
    gscErr_header: 'Use the Pages CSV with URL, clicks, impressions, CTR and position. Comparison exports and other report types are not supported.',
    gscErr_columns: 'The CSV row does not match the five expected columns',
    gscErr_malformed: 'Unclosed or misplaced quotes in the CSV',
    gscErr_numbers: 'A metric is not in the expected numeric format',
    gscErr_url: 'The page URL is not a valid HTTP or HTTPS URL',
    gscErr_crossProperty: 'A page URL is outside the entered Search Console property',
    gscErr_duplicate: 'The same page URL appears more than once. Import one period and one Pages CSV.',
    gscErr_rowLimit: 'More than 1,000 page rows. Import one standard Pages CSV export.',
  },
  ja: {
    gscTitle: 'Google検索の実績', gscSummary: 'Search Consoleの実績と、PageGateで確認したページを見比べる',
    gscHelp: 'Search Consoleの「検索結果」で期間を1つ選び、CSVでエクスポートします。ダウンロードしたZIPを展開し、「ページ」のCSVだけを選んでください。日本語・英語に対応しています。',
    gscPrivacy: 'このタブ内で読み込みます。外部へ送信せず、検査履歴や書き出すレポートにも含めません。',
    gscProperty: 'Search Consoleのプロパティ', gscPropertyHelp: 'URLプレフィックスは http(s):// と末尾の / を含めます。ドメインなら sc-domain:example.com と入力します。',
    gscFrom: '開始日', gscThrough: '終了日', gscSearchType: '検索タイプ', gscSearchPick: '検索タイプを選ぶ',
    gscWeb: 'ウェブ', gscImage: '画像', gscVideo: '動画', gscNews: 'ニュース',
    gscFilters: '書き出し時の絞り込み', gscFilterPick: '絞り込みを選ぶ', gscFilterAll: '追加の絞り込みなし', gscFilterSome: '絞り込みあり',
    gscFilterDetails: '使った絞り込み条件', gscFilterExample: '例：国＝日本、クエリに「字幕」を含む',
    gscMetaHelp: 'ページのCSVにはこの情報が含まれないため、Search Consoleで選んだ条件を入力します。',
    gscFile: 'ページのCSV', gscLoad: 'CSVを読み込む', gscClear: '読み込んだ実績を消す', gscReading: 'ファイルを読み込んでいます…',
    gscLoadingError: 'ファイルを読み込めませんでした', gscDone: '検索実績を読み込みました', gscCleared: '読み込んだ実績を消しました',
    gscSource: '読み込んだファイル', gscScope: '読み込み時に指定した条件', gscRange: '期間（米国太平洋時間）',
    gscLimit: '1,000行の上限に達しています。このファイルに含まれないURLがある場合があります。',
    gscCaveat: '過去の検索実績です。Googleへの登録状況を調べる機能ではありません。行がないだけでは流入ゼロ・未登録とは言えません。絞り込み、プライバシー保護、書き出し上限で行が省かれる場合があり、取得できない値がCSVで0になることもあります。',
    gscTechnicalHint: '今表示しているPageGateの検査結果と、URLが完全に一致したものだけを照合します。検査日と実績の期間は異なる場合があります。検査の件数や指摘は変わりません。',
    gscNoScan: 'PageGateの検査結果は開かれていません。検索実績は下に表示します。',
    gscForScan: '表示中のPageGate検査', gscNoMatch: '表示中のPageGate検査と一致するURLはありません',
    gscMatches: '表示中のPageGate検査と一致したURL：{count}件',
    gscSearchRows: '読み込んだURLを絞り込む', gscTableName: 'Search Consoleから読み込んだページの行',
    gscUrl: 'ページURL', gscClicks: 'クリック数', gscImpressions: '表示回数', gscCtr: 'CTR', gscPosition: '平均掲載順位',
    gscTechnical: 'PageGateの検査記録', gscRow: 'CSVの{line}行目', gscUnknown: '記録なし',
    gscUnmatched: 'この検査では記録なし', gscHttpUnrecorded: '応答の記録なし', gscHtmlComplete: 'HTMLを確認',
    gscHtmlTruncated: 'HTMLは途中まで', gscHtmlUnavailable: 'HTMLは未確認', gscHtmlNonHtml: 'HTML以外',
    gscTechnicalFinal: '転送先として取得', gscTechnicalRedirected: '転送後の応答', gscResponseOnly: '応答のみ',
    gscNoRows: 'ファイルにページの行がありません。実績があるはずなら書き出し条件を確認してください。',
    gscNoRowsFilter: '絞り込みに一致するURLはありません。',
    gscRowsOf: '{filtered}行中 {start}〜{end}行を表示（読み込んだファイル：{total}行）',
    gscPrev: '前の行へ', gscNext: '次の行へ',
    gscErr_size: '空でない2 MB以下のCSVを選んでください',
    gscErr_encoding: 'UTF-8のCSVではありません。Search Consoleからもう一度CSVで書き出してください。',
    gscErr_property: '正しいURLプレフィックスか、sc-domain:example.com の形式で入力してください',
    gscErr_dates: '開始日と終了日を正しい順で入力してください',
    gscErr_searchType: '書き出しに使った検索タイプを選んでください',
    gscErr_filters: '書き出しに使った絞り込み条件を入力してください',
    gscErr_header: 'URL・クリック数・表示回数・CTR・掲載順位が入った「ページ」のCSVを選んでください。期間比較や他のレポートは読み込めません。',
    gscErr_columns: 'CSVの行が、想定する5列に合いません',
    gscErr_malformed: 'CSVの引用符が閉じていないか、位置が正しくありません',
    gscErr_numbers: '数値の形式を読み取れません',
    gscErr_url: 'HTTPまたはHTTPSのページURLを読み取れません',
    gscErr_crossProperty: '指定したプロパティの範囲外のURLが入っています',
    gscErr_duplicate: '同じページURLが複数行にあります。期間を1つ選び、「ページ」のCSVを1つだけ読み込んでください。',
    gscErr_rowLimit: 'ページが1,000行を超えています。Search Consoleの通常の書き出しファイルを1つ選んでください。',
  }
};

export function mountGscPanel(panel, { t, getScan, getLanguage }) {
  const $ = selector => panel.querySelector(selector);
  const form = $('#gsc-form');
  const field = name => form.elements.namedItem(name);
  const read = $('#gsc-submit');
  const output = $('#gsc-output');
  const errorBox = $('#gsc-error');
  const status = $('#gsc-status');
  const body = $('#gsc-data');
  const table = $('#gsc-table');
  const previous = $('#gsc-prev'), next = $('#gsc-next');
  let evidence = null, error = null, announcement = '', page = 0, busy = false, cachedScan, cachedJoin;
  let destroyed = 0;

  const num = (n, max = 0) => new Intl.NumberFormat(getLanguage() === 'ja' ? 'ja-JP' : 'en-US', { maximumFractionDigits: max }).format(n);
  const item = (node, text) => { const el = document.createElement(node); el.textContent = text; return el; };
  function techText(tech) {
    if (!tech) return t('gscUnmatched');
    const bits = [Number.isInteger(tech.status) ? `HTTP ${tech.status}` : t('gscHttpUnrecorded')];
    if (tech.source === 'final') bits.push(t('gscTechnicalFinal'));
    if (tech.redirected) bits.push(t('gscTechnicalRedirected'));
    bits.push(t(tech.source === 'response' ? 'gscResponseOnly'
      : ({ complete: 'gscHtmlComplete', truncated: 'gscHtmlTruncated', 'not-html': 'gscHtmlNonHtml', nonHtml: 'gscHtmlNonHtml' }[tech.parseState] ?? 'gscHtmlUnavailable')));
    return bits.join(' · ');
  }
  function joined() {
    const scan = getScan();
    if (!cachedJoin || scan !== cachedScan) {
      cachedScan = scan;
      cachedJoin = joinGscPages(evidence.rows, scan);
    }
    return cachedJoin;
  }
  function renderRows() {
    const rows = joined();
    const query = $('#gsc-row-filter').value.trim().toLowerCase();
    const filtered = query ? rows.filter(row => row.url.toLowerCase().includes(query)) : rows;
    page = Math.min(page, Math.max(0, Math.ceil(filtered.length / PAGE_SIZE) - 1));
    const offset = page * PAGE_SIZE, visible = filtered.slice(offset, offset + PAGE_SIZE);
    body.replaceChildren(...visible.map(row => {
      const tr = document.createElement('tr');
      const url = item('th', row.url); url.scope = 'row'; url.className = 'gsc-page-url';
      url.append(item('small', t('gscRow', { line: row.line })));
      const td = (text) => item('td', text);
      const format = (value, decimals, suffix = '') => value === null ? '—' : num(value, decimals) + suffix;
      tr.append(url, td(format(row.clicks, 0)), td(format(row.impressions, 0)), td(format(row.ctr, 8, '%')),
        td(format(row.position, 8)), td(techText(row.tech)));
      [row.clicks, row.impressions, row.ctr, row.position].forEach((value, i) => {
        if (value === null) tr.children[i + 1].setAttribute('aria-label', t('gscUnknown'));
      });
      return tr;
    }));
    $('#gsc-row-count').textContent = visible.length ? t('gscRowsOf', { start: num(offset + 1), end: num(offset + visible.length), filtered: num(filtered.length), total: num(rows.length) })
      : t(rows.length ? 'gscNoRowsFilter' : 'gscNoRows');
    table.hidden = visible.length === 0;
    previous.disabled = page === 0;
    next.disabled = offset + PAGE_SIZE >= filtered.length;
    $('#gsc-page-buttons').hidden = filtered.length <= PAGE_SIZE;
  }
  function render() {
    read.disabled = busy;
    status.textContent = busy ? t('gscReading') : announcement ? t(announcement) : '';
    errorBox.hidden = !error;
    errorBox.textContent = error ? [t(error.code), error.row ? t('gscRow', { line: error.row }) : ''].filter(Boolean).join(' · ') : '';
    output.hidden = !evidence;
    if (!evidence) {
      body.replaceChildren();
      $('#gsc-file-label').textContent = '';
      $('#gsc-scope').textContent = '';
      $('#gsc-scan-label').textContent = '';
      $('#gsc-joins').textContent = '';
      $('#gsc-row-count').textContent = '';
      return;
    }
    const s = evidence.scope;
    $('#gsc-file-label').textContent = evidence.file;
    $('#gsc-scope').textContent = [s.property, `${t('gscRange')}: ${s.start} → ${s.end}`,
      t({ web: 'gscWeb', image: 'gscImage', video: 'gscVideo', news: 'gscNews' }[s.searchType]),
      s.filterMode === 'all' ? t('gscFilterAll') : s.filters].join(' · ');
    $('#gsc-limit').hidden = !evidence.atRowLimit;
    const scan = getScan();
    const observedAt = scan?.finishedAt || scan?.startedAt;
    $('#gsc-scan-label').textContent = scan ? [t('gscForScan'), scan.startUrl, typeof observedAt === 'string' ? observedAt : ''].filter(Boolean).join(' · ') : t('gscNoScan');
    const matches = joined().filter(row => row.tech !== null).length;
    $('#gsc-joins').textContent = !scan ? '' : matches ? t('gscMatches', { count: num(matches) }) : t('gscNoMatch');
    renderRows();
  }

  field('filterMode').addEventListener('change', () => {
    const required = field('filterMode').value === 'filtered';
    $('#gsc-filter-details').hidden = !required;
    field('filters').required = required;
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const input = Object.fromEntries(new FormData(form));
    const file = input.file;
    const generation = destroyed;
    busy = true;
    announcement = '';
    error = null;
    render();
    try {
      if (!(file instanceof File) || !file.size || file.size > GSC_MAX_BYTES) throw new GscEvidenceError('size');
      let csv;
      try { csv = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()); }
      catch { throw new GscEvidenceError('encoding'); }
      const parsed = parseGscPages(csv, input);
      if (generation !== destroyed) return;
      evidence = { ...parsed, file: file.name };
      cachedJoin = undefined;
      page = 0;
      $('#gsc-row-filter').value = '';
      announcement = 'gscDone';
    } catch (cause) {
      if (generation === destroyed) error = cause instanceof GscEvidenceError
        ? { code: 'gscErr_' + cause.code, row: cause.row } : { code: 'gscLoadingError' };
    } finally {
      if (generation === destroyed) { busy = false; render(); }
    }
  });
  $('#gsc-clear').addEventListener('click', () => {
    destroyed++;
    evidence = null; error = null; cachedJoin = undefined; cachedScan = undefined; busy = false; page = 0;
    form.reset(); $('#gsc-filter-details').hidden = true; field('filters').required = false;
    $('#gsc-row-filter').value = '';
    announcement = 'gscCleared';
    render();
    field('property').focus();
  });
  $('#gsc-row-filter').addEventListener('input', () => { page = 0; if (evidence) renderRows(); });
  previous.addEventListener('click', () => { page--; if (evidence) renderRows(); });
  next.addEventListener('click', () => { page++; if (evidence) renderRows(); });

  return { render };
}
