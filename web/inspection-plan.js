// Compatibility readers for the retired 0.6.13 representative inspection.
// The classifier remains here only to validate and explain old saved evidence.
// New executions audit each distinct HTML URL; URL shape cannot prove SEO state.
const STRATEGY = 'section-and-url-patterns';
const LOCALES = new Set([
  'ar', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fa', 'fi',
  'fil', 'fr', 'he', 'hi', 'hr', 'hu', 'id', 'is', 'it', 'ja', 'ko', 'lt', 'lv',
  'ms', 'nb', 'nl', 'nn', 'no', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sr', 'sv',
  'ta', 'th', 'tr', 'uk', 'ur', 'vi', 'zh',
  'en-us', 'en-gb', 'en-au', 'en-ca', 'es-es', 'es-mx', 'es-419', 'fr-ca',
  'fr-fr', 'de-de', 'de-at', 'pt-br', 'pt-pt', 'zh-cn', 'zh-tw', 'zh-hk',
  'zh-hans', 'zh-hant', 'ko-kr', 'ja-jp',
]);
const RESOURCE_EXTENSION = /\.(?:avif|bmp|gif|ico|jpe?g|png|svg|tiff?|webp|heic|heif|css|[cm]?js|map|json|webmanifest|xml|rss|atom|txt|csv|tsv|pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|epub|zip|gz|tgz|bz2|xz|tar|rar|7z|dmg|exe|msi|apk|wasm|woff2?|ttf|otf|eot|mp3|mp4|m4a|m4v|mov|webm|ogg|ogv|wav|flac|avi|mpeg|mpg)$/iu;
const UUID = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/iu;
const HEX_ID = /^[a-f\d]{16,}$/iu;
const ID = /^(?:\d+|[a-z_]*\d[a-z\d_-]*|[a-z\d]+[_-]\d[a-z\d_-]*)$/iu;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = message => { throw new Error(`Inspection plan: ${message}`); };
const validatedGroups = new WeakSet();
function immutableGroup(group) {
  Object.freeze(group.selected);
  Object.freeze(group);
  validatedGroups.add(group);
  return group;
}

function httpUrl(value) {
  if (typeof value !== 'string') fail('a URL must be a string.');
  let url;
  try { url = new URL(value); } catch { fail('a complete HTTP URL is required.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) fail('a public HTTP URL without credentials is required.');
  url.hash = '';
  return url;
}

function pathScope(value, label) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || /[?#\\]/u.test(value)) fail(`invalid ${label}.`);
  const normalized = new URL(value, 'https://inspection.example').pathname;
  if (normalized !== value) fail(`${label} must be a normalized URL path.`);
  return value.endsWith('/') ? value : `${value}/`;
}

function focusPath(value) {
  if (value === null) return null;
  const path = pathScope(value, 'focus path');
  return path === '/' ? null : path;
}

function languagePath(pathname) {
  const first = pathname.split('/')[1] || '', language = first.toLowerCase();
  if (!LOCALES.has(language)) return { language: 'default', pathname };
  return { language, pathname: pathname.slice(first.length + 1) || '/' };
}

function inside(pathname, scope) {
  return pathname === scope.slice(0, -1) || pathname.startsWith(scope);
}

export function normalizeInspectionMode(value) {
  if (value === undefined || value === null || value === 'full') return 'full';
  // Old saved settings must not reactivate sampling after an update.
  if (value === 'diagnostic') return 'full';
  fail('mode must be full or diagnostic.');
}

export function createInspectionPolicy(startUrl, basePath = '/') {
  const url = httpUrl(startUrl), scope = pathScope(basePath, 'crawl path');
  if (!inside(url.pathname, scope)) fail('the entry URL is outside the crawl path.');
  let { pathname } = languagePath(url.pathname);
  // A file-shaped entry points to its containing section. A directory entry
  // such as /blog is the section itself, even without the final slash.
  if (!pathname.endsWith('/') && /\.[^./]+$/u.test(pathname)) pathname = pathname.slice(0, pathname.lastIndexOf('/') + 1);
  return { version: 1, mode: 'diagnostic', focusPath: focusPath(pathname), strategy: STRATEGY };
}

export function validateInspectionPolicy(value) {
  if (value === undefined || value === null) return null;
  if (!isRecord(value) || value.version !== 1 || value.mode !== 'diagnostic' || value.strategy !== STRATEGY || !Object.hasOwn(value, 'focusPath')) fail('invalid diagnostic policy.');
  return { version: 1, mode: 'diagnostic', focusPath: focusPath(value.focusPath), strategy: STRATEGY };
}

function pathPattern(pathname) {
  let changed = false;
  const pattern = pathname.split('/').map(segment => {
    // Percent escapes may encode significant path characters. Do not infer an
    // ID by treating their hexadecimal digits as an item number.
    if (!segment || segment.includes('%')) return segment;
    const match = /^(.*?)(\.[a-z][a-z\d]*)?$/iu.exec(segment);
    const stem = match[1], suffix = match[2] || '';
    if (!UUID.test(stem) && !HEX_ID.test(stem) && !ID.test(stem)) return segment;
    changed = true;
    return `{id}${suffix}`;
  }).join('/');
  return changed ? pattern : null;
}

function trackingOnly(names) {
  return names.length > 0 && names.every(name => /^(?:utm_.+|gclid|fbclid|msclkid)$/iu.test(name));
}

const groupKey = (language, pattern) => JSON.stringify([language, pattern]);
function patternResult(language, pattern) {
  return { kind: 'pattern', groupKey: groupKey(language, pattern), pattern, language };
}

export function classifyInspectionUrl(value, inputPolicy) {
  const policy = validateInspectionPolicy(inputPolicy);
  if (!policy) fail('a diagnostic policy is required for classification.');
  const url = httpUrl(value), { language, pathname } = languagePath(url.pathname);
  let filename = pathname.slice(pathname.lastIndexOf('/') + 1);
  try { filename = decodeURIComponent(filename); } catch { /* Keep malformed escapes literal. */ }
  if (RESOURCE_EXTENSION.test(filename)) return { kind: 'resource', language };
  const names = [...url.searchParams.keys()], inFocus = Boolean(policy.focusPath && inside(pathname, policy.focusPath));
  // Query parameters can identify actual articles (?p=1), not just filters.
  // Preserve all main-section URLs, including root query articles. Only a
  // query consisting exclusively of known tracking names is sampled there.
  if ((inFocus || pathname === '/') && !trackingOnly(names)) return { kind: 'full', language };
  if (names.length) {
    // Keep parameter order and duplicates. This is a selection group, never
    // a rewritten URL or a declaration that parameter values are equivalent.
    const query = names.map(name => `${encodeURIComponent(name)}={value}`).join('&');
    return patternResult(language, `${url.pathname}?${query}`);
  }
  if (inFocus) return { kind: 'full', language };
  const pattern = pathPattern(url.pathname);
  return pattern ? patternResult(language, pattern) : { kind: 'full', language };
}

// Stable natural order without converting arbitrarily long numeric IDs to
// floating-point numbers or depending on a browser's locale/ICU version.
function compareUrls(a, b) {
  if (a === b) return 0;
  const left = a.match(/\d+|\D+/gu) || [], right = b.match(/\d+|\D+/gu) || [];
  for (let index = 0; index < Math.min(left.length, right.length); index++) {
    const x = left[index], y = right[index];
    if (x === y) continue;
    if (/^\d/u.test(x) && /^\d/u.test(y)) {
      const xn = x.replace(/^0+/u, '') || '0', yn = y.replace(/^0+/u, '') || '0';
      if (xn.length !== yn.length) return xn.length - yn.length;
      if (xn !== yn) return xn < yn ? -1 : 1;
      if (x.length !== y.length) return x.length - y.length;
    }
    return x < y ? -1 : 1;
  }
  return left.length - right.length || (a < b ? -1 : 1);
}

function boundaryUrls(group) {
  return [...new Set([group.first, group.second, group.last].filter(Boolean))].sort(compareUrls);
}

function groupUrl(value, group) {
  const url = httpUrl(value);
  if (url.href !== value) fail('group URLs must be normalized without fragments.');
  // The focus is irrelevant to membership after an explicit pattern group
  // exists. A neutral policy preserves the same pattern and language key.
  const classification = classifyInspectionUrl(value, { version: 1, mode: 'diagnostic', focusPath: null, strategy: STRATEGY });
  if (classification.kind !== 'pattern' || classification.groupKey !== group.key) fail('a URL does not belong to its inspection group.');
  return value;
}

export function validateInspectionGroup(value) {
  if (value === undefined || value === null) return null;
  // All fields are primitives except the frozen string array. Reusing an
  // immutable result is safe and avoids reparsing its boundary URLs for every
  // one of a million new candidates. Untrusted/mutable inputs are still read.
  if (validatedGroups.has(value)) return value;
  if (!isRecord(value) || typeof value.key !== 'string' || typeof value.pattern !== 'string' || !value.pattern.startsWith('/') ||
      typeof value.language !== 'string' || !(value.language === 'default' || LOCALES.has(value.language)) ||
      value.key !== groupKey(value.language, value.pattern) || !Number.isSafeInteger(value.total) || value.total < 1 ||
      typeof value.closed !== 'boolean' || !Array.isArray(value.selected) || value.selected.length > 3 ||
      new Set(value.selected).size !== value.selected.length) fail('invalid inspection group.');
  const group = { key: value.key, pattern: value.pattern, language: value.language, total: value.total,
    first: groupUrl(value.first, value), second: value.second === null ? null : groupUrl(value.second, value), last: groupUrl(value.last, value),
    selected: value.selected.map(url => groupUrl(url, value)), closed: value.closed };
  if (compareUrls(group.first, group.last) > 0 || (group.total === 1 ? group.second !== null || group.first !== group.last
    : !group.second || compareUrls(group.first, group.second) >= 0 || compareUrls(group.second, group.last) > 0 ||
      (group.total === 2 ? group.second !== group.last : group.second === group.last))) fail('invalid inspection group boundaries.');
  if (group.closed ? !group.selected.length || group.selected.length > group.total : group.selected.length) fail('invalid selected representatives.');
  if (group.selected.some((url, index) => index > 0 && compareUrls(group.selected[index - 1], url) >= 0)) fail('selected representatives must use natural URL order.');
  if (group.selected.some(url => compareUrls(url, group.first) < 0 || compareUrls(url, group.last) > 0)) fail('a selected representative is outside the recorded group boundaries.');
  return immutableGroup(group);
}

export function newInspectionGroup(classification, value) {
  if (!classification || classification.kind !== 'pattern') fail('only pattern URLs form an inspection group.');
  const url = httpUrl(value).href;
  return validateInspectionGroup({ key: classification.groupKey, pattern: classification.pattern, language: classification.language,
    total: 1, first: url, second: null, last: url, selected: [], closed: false });
}

/** The caller supplies each newly discovered URL once; it owns URL identity. */
export function updateInspectionGroup(value, candidate) {
  const group = validateInspectionGroup(value);
  if (!group) fail('an inspection group is required.');
  const url = groupUrl(httpUrl(candidate).href, group), previous = boundaryUrls(group);
  if (previous.includes(url) || group.selected.includes(url)) return value;
  if (group.total === Number.MAX_SAFE_INTEGER) fail('the inspection group count cannot be represented exactly.');
  const sorted = [...previous, url].sort(compareUrls);
  return immutableGroup({ ...group, total: group.total + 1, first: sorted[0], second: sorted[1], last: sorted.at(-1) });
}

export function selectInspectionGroup(value) {
  const group = validateInspectionGroup(value);
  if (!group) fail('an inspection group is required.');
  if (group.closed) return value;
  return immutableGroup({ ...group, selected: boundaryUrls(group), closed: true });
}

export function validateInspectionSummary(value) {
  if (value === undefined || value === null) return null;
  if (!isRecord(value) || value.version !== 1 || value.mode !== 'diagnostic' || !Object.hasOwn(value, 'focusPath') || typeof value.planComplete !== 'boolean') fail('invalid inspection summary.');
  const summary = { version: 1, mode: 'diagnostic', focusPath: focusPath(value.focusPath) };
  for (const key of ['groupCount', 'omitted', 'linkChecks', 'activePending']) {
    if (!Number.isSafeInteger(value[key]) || value[key] < 0) fail(`invalid ${key} count.`);
    summary[key] = value[key];
  }
  if (value.planComplete && summary.activePending) fail('a completed diagnostic plan still has active work.');
  summary.planComplete = value.planComplete;
  return summary;
}
