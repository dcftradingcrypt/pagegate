import { canonicalSiteUrl, withoutFragment } from './compare.mjs';
import { analyzeUrlGrowth, URL_GROWTH_RULES } from './url-growth.mjs';

const guides = {
  title: 'https://developers.google.com/search/docs/appearance/title-link',
  description: 'https://developers.google.com/search/docs/appearance/snippet',
  canonical: 'https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls',
  robots: 'https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag',
  images: 'https://www.w3.org/WAI/tutorials/images/decision-tree/',
  headings: 'https://www.w3.org/WAI/tutorials/page-structure/headings/',
  language: 'https://www.w3.org/WAI/WCAG22/Techniques/html/H57',
  viewport: 'https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/viewport',
  structuredData: 'https://developers.google.com/search/docs/appearance/structured-data/sd-policies',
};

export const SEO_RULES = Object.freeze([
  'seo-title-missing', 'seo-title-multiple', 'seo-title-duplicate',
  'seo-description-missing', 'seo-description-multiple', 'seo-description-duplicate',
  'seo-canonical-missing', 'seo-canonical-invalid', 'seo-canonical-conflict',
  'seo-canonical-outside-head', 'seo-canonical-relative', 'seo-canonical-fragment', 'seo-canonical-attributes',
  'seo-noindex', 'seo-h1-missing', 'seo-image-alt-missing', 'seo-lang-missing',
  'seo-viewport-missing', 'seo-viewport-zoom', 'seo-structured-data-invalid',
  ...URL_GROWTH_RULES,
]);

function headerObservation(url, name, value) {
  return { sourceUrl: url, tag: 'HTTP', attribute: name, text: value, line: null, column: null, snippet: `${name}: ${value}`.slice(0, 500) };
}

// Commas inside Link URLs and quoted parameters are not field separators.
function linkFields(input) {
  const fields = [];
  let begin = 0, angle = false, quote = false, escape = false;
  for (let index = 0; index < input.length; index++) {
    const char = input[index];
    if (escape) { escape = false; continue; }
    if (quote && char === '\\') { escape = true; continue; }
    if (char === '"' && !angle) quote = !quote;
    if (!quote && char === '<') angle = true;
    if (!quote && char === '>') angle = false;
    if (char === ',' && !angle && !quote) { fields.push(input.slice(begin, index)); begin = index + 1; }
  }
  fields.push(input.slice(begin));
  return fields;
}

function headerCanonicals(values, url) {
  const canonicals = [];
  for (const value of values) for (const field of linkFields(value)) {
    const match = /^\s*<([^>]*)>(.*)$/u.exec(field);
    if (!match) continue;
    const rel = /(?:^|;)\s*rel\s*=\s*(?:"([^"]*)"|([^;\s]+))/iu.exec(match[2]);
    if (!(rel?.[1] ?? rel?.[2] ?? '').toLowerCase().split(/\s+/u).includes('canonical')) continue;
    let resolvedUrl = null;
    try { const target = new URL(match[1], url); if (['http:', 'https:'].includes(target.protocol) && !target.username && !target.password && match[1].trim()) resolvedUrl = target.href; } catch { /* retained as invalid evidence */ }
    canonicals.push({ ...headerObservation(url, 'Link', field.trim()), href: match[1], resolvedUrl, inHead: true, fromHeader: true, unsupportedAttributes: [] });
  }
  return canonicals;
}

const parameterDirectives = new Set(['max-snippet', 'max-image-preview', 'max-video-preview', 'unavailable_after']);

/** Interpret only general and Google web-search noindex rules, with bot scope. */
export function seoIndexing(seo, url) {
  const sources = [];
  const scopes = new Set();
  for (const meta of seo.robots ?? []) {
    if (!['robots', 'googlebot'].includes(meta.name)) continue;
    const directives = meta.text.toLowerCase().split(/[\s,]+/u);
    if (directives.some((directive) => directive === 'noindex' || directive === 'none')) {
      sources.push(meta); scopes.add(meta.name === 'robots' ? 'all' : 'googlebot');
    }
  }
  for (const raw of seo.xRobotsTag ?? []) {
    let agent = null;
    for (let part of raw.toLowerCase().split(',')) {
      part = part.trim();
      const prefix = /^([a-z][a-z\d_-]*):\s*(.*)$/u.exec(part);
      if (prefix && !parameterDirectives.has(prefix[1])) { agent = prefix[1]; part = prefix[2]; }
      if (agent !== null && agent !== 'googlebot' && agent !== '*') continue;
      if (part.split(/\s+/u).some((directive) => directive === 'noindex' || directive === 'none')) {
        sources.push(headerObservation(url, 'X-Robots-Tag', raw)); scopes.add(agent === 'googlebot' ? 'googlebot' : 'all'); break;
      }
    }
  }
  return { noindex: Boolean(sources.length), scopes: [...scopes], sources };
}

export function withResponseSeo(seo, check) {
  if (!seo) return undefined;
  const url = check.finalUrl ?? check.requestedUrl;
  const result = {
    ...seo, xRobotsTag: check.xRobotsTag ?? [],
    canonicals: [...seo.canonicals, ...headerCanonicals(check.linkHeader ?? [], url)],
  };
  result.indexing = seoIndexing(result, url);
  return result;
}

function evaluatedPages(report) {
  const pages = new Map();
  for (const page of report.pages ?? []) {
    if (page.parseState !== 'complete' || page.seo?.version !== 1 || !Number.isInteger(page.status) || page.status < 200 || page.status >= 300) continue;
    const finalUrl = withoutFragment(page.finalUrl ?? page.url);
    if (!pages.has(finalUrl)) pages.set(finalUrl, page);
  }
  return [...pages.values()];
}

export function createSeoAudit(report) {
  return { version: 1, rules: [...SEO_RULES], pagesEvaluated: evaluatedPages(report).map((page) => withoutFragment(page.finalUrl ?? page.url)) };
}

const normalized = (text) => String(text ?? '').replace(/\s+/gu, ' ').trim().toLowerCase();
const quoted = (text) => JSON.stringify(String(text).slice(0, 180));
const MAX_RELATED_PAGES = 50;
const MAX_DUPLICATE_OBSERVATIONS = 20;

function paginationFamily(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  url.hash = '';
  const identity = url.href;
  const parameters = ['page', 'paged'].filter(name => url.searchParams.has(name));
  const directory = /^(.*\/)page\/([1-9]\d*)\/?$/u.exec(url.pathname);
  const filename = /^(.*\/[^/]+)_([1-9]\d*)\.(html?)$/u.exec(url.pathname);
  if (parameters.length > 1 || parameters.length && (directory || filename)) return null;
  let number = 1, explicit = false;
  if (parameters.length) {
    const values = url.searchParams.getAll(parameters[0]);
    if (values.length !== 1 || !/^[1-9]\d*$/u.test(values[0])) return null;
    number = Number(values[0]); explicit = true; url.searchParams.delete(parameters[0]);
  } else if (directory) {
    number = Number(directory[2]); explicit = true; url.pathname = directory[1];
  } else if (filename) {
    number = Number(filename[2]); explicit = true; url.pathname = `${filename[1]}.${filename[3]}`;
  }
  if (!Number.isSafeInteger(number)) return null;
  url.pathname = url.pathname.replace(/\/+$/u, '') || '/';
  url.searchParams.sort();
  return { identity, key: url.href, number, explicit, numberedFilename: !!filename };
}

function paginationLanguage(page) {
  const lang = normalized(page.seo.lang?.text);
  return !page.seo.lang?.textTruncated && lang !== 'und' && /^[a-z]{2,8}(?:-[a-z\d]{1,8})*$/u.test(lang) ? lang : null;
}

function mainHeading(page) {
  const headings = (page.seo.headings ?? []).filter(heading => heading.level === 1);
  return headings.length === 1 && !headings[0].textTruncated ? normalized(headings[0].text) || null : null;
}

// A numeric filename alone cannot identify pagination. Require a recorded
// HTML pager/rel link within that family; preserve origin, locale, category,
// and every query parameter other than the explicit page number.
function provenPaginationSeries(pages) {
  const byUrl = new Map(), series = new Map();
  for (const page of pages) {
    const family = paginationFamily(page.finalUrl ?? page.url);
    if (family) byUrl.set(family.identity, { page, family, language: paginationLanguage(page) });
  }
  for (const { page, family, language } of byUrl.values()) {
    if (!language || !Array.isArray(page.seo.paginationLinks)) continue;
    for (const link of page.seo.paginationLinks.slice(0, 32)) {
      if (!link || !['rel', 'navigation'].includes(link.evidence)) continue;
      if (link.tag === 'a' ? link.context !== 'pagination'
        : link.tag !== 'link' || link.context !== 'head' || link.evidence !== 'rel') continue;
      const target = paginationFamily(link.resolvedUrl);
      if (!target || target.key !== family.key || !(target.explicit || family.explicit) || target.number === family.number) continue;
      if (link.relation === 'next' ? target.number !== family.number + 1
        : link.relation === 'prev' ? target.number !== family.number - 1
          : link.relation !== 'page' || link.evidence !== 'navigation' || link.pageNumber !== target.number) continue;
      const checkedTarget = byUrl.get(target.identity);
      if (checkedTarget && checkedTarget.language !== language) continue;
      // Head next/previous links can also navigate between independent posts.
      // Ambiguous numbered filenames need matching, unambiguous main headings
      // on both checked pages when no visible pagination context proves them.
      if (link.context === 'head' && (family.numberedFilename || target.numberedFilename)) {
        const heading = mainHeading(page);
        if (!checkedTarget || !heading || heading !== mainHeading(checkedTarget.page)) continue;
      }
      const key = `${language}|${family.key}`;
      series.set(page, key);
      if (checkedTarget) series.set(checkedTarget.page, key);
    }
  }
  return series;
}

/** HTML suggestions are not ranking predictions or release-blocking HTTP errors. */
export function analyzeSeo(report) {
  const findings = [];
  const pages = evaluatedPages(report);
  const add = (page, rule, content) => {
    const targetUrl = withoutFragment(page.finalUrl ?? page.url);
    findings.push({
      stableKey: `${rule}|${canonicalSiteUrl(targetUrl, report)}`, rule, severity: 'warning', category: 'seo', priority: 'medium',
      sourceUrl: targetUrl, targetUrl, evidenceIds: [], auditVersion: 1, relatedPages: [targetUrl], observations: [],
      ...content,
    });
  };
  for (const page of pages) {
    const seo = page.seo;
    const noindex = seoIndexing(seo, page.finalUrl ?? page.url);
    if (noindex.noindex) add(page, 'seo-noindex', {
      priority: 'high', observations: noindex.sources, guideUrl: guides.robots,
      title: 'Confirm that this page should be excluded from Google Search',
      detail: 'The response contains a general or Googlebot noindex rule. If Google can crawl the page, that rule asks it not to show this page in web search. This may be intentional for a preview, private, or utility page.',
      fix: 'If this page should appear in search, remove the relevant noindex or none directive from the recorded meta tag or HTTP header, then recheck. Keep it when exclusion is intentional. Use Search Console to verify actual indexing; this scan does not read Google’s index.',
      titleJa: 'このページを検索に出さない設定でよいか確認',
      detailJa: 'Googleの検索結果に出さない「noindex」が、HTMLまたはHTTPヘッダーにあります。Googleがこの設定を読み取れる場合に適用されます。テスト用・非公開用のページなら意図した設定かもしれません。',
      fixJa: '検索に出したいページなら、下の証拠にある noindex または none を取り除いて再検査します。出したくないページなら残します。実際にGoogleへ登録されているかはSearch Consoleで確認してください。',
    });
    if (!seo.titleElements.some((element) => element.text.trim())) add(page, 'seo-title-missing', {
      priority: 'high', observations: seo.titleElements.length ? seo.titleElements : [seo.headEvidence], guideUrl: guides.title,
      title: 'Give this page a descriptive title', detail: 'No non-empty <title> element was found in the served HTML head. A page title helps identify the page in browser tabs and can influence its search result title.',
      fix: 'Add one title describing this specific page, such as “Service name and purpose | Site name”. Use the actual subject of this page. If JavaScript supplies the title, verify the rendered result separately.',
      titleJa: 'ページの内容が分かるタイトルを付ける', detailJa: '取得したHTMLの <head> に、文字が入った <title> がありません。ブラウザーのタブや検索結果で、このページの内容を伝えにくくなります。',
      fixJa: 'このページ固有の内容を表すタイトルを設定します。例えば「サービス名と用途 | サイト名」の形です。JavaScriptで付けている場合は、実際に表示した画面でも確認してください。',
    });
    if (seo.titleElements.length > 1) add(page, 'seo-title-multiple', {
      observations: seo.titleElements, guideUrl: guides.title, title: 'Resolve multiple title elements',
      detail: `The HTML head contains ${seo.titleElements.length} title elements. Their values can come from competing page or template settings.`,
      fix: 'Keep one descriptive title for the page. Check both the site template and the page’s SEO settings so they do not each output a title.',
      titleJa: '重複して出力されているタイトルを整理', detailJa: `<title> が ${seo.titleElements.length} 個あります。共通テンプレートとページ側の設定が重なっている可能性があります。`,
      fixJa: 'ページの内容を表す <title> を1つ残します。共通テンプレートとSEO設定の両方から出ていないか確認してください。',
    });
    if (!noindex.noindex && !seo.descriptions.some((element) => element.text.trim())) add(page, 'seo-description-missing', {
      severity: 'info', observations: seo.descriptions.length ? seo.descriptions : [seo.headEvidence], guideUrl: guides.description,
      title: 'Write a useful search description', detail: 'No non-empty meta description was found in the served HTML head. Google can still build a snippet from page content; a missing description does not prove a ranking penalty.',
      fix: 'Add a short, page-specific summary explaining what visitors will find. Start with important landing pages. Google may show different text depending on the search, so do not treat a fixed character count as a pass/fail rule.',
      titleJa: '検索結果向けの説明文を用意', detailJa: 'HTMLの <head> に meta description の説明文がありません。Googleは本文から説明を作ることもあり、未設定だけで順位が下がると断定はできません。',
      fixJa: '「誰が、何を知る・利用できるページか」を短く具体的に書きます。まず入口になる重要なページから設定してください。決まった文字数に合わせるだけではなく、内容が伝わる文章にします。',
    });
    if (seo.descriptions.length > 1) add(page, 'seo-description-multiple', {
      observations: seo.descriptions, guideUrl: guides.description, title: 'Keep one intended meta description', detail: `The HTML head contains ${seo.descriptions.length} meta description elements.`,
      fix: 'Choose one accurate description of this page and remove duplicate template or plugin output.',
      titleJa: '説明文の重複出力を整理', detailJa: `meta description が ${seo.descriptions.length} 個あります。`, fixJa: 'ページに合う説明文を1つにまとめ、テンプレートやプラグインからの二重出力を直します。',
    });

    const canonicals = seo.canonicals;
    if (!noindex.noindex && !canonicals.length) add(page, 'seo-canonical-missing', {
      severity: 'info', priority: 'low', observations: [seo.headEvidence], guideUrl: guides.canonical,
      title: 'Consider declaring the preferred URL', detail: 'No rel="canonical" was found in the HTML or Link response header. Google can choose a canonical without this hint; its absence is not proof of duplicate-content trouble.',
      fix: 'If variants of this page can be reached at different URLs, choose the preferred absolute URL and declare it with rel="canonical". A self-referencing canonical is useful on the preferred version too. Do not point unrelated pages to the homepage.',
      titleJa: '代表となるURLの指定を検討', detailJa: 'HTMLとHTTPのLinkヘッダーに canonical の指定がありません。Googleが自動で代表URLを選ぶこともあるため、未設定だけで不具合とは断定できません。',
      fixJa: '同じ内容が複数のURLで見られる場合は、代表のURLを決めて canonical に完全なURLで設定します。代表ページ自身にもそのURLを設定できます。内容が違うページをまとめてトップページへ向けないでください。',
    });
    const invalid = canonicals.filter((element) => !element.resolvedUrl);
    if (invalid.length) add(page, 'seo-canonical-invalid', {
      priority: 'high', observations: invalid, guideUrl: guides.canonical, title: 'Repair an unusable canonical URL', detail: 'A canonical declaration has an empty, malformed, credential-bearing, or non-HTTP(S) URL.',
      fix: 'Set the intended public HTTP(S) URL without embedded credentials. Confirm that it represents the same content, then inspect the declared page.',
      titleJa: '代表URLの指定を使えるURLに直す', detailJa: 'canonical が空、URLとして不正、認証情報入り、または http / https 以外の形式です。',
      fixJa: '同じ内容を代表する公開ページの完全なURLを設定します。ユーザー名・パスワードを含めず、設定先のページも確認してください。',
    });
    const usable = canonicals.filter((element) => element.resolvedUrl && element.inHead && !element.unsupportedAttributes.length);
    if (new Set(usable.map((element) => element.resolvedUrl)).size > 1) add(page, 'seo-canonical-conflict', {
      priority: 'high', observations: usable, guideUrl: guides.canonical, title: 'Choose one consistent canonical URL', detail: 'This response declares different canonical URLs. The HTML and HTTP header may be sending competing preferences.',
      fix: 'Choose the intended representative of this content, then make template, plugin, and server canonical settings agree.',
      titleJa: '食い違っている代表URLを統一', detailJa: '異なるURLが canonical として指定されています。HTMLとHTTPヘッダーの指定が競合している場合もあります。',
      fixJa: 'この内容を代表するURLを決め、テンプレート・プラグイン・サーバー設定の canonical を一致させます。',
    });
    const misplaced = canonicals.filter((element) => !element.inHead);
    if (misplaced.length) add(page, 'seo-canonical-outside-head', {
      observations: misplaced, guideUrl: guides.canonical, title: 'Move the canonical declaration into the head', detail: 'A canonical link element was parsed outside the document head. Google accepts this HTML hint only in the head.',
      fix: 'Move the canonical link into a valid <head> section and correct markup that prematurely closes the head.',
      titleJa: '代表URLの指定を <head> の中へ移す', detailJa: 'canonical の link 要素が <head> の外にあります。この位置ではGoogleのHTMLによる代表URLの指定として利用されません。',
      fixJa: 'link 要素を正しい <head> の中へ移します。途中の不正なタグで <head> が終了していないかも確認してください。',
    });
    const relative = usable.filter((element) => !/^https?:\/\//iu.test(element.href.trim()));
    if (relative.length) add(page, 'seo-canonical-relative', {
      severity: 'info', priority: 'low', observations: relative, guideUrl: guides.canonical, title: 'Prefer an absolute canonical URL', detail: 'The canonical uses a relative or protocol-relative URL. Google supports relative paths, but absolute URLs make the intended host clearer across deployments.',
      fix: 'Use the complete intended https:// URL. Check environment-specific templates so a preview host does not accidentally become the preferred production URL.',
      titleJa: '代表URLは省略しない形で指定', detailJa: 'canonical が相対URLです。相対指定も使えますが、完全なURLにすると本番・テスト環境で指定先を取り違えにくくなります。',
      fixJa: '意図する https:// から始まる完全なURLにします。テスト環境のURLを本番ページの代表として指定しないよう確認してください。',
    });
    const fragments = usable.filter((element) => new URL(element.resolvedUrl).hash);
    if (fragments.length) add(page, 'seo-canonical-fragment', {
      observations: fragments, guideUrl: guides.canonical, title: 'Remove the section fragment from the canonical URL', detail: 'A canonical URL contains a #fragment. Google generally does not support URL fragments for canonicalization.',
      fix: 'Use the representative page URL without its #section fragment, after confirming it describes the same page.',
      titleJa: '代表URLから #以降の部分を外す', detailJa: 'canonical のURLに #以降のページ内位置が含まれています。Googleの代表URL指定では通常この形式を使いません。',
      fixJa: '同じページを指すことを確かめ、#以降を外したページのURLを設定します。',
    });
    const unsupported = canonicals.filter((element) => element.unsupportedAttributes.length);
    if (unsupported.length) add(page, 'seo-canonical-attributes', {
      observations: unsupported, guideUrl: guides.canonical, title: 'Separate canonical and alternate-link attributes', detail: 'A canonical link also has hreflang, lang, media, or type attributes. Google does not use those alternate-version annotations as canonical hints.',
      fix: 'Keep the canonical declaration separate. Describe language or media variants in their own appropriate rel="alternate" links.',
      titleJa: '代表URLと別言語・別形式の指定を分ける', detailJa: 'canonical の link に hreflang・lang・media・type のいずれかも付いています。この組み合わせはGoogleの代表URL指定に使われません。',
      fixJa: 'canonical の指定を独立させ、言語・端末・形式などの別版は必要に応じて別の rel="alternate" 要素で指定します。',
    });

    if (!seo.headings.some((heading) => heading.level === 1 && heading.text.trim())) add(page, 'seo-h1-missing', {
      severity: 'info', priority: 'low', observations: [seo.documentEvidence], guideUrl: guides.headings,
      title: 'Check that the main page heading is clear', detail: 'No non-empty first-level heading was found in the served HTML. The visual page may still have a clear title; this scan does not evaluate its styling or rendered JavaScript.',
      fix: 'Check the rendered page. If it lacks a clear main heading, mark its actual topic with a suitable heading. Multiple H1 elements are not automatically treated as a ranking problem.',
      titleJa: 'ページの主な見出しを確認', detailJa: '取得したHTMLに、文字の入った第1階層の見出しがありません。見た目のタイトルやJavaScriptで追加される見出しは、この検査だけでは判断できません。',
      fixJa: '実際の画面で主題が分かるか確認し、不明確なら内容を表す見出しを付けます。H1が複数あることだけを、順位の問題とは判定しません。',
    });
    const missingAlt = seo.images.filter((image) => !image.altPresent && !image.decorative && !image.alternateName);
    if (missingAlt.length) add(page, 'seo-image-alt-missing', {
      category: 'accessibility', observations: missingAlt, guideUrl: guides.images,
      title: 'Describe meaningful images for people who cannot see them', detail: `${missingAlt.length} image${missingAlt.length === 1 ? '' : 's'} have no alt attribute or recorded ARIA text alternative. An intentionally empty alt is not treated as a missing description.`,
      fix: 'For each meaningful image, write a concise alt describing its purpose in this page. For purely decorative images, use alt="". Do not fill decorative images with keywords.',
      titleJa: '画像を見られない人向けの説明を設定', detailJa: `${missingAlt.length} 個の画像に alt 属性も、記録できるARIAの代替説明もありません。飾り用に alt="" とした画像は、この指摘に含めていません。`,
      fixJa: '内容を伝える画像には、このページでの役割が分かる短い説明を付けます。飾りだけの画像は alt="" にします。キーワードを詰め込む必要はありません。',
    });
    if (!seo.lang.text.trim()) add(page, 'seo-lang-missing', {
      category: 'accessibility', observations: [seo.lang], guideUrl: guides.language, title: 'Declare the page’s main language', detail: 'The HTML element has no non-empty lang attribute. Assistive technology can use this declaration to choose pronunciation.',
      fix: 'Set the actual page language on <html>, for example lang="ja" for Japanese or lang="en" for English. This is an accessibility improvement, not a claim that Google needs lang to recognize the page language.',
      titleJa: 'ページで使う言語を指定', detailJa: '<html> に言語を示す lang の値がありません。読み上げソフトが適切な発音を選ぶために役立つ設定です。',
      fixJa: '日本語なら <html lang="ja">、英語なら lang="en" のように、実際の主な言語を設定します。Googleの言語判定や順位を保証する設定ではありません。',
    });
    if (!seo.viewports.some((element) => element.text.trim())) add(page, 'seo-viewport-missing', {
      severity: 'info', category: 'usability', priority: 'low', observations: seo.viewports.length ? seo.viewports : [seo.headEvidence], guideUrl: guides.viewport,
      title: 'Check the mobile viewport setting', detail: 'No non-empty viewport meta setting was found. This is a markup check, not a rendered mobile layout test.',
      fix: 'For a responsive page, consider <meta name="viewport" content="width=device-width, initial-scale=1"> and verify the actual layout on a narrow screen.',
      titleJa: 'スマートフォン向けの表示設定を確認', detailJa: 'viewport の設定がありません。これはHTML上の確認で、スマートフォンの見た目が崩れると断定した結果ではありません。',
      fixJa: '画面幅に合わせるページなら、<meta name="viewport" content="width=device-width, initial-scale=1"> を検討し、小さい画面でも表示を確かめます。',
    });
    const zoomRestricted = seo.viewports.filter((element) => {
      const values = Object.fromEntries(element.text.toLowerCase().split(/[,;]/u).map((part) => part.split('=').map((item) => item.trim())).filter((pair) => pair.length === 2));
      const maximum = Number(values['maximum-scale']);
      return ['no', '0'].includes(values['user-scalable']) || (Number.isFinite(maximum) && maximum > 0 && maximum < 2);
    });
    if (zoomRestricted.length) add(page, 'seo-viewport-zoom', {
      category: 'accessibility', observations: zoomRestricted, guideUrl: guides.viewport, title: 'Let visitors enlarge the page', detail: 'The viewport requests disabled zoom or a maximum scale below 2. Browsers may ignore some restrictions, but the markup can hinder users who need larger text.',
      fix: 'Remove user-scalable=no and restrictive maximum-scale settings. Test zooming and text enlargement in a browser.',
      titleJa: 'ページを拡大できる設定にする', detailJa: 'viewport が拡大を禁止するか、最大倍率を2倍未満に制限しています。ブラウザーによって無視される場合もありますが、大きな文字が必要な人の操作を妨げる指定です。',
      fixJa: 'user-scalable=no や制限の強い maximum-scale を取り除き、ブラウザーで拡大できることを確かめます。',
    });
    const invalidJson = seo.structuredData.filter((element) => !element.validJson);
    if (invalidJson.length) add(page, 'seo-structured-data-invalid', {
      observations: invalidJson, guideUrl: guides.structuredData,
      title: 'Repair invalid JSON in structured data', detail: `${invalidJson.length} JSON-LD script${invalidJson.length === 1 ? '' : 's'} could not be parsed as JSON. This check tests JSON syntax only, not schema requirements or rich-result eligibility.`,
      fix: 'Correct the JSON syntax in the recorded script, such as quotation marks, commas, or missing brackets. Then use Google’s Rich Results Test for type-specific requirements and check the marked-up facts against the visible page.',
      titleJa: '構造化データのJSON文法を直す', detailJa: `${invalidJson.length} 個のJSON-LDがJSONとして読み取れません。確認しているのはJSONの文法で、検索の特別表示に必要な項目や利用資格までは判定していません。`,
      fixJa: '該当する script の引用符・カンマ・括弧などを直します。その後、Googleのリッチリザルトテストで種類ごとの条件を確認し、画面にある事実と一致させます。',
    });
  }

  const paginationSeries = provenPaginationSeries(pages);
  for (const [field, rule, label, labelJa, guide] of [
    ['titleElements', 'seo-title-duplicate', 'title', 'タイトル', guides.title],
    ['descriptions', 'seo-description-duplicate', 'description', '説明文', guides.description],
  ]) {
    const groups = new Map();
    for (const page of pages) {
      if (seoIndexing(page.seo, page.finalUrl ?? page.url).noindex) continue;
      const elements = page.seo[field];
      if (elements.length !== 1 || elements[0].textTruncated) continue;
      const value = normalized(elements[0].text);
      if (!value) continue;
      if (!groups.has(value)) groups.set(value, []);
      groups.get(value).push(page);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const series = paginationSeries.get(group[0]);
      if (series && group.every(page => paginationSeries.get(page) === series)) continue;
      // Pages that deliberately declare the same valid representative are not
      // treated as independent pages with accidentally repeated metadata.
      const representatives = group.map((page) => {
        const usable = page.seo.canonicals.filter((element) => element.resolvedUrl && element.inHead && !element.unsupportedAttributes.length);
        const targets = [...new Set(usable.map((element) => withoutFragment(element.resolvedUrl)))];
        return targets.length === 1 ? targets[0] : withoutFragment(page.finalUrl ?? page.url);
      });
      if (new Set(representatives).size === 1) continue;
      // Every affected page keeps its own finding. Store bounded group examples
      // so serializing those findings grows linearly instead of quadratically.
      const relatedPages = group.slice(0, MAX_RELATED_PAGES).map((page) => withoutFragment(page.finalUrl ?? page.url));
      const relatedPageCount = group.length;
      const relatedPagesTruncated = group.length > relatedPages.length;
      const observations = group.slice(0, MAX_DUPLICATE_OBSERVATIONS).map((related) => related.seo[field][0]);
      const evidenceNote = group.length > MAX_DUPLICATE_OBSERVATIONS ? ` Evidence examples show the first ${MAX_DUPLICATE_OBSERVATIONS} pages.` : '';
      const relatedNote = relatedPagesTruncated ? ` Related URL examples show the first ${MAX_RELATED_PAGES} of ${relatedPageCount} affected pages; every affected page has its own finding.` : '';
      const evidenceNoteJa = group.length > MAX_DUPLICATE_OBSERVATIONS ? ` HTMLの証拠は先頭${MAX_DUPLICATE_OBSERVATIONS}ページを表示します。` : '';
      const relatedNoteJa = relatedPagesTruncated ? ` 関連URLは全${relatedPageCount}ページのうち先頭${MAX_RELATED_PAGES}件を表示します。各対象ページには個別の指摘があります。` : '';
      for (const page of group) add(page, rule, {
        severity: field === 'titleElements' ? 'warning' : 'info', priority: field === 'titleElements' ? 'medium' : 'low',
        observations, observationCount: group.length, relatedPages, relatedPageCount, relatedPagesTruncated, scope: 'site', guideUrl: guide,
        title: `Distinguish this page’s ${label} from other pages`,
        detail: `${group.length} distinct checked pages use the same ${label} after normalizing whitespace and letter case: ${quoted(page.seo[field][0].text)}. This comparison covers only fully read pages in this scan.${evidenceNote}${relatedNote}`,
        fix: `If these pages have different purposes, give each a ${label} that describes its own content. Pages in the same paginated sequence may share titles and descriptions; confirm the navigation when pagination evidence is unavailable. Keep each paginated page's own canonical URL, rather than pointing the sequence to page 1. For intentional copies outside pagination, review their canonical settings. Repeated metadata alone does not prove a search ranking penalty.`,
        titleJa: `他ページと同じ${labelJa}を見直す`,
        detailJa: `検査した ${group.length} ページで${labelJa}が同じです（空白と英字の大文字・小文字は区別せず比較）。内容: ${quoted(page.seo[field][0].text)}。今回、HTMLを最後まで取得できたページ同士を比べています。${evidenceNoteJa}${relatedNoteJa}`,
        fixJa: `内容や目的が違うページなら、それぞれの内容が伝わる${labelJa}に変えます。同じ一覧のページ送りではタイトル・説明文を共通にできます。ページ送りの証拠がない場合は、実際のナビゲーションを確認してください。各ページの canonical はそのページ自身に向け、1ページ目へまとめないでください。ページ送り以外の意図した複製は代表URLの指定を確認します。重複だけで検索順位の低下とは断定できません。`,
      });
    }
  }
  return [...findings, ...analyzeUrlGrowth(report)];
}
