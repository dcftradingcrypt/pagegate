import { runCheck } from '../src/run.mjs';
import { validateConfig } from '../src/config.mjs';

function hostedConfig(input) {
  const config = validateConfig(input);
  if (config.allowPrivate) throw new Error('The web app checks public websites. Use the local app for private addresses.');
  return {
    ...config,
    allowPrivate: false,
    respectRobots: true,
    maxPages: Math.min(config.maxPages, 500),
    maxChecks: Math.min(config.maxChecks, 3000),
    concurrency: Math.min(config.concurrency, 4),
    timeoutMs: Math.min(config.timeoutMs, 8000),
    maxHtmlBytes: Math.min(config.maxHtmlBytes, 2000000),
    maxRedirects: Math.min(config.maxRedirects, 8),
  };
}

export function runHostedCheck({ current, baseline = null }, options = {}) {
  return runCheck({
    current: hostedConfig(current),
    baseline: baseline && !baseline.kind ? hostedConfig(baseline) : baseline,
  }, options);
}
