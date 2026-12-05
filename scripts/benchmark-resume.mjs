import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
if (!global.gc) throw new Error('Run this benchmark with node --expose-gc scripts/benchmark-resume.mjs.');
const moduleUrl = process.argv[2] ? pathToFileURL(process.argv[2]) : new URL('../src/crawler.mjs', import.meta.url);
const { createCrawlSessionAsync, getCrawlSessionProgress } = await import(moduleUrl);
const audited = 600000, pending = 500000, origin = 'https://example.com', startUrl = `${origin}/blog/`;
const input = {
  version: 1, sessionId: 'large-full-resume', batch: 2567, startUrl, origin, basePath: '/',
  audited: Array.from({ length: audited }, (_, index) => `${origin}/done/p${index}.html`),
  processedOther: [], pending: Array.from({ length: pending }, (_, index) => `${origin}/works/p${index}.html`),
  pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [], canContinue: true, discoveryComplete: false,
  counts: { audited, processedOther: 0, pending, known: audited + pending },
};
const mib = value => Math.round(value / 1048576 * 10) / 10;
global.gc();
const before = process.memoryUsage(), started = performance.now();
let ticks = 0, lastTick = started, longestGap = 0, peakHeap = before.heapUsed;
const timer = setInterval(() => {
  const now = performance.now(); longestGap = Math.max(longestGap, now - lastTick); lastTick = now; ticks++;
  peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
}, 10);
const session = await createCrawlSessionAsync({ startUrl, basePath: '/' }, input);
const finished = performance.now(), after = process.memoryUsage();
const ticksDuringRestore = ticks;
longestGap = Math.max(longestGap, finished - lastTick);
peakHeap = Math.max(peakHeap, after.heapUsed);
clearInterval(timer);
global.gc();
const retained = process.memoryUsage();
console.log(JSON.stringify({
  node: process.version, known: getCrawlSessionProgress(session).counts.known, wallMs: Math.round(finished - started),
  ticksDuringRestore, longestTimerGapMs: Math.round(longestGap), heapBeforeMiB: mib(before.heapUsed),
  heapAfterMiB: mib(after.heapUsed), sampledPeakHeapMiB: mib(peakHeap), retainedHeapMiB: mib(retained.heapUsed),
  rssAfterMiB: mib(after.rss), processPeakRssMiB: mib(process.resourceUsage().maxRSS * 1024),
}));
