# PageGate web app

The hosted app starts with one URL and shows results in place. The owner instance is private to the owner's ChatGPT account; the open-source repository and GitHub Pages report viewer remain public.

## What runs where

`hosted/browser-runner.mjs` uses the same `scanSite`, extraction, analysis, and comparison modules as the CLI. The browser sends one URL at a time to the same-origin `POST /api/fetch` endpoint. The Worker performs one bounded HTTP GET and returns its status and HTML. Redirects, robots policy, evidence, prior-route checks, and comparison keep their existing semantics.

Each request is separate: there is no long-lived hosted server job or database. Keep the tab open while a scan runs. Since v0.6.5, the browser keeps one live crawler session and consumes its waiting URLs lazily. Ordinary batch results carry changed URL identities and a compact progress summary. The browser commits those changes, the current report, one batch metadata entry, and small session totals together in IndexedDB. Complete checkpoints are materialized at explicit import/resume/export boundaries, rather than each automatic batch. The first batch after resume establishes a normalized baseline; later batches reuse the same runtime and journal their changes. See [storage design](crawl-storage.md).

History lists recent sessions ten at a time, with a control to show earlier sessions without deleting any saved batches. Since v0.6.9, a row’s Delete button removes it directly. Check several rows to delete them together in one atomic operation; no confirmation dialog is opened. Session totals cover all saved batches, while details and search load a group of at most ten batches; other groups and individual batches are opened on demand. All original reports remain stored. The local Node web API also retains a small number of live runtimes and accepts an exact session/batch cursor for subsequent jobs, so it does not send the entire frontier between browser and server for every batch.

Browser storage operations have a 30-second deadline. A failure or timeout stops automatic continuation and leaves the last committed checkpoint available for retry. The unsaved report remains separate from report navigation and can be saved again or exported with its live checkpoint. Reload an updated deployment at the same origin in the same browser to use existing history; v0.6.5 upgrades `pagegate-history` to version 3 by adding stores while retaining version 2 data. History is not synced across browsers or devices, and clearing site data removes it. Full portable JSON export checks its 100 MiB limit while collecting reports; individual-batch JSON and checkpoint-only export remain the alternatives for larger sessions. See [saving and recovery](resuming.md).

Web default: save batches of 250 page records and 2,500 URL checks, then continue automatically. Per-batch custom limits reach 10,000/100,000 including sitemap requests. A checkpoint skips already audited HTML pages after reload; uncompleted sitemap discovery can continue beyond the first 50,000 eligible locations. See [resuming](resuming.md). The runner uses at most four simultaneous requests, an eight-second per-hop timeout, and 2 MB per HTML response. Sitemaps allow up to 10 MB of decoded XML. The app uses whole-origin scope by default and reports discovered pages that remain unvisited or unavailable. External destinations are skipped unless selected. Local/private addresses and authenticated websites are not supported by the hosted app; use the local CLI for local development servers.

## Build

```sh
npm ci --ignore-scripts
npm run build:hosted
```

This creates `dist-hosted/server/index.js`, a self-contained Worker ES module with the UI and browser runner embedded as assets. `dist-hosted/server/wrangler.json` declares the Worker and `global_fetch_strictly_public` compatibility flag for Cloudflare deployment. Deployment requires an appropriate hosting account and its own access policy.

For a registered Sites project, copy the source into that project's checkout and preserve its `.openai/hosting.json`. Build with:

```sh
node scripts/build-hosted.mjs --sites
```

This writes `dist/server/index.js` and the project manifest for the Sites publishing workflow. Do not put `.openai/hosting.json` from somebody else's deployment into your own project.

`npm run build` still builds the static GitHub Pages report viewer. `npm start` still runs the Node app on loopback. Runtime installation of the CLI does not need the hosted build.

## Network and privacy behavior

The Worker accepts same-origin JSON requests, performs GET only, and never forwards browser cookies, authorization headers, or custom request headers. Redirects are returned to the crawler for per-hop policy checks. HTTP 404 from the target is distinguished from an unavailable API or a sign-in response from the application.

The hosted transport relies on Cloudflare's production outbound network boundary. It also rejects IP literals, local names, unusual ports, its own hostname, and the entire `chatgpt.site` hosting zone. The zone exclusion avoids access through the same-zone origin-routing exception even when a managed host does not expose compatibility flag configuration. The Node transport retains its existing DNS validation and address pinning.

HTML travels through the hosting server to the browser. Reports and history are kept in the browser by this application; hosting providers may maintain their normal operational logs. Scans do not use an AI service and do not submit forms or purchases.

## Development

```sh
node scripts/dev-hosted.mjs --host 127.0.0.1 --port 4390
```

The development server uses the Node transport's address pinning and includes a fixed local HTTP fixture at `https://fixture.pagegate.example.com/live/` and `/preview/`. Those two URLs are development fixtures, not public websites. The mapping and local server are not part of the production Worker build.

## References

- [Cloudflare Workers security model](https://developers.cloudflare.com/workers/reference/security-model/)
- [Cloudflare compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#global-fetch-strictly-public)
- [PageGate check semantics](checks.md)
