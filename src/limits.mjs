/** Shared limits for the CLI, local app, and hosted runner. */
export const SCAN_DEFAULTS = Object.freeze({ maxPages: 500, maxChecks: 3000 });
export const SCAN_LIMITS = Object.freeze({ maxPages: 10000, maxChecks: 100000, seedUrls: 50000, references: 1000000, knownUrls: 1000000 });

// These limits bound retained raw responses, not the report's evidence records.
export const RESPONSE_CACHE_LIMITS = Object.freeze({ maxEntries: 128, maxBytes: 16 * 1024 * 1024 });
