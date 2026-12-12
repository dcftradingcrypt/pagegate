import { VERSION, USER_AGENT } from '../src/version.mjs';
import { decodeSitemapBytes, SITEMAP_LIMITS } from '../src/sitemap.mjs';
import { SCAN_LIMITS } from '../src/limits.mjs';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);
const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
};

function networkError(reason) { return Object.assign(new Error(reason), { reason }); }

/** Cloudflare's production outbound proxy supplies the network boundary as well. */
export function publicTarget(value, ownOrigin) {
  if (typeof value !== 'string' || value.length > 4096) throw networkError('invalid-url');
  let url;
  try { url = new URL(value); } catch { throw networkError('invalid-url'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw networkError('invalid-url');
  if (url.port) throw networkError('unsupported-port'); // URL removes the default 80/443 ports.
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const ownHost = new URL(ownOrigin).hostname.toLowerCase().replace(/\.$/, '');
  if (host === ownHost || host === 'chatgpt.site' || host.endsWith('.chatgpt.site')) throw networkError('blocked-self-address');
  if (!host.includes('.') || host.includes(':') || /^\d+(?:\.\d+){3}$/.test(host) ||
      /(?:^|\.)(?:localhost|local|internal|test|invalid|example)$/.test(host) ||
      host === 'metadata.google' || host === 'metadata.google.internal') {
    throw networkError('blocked-private-address');
  }
  url.hash = '';
  return url;
}

async function boundedBytes(body, maximum, signal) {
  if (!body) return { bytes: new Uint8Array(), truncated: false };
  const reader = body.getReader();
  const chunks = [];
  let length = 0;
  let truncated = false;
  const aborted = () => { reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', aborted, { once: true });
  try {
    while (true) {
      if (signal?.aborted) throw networkError('timeout');
      const { value, done } = await reader.read();
      if (signal?.aborted) throw networkError('timeout');
      if (done) break;
      const available = maximum - length;
      if (value.length > available) {
        if (available > 0) chunks.push(value.subarray(0, available));
        length = maximum;
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      length += value.length;
    }
  } finally {
    signal?.removeEventListener('abort', aborted);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return { bytes, truncated };
}

function decodeBody(bytes, contentType) {
  const header = /charset\s*=\s*["']?([^;\s"']+)/i.exec(contentType ?? '');
  const prefix = new TextDecoder('windows-1252').decode(bytes.subarray(0, 2048));
  const meta = /<meta\b[^>]*charset\s*=\s*["']?([^\s"'/>;]+)/i.exec(prefix);
  try { return new TextDecoder(header?.[1] ?? meta?.[1] ?? 'utf-8').decode(bytes); }
  catch { return new TextDecoder().decode(bytes); }
}

function integer(value, fallback, minimum, maximum) {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < minimum) throw networkError('invalid-options');
  return Math.min(value, maximum);
}

/** One HTTP GET, never a long-lived in-memory job or a browser session. */
export function createWorker(assets, { fetchImpl = globalThis.fetch.bind(globalThis) } = {}) {
  const json = (value, status = 200) => new Response(JSON.stringify(value), {
    status,
    headers: { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  return {
    async fetch(request) {
      const local = new URL(request.url);
      if (local.pathname === '/api/status' && request.method === 'GET') {
        return json({ mode: 'hosted', version: VERSION, limits: { maxPages: SCAN_LIMITS.maxPages, maxChecks: SCAN_LIMITS.maxChecks }, capabilities: { allowPrivate: false } });
      }
      if (local.pathname === '/api/fetch') {
        if (request.method !== 'POST') return json({ error: 'Use POST.' }, 405);
        if (request.headers.get('Origin') !== local.origin || request.headers.get('X-PageGate-Client') !== 'web' ||
            !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
          return json({ error: 'Open PageGate and start the check from its page.' }, 403);
        }
        let input;
        try {
          const body = await boundedBytes(request.body, 8192);
          if (body.truncated) return json({ error: 'Request is too large.' }, 413);
          input = JSON.parse(new TextDecoder().decode(body.bytes));
          if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid input.');
        } catch { return json({ error: 'Send a valid JSON request.' }, 400); }
        try {
          const target = publicTarget(input.url, local.origin);
          const readMode = input.readMode ?? 'html';
          if (!['html', 'headers', 'text', 'sitemap'].includes(readMode)) throw networkError('invalid-options');
          const timeoutMs = integer(input.timeoutMs, 8000, 50, 12000);
          const maxBytes = integer(input.maxBytes, 2000000, 128, readMode === 'text' ? 512000 : readMode === 'sitemap' ? SITEMAP_LIMITS.bytes : 2000000);
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutMs);
          const cancelled = () => controller.abort();
          request.signal.addEventListener('abort', cancelled, { once: true });
          try {
            if (request.signal.aborted) throw networkError('cancelled');
            const response = await fetchImpl(target.href, {
              method: 'GET',
              redirect: 'manual',
              headers: { 'User-Agent': USER_AGENT, Accept: '*/*', 'Accept-Encoding': 'identity' },
              signal: controller.signal,
            });
            const rawType = response.headers.get('Content-Type') ?? '';
            const contentType = rawType.split(';')[0].trim().toLowerCase() || null;
            const result = {
              status: response.status, contentType, location: response.headers.get('Location'), body: '', truncated: false,
              xRobotsTag: response.headers.has('X-Robots-Tag') ? [response.headers.get('X-Robots-Tag')] : [],
              linkHeader: response.headers.has('Link') ? [response.headers.get('Link')] : [],
            };
            // Preserve error statuses and headers, but do not download an
            // error HTML body that the page audit will not parse.
            const shouldRead = !REDIRECTS.has(result.status) && (['text', 'sitemap'].includes(readMode) || readMode === 'html' && result.status >= 200 && result.status < 300 && HTML_TYPES.has(contentType));
            if (shouldRead) {
              const content = await boundedBytes(response.body, maxBytes, controller.signal);
              result.truncated = content.truncated;
              if (readMode === 'sitemap' && !result.truncated) Object.assign(result, await decodeSitemapBytes(content.bytes, { maxBytes, signal: controller.signal }));
              else if (readMode !== 'sitemap') result.body = decodeBody(content.bytes, rawType);
            } else if (response.body) await response.body.cancel();
            return json({ ok: true, response: result });
          } catch (error) {
            return json({ ok: false, reason: request.signal.aborted ? 'cancelled' : controller.signal.aborted ? 'timeout' : error.reason ?? 'connection-error' });
          } finally {
            clearTimeout(timer);
            request.signal.removeEventListener('abort', cancelled);
          }
        } catch (error) { return json({ ok: false, reason: error.reason ?? 'invalid-options' }); }
      }
      if (local.pathname.startsWith('/api/')) return json({ error: 'Not found.' }, 404);
      if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'Method not supported.' }, 405);
      const assetPath = local.pathname === '/' ? '/index.html' : local.pathname;
      const asset = Object.hasOwn(assets, assetPath) ? assets[assetPath] : null;
      if (!asset) return json({ error: 'Not found.' }, 404);
      return new Response(request.method === 'HEAD' ? null : asset.body, {
        headers: {
          ...securityHeaders,
          'Content-Type': asset.contentType,
          'Cache-Control': /\.[a-f0-9]{10,}\./.test(assetPath) ? 'public, max-age=31536000, immutable' : 'no-cache',
        },
      });
    },
  };
}
