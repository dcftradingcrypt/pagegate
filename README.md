# PageGate

**Find what to fix on your website — broken links, technical SEO, and the changes since your last check.**

Download the app, open it, and paste your homepage URL. PageGate follows internal links and reads sitemaps to inspect pages across the site, then explains **which page to change, why it matters, and what to do next**. No account, API key, paid AI service, Node.js installation, or Git installation is needed for the portable app.

**[Download PageGate](https://github.com/dcftradingcrypt/pagegate/releases/latest)** · [Try the sample report](https://dcftradingcrypt.github.io/pagegate/) · [日本語](README.ja.md)

![PageGate SEO audit and repair evidence](docs/screenshot-audit-en.jpg)

### URL growth without endless requests

PageGate reproduces actual links that carry previous URLs into new URLs, then holds the demonstrated expansion while other inspections continue. Held URLs stay saved and uninspected; the report shows the cause, evidence, and remaining scope. An explicit one-batch check can inspect held URLs. Counts are not forced to match a sitemap. [How detection, holds and counts work](docs/url-growth.md)

## Start in three steps

1. Download the archive for your computer and extract it.
2. Open the launcher inside the `PageGate` folder. Your normal browser opens the app.
3. Paste your website URL and choose **Check website**. Results appear in the same screen.

| Computer | Download | Launcher |
| --- | --- | --- |
| Windows x64 | [PageGate-Windows-x64.zip](https://github.com/dcftradingcrypt/pagegate/releases/latest/download/PageGate-Windows-x64.zip) | `Start PageGate.cmd` |
| Mac with Apple silicon | [PageGate-macOS-arm64.zip](https://github.com/dcftradingcrypt/pagegate/releases/latest/download/PageGate-macOS-arm64.zip) | `Start PageGate.command` |
| Mac with Intel | [PageGate-macOS-x64.zip](https://github.com/dcftradingcrypt/pagegate/releases/latest/download/PageGate-macOS-x64.zip) | `Start PageGate.command` |
| Linux x64 | [PageGate-Linux-x64.tar.gz](https://github.com/dcftradingcrypt/pagegate/releases/latest/download/PageGate-Linux-x64.tar.gz) | Run `./PageGate.sh` |

Keep the launcher's window open while using PageGate. Close it or press Ctrl+C to stop. The archives contain the runtime and app; they are portable packages, not signed installers. Your OS may ask you to approve first launch. See [desktop setup and troubleshooting](docs/desktop.md).

Scans run on your computer and send requests to the websites you choose. Results are not uploaded to an analysis service. Each completed batch and its latest continuation checkpoint are saved in that browser. History lists recent crawl sessions in groups of ten, with a button to show earlier sessions; it does not delete earlier batches when a session passes ten batches.

## One URL starts a site crawl

**v0.6.15 fixes memory failures when saving and resuming large crawls.** Normal resumes append checkpoint changes; necessary full snapshots use small storage records with an atomic publication step. Resume preparation shows progress and can be cancelled without overwriting saved results. [Cause, storage guarantees, and verification](docs/large-crawl-recovery.md).

![PageGate site discovery and audit coverage](docs/screenshot-crawl-en.jpg)

The app discovers same-site URLs from served HTML, `Sitemap:` declarations in `robots.txt`, and sitemap indexes, with `/sitemap.xml` as a fallback. **Version 0.6.14 removes the representative sampling introduced in 0.6.13.** Technical SEO needs evidence for each distinct HTML URL, including access rules, indexing directives, canonical declarations and internal links. URL formats, page numbers, languages and query strings do not justify skipping those checks. Duplicate requests and unnecessary file/error-body reads are avoided instead. Earlier omitted URLs can be restored without repeating completed HTML inspections or deleting findings. [What is inspected, safe optimizations, and recovery](docs/inspection-modes.md).

The result shows **page candidates found / HTML and SEO audited / not fully audited**. Open the page inventory to see every discovered URL, how it was found, its status, and any reason it could not be inspected. A homepage redirect into `/home/` no longer narrows an otherwise whole-site scan.

**Every uninspected URL has a next step.** The coverage view separates pending work, responses that need investigation, and normal exclusions such as PDFs. Click a reason to see its URLs, saved response evidence, and what to check or change. Resume the pending queue, or recheck a failed URL in a separate bounded scan after investigating it. Saved-session totals, the URL inventory, and HTML/Markdown exports use the same explanations. Older records that lack evidence say so explicitly. [Coverage reasons and actions](docs/crawling.md#why-a-url-was-not-audited-and-what-to-do)

**Inspect the crawler's actual conditions.** The crawl-details view shows recorded scope, limits, timeouts, discovery sources, matched robots.txt rules, redirects, HTML inspection and noindex/nofollow/canonical evidence. PageGate's fetching decisions are distinct from the declared Googlebot rules and actual search indexing. Older missing evidence remains unknown. [Crawl conditions and SEO directives](docs/crawl-details.md)

**Inspect the whole site saves bounded batches of up to 250 page records and 2,500 URL checks, then automatically continues.** Batching controls work between saves; it does not impose a cumulative URL cap or select representative pages. Stop and choose **Resume remaining pages** to continue without fetching already audited HTML pages again. Stop and wait for saving before closing the tab; an unexpected close can resume from the last successfully saved batch.

Quick checks run one 500/3,000 batch; custom settings accept up to 10,000/100,000 per batch. Large link inventories can cause an earlier batch boundary. Since v0.6.5, automatic batches reuse one live frontier and save only changed URL identities, the current report, and compact totals. They do not reconstruct or rewrite all completed URLs, waiting URLs, or previous batch metadata each time. Resources retain their HTTP-only role across pauses, even if a file URL returns HTML. Failed saves retain their exact report while browsing earlier results; retry, recovery export, and resume preserve that evidence. See [saving and recovery](docs/resuming.md) and the [storage design](docs/crawl-storage.md).

Session totals include all saved batches. The **Improvements** tab searches all saved batches and displays 50 candidates at a time. Other detailed inventories and their searches load at most **10 batches at a time**. Change the displayed batch group or select an individual batch to inspect those earlier records. All original batches and their evidence remain saved, so a clean latest batch does not erase previous findings. Full portable JSON export has a 100 MiB limit checked while collecting reports; for larger sessions, export individual batches and the latest resume checkpoint. Reload the updated app at the same address in the same browser to resume existing saved work. Cross-batch title/description duplication is not evaluated. [Saving and resuming](docs/resuming.md)

Limits, inaccessible pages, blocked routes, and incomplete sitemap discovery remain visible. The app starts at the site root unless you explicitly restrict the base path; subdomains and other origins are separate sites. A discovered queue being processed is not proof that every existing URL was found. [Crawl scope and discovery details](docs/crawling.md)

Opening an old result does not recheck its missing pages. Use **Rescan the whole site** to start with current limits and root scope instead of silently inheriting an old 40-page limit or directory restriction.

## Remove unwanted saved history

Version 0.6.12 exposes and repairs older URL-loss records. Resume restores candidates from saved link evidence and requeues affected sitemap sources once, preserving completed pages and saving recovery with the next result. Reports and AI exports explicitly state the loss, restored counts, missing historical evidence, and unresolved completion. Imported diagnostics no longer silently drop rows when merged. [Recovery and verification](docs/crawl-storage.md#recovering-old-omissions-and-exposing-incomplete-results-in-v0612).

Version 0.6.11 fixes large crawls stopping with `The continuation contains too many page URLs.` The cumulative URL ledger no longer has a one-million-entry cap: saved pages, remaining work, redirect destinations, and new links continue across bounded batches. Both the crawler and checkpoint storage use the corrected rule. [Cause and regression coverage](docs/crawl-storage.md#cumulative-url-limit-removed-in-v0611).

Version 0.6.10 reduces work on large saved crawls. Progress updates reuse the controls, opening findings does not reconstruct the full URL checkpoint, issue selection reuses its sorted index, and improvement pagination resumes its search near the requested page. Standalone history lists and deletion read small metadata instead of repeatedly decoding report bodies. Failed declared sitemaps no longer restart every batch. [Performance changes and verification](docs/performance.md).

In v0.6.9, press **Delete** beside an entry in **Recent crawls** to remove it immediately. To remove several entries, check them and press **Delete N selected**. There is no confirmation dialog. Full URLs, year-inclusive dates and saved batch counts stay visible in the list; older standalone reports are also shown directly. A selection is deleted atomically: all selected reports and resume records are removed together, or all remain if storage fails. Checking, saving and AI-export work protects the affected history until it finishes. **Select displayed entries** selects only the loaded rows, never unseen older records.

## Find every saved improvement

Version 0.6.7 fixes stale all-findings exports, reuses bounded responses deferred at automatic batch boundaries, and separates actual URL checks from skipped link records in the progress display. Duplicate metadata in a proven pagination sequence is no longer a repair suggestion.

Since v0.6.6, **Report → Improvements**, the cumulative improvement count, and history's **View improvements** button open one view across every saved batch. It shows 50 findings at a time and searches all saved batches, independently of the ten-batch window used for detailed inventories. Each finding explains the problem, the affected page, and what to change. Original evidence remains attached to its source batch.

**Save all findings for AI** writes errors, improvements, unverified findings, and their evidence from every batch saved when the export button is pressed. It streams one batch at a time into compressed JSONL (`.jsonl.gz`), without rebuilding the crawl checkpoint or loading all reports into memory. Extract the file if the receiving AI does not accept gzip. Repeated findings in different batches remain separate. Missing records or evidence are disclosed in the final summary; the UI does not claim a complete export when records are unavailable. See [saving and exports](docs/resuming.md).

## A useful list of changes, with evidence

| What PageGate checks | What you can act on |
| --- | --- |
| Titles and descriptions | Find missing, empty, multiple, or duplicated metadata; review independent pages while allowing proven pagination sequences |
| Search visibility | See `noindex` in HTML or HTTP headers and decide whether excluding that page is intentional |
| Canonical URLs | Review missing declarations, invalid targets, fragments, or conflicting declarations without assuming every different canonical is wrong |
| Heading structure and images | Review missing main headings and missing image alternatives; decorative `alt=""` is not automatically an error |
| Page language and mobile viewport | Review useful HTML foundations for readers and mobile layouts |
| Structured data | Find JSON-LD syntax errors with the offending source; parsing alone does not prove rich-result eligibility |
| Links, redirects, assets, and anchors | Find observed failures and the referring pages, link text, HTML lines, and snippets |
| Removed routes and important links | Recheck previously known pages, even after navigation no longer links to them |

Each finding has a category, a review priority, the observed evidence, and a suggested next step. SEO findings include official guidance. The page inventory shows the metadata actually received. **There is no invented SEO score or promised ranking increase.** Intentional settings, such as a private page's `noindex`, are review items, not automatic release failures.

The comparison separates **new**, **still present**, **confirmed resolved**, and **not rechecked**. A missing or truncated page never proves a repair. SEO findings are only marked resolved after the relevant pages and rule were checked again.

[Check semantics and rule reference](docs/checks.md) · [SEO evidence and limits](docs/seo.md) · [GitHub TOP100 research](research/TOP100.ja.md)

## Use with Node.js / from source

If you already have **Node.js 22+ and Git**, you can start directly from this repository:

```sh
npx --yes --package=github:dcftradingcrypt/pagegate pagegate serve --open
```

This uses the GitHub repository, not the unqualified `pagegate` package name on npm. For a reproducible installation, pin a reviewed commit SHA. To work on the code:

```sh
git clone https://github.com/dcftradingcrypt/pagegate.git
cd pagegate
npm ci --ignore-scripts
npm start
```

## Check inside GitHub Actions

Fork the repository, open **Actions → Check a website → Run workflow**, and enter the current URL. The repository owner can run it directly. Download **pagegate-report**, extract it, and open `index.html` to browse saved batches. If work remains, run again with the same URL and enter the earlier workflow run ID in **resume_run_id**. The workflow loads its **pagegate-checkpoint** artifact and continues the pending queue.

Each Actions run defaults to a total of 5,000 page records, 50,000 URL checks, and a 28-minute deadline. It saves bounded 250/2,500 batches along the way. Earlier run findings remain in that run's report artifact; the checkpoint contains URL identities and the remaining queue, not all earlier evidence. An optional production URL performs a separate before/after comparison instead of automatic batch continuation.

GitHub permissions and Actions availability apply. Reports contain the checked site's URLs and HTML snippets. Use the local app for results you do not want stored in a workflow artifact. This workflow runs only when started manually.

## CLI

Save bounded batches and continue through the discovered queue:

```sh
node bin/pagegate.mjs scan https://example.com --all
```

Resume after stopping:

```sh
node bin/pagegate.mjs scan https://example.com --all --continue reports/pagegate-crawl/checkpoint.json
```

Open `reports/pagegate-crawl/index.html` for saved batches. `--continue` alone runs one additional batch; `--all` keeps going after each successful save. Continuation does not compare the new batch with the earlier batch or claim earlier findings resolved.

Compare production with a preview:

```sh
node bin/pagegate.mjs scan https://preview.example.com \
  --baseline https://example.com \
  --out reports/release.json \
  --html reports/release.html \
  --markdown reports/fixes.md
```

PowerShell users can put the command on one line instead of using the Unix `\` line continuation.

Use a saved baseline and a local dev server:

```sh
node bin/pagegate.mjs scan http://localhost:3000 --allow-private --baseline reports/previous.json
```

Compare previously saved scans without network requests:

```sh
node bin/pagegate.mjs compare reports/before.json reports/after.json
```

The default output files are `reports/pagegate.json` and `reports/pagegate.html`. `--json` also prints JSON to stdout; status messages stay on stderr. `--help` lists all options.

### Exit codes for release checks

| Code | Meaning |
| --- | --- |
| `0` | No new confirmed errors in the completed chosen scope; existing errors may remain in a comparison |
| `1` | Confirmed errors exist; in a comparison, this means **new** errors |
| `2` | Incomplete checks, unverified prior findings, invalid configuration, or runtime failure |

Reports are saved even when a scan returns `1` or `2`. SEO and usability suggestions do not fail the error gate. A zero exit code describes the chosen HTTP/HTML scope, not an SEO pass or the behavior of every website feature.

## Protect important destinations

A link contract records the exact destination that must appear on a page. Use this for a store listing, download file, contact page, or booking destination. Configure it in the UI's advanced options or with `--contracts contracts.json`:

```json
[
  {
    "id": "contact-from-home",
    "label": "Keep the contact link on the home page",
    "sourcePath": "/",
    "destination": "/contact/",
    "minOccurrences": 1
  }
]
```

Paths are relative to the site's base path. An absolute external destination keeps its full host, path, query, and fragment. A contract confirms that the link exists in served HTML; it does not submit a form or complete a transaction.

## Honest scope

- Crawls server-delivered HTML. **Does not execute JavaScript** or inspect links inserted only after rendering. Use a browser test tool for interactions and client-rendered applications.
- Audits technical SEO in fully received HTML, not actual search-engine index status, search rankings, keyword demand, content quality, or Core Web Vitals. JavaScript-created metadata needs a rendered-browser check.
- Checks HTTP responses, redirects, static anchors, and clear HTML fallbacks for images/scripts/styles. Does not decode image pixels, validate every file format, or detect every soft 404.
- The app and GitHub workflow use the whole effective origin by default. The CLI/API keep the entry URL's directory unless `basePath` is explicit; use `--base-path /` to scan the whole origin from an interior URL, or `--baseline-base-path` for a different production prefix. Starting at `/` keeps root scope through redirects.
- Batches default to 250 page records and 2,500 URL checks, with custom limits up to 10,000/100,000 per batch. The app continues automatically; the CLI uses `--all` for that behavior. Evidence is bounded to 25,000 references and about 20 MiB per batch; the cumulative URL ledger has no fixed URL-count cap. Four concurrent requests, an eight-second timeout, and 2 MB per HTML response remain the defaults. Storage and discovery limits remain visible. `--no-sitemaps` limits discovery to links and known routes.
- Lists external URLs but checks them only with `--external`. Honors robots.txt by default. 401, 403, 429, timeouts, and unreadable robots policies are unverified, not declared broken.
- Public targets by default. Local/private sites require `--allow-private`. Credentials in URLs are rejected. It has no authenticated-site or custom-cookie mode.
- The local server listens only on loopback. Direct DNS/network access is required; HTTP proxy environments are not supported in this first release.

The public GitHub Pages demo is a **report viewer**. Its sample comes from real HTTP scans of the included intentionally broken fixture. Download the portable app for URL checks, or use the GitHub workflow. Optional self-hosting is documented in [hosted architecture](docs/hosted.md).

## Export and share

**JSON** preserves source evidence and serves as the next baseline. **HTML** is a standalone, script-free report that can be opened offline or printed. **Markdown** is a repair brief with source URLs, link text, status, and HTML snippets. The viewer supports file selection and pasted JSON, with search, problem filters, page inventory, and destination inventory.

## Develop

```sh
npm ci --ignore-scripts
npm test
npm run demo:generate
npm run build
```

Tests exercise real local HTTP servers, origin/base-path mapping, redirects, shared destinations, static anchors, robots rules, body/page/check limits, cancellation, the CLI, and the local API. `npm run demo:generate` regenerates the demo by crawling `examples/fixture-server.mjs`; its loopback URLs identify that fixture run.

## Relationship to existing tools

[SiteOne Crawler](https://github.com/janreges/siteone-crawler), [Lychee](https://github.com/lycheeverse/lychee), and [Linkinator](https://github.com/JustinBeckwith/linkinator) already provide capable website/link checks. PageGate focuses on a portable workflow: **check a site, review technical SEO and link repairs, compare with the previous scan, and hand over exact evidence**. It does not claim unique crawling technology or superiority across those tools' wider feature sets.

MIT licensed. Contributions with a reproducible fixture are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).


To compare Google search data with your current check, import an exported Pages CSV in the [Google Search evidence panel](docs/search-console.md). The file stays in the browser; it is not a live index check.
