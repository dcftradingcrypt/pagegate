# Crawl conditions and SEO directives

Open **Crawl conditions & SEO** in a saved result. The overview shows the configuration that produced that result; selecting a URL shows the evidence behind its inspection. Opening these details does not request the website again.

## What the detail view answers

| Question | Recorded evidence |
| --- | --- |
| How was the URL found? | Entry URL, served HTML links, sitemap, seed or previous scan; available referring URLs are shown as examples. |
| Is it in the selected crawl area? | Effective origin and base path, compared with the selected URL. A different scheme, host or port is a different origin. |
| Which robots rule applied? | The robots.txt response, selected user-agent group, matching Allow/Disallow rule and original line number. Redirect destinations have their own recorded decisions. |
| Would the declared Googlebot rule differ? | A separate evaluation of the same fetched robots.txt for the Googlebot product token. This is a rule evaluation, not a request made as Googlebot. |
| Did the URL respond? | HTTP status, redirect hops, final URL, content type, network attempts and reused responses. |
| Was its HTML actually inspected? | Complete, truncated, unavailable or non-HTML parsing state. An HTTP 200 response alone is insufficient. |
| Does the response ask search engines not to index or follow links? | Recorded robots/Googlebot meta tags and X-Robots-Tag response fields, including their crawler scope. |
| Which URL is preferred as canonical? | Available HTML/HTTP canonical declarations, including conflicting or unusable declarations. |
| Why did the batch stop? | Recorded cancellation or limits, pending queue and saved continuation state. |

The display distinguishes a recorded observation from a conclusion calculated from saved settings. A missing observation stays **not recorded**. An old result cannot acquire the historical robots.txt contents merely by updating PageGate.

## How PageGate proceeds

PageGate discovers candidates through served HTML and supported XML sitemaps. Valid HTTP(S) URLs are normalized; fragments do not create separate requests, while query strings remain part of URL identity. Eligible internal page links enter the inspection queue. Linked files can receive a response check without becoming HTML pages. External links are only checked when that option is enabled, and are not used to crawl the whole external site.

When robots enforcement is enabled, PageGate checks its applicable policy before fetching a URL and at each redirect hop. It prioritizes matching PageGate groups, falling back to wildcard groups, and uses the longest matching rule, preferring Allow on an equal-length tie. The rule detail reflects the same parser used for that decision.

In this version, a robots.txt response in the 400–499 range permits PageGate to proceed, including 429. An unavailable or unsuccessful non-4xx robots response prevents the affected request. These are **PageGate's recorded policies**; they must not be read as a claim that Google handles every response identically. Crawl-delay is displayed when present but is not enforced by this crawler. Concurrency limits the number of simultaneous checks, not an exact number of requests per second.

Successful HTML within the configured scope can be parsed for links and SEO settings. A redirect may be fetched to check the original link even when its final URL will not become part of the recursive crawl. For an entry-page redirect, the effective origin/scope shown in the result explains the resulting crawl area. Completed HTML destinations are deduplicated across saved batches.

Page count, URL-check count, response size, redirect count, retained evidence and known-URL limits are separate boundaries. The whole-site app preset saves and continues bounded batches. A per-batch limit is not a claimed total number of pages on the website. Network attempts include transport attempts that can fail before an HTTP response; they are not packet counts.

## Crawling is different from indexing

`robots.txt` controls which URLs a crawler may fetch. A URL blocked there can still be known to a search engine. A `noindex` meta tag or response header asks a supporting search engine to keep the content out of its results, but that crawler must be able to read the instruction. A canonical declaration expresses a preferred representative URL. It does not itself prohibit a crawl.

PageGate continues inspecting supported internal links for its audit even when a page or link carries `nofollow`. The detail view reports those declarations and PageGate's own behavior separately. It does not simulate Google's complete discovery, rendering or indexing systems.

This report does not establish actual Google index status, search ranking, verified Googlebot access, authentication flows or JavaScript-rendered navigation. It records an unauthenticated HTTP inspection; no browser cookies or user login session are used. Use Search Console's URL Inspection and crawl reports when those Google-specific observations are needed.

Official references:

- [robots.txt purpose and limits](https://developers.google.com/search/docs/crawling-indexing/robots/intro)
- [How noindex is read](https://developers.google.com/search/docs/crawling-indexing/block-indexing)
- [Robots meta and X-Robots-Tag directives](https://developers.google.com/search/docs/crawling-indexing/robots-meta-tag)
- [Canonical declarations](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)
- [Sitemap discovery hints](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)

## Saved results and exports

New inspections retain bounded robots-policy documents and decision evidence. The report declares any omitted rules, shortened raw text or omitted decisions. A clipped example is not presented as a complete policy document. Compact saved batches retain crawl-related facts for inspected URLs without copying every old pending queue.

Portable JSON includes the retained facts. HTML and Markdown include the actual settings and a bounded readable selection of URL details, with explicit omission notices. The original URL findings and unfinished-coverage explanations remain available. Opening an older result shows its available configuration and SEO data, while missing rule evidence stays unknown. Recheck the relevant URL to obtain a new observation; the old saved crawl remains available.

## 日本語

結果の **「巡回条件・SEO」** を開くと、その検査で実際に使った設定と、URLごとの判定根拠を確認できます。

- **巡回の設定**：対象ドメイン・フォルダー、サイトマップ、robots.txt、ページ数・通信数の上限、同時通信数、待ち時間、転送数、読取サイズ。
- **URLを調べた順序**：どこから発見したか、範囲内か、どのrobotsルールが当たったか、何回転送されたか、HTMLを読み切れたか。
- **検索向けの設定**：robots meta、Googlebot向け指定、X-Robots-Tag、noindex・nofollow、canonical。
- **止まった理由**：未検査の待ち一覧、上限、中断、取得失敗、保存された再開用の記録。

PageGateが通れることと、Googlebot向けのルールで通れることは別々に表示します。Googlebotの欄は、取得したrobots.txtから計算した設定上の判定です。Googlebotになりすまして接続した結果や、実際に検索に登録された証拠ではありません。

`noindex` は検索に掲載しないための指定、robots.txtの `Disallow` は取得を制限する指定、canonicalは代表URLの希望です。それぞれ意味が違うので、ひとまとめに「クロール不可」とは表示しません。指定が意図どおりなら、一律に削除や変更を勧めません。

古い結果にrobots.txtの原文や適用ルールが保存されていなければ、「記録なし」と表示します。現在のルールを、過去の検査で使ったルールとして後付けはしません。対象URLを再検査すると、新しい根拠を取得できます。

開発時には付属のHTTPテストサイトの `/crawl/` を使えます。PageGateとGooglebotで異なるrobotsルール、許可と拒否の優先順位、noindex、HTTPヘッダー、canonical、転送を含む確認用ページです。

If robots.txt itself responds with HTTP 429, PageGate records that the rules could not be confirmed and defers requests that depend on them. It does not treat rate limiting as permission.
