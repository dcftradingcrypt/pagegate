# Reading Google Search evidence beside a PageGate report
# Search Consoleの実績をPageGateの検査結果と見比べる

PageGate observes served HTML, links, and HTTP responses. It does not see Google's index, impressions, search demand, or real rankings through a crawl. The **Google Search evidence** panel is a separate, optional source of evidence. It is available in **Results**, including when no PageGate report is open.

1. Open **Search Console → Performance → Search results** and select a single date range and search type. Apply any country, device, page, and query filters you want to keep.
2. Export as CSV and extract the files. Choose only **Pages.csv** (the Pages tab's file, in English or Japanese), not Queries, Chart, Filters, a ZIP, or a period-comparison export.
3. Enter the Search Console property, date range (Pacific time), search type and filters. Use an HTTP(S) URL-prefix property ending in a slash, or `sc-domain:example.com`. The Pages CSV does not contain these settings. PageGate records them as entered, not as independently confirmed.
4. Import once. URL, clicks, impressions, CTR and average position appear as separate rows from the imported file. A second successful import replaces the first rather than combining periods. A failed import does not replace the previous evidence.

Nothing in the import calls Google, sends the file anywhere, adds to PageGate findings, or follows an imported URL. Imported rows exist only while the tab is open. They are not added to PageGate history, crawl checkpoints or any reports exported by PageGate. **Clear imported evidence** discards it without changing your crawl report.

## Reading the result

- URL matching requires the full URL including its scheme, host, path, trailing slash and query. It does not reinterpret Preview URLs, declared canonicals, query variants, or a similar URL as the same page.
- A match is only to PageGate records in the report/batch currently displayed. A response-only record is not an HTML check. A redirect and its final response are labelled separately where recorded. A historical search record can legitimately disagree with a crawl taken after a release.
- A missing PageGate record is unknown. A URL absent from the CSV does not prove zero traffic or that the URL is not indexed. Search Console exports can omit rows due to limits, filters or privacy; if the file has 1,000 rows, the panel flags that limit. Do not sum page rows to claim property totals.
- Blank and explicitly unavailable values are different from numeric 0 in the file. Search Console can represent unavailable values as 0 in exports; position 0 is shown as unavailable. The panel does not infer indexing, rank, CTR causality, keyword demand, or content quality. It does not provide Google authentication, URL Inspection, or automatic comparisons.

## 日本語での読み方

「検査結果」→「Google検索の実績」を開きます。Search Consoleの「検索結果」から期間を1つ指定し、CSVとして書き出したZIPを展開して「ページ」のファイルだけを選びます。プロパティ・日付・検索タイプ・絞り込み条件は、Search Consoleの画面を見て入力します。

ファイルの中身はブラウザー内に留まります。履歴・検査の再開用データ・共有用レポートに含めず、検査の総数・指摘にも影響しません。同じURLを現在表示中の検査に見つけたときだけ、Googleの過去の実績の隣に取得時の記録を表示します。

行がないことを「クリック0件」「Googleへ未登録」「需要がない」とは判定しません。技術側の配信・取得、Google側の登録、表示・順位、クリックは別の段階です。登録状況を確認するには、Search Consoleで対象URLの「URL検査」を開きます。

- Google: [Export report data](https://support.google.com/webmasters/answer/12919797)
- Google: [Performance report data limits and aggregation](https://support.google.com/webmasters/answer/17011364)
- Google: [URL Inspection](https://support.google.com/webmasters/answer/9012289)
