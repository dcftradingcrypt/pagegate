import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import ipaddr from 'ipaddr.js';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);

class NetworkError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
}

export function normalizeHttpUrl(value, base) {
  const url = new URL(value, base);
  if (!['http:', 'https:'].includes(url.protocol)) throw new TypeError('Only HTTP and HTTPS URLs are supported.');
  if (url.username || url.password) throw new TypeError('URLs containing credentials are not supported.');
  url.hash = '';
  return url.href;
}

export function isPublicAddress(address) {
  try { return ipaddr.process(address).range() === 'unicast'; }
  catch { return false; }
}

function abortable(promise, signal) {
  if (signal.aborted) return Promise.reject(new NetworkError('cancelled'));
  return new Promise((resolve, reject) => {
    const abort = () => reject(new NetworkError('cancelled'));
    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

async function pinnedAddress(host, allowPrivate, signal) {
  const hostname = host.replace(/^\[|\]$/g, '');
  let addresses;
  if (isIP(hostname)) addresses = [{ address: hostname, family: isIP(hostname) }];
  else {
    try { addresses = await abortable(lookup(hostname, { all: true, verbatim: true }), signal); }
    catch (error) { if (signal.aborted) throw error; throw new NetworkError('dns-error'); }
  }
  if (!addresses.length) throw new NetworkError('dns-error');
  if (!allowPrivate && addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new NetworkError('blocked-private-address');
  }
  // The resolved address is supplied directly to the socket lookup. A second DNS
  // lookup cannot turn a checked public host into a private destination.
  return addresses.find(({ family }) => family === 4) ?? addresses[0];
}

function decodeBody(buffer, contentType) {
  const header = /charset\s*=\s*["']?([^;\s"']+)/i.exec(contentType ?? '');
  const prefix = buffer.subarray(0, 2048).toString('latin1');
  const meta = /<meta\b[^>]*charset\s*=\s*["']?([^\s"'/>;]+)/i.exec(prefix);
  try { return new TextDecoder(header?.[1] ?? meta?.[1] ?? 'utf-8').decode(buffer); }
  catch { return buffer.toString('utf8'); }
}

async function requestOnce(urlString, options) {
  const deadline = AbortSignal.timeout(options.timeoutMs);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  try {
    if (signal.aborted) throw new NetworkError('cancelled');
    const url = new URL(urlString);
    const pinned = await pinnedAddress(url.hostname, options.allowPrivate, signal);
    return await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        if (error) reject(error); else resolve(value);
      };
      const transport = url.protocol === 'https:' ? https : http;
      const req = transport.request(url, {
        method: 'GET', agent: false, signal, family: pinned.family,
        headers: { 'User-Agent': 'PageGate/0.1.0', Accept: '*/*', 'Accept-Encoding': 'identity' },
        lookup(_hostname, lookupOptions, callback) {
          if (lookupOptions?.all) callback(null, [pinned]);
          else callback(null, pinned.address, pinned.family);
        },
      }, (res) => {
        const rawType = String(res.headers['content-type'] ?? '');
        const contentType = rawType.split(';')[0].trim().toLowerCase() || null;
        const result = {
          status: res.statusCode ?? 0, contentType,
          location: typeof res.headers.location === 'string' ? res.headers.location : null,
          body: '', truncated: false,
        };
        const read = !REDIRECTS.has(result.status) &&
          (options.readMode === 'text' || (options.readMode === 'html' && HTML_TYPES.has(contentType)));
        if (!read) { finish(null, result); res.destroy(); return; }
        let stream = res;
        const encoding = String(res.headers['content-encoding'] ?? '').trim().toLowerCase();
        if (encoding && encoding !== 'identity') {
          const decompress = encoding === 'gzip' ? createGunzip() : encoding === 'br' ? createBrotliDecompress() : encoding === 'deflate' ? createInflate() : null;
          if (!decompress) { finish(new NetworkError('unsupported-content-encoding')); res.destroy(); return; }
          stream = res.pipe(decompress);
        }
        const chunks = [];
        let bytes = 0;
        const destroy = () => { stream.destroy(); res.destroy(); };
        const complete = () => {
          result.body = decodeBody(Buffer.concat(chunks), rawType);
          finish(null, result);
        };
        res.on('error', (error) => { finish(error); if (stream !== res) stream.destroy(); });
        stream.on('error', (error) => { finish(error); res.destroy(); });
        stream.on('data', (chunk) => {
          const available = options.maxBytes - bytes;
          if (chunk.length > available) {
            if (available > 0) chunks.push(chunk.subarray(0, available));
            bytes = options.maxBytes;
            result.truncated = true;
            complete(); destroy();
          } else { chunks.push(chunk); bytes += chunk.length; }
        });
        stream.on('end', complete);
      });
      req.on('error', (error) => finish(error));
      req.end();
    });
  } catch (error) {
    if (options.signal?.aborted) throw new NetworkError('cancelled');
    if (deadline.aborted) throw new NetworkError('timeout');
    if (error instanceof NetworkError) throw error;
    throw new NetworkError('connection-error');
  }
}

/** Fetches HTTP with bounded bodies and DNS validation on every redirect hop. */
export async function fetchUrl(input, options = {}) {
  const opts = {
    timeoutMs: 8000, maxBytes: 2000000, maxRedirects: 8,
    allowPrivate: false, readMode: 'html', ...options,
  };
  const requestedUrl = normalizeHttpUrl(input);
  let currentUrl = requestedUrl;
  const seen = new Set();
  const redirectChain = [];
  const result = (outcome, reason, response = {}) => ({
    check: {
      requestedUrl, finalUrl: currentUrl, status: response.status ?? null,
      contentType: response.contentType ?? null, outcome, reason, redirectChain,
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
        if (policy && !policy.allowed) return result(policy.reason === 'robots-disallowed' ? 'skipped' : 'unverified', policy.reason);
      }
      const key = `${opts.readMode}:${currentUrl}`;
      let responsePromise = opts.responseCache?.get(key);
      if (!responsePromise) {
        responsePromise = requestOnce(currentUrl, opts);
        opts.responseCache?.set(key, responsePromise);
      }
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

function robotOctets(value) {
  return encodeURI(value).replace(/%25([\da-f]{2})/gi, '%$1').replace(/%([\da-f]{2})/gi, (_, hex) => {
    const char = String.fromCharCode(Number.parseInt(hex, 16));
    return /^[A-Za-z\d_.~-]$/.test(char) ? char : `%${hex.toUpperCase()}`;
  });
}

/** Allow/Disallow groups, merged matching groups, wildcard and end anchoring. */
export function parseRobots(text, product = 'PageGate') {
  const groups = [];
  let group = { agents: [], rules: [] };
  let hadDirective = false;
  for (const rawLine of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.split('#', 1)[0].trim();
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === 'user-agent') {
      if (hadDirective) { groups.push(group); group = { agents: [], rules: [] }; hadDirective = false; }
      if (value) group.agents.push(value.toLowerCase());
    } else if ((key === 'allow' || key === 'disallow') && group.agents.length) {
      hadDirective = true;
      if (value) group.rules.push({ allow: key === 'allow', path: value });
    }
  }
  groups.push(group);
  let selected = groups.filter((item) => item.agents.includes(product.toLowerCase()));
  if (!selected.length) selected = groups.filter((item) => item.agents.includes('*'));
  const rules = selected.flatMap((item) => item.rules).flatMap((rule) => {
    try {
      const path = robotOctets(rule.path);
      const anchored = path.endsWith('$');
      const body = anchored ? path.slice(0, -1) : path;
      const pattern = body.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      return [{ allow: rule.allow, length: (body.replace(/\*/g, '').match(/%[\dA-F]{2}|./g) ?? []).length, pattern: new RegExp(`^${pattern}${anchored ? '$' : ''}`) }];
    } catch { return []; }
  });
  return (url) => {
    const target = new URL(url);
    const path = robotOctets(target.pathname + target.search);
    const matched = rules.filter((rule) => rule.pattern.test(path)).sort((a, b) => b.length - a.length || Number(b.allow) - Number(a.allow));
    return matched[0]?.allow ?? true;
  };
}
