// Browser-safe explanations built only from saved scan facts. This module does
// not fetch URLs, apply today's defaults to old reports, or query a search index.
import { classifyInspectionUrl, validateInspectionPolicy } from './inspection-plan.js';

const list = value => Array.isArray(value) ? value : [];
const text = value => String(value ?? '');
const own = (value, key) => !!value && Object.hasOwn(value, key);
const pick = (lang, en, ja) => lang === 'ja' ? ja : en;
const urlKey = value => text(value).split('#', 1)[0];
const objects = value => list(value).filter(item => item && typeof item === 'object');
const EMPTY = Object.freeze({});
const indexes = new WeakMap();
const checkpointIndexes = new WeakMap();
export const CRAWL_DETAILS_EXPORT_LIMIT = 500;
export const CRAWL_DETAIL_GUIDES = [
  { label: 'robots.txt', url: 'https://developers.google.com/search/docs/crawling-indexing/robots/intro' },
  { label: 'noindex / robots meta / X-Robots-Tag', url: 'https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag' },
  { label: 'canonical', url: 'https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls' },
  { label: 'Sitemaps', url: 'https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap' },
];

function mergeRecords(primary, saved, key) {
  const rows = new Map();
  for (const row of list(saved)) if (row && typeof row[key] === 'string') rows.set(urlKey(row[key]), row);
  for (const row of list(primary)) if (row && typeof row[key] === 'string') {
    const id = urlKey(row[key]);
    rows.set(id, { ...rows.get(id), ...row });
  }
  return rows;
}
function checkpointCache(continuation) {
  const checkpoint = continuation && typeof continuation === 'object' ? continuation : EMPTY;
  const sources = [checkpoint.pending, checkpoint.audited, checkpoint.processedOther, checkpoint.pendingResources, checkpoint.checkedResources, checkpoint.omitted, checkpoint.linkOnlyPending, checkpoint.linkOnlyChecked];
  const cached = checkpointIndexes.get(checkpoint);
  if (cached && sources.every((source, i) => source === cached.sources[i] && list(source).length === cached.lengths[i])) return cached;
  const value = {
    sources, lengths: sources.map(value => list(value).length),
    targets: new Map(), all: null,
  };
  checkpointIndexes.set(checkpoint, value);
  return value;
}
// A single detail should not create several million-entry Sets. Look up its
// membership directly and retain only that answer. Bulk exports can amortize
// their repeated lookups after the first few distinct URLs.
function checkpointFacts(continuation, url) {
  const checkpoint = continuation && typeof continuation === 'object' ? continuation : EMPTY;
  const cache = checkpointCache(checkpoint);
  if (cache.targets.has(url)) return cache.targets.get(url);
  if (!cache.all && cache.targets.size >= 16) {
    cache.all = {
      pending: new Set(list(checkpoint.pending).map(urlKey)),
      pendingResources: new Set(list(checkpoint.pendingResources).map(urlKey)),
      checkedResources: new Set(list(checkpoint.checkedResources).map(urlKey)),
      omitted: new Set(list(checkpoint.omitted).map(urlKey)),
      linkOnlyPending: new Set(list(checkpoint.linkOnlyPending).map(urlKey)),
      linkOnlyChecked: new Set(list(checkpoint.linkOnlyChecked).map(urlKey)),
      audited: new Set(list(checkpoint.audited).map(urlKey)),
      processed: new Map(objects(checkpoint.processedOther).map(row => [urlKey(row.url), row])),
    };
    cache.targets.clear();
  }
  const has = (field, set) => cache.all ? cache.all[set].has(url) : list(checkpoint[field]).some(value => value === url || typeof value === 'string' && value.includes('#') && urlKey(value) === url);
  const audited = has('audited', 'audited');
  let processed = cache.all?.processed.get(url);
  if (!cache.all) {
    const rows = list(checkpoint.processedOther);
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i] && urlKey(rows[i].url) === url) { processed = rows[i]; break; }
  }
  const pending = has('pending', 'pending');
  const value = { audited, processed, pending, pendingResource: pending && has('pendingResources', 'pendingResources'), checkedResource: has('checkedResources', 'checkedResources'), omitted: has('omitted', 'omitted'), linkOnlyPending: has('linkOnlyPending', 'linkOnlyPending'), linkOnlyChecked: has('linkOnlyChecked', 'linkOnlyChecked') };
  if (!cache.all) cache.targets.set(url, value);
  return value;
}
function indexFor(scan = {}) {
  const saved = scan.crawlDiagnostics?.version === 1 ? scan.crawlDiagnostics : EMPTY;
  const old = indexes.get(scan);
  if (old?.saved === saved && old.pagesSource === scan.pages && old.checksSource === scan.checks && old.discoverySource === scan.discovery && old.referencesSource === scan.references && old.traceSource === scan.crawlTrace) return old;
  const pages = mergeRecords(scan.pages, saved.pages, 'url');
  const checks = mergeRecords(scan.checks, saved.checks, 'requestedUrl');
  const finalPages = new Map(), finalChecks = new Map();
  for (const page of pages.values()) if (typeof page.finalUrl === 'string') {
    const key = urlKey(page.finalUrl);
    if (!finalPages.has(key) || page.parseState === 'complete') finalPages.set(key, page);
  }
  for (const check of checks.values()) if (typeof check.finalUrl === 'string') finalChecks.set(urlKey(check.finalUrl), check);
  const discovered = mergeRecords(scan.discovery?.pages, saved.discovery?.pages, 'url');
  const resources = mergeRecords(scan.discovery?.resources, saved.discovery?.resources, 'url');
  const sitemaps = mergeRecords(scan.discovery?.sitemaps, saved.discovery?.sitemaps, 'url');
  const excluded = mergeRecords(scan.discovery?.excluded, saved.discovery?.excluded, 'url');
  const referring = new Map();
  for (const ref of list(scan.references)) {
    if (!ref || typeof ref.targetUrl !== 'string' || typeof ref.sourceUrl !== 'string') continue;
    const key = urlKey(ref.targetUrl), sources = referring.get(key) || { rows: [], count: 0, seen: new Set(), exampleKeys: new Set() };
    if (!sources.seen.has(ref.sourceUrl)) { sources.seen.add(ref.sourceUrl); sources.count++; }
    const exampleKey = [ref.sourceUrl, ref.line ?? '', ref.rel ?? ''].join('\u0000');
    if (sources.rows.length < 10 && !sources.exampleKeys.has(exampleKey)) {
      sources.exampleKeys.add(exampleKey);
      sources.rows.push({ url: ref.sourceUrl, line: ref.line ?? null, tag: ref.tag ?? null, attribute: ref.attribute ?? null, rel: ref.rel ?? null, relTruncated: ref.relTruncated || false });
    }
    referring.set(key, sources);
  }
  const trace = scan.crawlTrace?.version === 1 ? scan.crawlTrace : saved.crawlTrace?.version === 1 ? saved.crawlTrace : null;
  const index = { pages, checks, finalPages, finalChecks, discovered, resources, sitemaps, excluded, referring, trace, saved, pagesSource: scan.pages, checksSource: scan.checks, discoverySource: scan.discovery, referencesSource: scan.references, traceSource: scan.crawlTrace };
  indexes.set(scan, index);
  return index;
}

export function clearCrawlDetailsCache(scan) { if (scan && typeof scan === 'object') { indexes.delete(scan); if (scan.continuation && typeof scan.continuation === 'object') checkpointIndexes.delete(scan.continuation); } }

function sourceLabel(value, lang) {
  const labels = { entry: ['Starting URL', '開始URL'], link: ['Internal link', '内部リンク'], sitemap: ['Sitemap', 'サイトマップ'], baseline: ['Earlier result or seed URL', '以前の結果・指定URL'], contract: ['Required-link setting', '必須リンクの設定'] };
  return own(labels, value) ? pick(lang, ...labels[value]) : text(value);
}
function recordedValue(config, key, lang, format = text) {
  return own(config, key) && config[key] != null ? format(config[key]) : pick(lang, 'Not recorded', '記録なし');
}
function setting(key, label, value, detail, evidence, lang) {
  return { key, label: pick(lang, ...label), value, detail: pick(lang, ...detail), evidence };
}

/** Actual recorded settings, with batch budgets kept separate from crawl totals. */
export function crawlSettings(scan = {}, { lang = 'en' } = {}) {
  const t = (en, ja) => pick(lang, en, ja), config = scan.config || {}, index = indexFor(scan);
  const boolean = value => value === true ? t('Enabled', '有効') : value === false ? t('Disabled', '無効') : t('Not recorded', '記録なし');
  const read = (key, format) => recordedValue(config, key, lang, format);
  const settings = [
    setting('startUrl', ['Starting URL', '開始URL'], text(scan.startUrl || config.startUrl) || t('Not recorded', '記録なし'), ['The saved entry point for this scan.', 'この検査で指定した入口のURLです。'], 'report.startUrl', lang),
    setting('origin', ['Effective origin', '実際の巡回先サイト'], text(scan.effectiveOrigin) || t('Not recorded', '記録なし'), ['Protocol, hostname and port define the origin. Other subdomains are separate origins.', 'http/https・ホスト名・ポートを合わせた範囲です。別のサブドメインは別サイトとして扱います。'], 'report.effectiveOrigin', lang),
    setting('basePath', ['Allowed path', '巡回するフォルダー'], read('basePath'), ['Only this path and its descendants are page-crawl candidates. The scope of a redirect destination is checked separately.', 'このパスと配下のページが巡回候補です。転送先の範囲は別に確認します。'], 'config.basePath', lang),
    setting('inspectionMode', ['Saved inspection method', 'この結果の検査方式'], read('inspectionMode', value => value === 'diagnostic' ? t('Earlier representative selection (retired)', '旧版の代表検査（現在は廃止）') : t('HTML and SEO inspection by URL', 'URLごとのHTML・SEO検査')), ['This is the method recorded when this result was produced. Current inspections do not exclude HTML URLs solely by their format or language.', 'この結果を作った時点の方式です。現在の検査では、URLの形式や言語だけを理由にHTMLを対象から外しません。'], 'config.inspectionMode', lang),
    setting('userAgent', ['HTTP User-Agent', '通信時のUser-Agent'], text(index.trace?.userAgent) || t('Not recorded in this report', 'この結果には記録されていません'), ['This identifies PageGate. A Googlebot rule comparison does not send a Googlebot request.', 'PageGateとして通信します。Googlebotのルール比較でGooglebotを名乗った通信はしません。'], 'crawlTrace.userAgent', lang),
    setting('respectRobots', ['Respect robots.txt', 'robots.txtに従う'], read('respectRobots', boolean), ['Allow/Disallow is checked before requests, including redirect hops. The recorded PageGate policy is not a prediction of every search engine’s behavior.', '転送の途中も含め、通信前にAllow/Disallowを確認します。PageGateの判断が、すべての検索エンジンの動作を表すわけではありません。'], 'config.respectRobots', lang),
    setting('discoverSitemaps', ['Discover XML sitemaps', 'XMLサイトマップから発見する'], read('discoverSitemaps', boolean), ['Sitemaps add URL candidates. Being listed is not proof of a completed crawl or search indexing.', 'サイトマップのURLも候補に加えます。記載されているだけで、巡回完了や検索登録を保証するものではありません。'], 'config.discoverSitemaps', lang),
    setting('checkExternal', ['Check external destinations', '外部リンク先の通信確認'], read('checkExternal', boolean), ['External destinations can be checked, but their whole websites are not recursively crawled.', '外部リンク先を確認する設定です。外部サイト全体を再帰的に巡回する設定ではありません。'], 'config.checkExternal', lang),
    setting('maxPages', ['Page records per batch', '1回のページ数上限'], read('maxPages'), ['This is a per-batch budget. A saved continuation can proceed to later batches.', '1回分の上限です。再開用の記録があれば、保存して次の回へ進めます。'], 'config.maxPages', lang),
    setting('maxChecks', ['URL checks per batch', '1回のURL確認数上限'], read('maxChecks'), ['Sitemap checks share this budget. Redirect hops and robots-policy requests are not equivalent to this count.', 'サイトマップ取得もこの上限に含まれます。転送やrobots.txtの通信回数と同じ数ではありません。'], 'config.maxChecks', lang),
    setting('concurrency', ['Concurrent tasks', '同時に進める通信処理'], read('concurrency'), ['This limits concurrent tasks, not requests per second. Crawl-delay is not enforced by PageGate.', '同時処理数の上限です。毎秒の通信数ではなく、PageGateはCrawl-delayを待ち時間として適用しません。'], 'config.concurrency', lang),
    setting('timeoutMs', ['Response deadline', '応答を待つ時間'], read('timeoutMs', value => text(value) + ' ms'), ['A request that cannot finish within the recorded timeout remains unverified.', '記録された待ち時間で完了しなければ、未確認として残します。'], 'config.timeoutMs', lang),
    setting('maxHtmlBytes', ['HTML read limit', 'HTMLを読むサイズの上限'], read('maxHtmlBytes', value => text(value) + ' bytes'), ['A truncated response is not a complete HTML inspection. Sitemaps have a separate document allowance.', '途中までしか読めない応答は、HTML検査完了とは扱いません。サイトマップには別の読取上限があります。'], 'config.maxHtmlBytes', lang),
    setting('maxRedirects', ['Redirect limit', '転送をたどる上限'], read('maxRedirects'), ['Each hop keeps its own response and destination evidence. Loops or excess hops stop the check.', '転送ごとの応答と転送先を記録します。循環や回数超過で検査を止めます。'], 'config.maxRedirects', lang),
    setting('allowPrivate', ['Local/private destinations', 'localhost・社内IPの許可'], read('allowPrivate', boolean), ['An explicit local-mode setting is required for private addresses. Hosted mode has its own public-destination restrictions.', 'プライベートIPにはローカル版の明示的な設定が必要です。オンライン版には公開URLに限る制限もあります。'], 'config.allowPrivate', lang),
    setting('seedUrls', ['Additional seed URLs', '追加の開始候補'], own(config, 'seedUrls') ? String(list(config.seedUrls).length) : t('Not recorded', '記録なし'), ['Explicit seeds can discover pages absent from an inspected link.', '巡回済みページにリンクがなくても、明示したURLを候補にできます。'], 'config.seedUrls', lang),
    setting('criticalLinks', ['Required-link rules', '必須リンクの設定数'], own(config, 'criticalLinks') ? String(list(config.criticalLinks).length) : t('Not recorded', '記録なし'), ['Required-link source pages may be inspected as explicit candidates.', '必須リンクの設定にあるリンク元ページも、明示した候補として検査します。'], 'config.criticalLinks', lang),
  ];
  const recordedLimits = index.trace?.crawlLimits;
  const limitLabels = {
    references: ['Retained link references per batch', '1回に保存するリンク根拠の上限'],
    knownUrls: ['Known URL identities per session', '巡回全体で保持するURL候補の上限'],
    evidenceBytes: ['Page evidence size per batch', '1回に保存するページ根拠のサイズ上限'],
    sitemapDocuments: ['Sitemap documents per batch', '1回に読むサイトマップ数の上限'],
    sitemapLocations: ['New sitemap locations per batch', '1回にサイトマップから追加するURL数の上限'],
    sitemapBytes: ['Decoded sitemap document size', '展開後のサイトマップ1件のサイズ上限'],
  };
  for (const [key, label] of Object.entries(limitLabels)) {
    // Preserve the actual cap in old reports, without suggesting that current
    // crawls still have a lifetime URL budget or are missing a required setting.
    if (key === 'knownUrls' && (!recordedLimits || !own(recordedLimits, key))) continue;
    settings.push(setting(key, label, recordedLimits && own(recordedLimits, key) ? text(recordedLimits[key]) + (key.endsWith('Bytes') ? ' bytes' : '') : t('Not recorded', '記録なし'), ['A runtime bound recorded by this scan. Reaching it may leave work or evidence incomplete; it is not a count of website defects.', 'この検査が記録した処理上の上限です。達すると検査や根拠が未完了になる場合があります。サイトの不具合の件数ではありません。'], 'crawlTrace.crawlLimits.' + key, lang));
  }
  const progress = scan.continuation || scan.crawlProgress;
  const policy = progress?.inspectionPolicy || scan.inspectionPolicy;
  if (policy?.mode === 'diagnostic') settings.splice(4, 0, setting('inspectionFocus', ['Earlier detailed section', '旧版で詳しく調べた範囲'], policy.focusPath ? policy.focusPath + t(' and its language versions', ' と各言語版') : t('Main pages and URL-format representatives', '主要ページとURL形式ごとの代表'), ['The earlier version selected the first, second and last discovered URL in natural URL order for other repeated formats. The omitted URLs still lack individual HTML and SEO results.', '旧版はほかの反復する形式について、発見済みURLを文字と数字の順に並べ、先頭・次・末尾を選んでいました。省いたURLには、個別のHTML・SEOの検査結果がありません。'], 'inspectionPolicy.focusPath', lang));
  const stopReasons = [];
  if (scan.coverage?.cancelled) stopReasons.push(t('Inspection was stopped', '検査を中断'));
  if (scan.coverage?.pageLimitReached) stopReasons.push(t('Per-batch page limit', '今回のページ数上限'));
  if (scan.coverage?.checkLimitReached) stopReasons.push(t('Per-batch URL-check limit', '今回のURL確認数上限'));
  if (progress?.stopReason) stopReasons.push(text(progress.stopReason));
  return {
    title: t('Crawler conditions and recorded decisions', 'クローラーの条件と実際の判断'),
    summary: t('These are the conditions saved for this inspection. A blank old setting or missing request record remains unknown.', 'この検査で保存された条件を表示します。古い結果に設定や通信記録がなければ、推測で埋めず「記録なし」と表示します。'),
    settings, policies: objects(index.trace?.robots), trace: index.trace, stopReasons,
    limits: index.trace?.limits || null,
    progress: progress ? { batch: progress.batch, counts: progress.counts, canContinue: progress.canContinue, discoveryComplete: progress.discoveryComplete, heldPageCount: progress.heldPageCount ?? progress.heldPageUrls?.length ?? 0, runnablePendingCount: progress.runnablePendingCount ?? progress.counts.pending, ...(progress.urlGrowth ? { urlGrowth: progress.urlGrowth } : {}), ...(progress.inspection ? { inspection: progress.inspection } : {}) } : null,
    behavior: [
      t('Internal HTML links are followed recursively. Query strings are kept; #fragments do not create separate fetches.', '内部HTMLリンクを何段階もたどります。?以降のクエリは残し、#以降のページ内位置は別の通信にしません。'),
      t('noindex and canonical do not stop PageGate’s inspection. Page-level nofollow and link hints do not disable this audit’s link checks.', 'noindexやcanonicalがあってもPageGateの検査は続きます。ページのnofollowやリンク属性だけを理由に、この監査のリンク確認を止めることはありません。'),
      t('robots.txt controls access; noindex asks for exclusion from search results. They are separate conditions.', 'robots.txtはアクセスの可否、noindexは検索結果に出さない指定です。別の条件として確認します。'),
    ],
    limitations: [
      t('PageGate does not log in, execute JavaScript, click buttons, or use your browser cookies.', 'ログイン、JavaScriptの実行、ボタンのクリック、ブラウザーのCookieを使う検査は行いません。'),
      t('A sitemap or a successful HTTP response does not prove that Google crawled or indexed the page. Actual indexing and crawl frequency require other evidence such as Search Console or server logs.', 'サイトマップへの記載やHTTP成功だけでは、Googleが巡回・検索登録した証拠になりません。実際の検索登録や巡回頻度はSearch Consoleやサーバーログなどで確認します。'),
      t('A completed discovered queue does not prove that every existing page was found. Hidden, unlinked, authenticated and JavaScript-only routes may remain unknown.', '発見済みURLの処理が終わっても、存在する全ページを発見したとは限りません。リンクのないページ、ログイン内、JavaScriptでしか現れないURLは不明のままになる場合があります。'),
      ...(index.trace?.robotsOmitted || index.trace?.decisionsOmitted ? [t('Some robots evidence exceeded its saved evidence limit. Missing evidence is not permission to crawl.', 'robots.txtの記録が保存上限を超え、一部を省略しています。記録がないことを、巡回許可とは扱いません。')] : []),
    ],
    guides: CRAWL_DETAIL_GUIDES,
  };
}

/** Lightweight list; detailed gate text is generated only for a selected URL. */
export function crawlDetailRows(scan = {}) {
  const index = indexFor(scan), rows = new Map();
  for (const [url, row] of index.resources) rows.set(url, { url, title: '', state: row.state, role: 'resource', reason: row.reason, sources: list(row.sources), observed: index.checks.has(url) || index.finalChecks.has(url) });
  for (const [url, row] of index.discovered) rows.set(url, { url, title: text((index.pages.get(url) || index.finalPages.get(url))?.title), state: row.state, ...(row.role ? { role: row.role } : {}), reason: row.reason, sources: list(row.sources), observed: index.pages.has(url) || index.checks.has(url) || index.finalPages.has(url) || index.finalChecks.has(url) });
  for (const [url, page] of index.pages) {
    const previous = rows.get(url);
    rows.set(url, { ...previous, url, title: text(page.title), observed: true, state: previous?.state || (page.parseState === 'complete' ? 'audited' : page.parseState === 'not-html' ? 'not-html' : 'unavailable'), reason: previous?.reason || page.reason || null });
  }
  for (const [url, check] of index.checks) if (!rows.has(url)) rows.set(url, { url, observed: true, state: check.reason === 'cancelled' || check.reason === 'check-limit' ? 'unvisited' : 'checked', reason: check.reason || null });
  const linkOnly = new Set(list(scan.continuation?.linkOnlyChecked));
  for (const value of list(scan.continuation?.checkedResources)) {
    const url = urlKey(value);
    const previous = rows.get(url);
    rows.set(url, { ...previous, url, state: 'checked-resource', role: 'resource', reason: linkOnly.has(url) ? 'inspection-link-only' : null, observed: previous?.observed || false });
  }
  const pendingResources = list(scan.continuation?.pendingResources);
  const pending = pendingResources.length ? new Set(list(scan.continuation?.pending).map(urlKey)) : null;
  for (const value of pendingResources) if (pending.has(urlKey(value))) {
    const url = urlKey(value);
    const previous = rows.get(url);
    rows.set(url, { ...previous, url, state: 'unvisited', role: 'resource', reason: previous?.state === 'unvisited' ? previous.reason || null : null, observed: previous?.observed || false });
  }
  for (const value of list(scan.continuation?.omitted)) {
    const url = urlKey(value), previous = rows.get(url);
    rows.set(url, { ...previous, url, state: 'not-selected', role: 'page', reason: 'inspection-not-selected', observed: previous?.observed || false });
  }
  return [...rows.values()];
}

/** One recorded URL, with current queue state but its original evidence. */
export function crawlDetailRow(scan = {}, input, { checkpoint = scan.continuation } = {}) {
  const url = urlKey(input), index = indexFor(scan), current = checkpointFacts(checkpoint, url);
  const record = index.discovered.get(url) || index.resources.get(url) || index.excluded.get(url);
  const page = index.pages.get(url) || index.finalPages.get(url);
  const check = index.checks.get(url) || (page && index.checks.get(urlKey(page.url))) || index.finalChecks.get(url);
  const sitemap = index.sitemaps.get(url);
  if (!record && !page && !check && !sitemap && !current.audited && !current.processed && !current.pending && !current.checkedResource && !current.omitted && url !== urlKey(scan.startUrl)) return null;
  const recordedState = record?.state || (page ? page.parseState === 'complete' ? 'audited' : page.parseState === 'not-html' ? 'not-html' : 'unavailable' : check ? ['cancelled', 'check-limit'].includes(check.reason) ? 'unvisited' : 'checked' : sitemap?.state || 'unknown');
  const state = current.audited ? 'audited' : current.processed?.state || (current.pending ? 'unvisited' : current.checkedResource ? 'checked-resource' : current.omitted ? 'not-selected' : recordedState);
  const role = current.audited || current.omitted ? 'page' : current.pending ? current.pendingResource ? 'resource' : 'page' : current.checkedResource ? 'resource' : record?.role || (index.resources.has(url) ? 'resource' : page ? 'page' : null);
  const reason = current.omitted ? 'inspection-not-selected' : current.linkOnlyChecked && !current.pending ? 'inspection-link-only' : current.audited || current.checkedResource && !current.pending && !current.processed ? null : current.processed ? current.processed.reason || null : current.pending && recordedState !== 'unvisited' ? null : record?.reason || page?.reason || check?.reason || sitemap?.reason || null;
  return { url, title: text(page?.title), state, reason, ...(role ? { role } : {}), sources: list(record?.sources), observed: !!(page || check || sitemap) };
}

function ruleEvidence(decision, lang) {
  const t = (en, ja) => pick(lang, en, ja), evidence = [];
  if (decision.policyUrl) evidence.push('robots.txt: ' + decision.policyUrl);
  if (decision.url) evidence.push(t('Requested URL: ', '確認したURL: ') + decision.url);
  if (list(decision.selectedAgents).length) evidence.push('User-agent: ' + decision.selectedAgents.join(', '));
  const rule = decision.matchedRule;
  if (rule) evidence.push((rule.directive === 'allow' ? 'Allow: ' : 'Disallow: ') + text(rule.path) + (rule.line ? t(' · line ', ' · 行 ') + rule.line : '') + (rule.pathTruncated ? t(' (saved text truncated)', '（記録した文字列は一部省略）') : ''));
  else if (decision.mode === 'parsed' || decision.selection) evidence.push(t('No matching Allow/Disallow rule was recorded.', '一致するAllow/Disallowルールはありません。'));
  if (decision.reason) evidence.push(t('Recorded reason: ', '記録された理由: ') + decision.reason);
  return evidence;
}

function directiveFacts(seo, check) {
  const directives = [], applied = [], scopes = new Set();
  for (const meta of objects(seo?.robots)) {
    const name = text(meta.name).toLowerCase(), raw = text(meta.text);
    directives.push({ source: 'meta', name, text: raw, line: meta.line ?? null, snippet: meta.snippet ?? null });
    if (!['robots', 'googlebot'].includes(name)) continue;
    const tokens = raw.toLowerCase().split(/[\s,]+/u);
    const noindex = tokens.includes('noindex') || tokens.includes('none'), nofollow = tokens.includes('nofollow') || tokens.includes('none');
    if (noindex || nofollow) { applied.push({ source: 'meta', name, text: raw, noindex, nofollow }); scopes.add(name === 'robots' ? 'all' : 'googlebot'); }
  }
  const headers = Array.isArray(seo?.xRobotsTag) ? seo.xRobotsTag : list(check?.xRobotsTag);
  const parameter = new Set(['max-snippet', 'max-image-preview', 'max-video-preview', 'unavailable_after']);
  for (const raw of headers) {
    directives.push({ source: 'header', name: 'X-Robots-Tag', text: text(raw), line: null, snippet: 'X-Robots-Tag: ' + text(raw) });
    let agent = null;
    for (let part of text(raw).toLowerCase().split(',')) {
      part = part.trim();
      const prefix = /^([a-z][a-z\d_-]*):\s*(.*)$/u.exec(part);
      if (prefix && !parameter.has(prefix[1])) { agent = prefix[1]; part = prefix[2]; }
      if (agent !== null && agent !== 'googlebot' && agent !== '*') continue;
      const tokens = part.split(/\s+/u), noindex = tokens.includes('noindex') || tokens.includes('none'), nofollow = tokens.includes('nofollow') || tokens.includes('none');
      if (noindex || nofollow) { applied.push({ source: 'header', name: agent || '*', text: text(raw), noindex, nofollow }); scopes.add(agent === 'googlebot' ? 'googlebot' : 'all'); }
    }
  }
  return { directives, applied, scopes: [...scopes], noindex: applied.some(item => item.noindex), nofollow: applied.some(item => item.nofollow), headersRecorded: Array.isArray(seo?.xRobotsTag) || Array.isArray(check?.xRobotsTag), metaRecorded: seo?.version === 1 && Array.isArray(seo.robots) };
}

/** Explain one URL without fetching it or pretending that it was inspected. */
export function inspectCrawlUrl(scan = {}, input, { lang = 'en' } = {}) {
  const t = (en, ja) => pick(lang, en, ja), url = urlKey(input), index = indexFor(scan);
  const current = checkpointFacts(scan.continuation, url);
  const page = index.pages.get(url) || index.finalPages.get(url), check = index.checks.get(url) || (page && index.checks.get(urlKey(page.url))) || index.finalChecks.get(url), row = index.discovered.get(url) || index.resources.get(url) || index.excluded.get(url);
  const sitemap = index.sitemaps.get(url), request = check || sitemap, pending = current.pending;
  const observedThrough = page && urlKey(page.url) !== url ? page.url : check && urlKey(check.requestedUrl) !== url ? check.requestedUrl : null;
  const recordedState = row?.state || (page?.parseState === 'complete' ? 'audited' : check ? 'checked' : 'unknown');
  const currentState = current.audited ? 'audited' : current.processed?.state || (pending ? 'unvisited' : current.checkedResource ? 'checked-resource' : current.omitted ? 'not-selected' : recordedState);
  const recordedRole = row?.role || (index.resources.has(url) || recordedState === 'checked-resource' ? 'resource' : page ? 'page' : null);
  const currentRole = current.audited || current.omitted ? 'page' : pending ? current.pendingResource ? 'resource' : 'page' : current.checkedResource ? 'resource' : recordedRole;
  const gates = [], add = (id, label, status, basis, summary, detail, evidence = []) => gates.push({ id, label: t(...label), status, basis, summary: t(...summary), detail: t(...detail), evidence: evidence.map(text) });
  const labels = list(row?.sources).map(value => sourceLabel(value, lang)), referring = index.referring.get(url);
  const sources = [...list(row?.sourceUrls).map(item => typeof item === 'string' ? { url: item, label: t('Recorded referring page', '記録されたリンク元') } : { ...item, label: t('Recorded referring page', '記録されたリンク元') }), ...list(referring?.rows).map(item => ({ ...item, label: t('Referring HTML', 'リンク元のHTML') }))];
  if (row?.sourceUrl || row?.parentUrl) sources.push({ url: row.sourceUrl || row.parentUrl, label: t('Recorded source', '記録された記載元') });
  if (observedThrough) sources.push({ url: observedThrough, label: t('Observed through this redirect request', 'このURLからの転送で確認') });
  const uniqueSources = [...new Map(sources.filter(item => item?.url).map(item => [[item.url, item.line ?? '', item.rel ?? ''].join('\u0000'), item])).values()].slice(0, 10);
  const found = !!(row || page || check || sitemap || pending || current.audited || current.processed || current.checkedResource || current.omitted || url === urlKey(scan.startUrl));
  add('discovery', ['How this URL was found', 'このURLを見つけた入口'], found ? 'pass' : 'unknown', found ? 'observed' : 'unknown',
    [found ? 'The URL is present in the saved inspection.' : 'This URL has no saved inspection record.', found ? '保存した検査記録に、このURLがあります。' : 'このURLの検査記録はありません。'],
    [labels.length ? labels.join(' / ') : pending && currentRole === 'resource' ? 'The latest queue schedules an HTTP-only resource check. The original referring location is not recorded here.' : pending ? 'The URL is in the latest pending queue; its original referring location is not recorded here.' : 'Only recorded discovery sources are shown. Missing provenance is not proof that the page has no links.', labels.length ? labels.join(' / ') : pending && currentRole === 'resource' ? '画像やスクリプトなどのURLとして、通信結果の確認待ちです。最初に見つけたリンク元は、この記録にはありません。' : pending ? '最新の検査待ち一覧にあります。最初に見つけたリンク元は、この記録にはありません。' : '保存された入口だけを表示します。記載元がないことは、リンクが存在しない証拠ではありません。'],
    uniqueSources.map(item => item.url + (item.line ? t(' · HTML line ', ' · HTMLの行 ') + item.line : '') + (typeof item.rel === 'string' ? ' · rel="' + item.rel + '"' : '') + (item.relTruncated ? t(' (rel evidence truncated)', '（relの記録は一部省略）') : '')));
  const linkHints = uniqueSources.filter(item => typeof item.rel === 'string'), restrictiveHints = linkHints.filter(item => /(?:^|\s)(?:nofollow|ugc|sponsored)(?:\s|$)/i.test(item.rel));
  add('incoming-link-rel', ['Hints on referring links', 'リンク元のnofollowなどの指定'], restrictiveHints.length ? 'warning' : linkHints.length ? 'info' : 'unknown', linkHints.length ? 'observed' : 'unknown',
    [restrictiveHints.length ? 'A saved referring link has nofollow, ugc, or sponsored.' : linkHints.length ? 'The saved referring link examples have no nofollow, ugc, or sponsored hint.' : 'No structured rel evidence is saved for the referring links.', restrictiveHints.length ? '記録したリンク元にnofollow・ugc・sponsoredの指定があります。' : linkHints.length ? '保存したリンク元の例にはnofollow・ugc・sponsoredの指定がありません。' : 'リンク元のrel属性を判断する記録がありません。'],
    ['These are bounded referring-link examples, separate from page-level robots meta. PageGate still audits the destination; the examples do not prove what every inbound link says or what Google actually follows.', '保存したリンク元の例であり、ページ単位のrobots metaとは別です。PageGateはリンク先を引き続き検査します。全リンク元の設定や、Googleが実際にたどる動作を証明するものではありません。'],
    linkHints.map(item => item.url + (item.line ? t(' · HTML line ', ' · HTMLの行 ') + item.line : '') + ' · rel="' + item.rel + '"' + (item.relTruncated ? t(' (truncated)', '（一部省略）') : '')));
  let target = null;
  try { target = new URL(url); } catch {}
  const config = scan.config || {}, originKnown = typeof scan.effectiveOrigin === 'string', pathKnown = typeof config.basePath === 'string';
  const inOrigin = target && originKnown ? target.origin === scan.effectiveOrigin : null;
  const inPath = target && pathKnown ? target.pathname.startsWith(config.basePath) || target.pathname === config.basePath.slice(0, -1) : null;
  const inScope = inOrigin === false || inPath === false ? false : inOrigin === true && inPath === true ? true : null;
  add('scope', ['Origin and path scope', 'サイトとフォルダーの範囲'], inScope === true ? 'pass' : inScope === false ? 'blocked' : 'unknown', inScope == null ? 'unknown' : 'derived',
    [inScope === true ? 'The URL matches the recorded page-crawl scope.' : inScope === false ? 'The URL is outside the recorded page-crawl scope.' : 'The saved origin or path is missing.', inScope === true ? '記録された巡回範囲に入っています。' : inScope === false ? '記録された巡回範囲の外です。' : '巡回先サイトまたはパスの記録がありません。'],
    ['This compares the URL with saved settings. External-link response checks and the entry redirect may follow different paths; a match alone does not prove a request was made.', '保存した設定とURLを照合した結果です。外部リンクの通信確認や開始URLの転送は別に扱います。範囲内でも、実際に通信した証拠にはなりません。'],
    [originKnown ? 'Origin: ' + scan.effectiveOrigin : '', pathKnown ? 'Path: ' + config.basePath : '', target ? 'URL path: ' + target.pathname : ''].filter(Boolean));
  let policy = null, classification = null;
  try {
    policy = validateInspectionPolicy(scan.continuation?.inspectionPolicy || scan.crawlProgress?.inspectionPolicy || scan.inspectionPolicy);
    if (policy && inScope !== false) classification = classifyInspectionUrl(url, policy);
  } catch { /* Imported records with incomplete policy evidence remain unknown. */ }
  const group = classification?.kind === 'pattern' ? objects(scan.continuation?.inspectionGroups || scan.inspection?.groups).find(item => item.key === classification.groupKey) : null;
  const omitted = current.omitted || row?.reason === 'inspection-not-selected', responseOnly = current.linkOnlyPending || current.linkOnlyChecked || row?.reason === 'inspection-link-only', fragmentTarget = page?.inspectionRole === 'fragment-target';
  if (policy || omitted || responseOnly || fragmentTarget) {
    const representative = list(group?.selected).includes(url), observedSelection = omitted || responseOnly || representative || fragmentTarget;
    add('inspection-plan', ['How the earlier version handled this URL', '旧版がこのURLを扱った方法'], 'info', observedSelection ? 'observed' : policy ? 'derived' : 'unknown',
      [omitted ? 'The earlier version recorded this URL but omitted its individual inspection.' : responseOnly ? 'The earlier version selected only a response check for this URL.' : fragmentTarget ? 'The HTML was requested to check a linked location within this page.' : representative ? 'The earlier version selected this URL as a representative.' : classification?.kind === 'full' ? 'The URL matched the earlier version’s detailed section or independent-page selection.' : 'This report does not record an individual selection for this URL.', omitted ? '旧版はこのURLを記録に残しましたが、個別の検査を省いていました。' : responseOnly ? '旧版はこのURLの通信結果だけを確認する扱いにしていました。' : fragmentTarget ? 'リンク先のページ内位置を確認するため、HTMLを取得しました。' : representative ? '旧版はこのURLを代表の1つに選んでいました。' : classification?.kind === 'full' ? '旧版で詳しく調べる範囲、または独立したページ形式に当たっていました。' : 'この結果には、このURLを個別に選んだ記録がありません。'],
      ['The earlier version selected the first, second and last discovered URL in natural URL order. That retired selection did not establish the content or response of omitted URLs. Current inspections restore omitted HTML URLs instead of excluding them by format or language.', '旧版は、発見済みURLを文字と数字の順に並べ、先頭・次・末尾を選んでいました。省いたURLの内容や応答が同じとは判断できません。この方式は廃止し、現在はURLの形式や言語を理由に省いたHTMLも検査対象へ戻します。'],
      [...(policy ? [t('Earlier detailed section: ', '旧版で詳しく調べた範囲: ') + (policy.focusPath || t('main pages and representatives', '主要ページと代表URL'))] : []), ...(group ? [t('Recorded URL format: ', '記録されたURL形式: ') + group.pattern, t('Language: ', '言語: ') + group.language, t('Known URLs in this group: ', 'この形式の判明済みURL数: ') + group.total, ...list(group.selected).map(item => t('Representative: ', '代表: ') + item)] : [])]);
    if (fragmentTarget) gates.at(-1).detail += t(' The earlier version limited further links from this supplemental page to response checks. This historical record does not establish their HTML or SEO results.', ' 旧版は、この補足ページから見つかったリンク先を通信確認にとどめていました。この記録では、その先のHTML・SEOを確認できていません。');
  }
  const rawRobots = list(check?.robots?.length ? check.robots : sitemap?.robots);
  const robots = rawRobots.filter(item => item && typeof item === 'object' && typeof item.allowed === 'boolean');
  const denied = robots.find(item => item.allowed === false), disabled = robots.length && robots.every(item => item.mode === 'disabled');
  const robotsKnown = robots.length > 0, robotsPartial = Boolean(check?.robotsOmitted || sitemap?.robotsOmitted || rawRobots.length !== robots.length || request?.finalUrl && robots.length && !robots.some(item => urlKey(item.url) === urlKey(request.finalUrl))), reason = text(request?.reason || row?.reason || page?.reason);
  const oldRobotsDenied = !robotsKnown && (reason === 'robots-disallowed' || reason.startsWith('robots-unavailable'));
  add('robots', ['Actual PageGate robots decision', 'PageGateのrobots.txt判断'], denied || oldRobotsDenied ? 'blocked' : robotsKnown ? disabled || robotsPartial ? 'warning' : 'pass' : 'unknown', robotsKnown || oldRobotsDenied ? 'observed' : 'unknown',
    [denied || oldRobotsDenied ? 'A robots-policy decision stopped this request.' : disabled ? 'robots.txt enforcement was disabled for this request.' : robotsPartial ? 'Saved decisions allow the recorded hops, but some decision evidence was omitted.' : robotsKnown ? 'The recorded PageGate policy allowed the checked request hops.' : 'No per-request robots decision was saved.', denied || oldRobotsDenied ? 'robots.txtに関する判断で、この通信を止めました。' : disabled ? 'この通信ではrobots.txtに従う設定が無効でした。' : robotsPartial ? '保存された通信先は許可されていますが、一部の判断記録が省略されています。' : robotsKnown ? '記録された通信先では、PageGateのルール確認を通過しています。' : '通信ごとのrobots.txt判断は保存されていません。'],
    [oldRobotsDenied ? 'The old failure reason is known, but its exact matched rule and robots response are not recorded.' : 'These are PageGate’s actual decisions. robots.txt denial, HTTP refusal and noindex are different facts. A missing decision does not mean allowed.', oldRobotsDenied ? '以前の失敗理由は分かりますが、一致したルールやrobots.txtの応答は記録されていません。' : 'PageGateが実際に行った判断です。robots.txtでの禁止、HTTPの拒否、noindexは別の情報です。記録なしを「許可」とは扱いません。'],
    robots.length ? robots.flatMap(item => ruleEvidence(item, lang)) : reason ? [reason] : []);
  const googleRules = robots.filter(item => item.mode === 'parsed' && item.googlebot && typeof item.googlebot.allowed === 'boolean');
  const googleDenied = googleRules.some(item => item.googlebot.allowed === false);
  const googlePartial = robotsPartial || googleRules.length !== robots.length;
  add('googlebot-robots', ['Googlebot rules in the same robots.txt', '同じrobots.txtでのGooglebot向けルール'], googleDenied ? 'blocked' : googleRules.length ? googlePartial ? 'warning' : 'pass' : 'unknown', googleRules.length ? 'derived' : 'unknown',
    [googleDenied ? 'The saved robots rules disallow Googlebot at a checked hop.' : googleRules.length ? 'The saved robots rules allow Googlebot at the evaluated hops.' : 'Googlebot rules were not evaluated in this record.', googleDenied ? '保存したルールでは、確認した通信先の一部がGooglebot向けに禁止されています。' : googleRules.length ? '評価できた通信先は、保存したルールでGooglebot向けに許可されています。' : 'この記録にはGooglebot向けのルール評価がありません。'],
    [googlePartial ? 'Not every request hop has a saved Googlebot rule evaluation. Available evaluations use the same saved robots document; no Googlebot request or search-index check was made.' : 'This is a calculation from the same saved robots document. No Googlebot request was made; it does not establish Google’s actual response, crawl frequency, or index status.', googlePartial ? 'すべての通信先についてGooglebot向けルールを評価できた記録ではありません。評価できた部分も同じrobots.txtを使った計算であり、Googlebotとしての通信や検索登録の確認は行っていません。' : '同じrobots.txtの記録を使ったルール上の判定です。Googlebotとして通信しておらず、Googleの実際の応答・巡回頻度・検索登録を確認した結果ではありません。'],
    googleRules.flatMap(item => ruleEvidence({ ...item.googlebot, url: item.url, policyUrl: item.policyUrl, mode: 'parsed' }, lang)));
  if (googleDenied) gates.at(-1).detail += t(' If this page should be publicly searchable, review the matched Disallow rule and its intended scope. Keep deliberate exclusions.', ' 検索に出す予定のページなら、一致したDisallowとその対象範囲を見直してください。意図した非公開・除外の指定は維持してください。');
  const responseKnown = Number.isInteger(request?.status), networkAllowed = responseKnown && request.status >= 200 && request.status < 300;
  add('response', ['HTTP response and redirects', 'HTTP応答と転送'], networkAllowed ? 'pass' : responseKnown ? 'blocked' : request ? 'warning' : 'unknown', request ? 'observed' : 'unknown',
    [responseKnown ? 'Recorded HTTP ' + request.status + '.' : request ? 'No complete HTTP response was recorded.' : 'This URL has not produced a saved response.', responseKnown ? 'HTTP ' + request.status + 'を記録しました。' : request ? '完了したHTTP応答は記録されていません。' : 'このURLの応答は保存されていません。'],
    ['Response evidence belongs to this inspection time. A redirect may lead to a different URL; an HTTP success is not proof of HTML or SEO completion.', 'この検査時点の応答です。転送先は別のURLになる場合があり、HTTP成功だけではHTMLやSEOの検査完了を意味しません。'],
    [...(observedThrough ? [t('Observed through a redirect request starting at: ', '次のURLから転送されて確認: ') + observedThrough] : []), ...objects(request?.redirectChain).map(hop => 'HTTP ' + hop.status + ' ' + hop.url + ' → ' + text(hop.location)), ...(request?.finalUrl ? [t('Final URL: ', '最終URL: ') + request.finalUrl] : []), ...(request?.contentType ? ['Content-Type: ' + request.contentType] : []), ...list(request?.linkHeader).map(value => 'Link: ' + text(value)), ...(reason ? [t('Recorded reason: ', '記録された理由: ') + reason] : []), ...(Number.isInteger(request?.requestCount) ? [t('Network attempts: ', '通信の試行回数: ') + request.requestCount] : []), ...(Number.isInteger(request?.cacheHits) ? [t('Reused cached responses: ', '再利用した応答: ') + request.cacheHits] : [])]);
  const complete = page?.parseState === 'complete', nonHtml = page?.parseState === 'not-html' || row?.state === 'not-html', resourceOnly = currentRole === 'resource';
  add('html', ['HTML inspection', 'HTMLを読めたか'], complete ? 'pass' : nonHtml || resourceOnly && !responseOnly ? 'info' : page ? 'warning' : 'unknown', page || nonHtml || resourceOnly ? 'observed' : 'unknown',
    [complete ? 'The HTML was read completely.' : nonHtml ? 'This response was not an HTML page.' : responseOnly ? 'The earlier version checked only the response; HTML and SEO remain uninspected.' : resourceOnly ? 'This URL is handled as a resource, without an HTML or SEO inspection.' : omitted ? 'This URL was not fetched individually; its HTML and SEO are unverified.' : page ? 'The HTML was not completely inspected.' : 'No completed HTML inspection is recorded.', complete ? 'HTMLを最後まで読みました。' : nonHtml ? 'HTMLページではない応答でした。' : responseOnly ? '旧版は通信結果だけを確認し、HTMLの解析やSEOの検査を省いていました。' : resourceOnly ? '画像やスクリプトなどのURLとして扱い、HTMLの解析やSEOの検査はしていません。' : omitted ? 'このURLは個別に取得していません。HTML・SEOは未確認です。' : page ? 'HTML全体の確認は終わっていません。' : '完了したHTML検査の記録はありません。'],
    [resourceOnly && !complete ? 'Resource checks concern the HTTP response. Even a successful text/html response does not become an HTML or SEO audit; review any response-type or link findings separately.' : 'Only served HTML is parsed. JavaScript-created navigation, login-only content and live browser interactions are not evaluated.', resourceOnly && !complete ? 'このURLでは通信結果を確認します。成功した応答がtext/htmlでも、HTML・SEOの検査済みにはなりません。応答の種類やリンクに関する指摘は別に確認してください。' : 'サーバーが返したHTMLを解析します。JavaScriptで作るリンク、ログイン内の内容、ブラウザー操作は検査しません。'],
    page?.parseState ? ['parseState: ' + page.parseState, ...(observedThrough ? [t('HTML observed through the request starting at: ', '次のURLからの通信でHTMLを確認: ') + observedThrough] : [])] : []);
  const facts = directiveFacts(page?.seo, request), metaComplete = complete && facts.metaRecorded && facts.headersRecorded;
  const indexing = { ...facts, complete: metaComplete, state: facts.noindex ? 'noindex' : metaComplete ? 'no-noindex-observed' : 'unknown', noindex: facts.noindex ? true : metaComplete ? false : null, nofollow: facts.nofollow ? true : metaComplete ? false : null };
  add('indexing', ['Search-result directives', '検索結果への掲載指定'], facts.noindex ? 'warning' : metaComplete ? 'pass' : 'unknown', facts.directives.length || metaComplete ? 'observed' : 'unknown',
    [facts.noindex ? 'A general or Googlebot noindex / none directive is present.' : metaComplete ? 'No general or Googlebot noindex directive was found in the inspected HTML and response headers.' : 'There is not enough evidence to rule out a noindex directive.', facts.noindex ? '一般向け、またはGooglebot向けのnoindex / noneがあります。' : metaComplete ? '確認したHTMLと応答ヘッダーに、一般向け・Googlebot向けのnoindexは見つかりませんでした。' : 'noindexがないと判断するための記録が足りません。'],
    ['noindex asks a search engine not to show the page after it can read the directive; it does not stop PageGate fetching it. Absence of noindex is not proof that the page is indexed.', 'noindexは、検索エンジンが指定を読めたときに検索結果へ出さないよう求める設定です。PageGateの取得は止めません。noindexがなくても、実際に検索登録されている証拠にはなりません。'],
    facts.directives.map(item => item.source === 'header' ? 'X-Robots-Tag: ' + item.text : 'meta name="' + item.name + '" content="' + item.text + '"' + (item.line ? t(' · line ', ' · 行 ') + item.line : '')));
  if (facts.noindex) gates.at(-1).detail += t(' If the page should appear in search, review the recorded meta tag or X-Robots-Tag and remove the restriction only if it was unintended.', ' 検索に出す予定のページなら、記録されたmetaタグまたはX-Robots-Tagを確認し、意図しない指定だった場合にだけ修正してください。');
  add('nofollow', ['Following-link hints', 'リンクをたどる指定'], facts.nofollow ? 'warning' : metaComplete ? 'pass' : 'unknown', facts.directives.length || metaComplete ? 'observed' : 'unknown',
    [facts.nofollow ? 'A general or Googlebot nofollow / none directive is present.' : metaComplete ? 'No page-level general or Googlebot nofollow directive was found.' : 'Page-level nofollow evidence is incomplete.', facts.nofollow ? '一般向け、またはGooglebot向けのnofollow / noneがあります。' : metaComplete ? 'ページ単位の一般向け・Googlebot向けnofollowは見つかりませんでした。' : 'ページ単位のnofollowを判断する記録が足りません。'],
    ['This is separate from robots.txt. PageGate still audits discovered links; the presence of nofollow is not proof of how often Google will follow them.', 'robots.txtとは別の指定です。PageGateは発見したリンクを引き続き検査します。nofollowの有無だけでは、Googleが実際にリンクをたどる頻度は分かりません。'],
    facts.applied.filter(item => item.nofollow).map(item => item.source + ' ' + item.name + ': ' + item.text));
  const canonicals = objects(page?.seo?.canonicals), usable = canonicals.filter(item => item.resolvedUrl && item.inHead && !list(item.unsupportedAttributes).length);
  const canonicalKnown = complete && page?.seo?.version === 1 && Array.isArray(page.seo.canonicals);
  const canonical = { state: canonicals.length ? usable.length ? 'declared' : 'invalid' : canonicalKnown ? 'not-observed' : 'unknown', records: canonicals, targets: [...new Set(usable.map(item => item.resolvedUrl))] };
  add('canonical', ['Preferred URL declaration', '代表URLの指定（canonical）'], canonicals.length && !usable.length || canonical.targets.length > 1 ? 'warning' : canonicalKnown || canonicals.length ? 'info' : 'unknown', canonicalKnown || canonicals.length ? 'observed' : 'unknown',
    [canonicals.length ? canonical.targets.length > 1 ? 'Different usable canonical targets were recorded.' : usable.length ? 'A preferred URL is declared.' : 'Canonical declarations were present but not usable as recorded.' : canonicalKnown ? 'No canonical declaration was recorded in the inspected HTML/header metadata.' : 'Canonical metadata is not available.', canonicals.length ? canonical.targets.length > 1 ? '使えるcanonicalの指定先が複数あります。' : usable.length ? '代表URLの指定があります。' : 'canonicalはありますが、記録された形では利用できません。' : canonicalKnown ? '確認したHTML・ヘッダーの情報にcanonicalの指定はありません。' : 'canonicalを判断する情報がありません。'],
    ['A canonical is a preference signal, not a crawl prohibition. Google may choose a different canonical; this scan does not observe that selection. Verify that the recorded target is the intended representative URL; resolve unintended or conflicting declarations.', 'canonicalは代表URLの希望を伝える情報で、巡回の禁止ではありません。Googleが別のURLを選ぶこともあり、この検査では実際の選択を確認しません。記録した指定先が意図した代表URLか確認し、誤った指定や競合があれば修正してください。'],
    canonicals.map(item => (item.fromHeader ? 'Link header: ' : 'HTML canonical: ') + text(item.href || item.text) + (item.resolvedUrl ? ' → ' + item.resolvedUrl : '') + (item.line ? t(' · line ', ' · 行 ') + item.line : '')));
  return { url, found, state: currentState, role: currentRole, recordedState, currentState, recordedRole, currentRole, currentStateDiffers: currentState !== recordedState && recordedState !== 'unknown', observedThrough, gates, sources: uniqueSources, sourceCount: Math.max(referring?.count || 0, row?.sourceCount || 0, new Set(uniqueSources.map(item => item.url)).size), robots, indexing, canonical, check: check || null, page: page || null, guides: CRAWL_DETAIL_GUIDES };
}

function observation(value) {
  if (!value || typeof value !== 'object') return value;
  const result = {};
  for (const key of ['sourceUrl', 'tag', 'attribute', 'text', 'name', 'line', 'column', 'snippet', 'href', 'resolvedUrl', 'inHead', 'fromHeader', 'unsupportedAttributes']) if (own(value, key)) result[key] = value[key];
  return result;
}
/** Retain facts about attempted pages, never repeat an old pending frontier. */
export function compactCrawlDetails(scan = {}) {
  const index = indexFor(scan), rows = [], resources = [];
  const terminal = new Set();
  const retain = (records, result, role = null) => {
    for (const [url, row] of records) if (row.state !== 'unvisited') {
      const refs = index.referring.get(url), savedRole = row.role || role;
      terminal.add(url);
      result.push({ url, state: row.state, ...(savedRole ? { role: savedRole } : {}), reason: row.reason || null, sources: list(row.sources), ...(row.sourceUrl ? { sourceUrl: row.sourceUrl } : {}), ...(row.parentUrl ? { parentUrl: row.parentUrl } : {}), sourceUrls: refs ? refs.rows : list(row.sourceUrls), sourceCount: refs?.count || row.sourceCount || list(row.sourceUrls).length });
    }
  };
  retain(index.discovered, rows);retain(index.resources, resources, 'resource');
  const pages = [...index.pages.values()].map(page => {
    terminal.add(urlKey(page.url));
    const saved = { url: page.url, title: text(page.title), finalUrl: page.finalUrl ?? null, status: page.status ?? null, parseState: page.parseState, reason: page.reason ?? null };
    if (page.inspectionRole === 'fragment-target') saved.inspectionRole = 'fragment-target';
    if (page.seo?.version === 1) {
      saved.seo = { version: 1 };
      for (const name of ['robots', 'canonicals']) if (Array.isArray(page.seo[name])) saved.seo[name] = page.seo[name].map(observation);
      if (Array.isArray(page.seo.xRobotsTag)) saved.seo.xRobotsTag = [...page.seo.xRobotsTag];
      if (page.seo.indexing) saved.seo.indexing = { noindex: page.seo.indexing.noindex, scopes: list(page.seo.indexing.scopes) };
    }
    return saved;
  });
  const checks = [...index.checks.values()].filter(check => terminal.has(urlKey(check.requestedUrl)) || !['cancelled', 'check-limit'].includes(check.reason)).map(check => {
    const saved = {};
    for (const key of ['requestedUrl', 'finalUrl', 'status', 'contentType', 'outcome', 'reason', 'redirectChain', 'xRobotsTag', 'linkHeader', 'robots', 'robotsOmitted', 'readMode', 'requestCount', 'cacheHits']) if (own(check, key)) saved[key] = check[key];
    return saved;
  });
  return { version: 1, pages, checks, discovery: { pages: rows, ...(resources.length ? { resources } : {}), sitemaps: [...index.sitemaps.values()], excluded: [...index.excluded.values()] }, ...(index.trace ? { crawlTrace: index.trace } : {}) };
}

/** Validate the added optional snapshot without treating arbitrary nested text as HTML. */
export function validCrawlDiagnostics(value) {
  if (value == null) return true;
  if (!value || value.version !== 1 || !Array.isArray(value.pages) || !Array.isArray(value.checks)) return false;
  if (value.pages.some(page => !page || typeof page.url !== 'string' || typeof page.parseState !== 'string')) return false;
  if (value.checks.some(check => !check || typeof check.requestedUrl !== 'string' || !['ok', 'broken', 'unverified', 'skipped'].includes(check.outcome))) return false;
  if (!value.discovery || ['pages', 'sitemaps', 'excluded'].some(key => !Array.isArray(value.discovery[key]) || value.discovery[key].some(row => !row || typeof row.url !== 'string'))) return false;
  if (value.discovery.resources != null && (!Array.isArray(value.discovery.resources) || value.discovery.resources.some(row => !row || typeof row.url !== 'string' || row.role !== 'resource' || !['checked-resource', 'unvisited', 'unavailable'].includes(row.state)))) return false;
  return value.crawlTrace == null || value.crawlTrace.version === 1 && Array.isArray(value.crawlTrace.robots);
}
