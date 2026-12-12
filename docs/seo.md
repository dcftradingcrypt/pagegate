# Technical SEO checks / SEOの判定根拠

PageGate audits the HTML and selected HTTP headers it actually receives. It reports observed facts and review suggestions, with source locations and a concrete next step. It does not query a search engine's index, predict ranking, grade writing quality, or run the page's JavaScript.

PageGateは、取得したHTMLとHTTPヘッダーから改善候補を示します。検索順位の点数を作る仕組みではありません。画面には該当ページ、指摘の理由、優先度、直し方、公式資料を表示します。

## Checks

| Rule | What is observed | How to interpret it |
| --- | --- | --- |
| `seo-title-missing` | No nonempty title in the HTML head | Add a descriptive page title; verify JavaScript-created metadata separately |
| `seo-title-multiple` | More than one head title | Review overlapping template or SEO-plugin output |
| `seo-title-duplicate` | Different evaluated pages share a title | Review independent pages with different purposes; the same titles are allowed within a paginated sequence |
| `seo-description-missing` | No nonempty head meta description | Consider a useful page summary; Google can still produce a snippet from content |
| `seo-description-multiple` | More than one description | Keep the intended page description |
| `seo-description-duplicate` | Different evaluated pages share a description | Review independent pages with different purposes; the same descriptions are allowed within a paginated sequence |
| `seo-canonical-missing` | No HTML or HTTP Link canonical declaration | Low-priority suggestion; lack of a canonical does not prove a duplicate-content problem |
| `seo-canonical-invalid` | Canonical target is empty, malformed, credential-bearing, or not HTTP(S) | Correct the declaration |
| `seo-canonical-conflict` | Usable declarations name different preferred URLs | Reconcile HTML/template/header settings |
| `seo-canonical-outside-head` | HTML canonical is outside the parsed head | Move the declaration into the actual head and review malformed markup |
| `seo-canonical-relative` | Relative canonical target | Low-priority suggestion to use the full intended URL; relative paths are not automatically invalid |
| `seo-canonical-fragment` | Canonical includes a page fragment | Review the preferred page URL without `#section` |
| `seo-canonical-attributes` | Canonical also carries alternate-version attributes | Separate canonical and alternate annotations |
| `seo-noindex` | General or Googlebot `noindex`/`none` in HTML or an X-Robots-Tag header | Confirm intent. Keep it for a page that should be excluded; actual index status needs Search Console |
| `seo-h1-missing` | No nonempty level-one heading in served HTML | Review the visible page and its main heading; this is not a one-H1 ranking rule |
| `seo-image-alt-missing` | Image lacks recorded text alternatives | Add a meaningful description, or an empty alt for decoration |
| `seo-lang-missing` | Empty or missing HTML language declaration | Accessibility suggestion for pronunciation; not a claim about Google's language detection |
| `seo-viewport-missing` | No viewport declaration in the head | Review mobile layout; the audit does not visually test responsiveness |
| `seo-viewport-zoom` | Viewport explicitly prevents useful zoom | Allow people to enlarge the page |
| `seo-structured-data-invalid` | JSON-LD fails JSON syntax parsing | Repair the syntax, then validate supported rich-result requirements separately |

## Cross-check sitemap and URL signals / URLの信号を突き合わせる

These checks combine evidence already obtained in the **same scan batch**, without requesting additional URLs or impersonating Googlebot.

| Rule | Required evidence |
| --- | --- |
| `seo-sitemap-not-found` / `seo-sitemap-redirect` | The exact listed URL returned 404/410 or was observed redirecting. A request failure by itself is not a 404. |
| `seo-sitemap-noindex` | The exact listed URL served a readable noindex directive, including an HTTP header on a non-HTML file. An alias does not inherit directives from its redirect target. |
| `seo-sitemap-other-canonical` | The listed page's complete HTML/HTTP evidence consistently points at a different canonical URL. |
| `seo-sitemap-googlebot-blocked` | The exact listed URL matches a Googlebot disallow rule in a successfully read, non-truncated robots.txt. This is a comparison of rules, not a live Googlebot request. |
| `seo-canonical-target-conflict` | A checked same-origin target redirects, returns 404/410, declares noindex, or declares a different canonical. Cross-origin and uninspected targets are not labeled broken. |
| `seo-hreflang-target-conflict` | A recorded HTML-head hreflang alternate returns a redirect or 404/410 based on that target's own check. The first 32 HTML declarations per page are considered. Language codes, missing reciprocal declarations, HTTP Link hreflang and XML hreflang are not validated. |

サイトマップのURLに対し、取得済みのHTTP応答・robots.txt・HTMLのcanonicalを照合します。URLごとに、どの証拠が矛盾したかと対応先を表示します。取得していないURLを壊れていると推測しません。サイトマップの観測はバッチ単位で、保存上限や再開の影響を受けます。比較時に両方の証拠が揃わなければ「再確認できなかった指摘」のままです。検索への登録状態は別に確認してください。

## Avoiding false alarms

- **Intent matters.** `noindex` is appropriate for many pages. The tool presents it for review and does not call a site private or secure just because that directive exists.
- **Search descriptions are suggestions.** The text Google displays can come from page content and can vary by query. No fixed title/description length is used as a ranking pass/fail threshold.
- **Canonical targets can intentionally differ.** Cross-domain canonicalization is not automatically reported as wrong. PageGate reads canonical declarations; it cross-checks only target observations already available and does not verify Google's chosen canonical.
- **Duplicate checks have a scope.** Only distinct, fully received pages in the current crawl are compared. Redirect aliases and valid shared canonical targets do not create duplicate-title/description noise. Search-excluded pages are omitted from these duplicate groups. Unvisited pages remain unknown.
- **Pagination can repeat metadata.** Google allows the same titles and descriptions throughout a paginated sequence. Each page can still have different contents and its own canonical URL. PageGate does not treat matching metadata as evidence that those pages were fetched twice. Old saved findings remain unchanged; the reading view and AI guidance explain this exception. For new checks, a duplicate group is exempted only when recorded pagination navigation and matching URL families/languages identify one series. Unrelated numbered URLs and mixed series stay review candidates. Pagination evidence is bounded to 32 links per page and adds no crawl requests.
- **Decorative images need no prose.** `alt=""`, decorative roles, hidden images, and supported ARIA text alternatives avoid the missing-alt warning. The tool cannot judge whether the words accurately describe an image.
- **Incomplete HTML is not a failed SEO page.** Truncated, blocked, non-HTML, failed, and unvisited pages are not evaluated as if missing metadata had been proved.
- **Valid JSON is only a first check.** JSON-LD parsing does not validate vocabulary, mandatory properties, policy compliance, or rich-result eligibility.
- **SEO suggestions are not release blockers.** They use warning/info severity. Link and availability errors retain their existing CI behavior.

## Comparing a repair

A report records the audit version, implemented rules, and evaluated page URLs. A prior SEO finding only becomes resolved when the same rule was available and the relevant current pages were fully evaluated. For a duplicate group, all previously related pages must be evaluated. A removed page, an old report without SEO data, or a truncated response cannot prove a fix.

The report separates new, still present, confirmed resolved, and not rechecked. A full crawl of the chosen scope does not mean that every page on the internet-visible site was discovered.

## What still needs a different measurement

Search Console is needed for actual Google index status and search performance. A real browser or performance tool is needed for rendered JavaScript, Core Web Vitals, layout, contrast, interactions, and form submission. Sitemaps are used to discover additional pages and their read/skip status is reported; this does not establish that a sitemap lists every real URL or that Google has indexed those URLs. HTML hreflang destination response checks do not validate translation meaning or full regional relationships. Keyword demand, competitor analysis, backlink analysis, and the usefulness of written content are not audited.

日本語で言えば、ここで分かるのは「サイトの作り方に見直せるところがあるか」です。「この文章なら検索1位になるか」「実際にGoogleへ登録済みか」までは判断できません。

## Primary guidance

- Google Search Central: [Title links](https://developers.google.com/search/docs/appearance/title-link), [Search snippets](https://developers.google.com/search/docs/appearance/snippet)
- Google Search Central: [Pagination](https://developers.google.com/search/docs/specialty/ecommerce/pagination-and-incremental-page-loading)
- Google Search Central: [Canonical URLs](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls), [Robots metadata and HTTP headers](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag), [noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing)
- Google Search Central: [Structured-data policies](https://developers.google.com/search/docs/appearance/structured-data/sd-policies), [JavaScript SEO](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)
- W3C WAI: [Image alternatives](https://www.w3.org/WAI/tutorials/images/decision-tree/), [Headings](https://www.w3.org/WAI/tutorials/page-structure/headings/), [Language declaration](https://www.w3.org/WAI/WCAG22/Techniques/html/H57)
- MDN: [Viewport metadata](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/viewport)
