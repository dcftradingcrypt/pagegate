# URL growth and page counts

PageGate counts inspected **HTML URLs**, not distinct products, articles, or pieces of content. Finding a URL-generation problem does not require requesting every URL the problem could generate.

## Detect, reproduce, then hold the demonstrated expansion

Starting in v0.6.17, the crawler examines a successfully read HTML page's links **before adding its descendants to the runnable queue**. A suspicious nested URL is an observation; it does not by itself hold a URL or stop the crawl.

For example, a product links to a comparison and the comparison links back to the product. Each link embeds the previous URL:

```text
/product
/compare?return=/product
/product?return=/compare?return=/product
/compare?return=/product?return=/compare?return=/product
```

This example is decoded for readability. Actual href values percent-encode their nested URLs. Exact-URL deduplication cannot stop the sequence because each URL string is different.

The incremental detector follows actual served links and records their source response, exact href, resolved destination and transformations. A hold requires a connected chain in which the same history-copy transformation recurs after the relevant source history has itself been observed. The detector does not construct hypothetical URLs or infer repeated content from canonical URLs, titles or a fixed sample count.

Only descendants matching those demonstrated transformations and their witness ancestry are held. Matching preserves the origin, path, ordinary query values, parameter order and repeated parameters. Product IDs, comparison items, languages, pagination and other content choices are not stripped. Independent seed, sitemap, contract and non-copy links remain eligible for checking. Actual copy links receive a fair diagnostic priority so a connected chain can be reproduced before a broad queue fills the evidence store. Other pages and resource checks continue.

A finite observation does not prove mathematically infinite growth or identical future content. The purpose of a hold is to record an actionable, reproduced URL-generation mechanism without spending all subsequent requests on that same expansion. Unique content or further defects behind a held URL remain unknown.

## What remains saved

`heldPageUrls` is a subset of `pending`, disjoint from resource checks and independent page candidates. A held URL is neither removed nor counted as HTML-inspected. `heldPageCount` and `runnablePendingCount` make the difference visible without loading the full URL ledger.

A compact `urlGrowth` record carries independently validated causes and the original connected link evidence across batch boundaries. Cause IDs group the mechanism without replacing existing finding keys or counts. Findings, original references and response results remain in their own saved batches. AI JSONL includes the causes, proof, holds, unknown scope and count definitions. Full JSON and resume checkpoints preserve every recorded pending identity.

The journal appends changes to URL membership. Already saved page evidence is not loaded just to show the counters. Large pending inventories are classified cooperatively so Stop remains responsive; storage boundaries do not discard work.

If only held URLs remain, `canContinue` is false and coverage stays incomplete. The app says **“Automatic work ended with an uninspected area.”** The CLI records `url-growth-held`. Ordinary resume preserves holds. **Inspect one batch of held URLs** permits an additional bounded batch while keeping the proof and any remaining or newly generated holds. The CLI equivalent is:

```sh
pagegate scan https://example.com --continue reports/pagegate-crawl/checkpoint.json --release-held
```

The former v0.6.16 `url-growth-review` pause remains readable in historical reports. New crawls no longer stop the entire queue because one batch contains a nested-URL finding.

### Diagnostic memory is separate from crawl scope

The additional cross-page reproduction witnesses have a 2 MiB serialized UTF-16 working-memory allowance. Established proof is retained. If additional witnesses cannot fit, the diagnostic records `urlGrowth.limitation` and its unretained-link count; the app and AI export explain that reproduction is incomplete. No pending URL is dropped, treated as checked, or held without proof because of this allowance. Ordinary HTML, SEO and link checks continue. This bounds the diagnostic's saved state; it is not a lifetime URL-count cap.

## Read the counters separately

| Counter | Meaning |
| --- | --- |
| HTML-inspected URLs | Distinct final URLs whose successful HTML was fully inspected. This is not a count of unique content. |
| Page URLs waiting for inspection | Known runnable page candidates, excluding held URLs and resource checks. |
| Held URLs · not inspected | Actual observed URL identities whose additional automatic requests are held for a reproduced cause. |
| File URLs awaiting checks | Response checks for images, scripts, stylesheets, frames and other resources. |
| All URLs awaiting checks | Runnable pages, held pages and resources. Holds remain part of this total. |
| All known URLs | Pages, resources, unavailable URLs and redirect aliases. |
| Response checks this batch | Check operations, including reused responses. Redirect hops and robots requests mean it is not an exact HTTP request count. |

Old records without a page/file breakdown remain unrecorded, not zero. Future URLs behind held or otherwise uninspected pages have an unknown count; no imaginary total or completion percentage is shown.

## The sitemap count is not the target

A sitemap is one source of URL discovery. Internal links can expose legitimate pages absent from it, pagination, redirects, or broken destinations worth reporting. The same site may also have several sitemap files. Neither equality with a sitemap count nor a small count proves a good site.

The aim is to inspect real published routes and crawler-facing behavior, detect and explain unnecessary URL generation, and clearly retain any scope not individually inspected. PageGate does not force its totals to equal a sitemap or skip everything outside it.

## Diagnostic rules and limits

- `seo-url-recursive-history`: a completed successful HTML page or one of its links exposes same-site URL values with a repeated path in the nested chain.
- `seo-url-history-propagation`: a served link embeds its source URL, which already contains another URL value.
- `causeId` and `urlGrowthStatus: reproduced`: a retained actual link chain separately establishes a repeated transformation. A shape finding alone stays `observed` and does not authorize a hold.

The rules inspect the served HTML, not JavaScript actions, button clicks, forms or external-site crawl trees. They do not claim to detect every type of endless pagination, generated identifier, growing path, search or filter combination. Meaningful combinations require their own evidence and indexing decisions.

## Website repairs are a separate task

For history-only state, retain the visitor's navigation context in browser history or appropriate client state and keep public hrefs focused on the intended destination. Preserve meaningful parameters and usable links when JavaScript or storage is unavailable. A canonical declaration alone does not remove the links that generate variants. Review legacy URLs deliberately; do not strip every query or redirect every variant to the homepage.

After the website is repaired, start a fresh inspection for a current view. Resuming an old queue preserves its historical URLs and results; it does not relabel the old findings as current observations.

References: [Google URL structure guidance](https://developers.google.com/search/docs/crawling-indexing/url-structure), [excessive URL combinations](https://developers.google.com/crawling/docs/faceted-navigation), [sitemap overview](https://developers.google.com/search/docs/crawling-indexing/sitemaps/overview).

## 日本語

v0.6.17では、HTMLを読んだ時点で、現在のURLを次のURLへ埋め込むリンクを調べます。入れ子の形だけでは巡回を止めません。実際のリンクをたどり、同じ生成処理が繰り返されることを確認してから、その経路の追加巡回を保留します。ほかのページ、通常のページ送り、言語別・商品別のページ、ファイルの確認は続けます。

画面は「観測・再現できたこと」「まだ分からないこと」と、原因になった実際のリンクを表示します。URLは削除せず、「通常のページ検査待ち」「追加巡回を保留・未検査」に分けます。保留だけが残った場合は「自動検査を終了しました。未確認の範囲があります」と表示し、サイト全体の検査完了とは扱いません。

通常の再開では保留を維持します。「保留したURLを1回分だけ調べる」で追加確認できます。未検査のURL、その原因、元のリンクの証拠は、保存・再開・AI向け全結果でも残ります。同じ原因の表示をまとめても、以前の指摘や延べ件数は消しません。

サイトマップと検査件数を同じにする修正ではありません。サイトマップにない正常なページや404のリンク先も調べます。余計なURLの生成を少ない実例で発見し、追加巡回を制御し、調べていない範囲を明示するための修正です。

再現確認用の追加根拠は2 MiBの保持枠を設けています。枠に収まらない場合は、その件数と再現確認が未完了であることを画面・AI保存に明示します。この理由でURLを捨てたり、検査済みや保留に変えたりはせず、通常の検査を続けます。累計URL数の上限ではありません。
