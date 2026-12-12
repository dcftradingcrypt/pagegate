export function headerObservation(url, name, value) {
  return { sourceUrl: url, tag: 'HTTP', attribute: name, text: value, line: null, column: null, snippet: `${name}: ${value}`.slice(0, 500) };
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
