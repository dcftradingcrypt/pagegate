import { runCheck } from '../src/run.mjs';
import { createCrawlSessionAsync, exportCrawlCheckpoint } from '../src/crawler.mjs';
import { validateConfig } from '../src/config.mjs';
import { SCAN_LIMITS } from '../src/limits.mjs';

function hostedConfig(input) {
  const config = validateConfig(input);
  if (config.allowPrivate) throw new Error('The web app checks public websites. Use the local app for private addresses.');
  return {
    ...config,
    allowPrivate: false,
    respectRobots: true,
    maxPages: Math.min(config.maxPages, SCAN_LIMITS.maxPages),
    maxChecks: Math.min(config.maxChecks, SCAN_LIMITS.maxChecks),
    concurrency: Math.min(config.concurrency, 4),
    timeoutMs: Math.min(config.timeoutMs, 8000),
    maxHtmlBytes: Math.min(config.maxHtmlBytes, 2000000),
    maxRedirects: Math.min(config.maxRedirects, 8),
  };
}

export function runHostedCheck({ current, baseline = null, continuation = null }, options = {}) {
  return runCheck({
    current: hostedConfig(current),
    baseline: baseline && !baseline.kind ? hostedConfig(baseline) : baseline,
    continuation,
  }, options);
}

// Keep the frontier and completed identities in this browser while batches
// run. Only explicit resume/export boundaries materialize a full checkpoint.
export function createHostedCrawlSession(current, continuation = null, options = {}) {
  return createCrawlSessionAsync(hostedConfig(current), continuation, options);
}

export function exportHostedCrawlCheckpoint(session) {
  return exportCrawlCheckpoint(session);
}
