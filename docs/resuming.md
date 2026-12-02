# Saving and resuming a large crawl

## In the app

Choose **Check the whole site**. PageGate reads at most 250 page records and performs at most 2,500 URL checks in a batch, saves that batch, then continues from the remaining queue. Very large link inventories can cause an earlier boundary. These are per-batch budgets, not a 250-page total crawl limit.

Choose **Stop**, wait until the result is saved, and close the tab when needed. In history, choose **Resume remaining pages**. An unexpected close loses only the work since the last successful batch save; that unsaved work may be fetched again. Previously saved HTML pages are skipped, while robots policies and unfinished sitemaps may be read again.

Each session retains its earlier batches. History initially lists ten recent sessions; it does not keep only the last ten batches. Opening a session shows findings from all saved batches by default, with matching totals, search, evidence, and exports. Choose an individual batch explicitly to inspect only that batch. Reports are stored in IndexedDB in that browser, not synced between devices. Clearing browser data removes them. If saving fails, automatic checking stops; export the current JSON/checkpoint before closing the tab.

**Cumulative progress** counts unique audited final HTML URLs, other processed URLs, pending URLs, and the known union. Pending/known candidates can include redirects, downloads, or deferred internal asset checks. They are not proof of an equivalent number of unique HTML pages. New candidates can appear while the crawl runs, so the known total can increase.

**Saved findings** retain the HTTP and HTML evidence from the batch that found them. The combined view collects these observations; it does not run additional comparisons between batches. Title/description duplicate checks and anchor checks do not reuse detailed evidence from earlier batches. Cross-batch duplicate metadata is not evaluated. A continuation is not a baseline comparison and does not mark earlier findings resolved. Missing earlier report files are explicitly shown as missing evidence, never as a clean result.

## Starting fresh or continuing

**Rescan the whole site** starts fresh at root scope with sitemap discovery enabled. Use this for old v0.2 reports, which do not contain a complete pending-page inventory. It does not inherit the old 40/400 budget or a directory restriction.

**Resume remaining pages** keeps the starting URL, effective origin, path scope, and processed URL identities from the checkpoint. It does not retry URLs already recorded as unavailable. For a fresh view after fixing the site, start another scan or use an intentional before/after comparison. A resume checkpoint is progress, not durable proof that previously read content has stayed unchanged.

The coverage inventory explains each unavailable URL and its next step. **Inspect this URL again** starts a separate scan limited to that URL's page inspection, with automatic continuation and sitemap discovery off. It preserves the previous session and its remaining queue. This fresh observation does not silently replace the old record. Normal non-HTML resources are shown as outside the HTML audit, with no site repair required solely for that reason.

If a batch makes no progress, automatic continuation pauses to avoid repeating forever. The pending queue remains resumable manually. Version 0.6.1 also recovers older checkpoints that incorrectly marked a nonempty pending queue as non-resumable. A temporary connection failure offers a connection retry and preserves the saved checkpoint; reconnecting alone does not start a new crawl.

The complete remaining queue is in the latest checkpoint. Each batch's `discovery.pages` lists URLs attempted or newly discovered in that batch, not repeated copies of the entire old frontier. Saved batch reports contain a small `crawlProgress` snapshot; the complete checkpoint is stored separately.

**Export JSON** includes the available saved findings, their source evidence, and the latest checkpoint. Open that JSON in PageGate to move the crawl to another browser or computer. Existing detailed batches are preserved when importing a portable copy. HTML and Markdown exports contain the visible result scope for reading and sharing; they do not run a scanner. The app accepts JSON files up to 100 MiB and checks that limit before exporting a portable JSON file.

Saved snapshots also retain compact coverage observations, including failed or excluded URLs that created no SEO finding. The combined view takes current states from the latest checkpoint: an old "page limit" observation is no longer outstanding once the URL was audited later. Earlier copies of the pending queue are not duplicated into every snapshot. An old report without HTTP details remains readable and clearly identifies missing evidence.

## CLI

```sh
node bin/pagegate.mjs scan https://example.com --all
node bin/pagegate.mjs scan https://example.com --all --continue reports/pagegate-crawl/checkpoint.json
```

`--all` saves every batch's JSON, HTML, and Markdown under a session-specific directory. `reports/pagegate-crawl/index.html` links to the active session. Root `checkpoint.json` always contains its latest saved progress. Other session directories remain available; a new scan does not overwrite their batch files.

Without `--all`, `--continue <file>` runs one additional batch. A current JSON report containing `continuation` can also be supplied. `--all` and `--continue` cannot be combined with a baseline comparison. The session index retains confirmed errors from earlier batches, even when the latest batch has none. If a checkpoint is resumed without the older report files, the index says so and does not claim a clear whole-session result.

## GitHub Actions

The **Check a website** workflow has a per-run budget (default 5,000 pages / 50,000 URL checks) and a 28-minute cooperative deadline. Within that run it saves 250/2,500 batches. It uploads two artifacts even when a completed scan reports problems:

- **pagegate-report**: saved batch reports, the latest result, and an `index.html` landing page.
- **pagegate-checkpoint**: the latest `checkpoint.json`, for the next run or another installation.

For another run, enter the same starting URL and put the earlier run's numeric ID in **resume_run_id**. The run ID is the final number in `https://github.com/OWNER/REPO/actions/runs/RUN_ID`. The earlier checkpoint artifact must still be available. Artifacts are configured for 14-day retention, subject to repository settings.

The new run downloads progress only. Older findings stay in their earlier run's report artifact; download all runs whose evidence you need to retain. A hard runner termination or failed artifact upload cannot guarantee recovery of work that never reached the artifact store. Normal deadline handling and cancellation save cooperatively, and completed batches are written before the next batch begins.

## Limits that still apply

Each batch bounds retained link evidence to 25,000 references and about 20 MiB. A page that cannot fit by itself is recorded as unavailable with a reason, rather than retried forever or silently called complete. At most one million known URL identities are retained in a session. Available browser storage or disk space can impose a smaller practical limit.

Sitemap discovery reads up to 200 documents and 50,000 previously unknown eligible locations per batch, with a 10 MB decoded-document limit. Unfinished sitemap URLs remain in the checkpoint. Later batches revisit them, filter already known entries before counting the new-location budget, and continue discovering beyond the initial 50,000. Invalid XML, access failures, and out-of-scope sitemap entries do not become successful audits.

A processed discovered queue does not prove that every URL exists in it. Pages absent from links and sitemaps, authenticated content, and JavaScript-only navigation may remain unknown. No mode claims search ranking, actual search index status, or full browser interaction coverage.

## 日本語

「サイト全体を調べる」は、250ページずつを目安に保存しながら続けます。「停止」後に保存を待てば、履歴の「続きから再開」で未処理のURLへ進めます。画面を急に閉じた場合は、最後に保存できた回からの再開です。

結果を開くと、保存した全回の指摘と改善候補をまとめて表示します。最後の回に新しい指摘がなくても、前の回の19件などが0件に置き換わることはありません。各回だけを見たい場合は、その回を選びます。候補URLには転送や画像などが混ざることがあり、候補数がそのままHTMLページ数になるわけではありません。

進展がなかった場合は自動継続を一度止めますが、未処理のURLが残っていれば手動で再開できます。0.6.0で「再開不可」と記録された途中データも、残りのURLがあれば再開できます。接続確認に失敗した場合は「検査機能に接続し直す」から接続を確かめ直します。

保存容量が足りない場合は自動継続を止めます。そのときは画面を閉じる前にJSONを書き出してください。別の回に分かれたページ同士のタイトル・説明文の重複判定は、今回の版では行いません。

JSONの書き出しには、保存した指摘と根拠、最新の再開用データを含めます。別のブラウザーやPCへ移る場合は、そのJSONをPageGateで開いてください。HTMLとMarkdownは閲覧・共有用です。JSONの読み込み・書き出しの上限は100 MiBです。
