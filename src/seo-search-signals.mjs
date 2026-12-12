import { headerObservation, seoIndexing } from './seo-indexing.mjs';

const canonicalGuide = 'https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls';
const sitemapGuide = 'https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap';
const robotsGuide = 'https://developers.google.com/crawling/docs/robots-txt/robots-txt-spec';
const localeGuide = 'https://developers.google.com/search/docs/specialty/international/localized-versions';

const themes = {
  'seo-sitemap-not-found': [
    'An XML sitemap lists a URL that returns 404 or 410', 'サイトマップに404または410のURLがあります',
    'Remove the stale entry or restore the right response. Keep links and sitemap entries pointed at the intended page.',
    '古いURLをサイトマップから外すか、必要なページを復旧します。内部リンクも公開したいURLへそろえます。', sitemapGuide,
  ],
  'seo-sitemap-redirect': [
    'An XML sitemap lists a redirecting URL', 'サイトマップのURLが転送されています',
    'List the accessible preferred destination, not the redirecting URL. If the redirect fails, repair that path first.',
    '転送元ではなく、取得できる代表URLを載せます。転送先まで到達できない場合は先に転送を直します。', sitemapGuide,
  ],
  'seo-sitemap-noindex': [
    'An XML sitemap lists a URL with noindex', '検索対象から外すURLがサイトマップに載っています',
    'If this URL should be excluded, remove it from the sitemap and keep the intended directive. If it should appear in search, remove noindex and verify with Search Console.',
    '検索に出さないページならサイトマップから外し、意図したnoindexを残します。検索に出したいページならnoindexを外し、Search Consoleで確認します。', sitemapGuide,
  ],
  'seo-sitemap-other-canonical': [
    'The sitemap and canonical suggest different URLs', 'サイトマップとcanonicalのURLが食い違っています',
    'Confirm which URL should represent this page. Point the sitemap and canonical to that same URL.',
    'このページを代表するURLを確認し、サイトマップとcanonicalで同じURLを示します。', canonicalGuide,
  ],
  'seo-sitemap-googlebot-blocked': [
    'A sitemap URL matches a Googlebot disallow rule', 'サイトマップのURLをGooglebot向けの規則が拒否しています',
    'If Google should be able to crawl this URL, correct the matched robots.txt rule. Otherwise review whether this URL belongs in the sitemap. A robots.txt block is not proof of search exclusion.',
    'Googleに取得させたいなら該当するrobots.txtの規則を直します。取得を拒否する意図があるならサイトマップから外すか確認します。robots.txtの拒否だけで検索結果への登録可否は決まりません。', robotsGuide,
  ],
  'seo-canonical-target-conflict': [
    'Check what the declared canonical target actually serves', '代表URLの行き先が転送・消失・検索対象外などになっています',
    'Point canonical directly at the intended, accessible and indexable representative. If the target is intentionally different, review the canonical mapping rather than editing unrelated pages.',
    '取得でき、検索対象にしたい代表URLへ直接canonicalを向けます。意図して別のページに向けている場合は、関係のないページを変更せず対応関係を見直します。', canonicalGuide,
  ],
  'seo-hreflang-target-conflict': [
    'A checked HTML hreflang target does not match the declared alternate', '別言語ページの行き先が転送または404・410になっています',
    'Update the HTML hreflang link to the accessible destination for that language. Do not point a missing translation to an unrelated page.',
    '別言語へのhreflangを、対応する取得可能なページへ向けます。翻訳がない場合、無関係なページに向けて埋めないでください。', localeGuide,
  ],
};

export const SEARCH_SIGNAL_RULES = Object.freeze(Object.keys(themes));
const sitemapRules = SEARCH_SIGNAL_RULES.filter(rule => rule.startsWith('seo-sitemap-'));
const canonicalRule = 'seo-canonical-target-conflict';
const localeRule = 'seo-hreflang-target-conflict';

function absolute(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    url.hash = '';
    return url.href;
  } catch { return null; }
}

function firstRecord(map, url, record) {
  if (url && !map.has(url)) map.set(url, record);
}

function observedPage(page) {
  return page?.parseState === 'complete' && page.seo?.version === 1 && page.status >= 200 && page.status < 300;
}

function preferred(page) {
  if (!observedPage(page) || !Array.isArray(page.seo.canonicals)) return { kind: 'unknown' };
  const hints = page.seo.canonicals;
  if (!hints.length) return { kind: 'none' };
  const usable = hints.filter(hint => hint?.inHead && !hint?.unsupportedAttributes?.length && hint.resolvedUrl && !hint.resolvedUrl.includes('#'));
  const unique = new Set(usable.map(hint => absolute(hint.resolvedUrl)));
  return unique.size === 1 && !unique.has(null) && hints.length === usable.length
    ? { kind: 'canonical', url: [...unique][0], observations: usable.slice(0, 5) } : { kind: 'unknown' };
}

function redirectAt(check, url) {
  return check?.redirectChain?.find(hop => absolute(hop?.url) === url && [301, 302, 303, 307, 308].includes(hop?.status) && typeof hop.location === 'string' && hop.location.trim());
}

/** Exact URLs only, built once per report; this layer performs no requests. */
export function searchSignalContext(report) {
  const pages = new Map(), checks = new Map(), listed = new Map(), policies = new Map();
  for (const page of report.pages ?? []) if (observedPage(page)) firstRecord(pages, absolute(page.finalUrl ?? page.url), page);
  for (const check of report.checks ?? []) firstRecord(checks, absolute(check.requestedUrl), check);
  for (const row of report.discovery?.sitemapObservations ?? []) firstRecord(listed, absolute(row.url), row);
  for (const candidate of report.discovery?.pages ?? []) {
    if (candidate.sources?.includes('sitemap')) firstRecord(listed, absolute(candidate.url), candidate);
  }
  for (const policy of report.crawlTrace?.robots ?? []) firstRecord(policies, absolute(policy.url), policy);
  const originUrl = absolute(report.effectiveOrigin ?? report.startUrl ?? report.config?.startUrl);
  return { pages, checks, listed, policies, origin: originUrl ? new URL(originUrl).origin : null };
}

function analyzeTarget(context, url) {
  const check = context.checks.get(url);
  const page = context.pages.get(url);
  const redirect = redirectAt(check, url);
  if (redirect) return { kind: 'redirect', check, observations: [headerObservation(url, 'Location', `${redirect.status} ${redirect.location}`)] };
  if (check && [404, 410].includes(check.status) && absolute(check.finalUrl) === url) {
    return { kind: 'missing', check, observations: [headerObservation(url, 'HTTP status', String(check.status))] };
  }
  // A received successful final document's own URL is proven even when it was
  // reached by following another URL's redirect. Never attribute its directives to the alias.
  const direct = check?.outcome === 'ok' && check.status >= 200 && check.status < 300 && absolute(check.finalUrl) === url;
  if (page || direct) {
    const indexing = seoIndexing(page?.seo ?? { xRobotsTag: check?.xRobotsTag }, url);
    if (indexing.noindex) return { kind: 'noindex', observations: indexing.sources };
    if (page) return { kind: 'page', page, canonical: preferred(page) };
    if (direct && check.contentType && !['text/html', 'application/xhtml+xml'].includes(check.contentType.split(';', 1)[0].trim().toLowerCase())) return { kind: 'document' };
  }
  return { kind: 'unknown' };
}

function matchedGooglebot(context, url) {
  const check = context.checks.get(url);
  const decision = check?.robots?.find(step => absolute(step?.url) === url && step.mode === 'parsed' && typeof step.googlebot?.allowed === 'boolean');
  if (!decision || !decision.policyUrl) return null;
  const policy = context.policies.get(absolute(decision.policyUrl));
  return policy?.mode === 'parsed' && !policy.bodyTruncated ? decision : null;
}

const described = {
  redirect: ['redirects', '転送を返します'],
  missing: ['returns 404 or 410', '404または410を返します'],
  noindex: ['declares noindex', 'noindexが指定されています'],
  canonical: ['declares another canonical', 'さらに別のcanonicalを指定しています'],
};

function sitemapObservation(url, candidate) {
  return { sourceUrl: absolute(candidate?.sitemapSourceUrl) ?? url, tag: 'sitemap', attribute: 'loc', line: null, column: null, text: url, snippet: `XML sitemap <loc>: ${url}`.slice(0, 500) };
}

const pass = () => ({ state: 'pass' });
const unknown = () => ({ state: 'unknown' });
function conflict(rule, url, observations, detail, detailJa) {
  const [title, titleJa, fix, fixJa, guideUrl] = themes[rule];
  return { state: 'fail', finding: {
    rule, title, titleJa, fix, fixJa, guideUrl, detail, detailJa, severity: 'warning', priority: 'high', category: 'seo',
    scope: 'site', auditVersion: 1, sourceUrl: url, targetUrl: url, relatedPages: [url], evidenceIds: [],
    observations: observations.filter(Boolean),
  } };
}

function sitemapSignal(context, rule, url, target) {
  if (!context.listed.has(url)) return unknown();
  const proof = sitemapObservation(url, context.listed.get(url));
  if (rule === 'seo-sitemap-googlebot-blocked') {
    const robot = matchedGooglebot(context, url);
    if (!robot) return unknown();
    if (robot.googlebot.allowed) return pass();
    const matched = robot.googlebot.matchedRule;
    const ruleText = matched?.pattern ?? matched?.path ?? '';
    const source = { ...headerObservation(robot.policyUrl, 'Googlebot · Disallow', ruleText || '(matched rule)'), tag: 'robots.txt', line: matched?.line ?? null };
    return conflict(rule, url, [proof, source], 'This URL was listed in a sitemap, but the downloaded robots.txt rules tested by PageGate disallow Googlebot. No request was made as Googlebot and actual index status is unknown.', '今回検出したサイトマップのURLを、取得したrobots.txtでGooglebot向けに判定すると拒否になります。Googlebotとしての通信や実際の登録状態は確認していません。');
  }
  if (rule === 'seo-sitemap-other-canonical') {
    if (target.kind !== 'page' || target.canonical.kind === 'unknown') return unknown();
    if (target.canonical.kind !== 'canonical' || target.canonical.url === url) return pass();
    const to = target.canonical.url;
    return conflict(rule, url, [proof, ...target.canonical.observations], `The URL in the sitemap declares ${to} as its canonical. This is the site's declaration, not Google's selected URL.`, `掲載URLは ${to} を代表として指定しています。実際にGoogleが選択したURLは未確認です。`);
  }
  const expected = {
    'seo-sitemap-not-found': 'missing',
    'seo-sitemap-redirect': 'redirect',
    'seo-sitemap-noindex': 'noindex',
  }[rule];
  if (target.kind === expected) {
    const [en, ja] = described[expected];
    return conflict(rule, url, [proof, ...target.observations], `The URL observed in an XML sitemap ${en}. Review the URL that the sitemap is asking search engines to consider.`, `XMLサイトマップに載っているURLが${ja}。検索対象として載せるURLを確認してください。`);
  }
  // Other observed conflicts are not proof this URL is repaired: e.g. a 404
  // turning into a redirect, or a noindex check losing its entire response.
  return ['page', 'document'].includes(target.kind) ? pass() : unknown();
}

function canonicalSignal(context, url, targetOf) {
  const source = context.pages.get(url);
  const declaration = preferred(source);
  if (declaration.kind === 'unknown') return unknown();
  if (declaration.kind === 'none' || declaration.url === url) return pass();
  const to = declaration.url;
  if (new URL(to).origin !== context.origin) return unknown();
  const target = targetOf(to);
  let type = target.kind;
  let observations = target.observations ?? [];
  if (type === 'page') {
    if (target.canonical.kind === 'unknown') return unknown();
    if (target.canonical.kind !== 'canonical' || target.canonical.url === to) return pass();
    type = 'canonical';
    observations = target.canonical.observations;
  }
  if (type === 'document') return pass();
  if (!described[type]) return unknown();
  const [en, ja] = described[type];
  return conflict(canonicalRule, url, [...declaration.observations, ...observations], `Its canonical points to ${to}, which ${en} in this inspection. This is not a report of what Google selected.`, `canonical の行き先 ${to} は今回の検査で${ja}。Googleが選択したURLを示すものではありません。`);
}

function localeSignal(context, url, targetOf) {
  const source = context.pages.get(url);
  if (!source || !Array.isArray(source.seo.languageAlternates)) return unknown();
  const bad = [];
  let incomplete = Boolean(source.seo.languageAlternatesTruncated);
  for (const alternate of source.seo.languageAlternates) {
    if (!alternate.inHead || !alternate.language || !alternate.resolvedUrl || alternate.resolvedUrl.includes('#')) continue;
    const to = absolute(alternate.resolvedUrl);
    if (!to || to === url) continue;
    if (new URL(to).origin !== context.origin) { incomplete = true; continue; }
    const target = targetOf(to);
    if (['missing', 'redirect'].includes(target.kind)) bad.push({ to, alternate, target });
    else if (!['page', 'document', 'noindex'].includes(target.kind)) incomplete = true;
  }
  if (!bad.length) return incomplete ? unknown() : pass();
  const example = bad[0];
  const [en, ja] = described[example.target.kind];
  return conflict(localeRule, url, bad.slice(0, 4).flatMap(entry => [entry.alternate, ...entry.target.observations]), `${bad.length} recorded HTML alternate link(s) reach a redirect or a missing destination. Example: ${example.to} ${en}. No conclusion is drawn for unrequested URLs or annotations in another format.`, `取得したHTMLの別言語リンクのうち ${bad.length} 件に転送またはリンク切れを確認しました。例: ${example.to} は${ja}。未取得先や他形式での指定は判定しません。`);
}

export function searchSignalResult(context, rule, url, targetOf = target => analyzeTarget(context, target)) {
  url = absolute(url);
  if (!url) return unknown();
  if (rule === canonicalRule) return canonicalSignal(context, url, targetOf);
  if (rule === localeRule) return localeSignal(context, url, targetOf);
  if (sitemapRules.includes(rule)) return sitemapSignal(context, rule, url, targetOf(url));
  return unknown();
}

export function searchSignalFindings(context) {
  const findings = [];
  // Cache only during one synchronous pass, not in a report or checkpoint.
  const targetCache = new Map();
  const targetOf = url => {
    if (!targetCache.has(url)) targetCache.set(url, analyzeTarget(context, url));
    return targetCache.get(url);
  };
  const add = (rule, url) => {
    const result = searchSignalResult(context, rule, url, targetOf);
    if (result.state === 'fail') findings.push(result.finding);
  };
  for (const url of context.listed.keys()) for (const rule of sitemapRules) add(rule, url);
  for (const url of context.pages.keys()) {
    add(canonicalRule, url);
    add(localeRule, url);
  }
  return findings;
}
