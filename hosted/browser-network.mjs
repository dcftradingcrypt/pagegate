import { createFetchUrl } from '../src/network-core.mjs';
export { normalizeHttpUrl, parseRobots } from '../src/network-core.mjs';

/** The same crawler transport contract, backed by the hosted one-request API. */
export function createBrowserFetchUrl(fetchImpl = globalThis.fetch.bind(globalThis)) {
  return createFetchUrl(async (url, options) => {
    const deadline = AbortSignal.timeout(Math.min(options.timeoutMs, 12000) + 3000);
    const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
    const failure = (reason) => Object.assign(new Error(reason), { reason });
    try {
      const response = await fetchImpl('/api/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PageGate-Client': 'web' },
        credentials: 'same-origin',
        redirect: 'error',
        signal,
        body: JSON.stringify({ url, readMode: options.readMode, timeoutMs: options.timeoutMs, maxBytes: options.maxBytes }),
      });
      // An app sign-in page or API failure is not an HTTP finding about the target.
      if (!response.ok || !String(response.headers.get('content-type')).includes('application/json')) {
        throw failure('service-unavailable');
      }
      const payload = await response.json();
      if (payload?.ok !== true) throw failure(typeof payload?.reason === 'string' ? payload.reason : 'service-unavailable');
      const result = payload.response;
      if (!result || !Number.isInteger(result.status) || result.status < 100 || result.status > 599 ||
          typeof result.body !== 'string' || typeof result.truncated !== 'boolean' ||
          !(result.contentType === null || typeof result.contentType === 'string') ||
          !(result.location === null || typeof result.location === 'string') ||
          (result.xRobotsTag != null && (!Array.isArray(result.xRobotsTag) || result.xRobotsTag.some((value) => typeof value !== 'string'))) ||
          (result.linkHeader != null && (!Array.isArray(result.linkHeader) || result.linkHeader.some((value) => typeof value !== 'string')))) {
        throw failure('service-unavailable');
      }
      return result;
    } catch (error) {
      if (options.signal?.aborted) throw failure('cancelled');
      if (deadline.aborted) throw failure('timeout');
      throw failure(error.reason ?? 'service-unavailable');
    }
  });
}

export const fetchUrl = createBrowserFetchUrl();
