# Check semantics

## What is observed

PageGate sends bounded HTTP GET requests without user cookies or authorization headers. HTML bodies are parsed with parse5 and source locations. Non-HTML assets are checked from response headers; their full contents are not downloaded or decoded. References retain the resolved destination, visible link text or image alt text, served HTML line/column, and a bounded HTML snippet.

Page count is the number of page records, including unavailable routes. Destination checks include explicitly skipped external destinations; `coverage.checksPerformed` counts attempted destination checks. Redirect hops and robots.txt requests are additional HTTP requests. A maximum destination count is not an exact packet/request budget.

The crawler traverses HTTP links within the effective entry origin and base path and discovers page URLs through same-origin XML sitemaps. Prior routes and required-link pages are prioritized, then other pages, then asset checks. Assets and off-scope links may be checked, but off-scope pages are not recursively parsed. Query strings are preserved; fragments share the underlying HTTP request. The first valid HTML base URL is honored. See [site discovery](crawling.md) for scope, sitemap bounds, and the discovered-page inventory.

## Link and availability rules

| Rule | Evidence required | Typical action |
| --- | --- | --- |
| `http-error` | Observed 404 or 410 | Restore the target or correct/remove its references |
| `missing-route` | A prior/explicitly seeded route now returns 404 or 410 | Restore or deliberately redirect the old route |
| `server-error` | Observed 5xx response | Inspect server/deployment logs; retry after repair |
| `redirect-error` | Loop, limit, missing or unusable Location | Repair the redirect chain |
| `missing-anchor` | Successful, completely parsed destination HTML lacks the static anchor | Restore the ID or update referring fragments |
| `asset-type-mismatch` | An image/script/stylesheet request clearly returns HTML | Fix the asset path or fallback routing |
| `critical-link-missing` | Fully read source HTML has fewer matching links than its contract requires | Restore the exact destination or deliberately revise the contract |
| `check-unverified` | Denial, timeout, unavailable policy, truncated body, or another uncertain check | Restore access or repeat the incomplete check |

401, 403, 429, DNS failure, connection failure, and timeout do not prove that a link is broken. HTTP success does not prove that a purchase, signup, image decoder, or JavaScript application works. Technical SEO and a small set of HTML accessibility/usability checks are described in [SEO evidence and limits](seo.md). The tool does not perform a full accessibility audit, measure Core Web Vitals or search ranking, or compare visual rendering.

## SEO and usability checks

Fully received HTML is also evaluated for titles, descriptions, canonical declarations, indexing directives, headings, image alternatives, language, viewport settings, and JSON-LD syntax. Selected HTTP headers contribute X-Robots-Tag and Link canonical evidence. These 20 rules have separate categories, priorities, observed evidence, official guidance, and suggested fixes; see the [full rule reference](seo.md). They are review suggestions, not ranking predictions or automatic release blockers.

## Comparison

Identity groups a rule and destination, with all referring evidence. Internal origins and base paths map between sites; external destinations retain exact URLs. Line numbers do not affect identity. A prior 404 does not become a new issue merely because it is now also a seeded route.

Before scanning the current site, the runner seeds successful, fully parsed baseline HTML routes. Missing navigation therefore cannot hide a removed route. Important link source pages are also seeded. Limits still apply, and skipped seeds remain a coverage limitation.

A previous finding becomes resolved only when the current result proves the condition repaired, or when all old source pages are completely reread and all offending references are gone. A missing route additionally requires successful HTML at that route. A missing anchor requires the actual anchor. A bad asset type requires an appropriate MIME type. A missing critical link requires the expected link to appear. SEO findings also require the same audit rule and version, fully parsed current HTML, and every previously related page to be evaluated. Absence alone is not proof.

The result is grouped as `added`, `existing`, `resolved`, or `notRechecked`. A partial scan can prove an individual fix, while its overall coverage remains incomplete. A comparison checks new errors for the CI gate; existing errors remain visible.

## Limits and local access

The UI and CLI accept per-batch limits up to 10,000 pages, 100,000 URL checks, eight concurrent requests, a 60-second per-request timeout, and 5 MB HTML bodies. Batch defaults are 250/2,500. The whole-site app preset saves then continues; CLI `--all` does the same. References/evidence can cause an earlier batch boundary; the default concurrency, timeout, and HTML body cap are four, eight seconds, and 2 MB. Sitemap requests consume the URL-check budget. Redirect chains are bounded. Abort returns partial results with incomplete coverage.

Public-target mode validates resolved addresses before a socket opens and pins the chosen address. Every redirect is revalidated. Loopback, private, link-local, and non-public address ranges require explicit `allowPrivate`. That option is useful for local development; it authorizes the configured scan to reach private targets. There is no proxy transport in this release.

The local UI binds only to 127.0.0.1, validates Host and Origin, and uses a per-process token for scan/cancel requests. Server jobs stay in memory until the server stops. The UI saves every completed or partial batch in browser IndexedDB with a separate latest checkpoint. It lists ten recent sessions without deleting the earlier batches. Saved results can be reopened; continuation is distinct from a baseline comparison. Exports remain available. Exported reports can contain target URLs, query strings, text and snippets; review them before sharing.

## Reproducing the demo

`npm run demo:generate` starts the included two-version fixture on loopback, scans both versions with `allowPrivate`, compares them, writes JSON/HTML/Markdown under `web/examples`, and closes the server. The fixture deliberately contains a removed pricing route, a typo CTA, a missing image, an HTML fallback for JavaScript, a shared bad footer link, a missing anchor, a changed protected external download URL, a pre-existing legal-link failure, and a repaired logo reference. Its preview also has duplicated titles, missing description/viewport/image alternatives, an invalid canonical, malformed JSON-LD, and an HTTP noindex directive. The production fixture provides valid metadata for comparison. External example.org downloads are not fetched.

The fixture's temporary port and timestamps are genuine run metadata. The public viewer is a viewer of that saved run, not a live instance of the fixture business.
