// Search Console performance evidence is a separate, browser-local input.
// It is never interpreted as PageGate crawl evidence or a Google index test.
export const GSC_MAX_BYTES = 2 * 1024 * 1024;
export const GSC_MAX_ROWS = 1000;
export const GSC_SEARCH_TYPES = Object.freeze(['web', 'image', 'video', 'news']);

export class GscEvidenceError extends Error {
  constructor(code, row = null) {
    super(code);
    this.name = 'GscEvidenceError';
    this.code = code;
    this.row = row;
  }
}
const fail = (code, row) => { throw new GscEvidenceError(code, row); };
function httpUrl(value) {
  if (typeof value !== 'string' || value.length > 8192 || /[\u0000-\u0020\u007f\\]/u.test(value) || !/^https?:\/\//iu.test(value)) return null;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password && !url.href.includes('\uFFFD') ? url : null;
  } catch { return null; }
}

function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseGscScope(input) {
  const property = String(input?.property ?? '').trim();
  if (!property || property.length > 8192) fail('property');
  let kind, propertyKey;
  if (/^sc-domain:/iu.test(property)) {
    const domain = property.slice(10);
    const url = httpUrl('https://' + domain + '/');
    if (!url || !/^[\p{L}\p{N}.-]+$/u.test(domain)
      || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(url.hostname)
      || /^(?:\d+\.){3}\d+$/u.test(url.hostname)) fail('property');
    kind = 'domain';
    propertyKey = url.hostname;
  } else {
    const url = httpUrl(property);
    if (!url || url.href.includes('?') || url.href.includes('#') || !url.pathname.endsWith('/')) fail('property');
    kind = 'prefix';
    propertyKey = url.href;
  }
  const { start, end, searchType, filterMode } = input;
  const filters = String(input.filters ?? '').trim();
  if (!isDate(start) || !isDate(end) || start > end) fail('dates');
  if (!GSC_SEARCH_TYPES.includes(searchType)) fail('searchType');
  if (!['all', 'filtered'].includes(filterMode) || filterMode === 'filtered' && (!filters || filters.length > 400)) fail('filters');
  return { kind, propertyKey, property: kind === 'domain' ? 'sc-domain:' + propertyKey : propertyKey,
    start, end, searchType, filterMode, filters: filterMode === 'filtered' ? filters : '' };
}

function containsUrl(scope, url) {
  return scope.kind === 'domain'
    ? url.hostname === scope.propertyKey || url.hostname.endsWith('.' + scope.propertyKey)
    : url.href.startsWith(scope.propertyKey);
}

// Bounded RFC 4180-style parser: honor CRLF, quoted fields/double quotes, and
// line breaks inside quoted fields. Never repair truncated or malformed rows.
function csvRecords(input) {
  if (typeof input !== 'string' || !input || input.length > GSC_MAX_BYTES) fail('size');
  const csv = input.replace(/^\uFEFF/u, '');
  if (/[\u0000\uFFFD]/u.test(csv)) fail('encoding');
  const rows = [];
  let fields = [], value = '', mode = 'start', line = 1, startLine = 1;
  const pushField = () => {
    fields.push(value);
    if (fields.length > 5) fail('columns', startLine);
    value = '';
    mode = 'start';
  };
  const pushRow = () => {
    pushField();
    if (fields.length !== 1 || fields[0].trim()) {
      if (rows.length >= GSC_MAX_ROWS + 1) fail('rowLimit');
      rows.push({ fields, line: startLine });
    }
    fields = [];
  };
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (mode === 'quote') {
      if (ch === '"') {
        if (csv[i + 1] === '"') { value += '"'; i++; }
        else mode = 'closed';
      } else if (ch === '\r' || ch === '\n') {
        if (ch === '\r' && csv[i + 1] === '\n') i++;
        value += '\n';
        line++;
      } else value += ch;
    } else if (ch === ',') pushField();
    else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && csv[i + 1] === '\n') i++;
      pushRow();
      startLine = ++line;
    } else if (mode === 'closed') fail('malformed', startLine);
    else if (ch === '"') {
      if (mode !== 'start') fail('malformed', startLine);
      mode = 'quote';
    } else {
      value += ch;
      mode = 'plain';
    }
    if (value.length > 8192) fail('columns', startLine);
  }
  if (mode === 'quote') fail('malformed', startLine);
  if (fields.length || value || mode !== 'start') pushRow();
  return rows;
}
const headings = new Map([
  ['top pages', 'url'], ['page', 'url'], ['pages', 'url'],
  ['上位のページ', 'url'], ['上位ページ', 'url'], ['ページ', 'url'],
  ['clicks', 'clicks'], ['クリック数', 'clicks'], ['クリック', 'clicks'],
  ['impressions', 'impressions'], ['表示回数', 'impressions'],
  ['ctr', 'ctr'], ['average ctr', 'ctr'], ['平均 ctr', 'ctr'],
  ['position', 'position'], ['average position', 'position'],
  ['掲載順位', 'position'], ['平均掲載順位', 'position'], ['平均順位', 'position'],
]);
const absent = /^(?:|--?|—|–|〜|~)$/u;
function count(raw, line) {
  const value = raw.trim();
  if (absent.test(value)) return null;
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/u.test(value)) fail('numbers', line);
  const parsed = Number(value.replaceAll(',', ''));
  if (!Number.isSafeInteger(parsed)) fail('numbers', line);
  return parsed;
}
function decimal(raw, field, line) {
  const value = raw.trim();
  if (absent.test(value)) return null;
  const format = field === 'ctr' ? /^\d+(?:\.\d+)?\s*%$/u : /^\d+(?:\.\d+)?$/u;
  if (!format.test(value)) fail('numbers', line);
  const parsed = Number(value.replace(/\s*%$/u, ''));
  if (!Number.isFinite(parsed) || field === 'ctr' && parsed > 100 || field === 'position' && parsed > 0 && parsed < 1) fail('numbers', line);
  // Zero is not a valid Search Console position. Exports can encode
  // unavailable cells as zero; leave it unknown instead of showing "rank 0".
  return field === 'position' && parsed === 0 ? null : parsed;
}

export function parseGscPages(input, scopeInput) {
  const scope = parseGscScope(scopeInput);
  const records = csvRecords(input);
  const keys = records[0]?.fields.map(value => headings.get(value.trim().normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ')));
  if (!keys || keys.length !== 5 || keys.some(key => !key) || new Set(keys).size !== 5) fail('header');
  const seen = new Set();
  const rows = records.slice(1).map(({ fields, line }) => {
    if (fields.length !== 5) fail('columns', line);
    const raw = Object.fromEntries(keys.map((key, i) => [key, fields[i]]));
    const url = httpUrl(raw.url.trim());
    if (!url) fail('url', line);
    if (!containsUrl(scope, url)) fail('crossProperty', line);
    if (seen.has(url.href)) fail('duplicate', line);
    seen.add(url.href);
    return { url: url.href, line, clicks: count(raw.clicks, line), impressions: count(raw.impressions, line),
      ctr: decimal(raw.ctr, 'ctr', line), position: decimal(raw.position, 'position', line) };
  });
  return { scope, rows, atRowLimit: rows.length === GSC_MAX_ROWS };
}

// Match the exact serialized URL only: never remove parameters, infer a
// canonical, normalize a trailing slash, or map preview paths to production.
export function joinGscPages(rows, scan) {
  if (!scan) return rows.map(row => ({ ...row, tech: null }));
  const joins = new Map(rows.map(row => [row.url, null]));
  const offer = (candidate, tech) => {
    if (typeof candidate !== 'string' || !joins.has(candidate) || joins.get(candidate) !== null) return;
    joins.set(candidate, tech);
  };
  // The requested route takes precedence over an observation via redirect.
  for (const page of scan.pages ?? []) {
    if (!joins.has(page.url)) continue;
    offer(page.url, { source: 'page', status: page.status, parseState: page.parseState,
      redirected: Boolean(page.finalUrl && page.finalUrl !== page.url) });
  }
  for (const check of scan.checks ?? []) {
    if (!joins.has(check.requestedUrl) || check.outcome === 'skipped') continue;
    offer(check.requestedUrl, { source: 'response', status: check.status, parseState: null,
      redirected: Boolean(check.finalUrl && check.finalUrl !== check.requestedUrl) });
  }
  for (const page of scan.pages ?? []) {
    if (page.parseState !== 'complete' || !page.finalUrl || page.url === page.finalUrl || !joins.has(page.finalUrl)) continue;
    offer(page.finalUrl, { source: 'final', status: page.status, parseState: page.parseState, redirected: false });
  }
  return rows.map(row => ({ ...row, tech: joins.get(row.url) }));
}
