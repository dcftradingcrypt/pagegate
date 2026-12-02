# Site discovery and coverage

PageGate starts with one URL, follows internal HTML links recursively, and discovers additional page URLs from XML sitemaps. It applies the same link and technical SEO checks to successfully read HTML pages regardless of how they were discovered.

## Rechecking an older result

A saved report describes the scan that produced it. Updating the app does not inspect the pages that were skipped in that report. In particular, a v0.2 result with 40 parsed pages and 400 checks is a bounded partial scan, even when its issue count is zero. HTTP 200 means a URL responded; it does not mean that its HTML and SEO were audited.

Use **Rescan the whole site** to start a fresh scan from the saved site's URL with `/` as its scope, sitemap discovery enabled, and automatic 250/2,500 saved batches. This does not reuse the old path restriction or small budget. **Recheck the same settings** remains available for intentional comparisons. Use **Resume remaining pages** for checkpoint continuation instead. See [saving and resuming](resuming.md).

For large results, tables show 100 rows at a time and search across the complete loaded table. JSON imports and local baseline requests accept up to 100 MiB; array validation accepts up to one million records. Scans also bound retained references and known URLs. Any such bound leaves coverage incomplete. Available browser memory and storage can still limit a scan or saved history; exported reports should be retained separately for long-lived records.

Large duplicate-metadata groups retain one finding per affected page. Each finding lists the actual group size, up to 50 related URL examples, and up to 20 evidence examples, avoiding repeated copies of every URL in every finding. A comparison does not claim a clipped historical group is resolved using only those examples.

## What happens after entering a homepage

1. Read the site's robots policy and the entry page. Follow bounded redirects using the existing network and address rules.
2. Keep the root crawl scope when a homepage redirects into a directory such as `/home/`.
3. Read declared sitemaps, using `/sitemap.xml` as a fallback when no declared sitemap can be read, and follow supported sitemap indexes.
4. Queue in-scope page URLs found in sitemaps, prior reports, required-link rules, and HTML links. Links found on these pages are followed too; crawling has no one-level depth limit.
5. Show the URLs discovered, those whose HTML/SEO was inspected, and those left unvisited or unavailable. A failure or a limit does not turn the missing page into a successful audit.

The default local app, self-hosted app, and GitHub workflow use a whole-origin scope. An origin includes scheme, hostname, and port. A different subdomain is not automatically included. An advanced base path can restrict a scan to a directory.

The CLI/API retain directory scope when `basePath` is omitted, so existing production/preview prefix comparisons keep their meaning. Starting at the root keeps root scope through redirects. To inspect the whole origin while starting from an interior page:

```sh
node bin/pagegate.mjs scan https://example.com/about/ --base-path /
```

For two deployments mounted under different paths:

```sh
node bin/pagegate.mjs scan https://example.com/preview/ \
  --base-path /preview/ \
  --baseline https://example.com/live/ \
  --baseline-base-path /live/
```

## Page inventory

The report's `discovery.pages` array records a URL's discovery sources and audit state. With `inventoryScope: batch`, it contains URLs attempted or newly discovered in that batch. The latest `continuation.pending` contains the complete remaining queue; cumulative identity counts are in `continuation.counts` (or the compact `crawlProgress` snapshot in a saved batch):

| State | Meaning |
| --- | --- |
| `audited` | Successful HTML was completely read and its technical SEO data inspected |
| `unavailable` | The URL was encountered but its HTML could not be fully audited; the HTTP result/reason remains visible |
| `unvisited` | A discovered page was not parsed, for example because a page/check limit or cancellation stopped the scan |
| `not-html` | The destination is a successful non-HTML resource, such as a download |

One page can be found through several sources. Source counts therefore overlap and should not be added to infer a total. A URL that redirects is retained as a route; multiple routes can lead to the same final HTML page. The SEO duplicate rules separately avoid treating redirect aliases as independent duplicate content.

Sitemap read results are recorded in `discovery.sitemaps`. An absent optional standard sitemap does not make every website broken. An unreadable sitemap that the site declares is visible as a discovery limitation. Sitemap failures are not presented as broken links found in a page's HTML.

The JSON, standalone HTML, Markdown, and browser inventory preserve the scope information. Older saved reports without discovery data remain readable; they cannot establish which additional URLs were never discovered.

## Bounded work

The default batch is **250 page records and 2,500 URL checks**. The whole-site app preset continues automatically after saving; the CLI does so with `--all`. Custom per-batch budgets accept up to **10,000/100,000**. Quick app scans use one 500/3,000 batch. GitHub Actions defaults to a total 5,000/50,000 budget for each workflow run and can continue in another run from its checkpoint. Four requests run concurrently by default. Sitemap retrieval uses the URL-check budget; robots policy requests and redirect hops are additional HTTP requests. A URL-check count is not a packet or total HTTP request count.

Sitemap discovery supports XML URL sets, nested indexes, and gzip XML. Each batch is bounded to 200 documents and 50,000 previously unknown eligible locations; decoded documents are limited to 10 MB. Unfinished sitemaps remain in the checkpoint and later batches filter known entries before applying the location budget, so the first 50,000 is not a session-wide discovery cap. Duplicate index URLs and cycles are deduplicated. Unsupported formats such as text, RSS, or Atom are reported rather than silently treated as a valid XML sitemap. Invalid and out-of-scope entries remain visible with the source sitemap and reason.

If a batch limit is reached, the report remains partial, with known unvisited URLs and the relevant reason. New requests stop promptly; retained references are limited to 25,000 and evidence to about 20 MiB per batch. Deferred work enters the checkpoint. A single oversized page is recorded as unavailable instead of creating an endless resume loop. At most one million known URL identities are retained per session. Lower limits can be chosen in settings. GitHub Actions has a cooperative 28-minute deadline so it can save a partial report before the job's 35-minute timeout.

`--no-sitemaps` (or the sitemap setting in the app) disables sitemap discovery while retaining internal links, known previous routes, and required-link source pages. Robots restrictions remain enabled by default.

## What a completed discovery means

Completion means the discovered work within the chosen scope and limits was processed. It does **not** prove that every existing URL is known. PageGate cannot discover a URL absent from every inspected link and sitemap. It does not log in or execute JavaScript to reveal hidden routes. It does not automatically crawl other origins, even when a sitemap mentions them.

The server-delivered HTML checks also do not establish the actual Google index state, search ranking, Core Web Vitals, form behavior, or checkout success. See [SEO scope](seo.md) and [HTTP check semantics](checks.md).

## Protocol references

- [Sitemaps protocol](https://www.sitemaps.org/protocol.html)
- [Google: Build and submit a sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)

## 日本語での要点

トップページのURLは巡回の入口です。そのページだけで終わらず、内部リンクを何段階もたどり、サイトマップにしか載っていないページも対象にします。画面には「発見したページ候補」「HTML・SEO確認済み」「HTML未確認」を分けて表示します。

アプリは250ページ・2,500件のURL確認を目安に区切り、保存してから自動で続きを調べます。停止しても保存した続きから再開できます。手動設定では1回あたり最大10,000ページ・100,000件まで指定できます。上限に達した場合や、robots.txt・通信失敗などで読めなかった場合は、そのURLと理由を残します。未確認がある状態を、サイト全体の検査が終わったとは扱いません。サイト内のどこにもリンクされず、サイトマップにも記載されていないURLは発見できません。
