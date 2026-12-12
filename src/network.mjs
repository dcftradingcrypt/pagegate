import { USER_AGENT } from './version.mjs';
import http from 'node:http';
import https from 'node:https';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import ipaddr from 'ipaddr.js';
import { createFetchUrl } from './network-core.mjs';
import { decodeSitemapBytes } from './sitemap.mjs';
export { normalizeHttpUrl, parseRobots } from './network-core.mjs';

const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);

class NetworkError extends Error {
  constructor(reason) { super(reason); this.reason = reason; }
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

export async function requestOnce(urlString, options) {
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
        headers: { 'User-Agent': USER_AGENT, Accept: '*/*', 'Accept-Encoding': 'identity' },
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
          xRobotsTag: res.headersDistinct['x-robots-tag'] ?? [],
          linkHeader: res.headersDistinct.link ?? [],
          body: '', truncated: false,
        };
        // HTML audits only parse successful responses. Keep the HTTP evidence
        // for errors without waiting for an error body that will not be used.
        const read = !REDIRECTS.has(result.status) &&
          (['text', 'sitemap'].includes(options.readMode) || (options.readMode === 'html' && result.status >= 200 && result.status < 300 && HTML_TYPES.has(contentType)));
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
        const complete = async () => {
          try {
            const content = Buffer.concat(chunks);
            if (options.readMode === 'sitemap' && !result.truncated) Object.assign(result, await decodeSitemapBytes(content, { maxBytes: options.maxBytes, signal }));
            else if (options.readMode !== 'sitemap') result.body = decodeBody(content, rawType);
            finish(null, result);
          } catch (error) { finish(new NetworkError(error.reason ?? 'connection-error')); }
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

export const fetchUrl = createFetchUrl(requestOnce);
