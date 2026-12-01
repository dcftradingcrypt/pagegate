# PageGate

**Catch what your website update broke — and see exactly where to fix it.**

Paste a URL and start a check. Results appear in the same page. Recheck from browser history to compare with the last saved scan, or expand the optional comparison settings to compare production with a preview. PageGate groups broken links, missing pages, anchors, and failed assets into a repair queue. See the link text and source page first; expand the HTML evidence when needed.

[Open the report demo](https://dcftradingcrypt.github.io/pagegate/) · [日本語](README.ja.md) · [How checks work](docs/checks.md) · [GitHub TOP100 research](research/TOP100.ja.md)

![PageGate release report](docs/screenshot-start-en.jpg)

## Use the web app

The [managed web instance](https://pagegate-check.dcftrading.chatgpt.site) is private to its owner's ChatGPT account. Authorized visitors can paste a URL and check it in place, without Actions, terminal commands, or report downloads.

- A missing `https://` prefix is filled in automatically.
- Comparison and advanced options stay collapsed until needed.
- The last ten scans are saved in that browser. Open a result or recheck against it from history.
- Keep the tab open during a check. Cancellation leaves an explicitly incomplete result.
- The web app sends target URLs to its server, which fetches public website HTML. Parsing and comparison run in the browser. It uses no AI API.

See [hosted architecture and deployment](docs/hosted.md) to run your own instance. The public GitHub Pages site remains a sample/report viewer.

## Use it on your computer

Requires **Node.js 22+ and Git**. On Windows, paste this into PowerShell; on macOS/Linux, use your terminal:

```sh
npx --yes --package=github:dcftradingcrypt/pagegate pagegate serve
```

Open **http://127.0.0.1:4390/** and paste the URL to check. Optional production comparison is inside the comparison settings. Results and browser history use the same interface as the hosted app.

This command installs from **this GitHub repository**. PageGate is not published under the unqualified `pagegate` name on npm. For a reproducible installation, replace the GitHub reference with a reviewed commit SHA.

Prefer a checkout?

```sh
git clone https://github.com/dcftradingcrypt/pagegate.git
cd pagegate
npm ci --ignore-scripts
npm start
```

No account, API key, model download, or paid API is needed. Scans run on the computer running PageGate. It sends HTTP requests to the sites you choose and does not upload results to an analysis service.

## What it saves you from

| Change in the update | What PageGate shows |
| --- | --- |
| A signup link now points to a typo URL | HTTP failure, link text, source page, and the served HTML line |
| The pricing page was deleted and its menu link disappeared | The old route is still checked against the preview |
| A shared footer link breaks on many pages | One repair item with every referring location |
| An image URL returns the app's HTML fallback | A type mismatch instead of calling HTTP 200 a working image |
| A heading ID changes | Links to the missing anchor, with source evidence |
| An important download destination changes | A missing-link contract, even if the replacement URL returns 200 |
| A timeout, robots exclusion, or page limit prevents verification | An incomplete check; never a falsely resolved problem |

The comparison separates **new**, **still present**, **confirmed resolved**, and **not rechecked**. It maps internal host/path differences between environments while keeping external destinations exact.

## Check from GitHub without a local installation

Fork this repository, open **Actions → Check a website → Run workflow**, enter the current URL and optional production URL, then run it. Download **pagegate-report** from the run's Artifacts section. Open `pagegate.html`, or import `pagegate.json` into the report viewer.

The repository owner can run the same workflow directly. GitHub permissions and Actions availability apply. The report contains URLs and HTML snippets from the checked site; use the local app for results you do not want stored in a workflow artifact. This workflow runs only when started manually; there is no scheduled crawler.

## CLI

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

Reports are saved even when a scan returns `1` or `2`. A zero exit code describes the chosen HTTP/HTML scope, not the behavior of every website feature.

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
- Checks HTTP responses, redirects, static anchors, and clear HTML fallbacks for images/scripts/styles. Does not decode image pixels, validate every file format, or detect every soft 404.
- Uses the entry URL's directory as the default crawl base path. Override with `--base-path`; use `--baseline-base-path` for a different production prefix.
- Default limits: 40 page records, 400 destinations, four concurrent requests, an eight-second request timeout, and 2 MB per HTML body. Assets and redirects are checked, not recursively crawled as external sites.
- Lists external URLs but checks them only with `--external`. Honors robots.txt by default. 401, 403, 429, timeouts, and unreadable robots policies are unverified, not declared broken.
- Public targets by default. Local/private sites require `--allow-private`. Credentials in URLs are rejected. It has no authenticated-site or custom-cookie mode.
- The local server listens only on loopback. Direct DNS/network access is required; HTTP proxy environments are not supported in this first release.

The public GitHub Pages demo is a **report viewer**. Its sample comes from real HTTP scans of the included intentionally broken fixture. URL checks run in the hosted app, local app, or GitHub workflow. The hosted app uses a same-origin server endpoint for public HTTP requests and caps a scan at 40 pages and 400 destinations.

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

[SiteOne Crawler](https://github.com/janreges/siteone-crawler), [Lychee](https://github.com/lycheeverse/lychee), and [Linkinator](https://github.com/JustinBeckwith/linkinator) already provide capable website/link checks. PageGate focuses on one workflow: **compare an update, review what newly broke, and hand over exact repair evidence**. It does not claim unique crawling technology or superiority across those tools' wider feature sets.

MIT licensed. Contributions with a reproducible fixture are welcome; see [CONTRIBUTING.md](CONTRIBUTING.md).
