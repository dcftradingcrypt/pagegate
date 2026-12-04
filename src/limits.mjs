/** Shared per-batch limits for the CLI, local app, and hosted runner. */
export const SCAN_DEFAULTS = Object.freeze({ maxPages: 250, maxChecks: 2500 });
// A saved crawl can outlive many batches. Its completed identities and pending
// queue are not a batch budget: retaining more history must neither reject a
// finished batch nor discard newly found URLs. Discovery and retained evidence
// are bounded at their sources in each batch instead.
export const SCAN_LIMITS = Object.freeze({ maxPages: 10000, maxChecks: 100000, seedUrls: 50000, references: 25000 });
export const BATCH_LIMITS = Object.freeze({ evidenceBytes: 20 * 1024 * 1024 });

// These limits bound retained raw responses, not the report's evidence records.
export const RESPONSE_CACHE_LIMITS = Object.freeze({ maxEntries: 128, maxBytes: 16 * 1024 * 1024 });
