const REDIRECTS = new Set([301, 302, 303, 307, 308]);

/** Keep nearby redirect responses reusable without retaining every HTML body. */
export function createResponseCache({ maxEntries, maxBytes }) {
  const entries = new Map();
  let retainedBytes = 0;
  const remove = (key) => {
    const entry = entries.get(key);
    if (!entry) return false;
    retainedBytes -= entry.bytes;
    return entries.delete(key);
  };
  const trim = () => {
    for (const [key, entry] of entries) {
      if (entries.size <= maxEntries && retainedBytes <= maxBytes) break;
      // In-flight responses still coalesce. They are reconsidered on settlement.
      if (entry.settled) remove(key);
    }
  };
  const cache = {
    get size() { return entries.size; },
    get retainedBytes() { return retainedBytes; },
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      entries.delete(key); entries.set(key, entry);
      return entry.promise;
    },
    set(key, promise) {
      remove(key);
      const entry = { promise, bytes: 0, settled: false };
      entries.set(key, entry);
      Promise.resolve(promise).then((response) => {
        if (entries.get(key) !== entry) return;
        // JS strings use at most two bytes per code unit; avoid allocating a
        // second encoded copy merely to measure a potentially large body.
        entry.bytes = typeof response?.body === 'string' ? response.body.length * 2 : 0;
        entry.settled = true; retainedBytes += entry.bytes; trim();
      }, () => { if (entries.get(key) === entry) remove(key); });
      trim();
      return cache;
    },
    delete: remove,
    clear() { entries.clear(); retainedBytes = 0; },
  };
  return cache;
}

export function normalizeHttpUrl(value, base) {
  const url = new URL(value, base);
  if (!['http:', 'https:'].includes(url.protocol)) throw new TypeError('Only HTTP and HTTPS URLs are supported.');
  if (url.username || url.password) throw new TypeError('URLs containing credentials are not supported.');
  url.hash = '';
  return url.href;
}


/** Fetches HTTP with bounded bodies and DNS validation on every redirect hop. */
export function createFetchUrl(requestOnce) {
  return async function fetchUrl(input, options = {}) {
  const opts = {
    timeoutMs: 8000, maxBytes: 2000000, maxRedirects: 8,
    allowPrivate: false, readMode: 'html', ...options,
  };
  const requestedUrl = normalizeHttpUrl(input);
  let currentUrl = requestedUrl;
  const seen = new Set();
  const redirectChain = [];
  const robots = [];
  let robotsOmitted = 0, requestCount = 0, cacheHits = 0;
  const result = (outcome, reason, response = {}) => ({
    check: {
      requestedUrl, finalUrl: currentUrl, status: response.status ?? null,
      contentType: response.contentType ?? null, outcome, reason, redirectChain,
      xRobotsTag: response.xRobotsTag ?? [], linkHeader: response.linkHeader ?? [],
      readMode: opts.readMode, requestCount, cacheHits,
      ...(opts.beforeRequest ? { robots, robotsOmitted } : {}),
    },
    body: response.body ?? '', truncated: response.truncated ?? false,
  });
  while (true) {
    if (opts.signal?.aborted) return result('unverified', 'cancelled');
    if (seen.has(currentUrl)) return result('broken', 'redirect-loop');
    seen.add(currentUrl);
    try {
      if (opts.beforeRequest) {
        const policy = await opts.beforeRequest(currentUrl);
        if (policy?.robots) robots.push(policy.robots);
        if (policy?.robotsEvidenceOmitted) robotsOmitted++;
        if (policy && !policy.allowed) return result(policy.reason === 'robots-disallowed' ? 'skipped' : 'unverified', policy.reason);
      }
      const key = `${opts.readMode}:${currentUrl}`;
      let responsePromise = opts.responseCache?.get(key);
      if (!responsePromise) {
        requestCount++;
        responsePromise = requestOnce(currentUrl, opts);
        opts.responseCache?.set(key, responsePromise);
      } else cacheHits++;
      const response = await responsePromise;
      if (REDIRECTS.has(response.status)) {
        redirectChain.push({ url: currentUrl, status: response.status, location: response.location });
        if (!response.location) return result('broken', 'redirect-missing-location', response);
        if (redirectChain.length > opts.maxRedirects) return result('broken', 'redirect-limit', response);
        try { currentUrl = normalizeHttpUrl(response.location, currentUrl); }
        catch { return result('broken', 'redirect-invalid-location', response); }
        continue;
      }
      if (response.status === 404 || response.status === 410 || response.status >= 500) return result('broken', `http-${response.status}`, response);
      if (response.status >= 200 && response.status < 300) {
        if (response.truncated) return result('unverified', 'body-limit', response);
        return result('ok', null, response);
      }
      return result('unverified', `http-${response.status}`, response);
    } catch (error) {
      return result('unverified', error.reason ?? 'connection-error');
    }
  }
}

}


function robotOctets(value) {
  return encodeURI(value).replace(/%25([\da-f]{2})/gi, '%$1').replace(/%([\da-f]{2})/gi, (_, hex) => {
    const char = String.fromCharCode(Number.parseInt(hex, 16));
    return /^[A-Za-z\d_.~-]$/.test(char) ? char : `%${hex.toUpperCase()}`;
  });
}

/** Allow/Disallow groups, merged matching groups, wildcard and end anchoring. */
export const ROBOTS_TRACE_LIMITS = Object.freeze({ policies: 32, rules: 128, ruleCharacters: 512, rawTextCharacters: 8192, crawlDelays: 16, valueCharacters: 128, bytes: 8 * 1024 * 1024 });

function ruleEvidence(rule) {
  return {
    directive: rule.allow ? 'allow' : 'disallow',
    path: rule.path.slice(0, ROBOTS_TRACE_LIMITS.ruleCharacters),
    ...(rule.path.length > ROBOTS_TRACE_LIMITS.ruleCharacters ? { pathTruncated: true } : {}),
    line: rule.line, specificity: rule.length, group: rule.group,
  };
}

export function parseRobots(text, product = 'PageGate') {
  const groups = [];
  let group = { agents: [], rules: [], crawlDelay: [] };
  let hadDirective = false;
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const [index, rawLine] of lines.entries()) {
    const line = rawLine.split('#', 1)[0].trim();
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (hadDirective) { groups.push(group); group = { agents: [], rules: [], crawlDelay: [] }; hadDirective = false; }
      if (value) group.agents.push(value.toLowerCase());
    } else if ((key === 'allow' || key === 'disallow') && group.agents.length) {
      hadDirective = true;
      if (value) group.rules.push({ allow: key === 'allow', path: value, line: index + 1 });
    } else if (key === 'crawl-delay' && group.agents.length) {
      // Observed for the report only. It deliberately does not change the
      // existing Allow/Disallow grouping or add unimplemented request delays.
      group.crawlDelay.push({ value, line: index + 1 });
    }
  }
  groups.push(group);
  groups.forEach((item, index) => { item.number = index + 1; });
  let selected = groups.filter((item) => item.agents.includes(product.toLowerCase()));
  const specific = selected.length > 0;
  if (!selected.length) selected = groups.filter((item) => item.agents.includes('*'));
  const selection = specific ? 'specific' : selected.length ? 'wildcard' : 'none';
  const selectedAgents = specific ? [product.toLowerCase()] : selected.length ? ['*'] : [];
  let ignoredRuleCount = 0;
  const rules = selected.flatMap((item) => item.rules.map(rule => ({ ...rule, group: item.number }))).flatMap((rule) => {
    try {
      const path = robotOctets(rule.path);
      const anchored = path.endsWith('$');
      const body = anchored ? path.slice(0, -1) : path;
      const pattern = body.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      return [{ ...rule, length: (body.replace(/\*/g, '').match(/%[\dA-F]{2}|./g) ?? []).length, pattern: new RegExp(`^${pattern}${anchored ? '$' : ''}`) }];
    } catch { ignoredRuleCount++; return []; }
  });
  const matchingRules = (url) => {
    const target = new URL(url);
    const path = robotOctets(target.pathname + target.search);
    return rules.filter((rule) => rule.pattern.test(path)).sort((a, b) => b.length - a.length || Number(b.allow) - Number(a.allow));
  };
  const test = url => matchingRules(url)[0]?.allow ?? true;
  test.explain = url => {
    const matched = matchingRules(url);
    return { product, allowed: matched[0]?.allow ?? true, selection, selectedAgents: [...selectedAgents], matchedRule: matched.length ? ruleEvidence(matched[0]) : null, matchedRuleCount: matched.length, ignoredRuleCount };
  };
  test.describe = () => {
    const delays = selected.flatMap(item => item.crawlDelay);
    return {
      product, selection, selectedAgents: [...selectedAgents], groupCount: selected.length,
      ruleCount: rules.length, ignoredRuleCount,
      rules: rules.slice(0, ROBOTS_TRACE_LIMITS.rules).map(ruleEvidence),
      rulesOmitted: Math.max(0, rules.length - ROBOTS_TRACE_LIMITS.rules),
      crawlDelay: delays.slice(0, ROBOTS_TRACE_LIMITS.crawlDelays).map(({ value, line }) => ({ value: value.slice(0, ROBOTS_TRACE_LIMITS.valueCharacters), line, ...(value.length > ROBOTS_TRACE_LIMITS.valueCharacters ? { valueTruncated: true } : {}) })),
      crawlDelayOmitted: Math.max(0, delays.length - ROBOTS_TRACE_LIMITS.crawlDelays), crawlDelaySupported: false,
    };
  };
  return test;
}
