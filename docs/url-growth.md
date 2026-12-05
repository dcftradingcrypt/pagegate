# URL growth and page counts

PageGate counts inspected **HTML URLs**, not distinct products, articles, or pieces of content. A site can expose a small catalog through millions of different URLs by carrying navigation history, filters, or other state in every link.

## An observed recursive pattern

For example, a product links to a comparison and the comparison links back to the product. If each new link embeds the complete previous URL, the destinations keep changing:

```text
/product
/compare?return=/product
/product?return=/compare?return=/product
/compare?return=/product?return=/compare?return=/product
```

The example is shown decoded for readability. Real links percent-encode the nested URLs. A set of completed URL strings prevents fetching the exact same URL again, but it cannot stop this pattern: every destination has a new string.

Declaring the same canonical URL does not prove that two responses have identical content, and it does not remove the links that generate the variants. PageGate keeps the actual HTTP and SEO observations for each inspected URL.

## Findings added in v0.6.16

| Rule | Evidence and meaning |
| --- | --- |
| `seo-url-recursive-history` | A completely read successful HTML response or a link in that response contains same-origin URL parameters with a repeated path in their nested chain. The finding records the affected URL, parameter chain, source response, and link evidence. Review the link generator for recursive navigation state. |
| `seo-url-history-propagation` | A link embeds its source URL and that source already carries another same-origin URL parameter. Navigation context is being copied into another destination. The finding does not assert that every resulting URL has identical content. |

These rules inspect URL values, regardless of the parameter name. Ordinary page numbers, product options, and a single return destination do not by themselves establish recursive navigation history. External destinations and credential-bearing URL values are not treated as local history. The rules do not click buttons, submit forms, or execute JavaScript.

An observed link is evidence that the source emits that destination. It is not proof that an unrequested destination returned HTTP 200. Findings distinguish the successful source response from an unverified linked target. The original source location and decoded URL chain remain available in saved results, HTML/Markdown reports, and **Save all findings for AI**.

## Automatic continuation pauses for review

When a batch contains `seo-url-recursive-history` and more work remains, the automatic whole-site workflow saves the report and checkpoint, then pauses with a specific explanation. The CLI `--all` workflow records `url-growth-review` as its stop reason.

The pending queue, inspected URLs, and earlier findings are retained. `canContinue` remains true. The pause is not a completed inspection, a new page-count limit, or an exclusion rule. An explicit resume can inspect another batch; a one-batch scan remains a one-batch scan. The propagation warning alone does not pause automatic continuation.

This diagnostic is deliberately narrower than a general guarantee that all infinite URL spaces will be detected. Endless page numbers, generated identifiers, and malformed growing paths can require other evidence. A finite response sample cannot prove that every possible future URL has the same response.

## Read the counters separately

| Counter | What it measures |
| --- | --- |
| HTML-inspected URLs | Distinct final URLs whose successful HTML was fully inspected. The same content at different URLs can count more than once. |
| Pending page URLs | Known URLs waiting for page inspection. Some may ultimately be non-HTML or unavailable. |
| Pending file checks | Known URLs discovered as resources, such as images, scripts, stylesheets, or frames, waiting for response checks. |
| Checked file URLs | Completed resource response checks. These are excluded from the HTML-inspected total. |
| All known URLs | The full known identity count, including pages, resources, unavailable URLs, and redirect aliases. |

The page/file breakdown uses saved scalar counts and does not load the full URL ledger just to display totals. An older record without that breakdown says it is unrecorded; it is not silently converted to zero. Failed historical resource URLs cannot always be classified from older records, so subtracting only successful files from the known total does not establish an exact page count.

## Repair the source of the variants

When the varying parameters carry only the visitor's previous locations, keep that state in browser navigation history or other appropriate client state. Public links should identify the destination content. Preserve parameters that genuinely choose content, such as a page number, selected comparison items, or a meaningful filter. Preserve links to specific sections too.

Keep a usable normal link when JavaScript or storage is unavailable, and keep back/forward navigation working. Review existing bookmarked URLs deliberately; do not indiscriminately strip all parameters or redirect every variant to the homepage.

For a fresh view after repairing the site, start a new inspection. Resuming an old queue continues the URLs already discovered before the repair; it does not erase them or reinterpret old results as current facts.

References: [Google URL structure guidance](https://developers.google.com/search/docs/crawling-indexing/url-structure), [Google guidance on excessive URL combinations](https://developers.google.com/crawling/docs/faceted-navigation).

## 日本語

商品と比較表を往復するたびに、URLへ「戻り先のURL」を入れ、その戻り先にも前のURLが入る作りだと、同じ商品でも別のURLが次々に生まれます。記事の「前の記事」「さらに前の記事」をリンクへ持ち回る作りでも、経路の組み合わせだけURLが増えます。商品や記事の数と、取得したHTMLのURL数は同じではありません。

v0.6.16では、こうした戻り先の入れ子と履歴の引き継ぎを「改善候補」に表示します。リンク元・リンク先・どのURLパラメーターで増えたかを保存し、AI用の全結果にも含めます。canonicalの指定だけから、未取得のページを同じ内容だと決めることはしません。

戻り先の入れ子が見つかり、続きがある場合は、保存後に自動継続を一時停止します。画面には原因を表示します。残りのURLと過去の結果は保持し、検査完了にはしません。手動で再開することもできます。件数だけで止める新しい上限はありません。

画面の数は「HTMLを検査したURL」「確認待ちページURL」「ファイル確認待ち」「判明済み全URL」に分けて読みます。古い記録に内訳がなければ「未記録」と表示します。画像などの通信確認を、HTMLを検査した数へ加えることはありません。

サイト側では、戻るための履歴をブラウザー内へ持たせ、リンクには行き先を表すURLを使うのが修正の中心です。ページ番号や比較する商品など、本文を選ぶ条件は残します。修正後のサイトを調べ直すときは新しい検査を開始します。過去の続きから再開すると、修正前に発見したURLも残っているためです。
