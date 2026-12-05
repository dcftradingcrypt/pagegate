import { canonicalSiteUrl, findCheck, withReportIndex } from './compare.mjs';
import { matchUrlGrowthCause, matchUrlGrowthEdge } from '../web/url-growth-state.js';
export { createUrlGrowthMonitor } from '../web/url-growth-state.js';

export const URL_GROWTH_RULES = Object.freeze(['seo-url-recursive-history', 'seo-url-history-propagation']);
const GUIDE = 'https://developers.google.com/search/docs/crawling-indexing/url-structure';
const MAX_CHAIN_EXAMPLES = 6;
const brief = value => String(value).length > 160 ? `${String(value).slice(0, 157)}…` : String(value);

function siteUrl(value, origin) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const url = new URL(value, origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin || url.username || url.password) return null;
    url.hash = '';
    return url;
  } catch { return null; }
}

function chainEvidence(node, repeatedPath = null) {
  const chain = [];
  for (let current = node; current; current = current.parent) chain.push({ depth: current.depth, path: current.path, parameter: current.parameter });
  chain.reverse();
  const repeated = repeatedPath === null ? [] : chain.filter(item => item.path === repeatedPath);
  let examples = chain;
  if (chain.length > MAX_CHAIN_EXAMPLES) {
    const indices = new Set([0, 1, chain.length - 2, chain.length - 1]);
    if (repeated.length) { indices.add(repeated[0].depth); indices.add(repeated.at(-1).depth); }
    examples = [...indices].sort((a, b) => a - b).map(index => chain[index]);
  }
  return {
    nestedDepth: node.depth, urlNodeCount: chain.length,
    parameterNames: [...new Set(chain.slice(1).map(item => item.parameter))],
    chain: examples, chainOmitted: chain.length - examples.length,
    ...(repeatedPath === null ? {} : { repeatedPath, repeatedPathOccurrences: repeated.length }),
  };
}

/** Inspect literal URL values, without guessing query semantics or fetching them. */
export function inspectUrlNesting(value, { origin, sourceUrl } = {}) {
  const root = siteUrl(value, origin);
  if (!root) return null;
  const source = sourceUrl ? siteUrl(sourceUrl, origin)?.href : null;
  const pending = [{ literal: root.href, parent: null, parameter: null }];
  let firstNested = null, recursive = null, copiedSource = null;
  while (pending.length) {
    const item = pending.pop(), url = siteUrl(item.literal, origin);
    if (!url) continue;
    const node = { path: url.pathname, parameter: item.parameter, parent: item.parent, depth: (item.parent?.depth ?? -1) + 1, repeatedPath: item.parent?.repeatedPath ?? null };
    if (!node.repeatedPath) for (let parent = node.parent; parent; parent = parent.parent) {
      if (parent.path === node.path) { node.repeatedPath = node.path; break; }
    }
    if (node.depth > 0 && !firstNested) firstNested = chainEvidence(node);
    // One ordinary return_to is not a recursive history chain, even if its
    // path happens to match the outer URL. Require two nested URL values.
    if (!recursive && node.depth >= 2 && node.repeatedPath) recursive = chainEvidence(node, node.repeatedPath);
    if (!copiedSource && source && node.depth > 0 && url.href === source) copiedSource = chainEvidence(node);
    if (recursive && (!source || copiedSource)) break;
    for (const [parameter, nested] of url.searchParams) {
      // URLSearchParams performs exactly the query decoding that this level
      // requires. Do not repeatedly decode arbitrary strings or accept host-
      // relative text. Every child must be shorter than its parent literal.
      // The stack stores only pending siblings and small path ancestry, not
      // all ancestor URL strings, so long chains do not require recursion or
      // quadratic retained copies of the encoded history.
      if (nested.length >= item.literal.length || !/^(?:\/|https?:\/\/)/iu.test(nested)) continue;
      pending.push({ literal: nested, parent: node, parameter });
    }
  }
  return { url: root.href, urlLength: root.href.length, firstNested, recursive, copiedSource };
}

function chainText(proof) {
  return proof.chain.map((item, index) => `${index && item.depth > proof.chain[index - 1].depth + 1 ? '… → ' : ''}${item.parameter ? `${brief(item.parameter)}: ` : ''}${brief(item.path)}`).join(' → ');
}

function completePage(page) {
  return page?.parseState === 'complete' && page.status === 200 && page.seo?.version === 1 && !page.evidenceTruncated;
}

/** Report URL-generation evidence; never change the crawl queue or URL identity. */
export function analyzeUrlGrowth(report) {
  return withReportIndex(report, () => analyzeIndexedUrlGrowth(report));
}

function analyzeIndexedUrlGrowth(report) {
  let origin;
  try { origin = new URL(report.effectiveOrigin ?? report.startUrl).origin; } catch { return []; }
  const pages = (report.pages ?? []).filter(completePage), byUrl = new Map(), inspected = new Map();
  for (const page of pages) for (const value of [page.url, page.finalUrl]) {
    const url = siteUrl(value, origin);
    if (url && !byUrl.has(url.href)) byUrl.set(url.href, page);
  }
  const inspect = value => {
    if (!inspected.has(value)) inspected.set(value, inspectUrlNesting(value, { origin }));
    return inspected.get(value);
  };
  const targetResponses = new Map();
  const targetResponse = target => {
    if (!targetResponses.has(target.url)) {
      // Follow the report's usual requested-URL-first / final-alias lookup.
      // An HTTP response (including an error or a headers-only response) and
      // a completed HTML inspection are separate observations.
      const check = findCheck(report, target.url);
      const page = byUrl.get(target.url) ?? byUrl.get(siteUrl(check?.finalUrl, origin)?.href);
      const status = Number.isInteger(check?.status) && check.status >= 100 && check.status <= 599 ? check.status : page?.status ?? null;
      targetResponses.set(target.url, { targetFetched: status !== null, targetStatus: status, targetHtmlComplete: Boolean(page) });
    }
    return targetResponses.get(target.url);
  };
  const findings = new Map(), evidenceSets = new Map(), observationSets = new Map();
  const add = (rule, target, observation, reference = null, sourceFacts = null) => {
    const key = `${rule}|${canonicalSiteUrl(target.url, report, { fragment: false })}`;
    let finding = findings.get(key);
    if (!finding) {
      const proof = observation.urlGrowth, recursive = rule === URL_GROWTH_RULES[0];
      const names = proof.parameterNames.map(name => JSON.stringify(brief(name))).join(', ');
      finding = {
        stableKey: key, rule, severity: 'warning', category: 'seo', priority: recursive ? 'high' : 'medium', auditVersion: 1,
        sourceUrl: observation.sourceUrl, targetUrl: target.url, evidenceIds: [], observations: [], relatedPages: [observation.sourceUrl], guideUrl: GUIDE,
        title: recursive ? 'Nested return URLs repeat a page path and can create more URL variants' : 'A served link embeds the source page’s existing URL history',
        titleJa: recursive ? '戻り先URLが入れ子になり、別URLが増える構造があります' : '移動履歴が付いた別URLをリンクから作っています',
        detail: recursive
          ? `A ${target.urlLength}-character URL contains at least ${proof.nestedDepth} nested same-site URL values. The path ${JSON.stringify(brief(proof.repeatedPath))} occurs ${proof.repeatedPathOccurrences} times in the recorded chain. Parameters: ${names}. Example: ${chainText(proof)}. This is URL-generation evidence, not a claim that page contents are identical or that every linked URL was fetched.`
          : `The served href copies the source URL, including its existing URL-valued query, inside another same-site URL. The source has ${sourceFacts.urlLength} characters and the target has ${target.urlLength}; the recorded copy is ${proof.nestedDepth} URL level(s) inside the target. Parameters: ${names}. Example: ${chainText(proof)}. The destination need not have been fetched for its href to be observed.`,
        detailJa: recursive
          ? `${target.urlLength}文字のURLの中で、同じサイトのURLが少なくとも${proof.nestedDepth}段入れ子になり、パス「${brief(proof.repeatedPath)}」が${proof.repeatedPathOccurrences}回現れます。パラメーター: ${names}。例: ${chainText(proof)}。HTMLの内容が同じだと断定した結果ではありません。リンク先の取得状況は証拠に分けて記録しています。`
          : `取得したHTMLのリンクが、すでに戻り先URLを含む移動元のURLを、次のURLの中へ埋め込んでいます。移動元は${sourceFacts.urlLength}文字、リンク先は${target.urlLength}文字で、移動元を${proof.nestedDepth}段内側に確認しました。パラメーター: ${names}。例: ${chainText(proof)}。リンク先を取得できたかどうかとは別に、HTMLに出ていたリンクを根拠にしています。`,
        fix: 'Repair the link generator that carries the current URL into the next URL. Store only the intended return destination and necessary view options; do not copy an already nested navigation history. Keep meaningful pagination, language, product and filter values. Check the recorded source href and repeated path, then verify that another round trip no longer produces a longer history URL. A canonical declaration alone does not repair these generated links.',
        fixJa: '現在のURLを次のリンクへ埋め込む生成処理を直します。戻り先は必要な移動先と表示条件だけで作り、すでに入っている移動履歴を重ねてコピーしないようにします。ページ番号・言語・商品・絞り込みなど内容に必要な値は残します。証拠のリンク元とhrefを確認し、往復しても履歴付きURLが増えないことを再検査してください。canonicalの指定だけでは、このリンク生成は直りません。',
      };
      findings.set(key, finding); evidenceSets.set(key, new Set()); observationSets.set(key, new Set());
    }
    if (reference && !evidenceSets.get(key).has(reference.id)) {
      evidenceSets.get(key).add(reference.id); finding.evidenceIds.push(reference.id);
    }
    // Repeated elements retain every original reference ID, while the same
    // source/URL proof is stored once instead of copied for each footer link.
    const observationKey = `${observation.attribute}\n${observation.sourceUrl}`;
    if (!observationSets.get(key).has(observationKey)) {
      observationSets.get(key).add(observationKey); finding.observations.push(observation);
    }
  };
  const observation = (page, attribute, target, proof, reference = null) => ({
    sourceUrl: page.finalUrl ?? page.url, tag: reference?.tag ?? 'URL', attribute,
    text: chainText(proof), line: reference?.line ?? null, column: reference?.column ?? null,
    snippet: reference?.snippet || `${attribute}: ${brief(target.url)}`,
    ...(reference ? { referenceId: reference.id } : {}),
    requestedUrl: page.url, finalUrl: page.finalUrl ?? page.url, sourceStatus: page.status, sourceParseState: page.parseState,
    ...targetResponse(target),
    urlGrowth: { ...proof, urlLength: target.urlLength, observedIn: reference ? 'served-href' : attribute },
  });
  for (const page of pages) {
    const identities = [['requested-url', page.url], ['final-url', page.finalUrl ?? page.url]];
    const seen = new Set();
    for (const [attribute, value] of identities) {
      if (seen.has(value)) continue;
      seen.add(value);
      const target = inspect(value);
      if (target?.recursive) add(URL_GROWTH_RULES[0], target, observation(page, attribute, target, target.recursive));
    }
  }
  const propagated = new Map();
  for (const reference of report.references ?? []) {
    if (reference.kind !== 'link') continue;
    const sourceUrl = siteUrl(reference.sourceUrl, origin), page = sourceUrl && byUrl.get(sourceUrl.href);
    if (!page) continue;
    const target = inspect(reference.targetUrl);
    if (!target) continue;
    if (target.recursive) add(URL_GROWTH_RULES[0], target, observation(page, 'href', target, target.recursive, reference), reference);
    const source = inspect(sourceUrl.href);
    if (!source?.firstNested || source.url === target.url) continue;
    if (!propagated.has(target.url)) propagated.set(target.url, new Map());
    const sources = propagated.get(target.url);
    if (!sources.has(source.url)) sources.set(source.url, inspectUrlNesting(target.url, { origin, sourceUrl: source.url })?.copiedSource ?? null);
    const proof = sources.get(source.url);
    if (!proof) continue;
    const evidence = observation(page, 'href', target, proof, reference);
    evidence.urlGrowth.sourceUrlLength = source.urlLength;
    evidence.urlGrowth.sourceHistory = source.firstNested;
    add(URL_GROWTH_RULES[1], target, evidence, reference, source);
  }
  const growth = report.crawlProgress?.urlGrowth ?? report.continuation?.urlGrowth ?? report.urlGrowth;
  for (const finding of findings.values()) {
    const cause = matchUrlGrowthEdge(finding.sourceUrl, { kind: 'link', targetUrl: finding.targetUrl }, growth, { origin }) ?? matchUrlGrowthCause(finding.targetUrl, growth, { origin });
    if (cause) { finding.causeId = cause.id; finding.urlGrowthStatus = 'reproduced'; }
    else finding.urlGrowthStatus = 'observed';
  }
  return [...findings.values()];
}
