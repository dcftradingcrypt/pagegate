import { parse } from 'parse5';

const SPACE = /[\t\n\f\r ]/;
const collapse = (value) => String(value ?? '').replace(/\s+/gu, ' ').trim();
const MAX_PAGINATION_LINKS = 32;
const paginationClasses = new Set(['pagination', 'paging', 'pager', 'pagenavi', 'page-numbers', 'wp-pagenavi', 'wp-block-query-pagination', 'wp-block-query-pagination-numbers', 'wp-block-query-pagination-next', 'wp-block-query-pagination-previous']);
const articleNavigationClasses = new Set(['no-pagination', 'no-pager', 'post-navigation', 'article-navigation', 'post-nav', 'article-nav']);
const paginationLabel = /\bpagination\b|\bpage\s+navigation\b|\bnavigate\s+pages\b|ページ(?:送り|分け|切り替え|ナビゲーション|ネーション)/iu;
const articleNavigationLabel = /\b(?:article|post)s?\s+navigation\b|\bnavigation\s+(?:between|for)\s+(?:articles|posts)\b|\b(?:next|previous|prev)\s+(?:article|post)\b|(?:次|前)の?記事|記事(?:間の?|の)?ナビゲーション/iu;

function paginationContext(node, labelledText) {
  let found = false;
  for (let current = node; current; current = current.parentNode) {
    const attrs = attributes(current);
    const classes = (attrs.class ?? '').toLowerCase().split(/\s+/u);
    const label = [attrs['aria-label'], ...(attrs['aria-labelledby'] ?? '').split(/\s+/u).map(id => labelledText.get(id))].filter(Boolean).join(' ');
    if (classes.some(value => articleNavigationClasses.has(value)) || articleNavigationLabel.test(label)) return false;
    if (classes.some(value => paginationClasses.has(value)) || paginationLabel.test(label)) found = true;
  }
  return found;
}

function paginationLink(node, attrs, base, labelledText) {
  if (node.tagName !== 'a' && !(node.tagName === 'link' && inHead(node))) return null;
  if (hiddenFromAssistiveTechnology(node)) return null;
  if (node.tagName === 'a' && (!paginationContext(node, labelledText) || articleNavigationLabel.test([attrs['aria-label'], humanText(node), attrs.title].filter(Boolean).join(' ')))) return null;
  const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/u).filter(value => value === 'next' || value === 'prev');
  const distinct = [...new Set(rel)];
  let relation = distinct.length === 1 ? distinct[0] : null, evidence = 'rel', pageNumber;
  if (!relation) {
    if (distinct.length || node.tagName !== 'a') return null;
    const label = collapse(attrs['aria-label'] || humanText(node) || attrs.title).toLowerCase();
    const text = collapse(humanText(node));
    if (/^[1-9]\d*$/u.test(text) && Number.isSafeInteger(Number(text))) { relation = 'page'; pageNumber = Number(text); }
    else if (/^(?:next(?:\s+page)?|次(?:の?ページ)?へ?|[›»→>]+)$/iu.test(label) || /(?:^|\s)next(?:\s|$)/u.test(attrs.class ?? '')) relation = 'next';
    else if (/^(?:prev(?:ious)?(?:\s+page)?|前(?:の?ページ)?へ?|[‹«←<]+)$/iu.test(label) || /(?:^|\s)(?:prev|previous)(?:\s|$)/u.test(attrs.class ?? '')) relation = 'prev';
    else return null;
    evidence = 'navigation';
  }
  const resolvedUrl = httpUrl(attrs.href, base);
  return resolvedUrl ? { href: attrs.href, resolvedUrl, relation, evidence, context: node.tagName === 'a' ? 'pagination' : 'head', ...(pageNumber === undefined ? {} : { pageNumber }) } : null;
}

function walk(node, visit) {
  visit(node);
  for (const child of node.childNodes ?? []) walk(child, visit);
  // Template contents are inert; do not claim that their URLs are requested.
}

function attributes(node) {
  return Object.fromEntries((node.attrs ?? []).map(({ name, value }) => [name, value]));
}

function humanText(node) {
  if (node.nodeName === '#text') return node.value ?? '';
  if (['script', 'style', 'template'].includes(node.tagName)) return '';
  if (node.tagName === 'img') return attributes(node).alt ?? '';
  return (node.childNodes ?? []).map(humanText).join(' ');
}

function inHead(node) {
  for (let parent = node.parentNode; parent; parent = parent.parentNode) if (parent.tagName === 'head') return true;
  return false;
}

function hiddenFromAssistiveTechnology(node) {
  for (let current = node; current; current = current.parentNode) {
    const attrs = attributes(current);
    if ('hidden' in attrs || 'inert' in attrs || attrs['aria-hidden']?.toLowerCase() === 'true') return true;
  }
  return false;
}

function sourceObservation(node, input, url, attribute = '', text = '') {
  const location = node?.sourceCodeLocation;
  const attributeLocation = location?.attrs?.[attribute];
  const start = location?.startOffset;
  const end = location?.endOffset ?? location?.startTag?.endOffset;
  const label = collapse(text);
  return {
    sourceUrl: url, tag: node?.tagName ?? 'document', attribute, text: label.slice(0, 1000), textTruncated: label.length > 1000,
    line: attributeLocation?.startLine ?? location?.startLine ?? null,
    column: attributeLocation?.startCol ?? location?.startCol ?? null,
    snippet: typeof start === 'number' && typeof end === 'number' ? input.slice(start, Math.min(end, start + 500)) : '',
  };
}

/** Keep metadata evidence separate from navigable links and crawl budgets. */
function extractSeo(nodes, input, url, base) {
  const documentNode = nodes.find((node) => node.tagName === 'html');
  const headNode = nodes.find((node) => node.tagName === 'head');
  const observation = (node, attribute = '', text = '') => sourceObservation(node, input, url, attribute, text);
  const labelledText = new Map();
  for (const node of nodes) {
    const id = attributes(node).id;
    if (id && !labelledText.has(id)) labelledText.set(id, collapse(humanText(node)));
  }
  const seo = {
    version: 1, titleElements: [], descriptions: [], canonicals: [], robots: [], headings: [], images: [], paginationLinks: [], paginationLinksTruncated: false, languageAlternates: [], languageAlternatesTruncated: false,
    lang: observation(documentNode, 'lang', attributes(documentNode ?? {}).lang ?? ''),
    viewports: [], structuredData: [], documentEvidence: observation(documentNode), headEvidence: observation(headNode),
  };
  for (const node of nodes) {
    const attrs = attributes(node);
    const name = (attrs.name ?? '').toLowerCase().trim();
    const insideHead = inHead(node);
    if (node.tagName === 'title' && insideHead) seo.titleElements.push(observation(node, '', humanText(node)));
    if (node.tagName === 'meta') {
      if (name === 'description' && insideHead) seo.descriptions.push(observation(node, 'content', attrs.content ?? ''));
      if (name === 'viewport' && insideHead) seo.viewports.push(observation(node, 'content', attrs.content ?? ''));
      // Google honors robots meta in the body too. News-only rules remain scoped.
      if (['robots', 'googlebot', 'googlebot-news'].includes(name)) seo.robots.push({ ...observation(node, 'content', attrs.content ?? ''), name });
    }
    if (node.tagName === 'link' && (attrs.rel ?? '').toLowerCase().split(/\s+/u).includes('canonical')) {
      seo.canonicals.push({
        ...observation(node, 'href', attrs.href ?? ''), href: attrs.href ?? '', resolvedUrl: httpUrl(attrs.href, base), inHead: insideHead,
        unsupportedAttributes: ['hreflang', 'lang', 'media', 'type'].filter((name) => name in attrs),
      });
    }
    if (node.tagName === 'link' && insideHead && (attrs.rel ?? '').toLowerCase().split(/\s+/u).includes('alternate') && attrs.hreflang?.trim()) {
      if (seo.languageAlternates.length < 32) {
        seo.languageAlternates.push({
          ...observation(node, 'href', attrs.href ?? ''), inHead: true,
          language: attrs.hreflang.trim().slice(0, 64), resolvedUrl: httpUrl(attrs.href, base),
        });
      } else seo.languageAlternatesTruncated = true;
    }
    const pagination = paginationLink(node, attrs, base, labelledText);
    if (pagination) {
      const entry = { ...observation(node, 'href', humanText(node)), ...pagination };
      if (seo.paginationLinks.length < MAX_PAGINATION_LINKS) seo.paginationLinks.push(entry);
      else {
        seo.paginationLinksTruncated = true;
        // Keep explicit next/previous declarations even after a long numbered pager.
        const replace = pagination.evidence === 'rel' ? seo.paginationLinks.findIndex(link => link.evidence !== 'rel') : -1;
        if (replace !== -1) seo.paginationLinks[replace] = entry;
      }
    }
    const semanticLevel = /^h[1-6]$/u.test(node.tagName ?? '') ? Number(node.tagName[1])
      : attrs.role?.toLowerCase() === 'heading' && /^[1-6]$/u.test(attrs['aria-level'] ?? '') ? Number(attrs['aria-level']) : null;
    if (semanticLevel && !hiddenFromAssistiveTechnology(node)) {
      seo.headings.push({ ...observation(node, '', humanText(node)), level: semanticLevel });
    }
    if (node.tagName === 'img') {
      seo.images.push({
        ...observation(node, 'alt', attrs.alt ?? attrs.src ?? ''), src: attrs.src ?? '', altPresent: 'alt' in attrs, alt: attrs.alt ?? null,
        decorative: hiddenFromAssistiveTechnology(node) || ['presentation', 'none'].includes((attrs.role ?? '').toLowerCase()),
        alternateName: Boolean((attrs['aria-label'] ?? '').trim() || (attrs['aria-labelledby'] ?? '').trim().split(/\s+/u).some((id) => labelledText.get(id))),
      });
    }
    if (node.tagName === 'script' && (attrs.type ?? '').trim().toLowerCase() === 'application/ld+json') {
      const raw = (node.childNodes ?? []).map((child) => child.value ?? '').join('');
      let validJson = false, jsonType = 'invalid', error = null;
      try { const value = JSON.parse(raw); validJson = true; jsonType = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value; }
      catch (cause) { error = String(cause.message ?? 'Invalid JSON').slice(0, 200); }
      seo.structuredData.push({ ...observation(node, 'type', raw), validJson, jsonType, error });
    }
  }
  return seo;
}

function httpUrl(value, base) {
  if (!String(value ?? '').trim()) return null;
  try {
    const url = new URL(String(value).trim(), base);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/** Tokenize srcset without splitting commas inside URL tokens (including data:). */
export function parseSrcset(input) {
  const result = [];
  const value = String(input ?? '');
  let position = 0;
  while (position < value.length) {
    while (position < value.length && (SPACE.test(value[position]) || value[position] === ',')) position++;
    if (position >= value.length) break;
    const begin = position;
    while (position < value.length && !SPACE.test(value[position])) position++;
    let url = value.slice(begin, position);
    if (url.endsWith(',')) {
      url = url.replace(/,+$/u, '');
      if (url) result.push(url);
      continue;
    }
    const descriptorStart = position;
    let depth = 0;
    while (position < value.length) {
      const character = value[position];
      if (character === '(') depth++;
      else if (character === ')') depth = Math.max(0, depth - 1);
      else if (character === ',' && depth === 0) break;
      position++;
    }
    const descriptors = value.slice(descriptorStart, position).trim().split(/\s+/u).filter(Boolean);
    if (value[position] === ',') position++;
    let width = false;
    let density = false;
    let height = false;
    let valid = Boolean(url);
    for (const descriptor of descriptors) {
      if (/^[1-9]\d*w$/u.test(descriptor) && !width && !density) width = true;
      else if (/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?x$/u.test(descriptor)
        && Number(descriptor.slice(0, -1)) >= 0 && !width && !height && !density) density = true;
      else if (/^[1-9]\d*h$/u.test(descriptor) && !height && !density) height = true;
      else valid = false;
    }
    if (height && !width) valid = false;
    if (valid) result.push(url);
  }
  return result;
}

/** Extract evidence from served HTML, without running scripts or submitting forms. */
export function extractPage(html, { url }) {
  const input = String(html ?? '');
  const document = parse(input, { sourceCodeLocationInfo: true });
  const nodes = [];
  walk(document, (node) => nodes.push(node));
  let base = url;
  for (const node of nodes) {
    if (node.tagName !== 'base' || node.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
    const baseValue = attributes(node).href;
    if (baseValue === undefined) continue;
    // The first href-bearing base owns URL resolution even when it falls
    // back to the document URL. Later bases must not manufacture destinations.
    // Base parsing and the HTTP-only request policy are separate: a valid
    // non-HTTP base must not turn its relative links into local HTTP links.
    try {
      const candidate = new URL(baseValue, url);
      if (!['data:', 'javascript:'].includes(candidate.protocol)) base = candidate.href;
    } catch { /* An invalid first base uses the document URL. */ }
    break;
  }

  const ids = new Set();
  const references = [];
  let title = '';
  for (const node of nodes) {
    const attrs = attributes(node);
    if ('id' in attrs) ids.add(attrs.id);
    if (node.tagName === 'a' && 'name' in attrs) ids.add(attrs.name);
    if (node.tagName === 'title' && !title) title = collapse(humanText(node));
    const add = (attribute, kind, raw = attrs[attribute]) => {
      if (raw === undefined) return;
      // Empty href is a real same-document link; empty image/src is not a useful target.
      const targetUrl = !String(raw).trim() && attribute === 'href' ? httpUrl(base, url) : httpUrl(raw, base);
      if (!targetUrl) return;
      const location = node.sourceCodeLocation;
      const attrLocation = location?.attrs?.[attribute];
      const start = location?.startOffset;
      const end = location?.endOffset ?? location?.startTag?.endOffset;
      const snippet = typeof start === 'number' && typeof end === 'number'
        ? input.slice(start, Math.min(end, start + 500)) : '';
      references.push({
        id: `${url}::ref:${references.length + 1}`,
        sourceUrl: url,
        targetUrl,
        kind,
        tag: node.tagName,
        attribute,
        ...(kind === 'link' ? { rawHref: String(raw) } : {}),
        ...(Object.hasOwn(attrs, 'rel') ? { rel: attrs.rel.slice(0, 512), relTruncated: attrs.rel.length > 512 } : {}),
        text: collapse(['a', 'area'].includes(node.tagName) ? humanText(node) || attrs.alt || attrs.title : attrs.alt || attrs.title).slice(0, 300),
        line: attrLocation?.startLine ?? location?.startLine ?? null,
        column: attrLocation?.startCol ?? location?.startCol ?? null,
        snippet,
      });
    };

    switch (node.tagName) {
      case 'a':
      case 'area':
        add('href', 'link');
        break;
      case 'img':
        add('src', 'image');
        for (const candidate of parseSrcset(attrs.srcset)) add('srcset', 'image', candidate);
        break;
      case 'source': {
        const kind = node.parentNode?.tagName === 'picture' ? 'image' : 'media';
        add('src', kind);
        for (const candidate of parseSrcset(attrs.srcset)) add('srcset', kind, candidate);
        break;
      }
      case 'script':
        add('src', 'script');
        break;
      case 'link': {
        const rel = (attrs.rel ?? '').toLowerCase().split(/\s+/u);
        if (rel.includes('stylesheet')) add('href', 'stylesheet');
        else if (rel.some((value) => ['icon', 'apple-touch-icon', 'apple-touch-icon-precomposed', 'mask-icon'].includes(value))) add('href', 'image');
        break;
      }
      case 'iframe':
        add('src', 'iframe');
        break;
    }
  }
  return { title, ids: [...ids], references, seo: extractSeo(nodes, input, url, base) };
}
