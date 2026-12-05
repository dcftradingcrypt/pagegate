# Saving and resuming a large crawl

## In the app

Choose **Check the whole site**. PageGate reads at most 250 page records and performs at most 2,500 URL checks in a batch, saves that batch, then continues from the remaining queue. Very large link inventories can cause an earlier boundary. These are per-batch budgets, not a 250-page total crawl limit.

Choose **Stop**, wait until the result is saved, and close the tab when needed. In history, choose **Resume remaining pages**. An unexpected close loses only the work since the last successful batch save; that unsaved work may be fetched again. Previously saved HTML pages are skipped, while robots policies and unfinished sitemaps may be read again.

Each session retains all its earlier batches. History initially lists ten recent sessions; it does not keep only the last ten batches. Session totals include all saved batches. The **Improvements** tab, cumulative improvement count, and history improvement button search every saved batch and display 50 findings at a time. A view keeps the batch snapshot present when it was opened; refresh it to include newly saved results. Other detailed inventories and their searches load at most **ten batches at a time**, with the loaded range shown. Choose another batch group or an individual batch to read other detailed records. A batch outside the loaded range is still saved; it is not a missing report or a clean result. HTML and Markdown exports describe the displayed scope.

Since v0.6.4, saving a new batch does not load historical reports. Reloading a large session also loads only a bounded group of details. Reports remain in IndexedDB in that browser, not synced between devices. Clearing browser data removes them.

Since v0.6.5, the hosted and local web apps retain one live crawl session across automatic batches. Saved progress uses an immutable baseline plus changes made by each batch. A normal save appends the current report, one batch index entry, and changed URL identities, and updates small progress totals in one atomic transaction. It does not rewrite the complete frontier or the full batch index. The waiting queue is consumed lazily instead of creating a task for every pending URL before each batch.

Since v0.6.7, the live runner also retains completed responses that arrived just after a batch limit, so the next automatic batch can finish them without another HTTP request. It retains at most the configured concurrency (up to 16 responses) and 16 MiB of HTML string data; non-HTML/error observations retain metadata only. Reused checks record `requestCount: 0`, `cacheHits: 1`, and `reusedFromBatch`. These bodies never enter checkpoints or saved reports. Cancellation, failed batches, changed request protections, or a fresh imported session clear this cache. Pending responses that cannot be retained may be fetched again, while completed page identities remain skipped.

Explicit resume/import validates the saved identities once. Its first completed batch establishes one normalized full snapshot, then the same runtime continues with deltas. Opening saved progress or exporting a checkpoint reconstructs the full portable checkpoint when needed. The v3 database upgrade adds stores while preserving existing v2 checkpoints and reports. See [the design and regression evidence](crawl-storage.md).

**Cumulative progress** counts unique audited final HTML URLs, other processed URLs, pending URLs, checked resource URLs, and their known union. Pending/known candidates can include redirects, downloads, or deferred internal asset checks. They are not proof of an equivalent number of unique HTML pages. New candidates can appear while the crawl runs, so the known total can increase. Image, stylesheet, script, and other resource requests retain their purpose across batches: an HTML fallback does not authorize following links from that resource. A later genuine navigation link or sitemap entry can promote it to a page. Older checkpoints that lack this role information remain readable; PageGate does not guess a role from the filename or discard ambiguous URLs.

**Saved findings** retain the HTTP and HTML evidence from the batch that found them. The loaded group combines those observations; it does not run additional comparisons between batches. Whole-session totals can include repeated findings from different batches. Title/description duplicate checks and anchor checks do not reuse detailed evidence from earlier batches. Cross-batch duplicate metadata is not evaluated. A continuation is not a baseline comparison and does not mark earlier findings resolved. Missing earlier report files are explicitly shown as missing evidence, never as a clean result.

## Improvements and AI export

Since v0.6.12, older saved crawls that contain PageGate's discarded-URL warning display that cause prominently. **Recover recorded URLs and resume** (or the normal Resume action) restores omitted candidates from the saved link evidence and requeues affected sitemap sources before continuing. The first new result saves the recovery and its evidence together. Reopening or resuming a committed recovery does not repeat it. Missing historical records remain listed; a zero pending count cannot certify the unknown omitted destinations as inspected.

The dedicated Improvements tab explains each candidate as a problem, a reason to review it, an affected URL, and a suggested change. It uses the same improvement classification as the cumulative total: SEO, accessibility, and usability findings. Counts are occurrences across saved batches, not unique pages or deduplicated problems. Intentional settings such as `noindex` remain review candidates.

Opening this view reads the small saved-batch index and only the reports needed for the requested page. It does not reconstruct the full URL queue or fetch the website. Filtered searches read one batch at a time, stop after enough matches, and can be cancelled. A search that has not reached the end does not invent an exact total. Missing report details produce an explicit warning. If an index entry is missing, the app can recover the batch identity from saved report keys; if saved batch counts still cannot be reconciled, it does not offer a falsely complete export.

**Save all findings for AI** exports every finding type, including improvements, from a fresh saved-batch snapshot taken when the export button is pressed. It is independent of the 50-row display and ten-batch detailed window. The `.jsonl.gz` file is gzip-compressed JSON Lines: a header records scope and expected counts, each finding retains its source batch, URLs, original evidence and plain explanation, and the final summary records actual counts and any missing or mismatched records. Extract the file before attaching it to an AI that does not support gzip.

JSONL schema version 2 also records `inspection-context` for every attempted batch, including unreadable batches, discovery warnings, original coverage, cumulative progress, compact-only evidence, and any `crawlRecovery` receipt. In the final summary, `exportComplete` means the available findings and evidence were delivered; `crawlComplete` describes whether the latest expected crawl can be verified complete (`true`, `false`, or `null` for unknown). The combined `complete` is true only when both are true. The download message reports file integrity separately from unfinished inspection.

The export does not reuse an older Improvements search snapshot or reset that view. A completed current batch that is still waiting to be saved is included with `source: "memory"`; saved rows use `source: "saved"`, and `unsavedBatches` identifies the unsaved batch numbers. A competing result for the same batch number blocks export instead of silently replacing evidence. If recorded findings cannot be read at all, no empty result file is downloaded. A verified clean crawl can still produce an explicit zero-finding summary.

The AI export reads one report at a time and compresses incrementally. It does not include the complete page inventory, raw response bodies, or resume checkpoint, and cannot be imported as resume data. Its output is limited to **100 MiB after compression**; cancellation, storage failure, or a size-limit failure produces no misleading partial download. Saved results are unchanged. Use the separate portable JSON or checkpoint export for transferring crawl progress.

## When saving stops or the tab freezes

Browser storage operations have a **30-second deadline**. If opening history or a transaction does not finish, PageGate stops that operation and shows an error rather than waiting indefinitely. A failed write does not replace the previous committed checkpoint. The exact unsaved report is retained separately from the selected report, so opening an older batch does not replace its findings. Retry writes that same report without fetching the website again. Resume or starting another scan first saves the retained result. The current-batch recovery export uses the in-memory report and checkpoint even if IndexedDB cannot be opened.

After updating from v0.6.3 or v0.6.4, reload PageGate at **the same address in the same browser**, then choose the existing session's resume action. Version 0.6.5 preserves the existing database, batches and checkpoint. Close other older PageGate tabs if they block the database upgrade. Do not clear site data to install the update. If the old tab cannot stop normally, work after its last successful save may need to be checked again; already saved batches remain the recovery point.

For a small recovery file, use the **resume checkpoint export**. It contains the latest saved queue and processed URL identities, including when an older report is displayed. It does not contain earlier findings; those remain in the browser or in separately exported reports. If browser storage fails, export the current batch and checkpoint before closing when possible.

## Starting fresh or continuing

In v0.6.17, actual link-chain evidence can hold the reproduced URL-growth expansion while other URLs continue. Held URLs remain pending and uninspected. Ordinary resume preserves holds; an explicit one-batch held-URL check permits further inspection without releasing the entire expansion. See [URL growth and page counts](url-growth.md) for the evidence, stop reason, and repair guidance.

**Rescan the whole site** starts fresh at root scope with sitemap discovery enabled. Use this for old v0.2 reports, which do not contain a complete pending-page inventory. It does not inherit the old 40/400 budget or a directory restriction.

**Resume remaining pages** keeps the starting URL, effective origin, path scope, and processed URL identities from the checkpoint. It does not retry URLs already recorded as unavailable. For a fresh view after fixing the site, start another scan or use an intentional before/after comparison. A resume checkpoint is progress, not durable proof that previously read content has stayed unchanged.

The coverage inventory explains each unavailable URL and its next step. **Inspect this URL again** starts a separate scan limited to that URL's page inspection, with automatic continuation and sitemap discovery off. It preserves the previous session and its remaining queue. This fresh observation does not silently replace the old record. Normal non-HTML resources are shown as outside the HTML audit, with no site repair required solely for that reason.

If a batch makes no progress, automatic continuation pauses to avoid repeating forever. The pending queue remains resumable manually. Version 0.6.1 also recovers older checkpoints that incorrectly marked a nonempty pending queue as non-resumable. A temporary connection failure offers a connection retry and preserves the saved checkpoint; reconnecting alone does not start a new crawl.

The complete remaining queue is in the latest checkpoint. Each batch's `discovery.pages` lists page candidates attempted or newly discovered in that batch; `discovery.resources` records resource requests from that batch. Neither repeats the entire old frontier. Saved batch reports contain a small `crawlProgress` snapshot; the complete checkpoint is reconstructed from its separate baseline and journal.

**Full portable JSON export** includes the available saved findings, their source evidence, and the latest checkpoint. This explicitly collects batches beyond the currently loaded group. Its **100 MiB limit is checked during collection**, before constructing one oversized JSON file. If the session is too large, export individual batches and the latest resume checkpoint instead. A checkpoint alone transfers progress, not all earlier findings. Open exported JSON in PageGate to move supported reports or progress to another browser or computer. Existing detailed batches are preserved when importing a portable copy. HTML and Markdown exports contain the displayed result scope for reading and sharing; they do not run a scanner. JSON imports also have a 100 MiB limit.

Saved snapshots also retain compact coverage observations, including failed or excluded URLs that created no SEO finding. The session view takes current states from the latest checkpoint: an old "page limit" observation is no longer outstanding once the URL was audited later. Detailed response evidence is loaded with the selected batch group. Earlier copies of the pending queue are not duplicated into every snapshot. An old report without HTTP details remains readable and clearly identifies missing evidence.

## CLI

```sh
node bin/pagegate.mjs scan https://example.com --all
node bin/pagegate.mjs scan https://example.com --all --continue reports/pagegate-crawl/checkpoint.json
```

`--all` saves every batch's JSON, HTML, and Markdown under a session-specific directory. `reports/pagegate-crawl/index.html` links to the active session. Root `checkpoint.json` always contains its latest saved progress. Other session directories remain available; a new scan does not overwrite their batch files.

The CLI file workflow continues to write full portable checkpoint files. The incremental IndexedDB journal and automatic live-session reuse described above apply to the hosted and local web apps. The typed resource/page behavior is shared by all runners.

Without `--all`, `--continue <file>` runs one additional batch. A current JSON report containing `continuation` can also be supplied. `--all` and `--continue` cannot be combined with a baseline comparison. The session index retains confirmed errors from earlier batches, even when the latest batch has none. If a checkpoint is resumed without the older report files, the index says so and does not claim a clear whole-session result.

## GitHub Actions

The **Check a website** workflow has a per-run budget (default 5,000 pages / 50,000 URL checks) and a 28-minute cooperative deadline. Within that run it saves 250/2,500 batches. It uploads two artifacts even when a completed scan reports problems:

- **pagegate-report**: saved batch reports, the latest result, and an `index.html` landing page.
- **pagegate-checkpoint**: the latest `checkpoint.json`, for the next run or another installation.

For another run, enter the same starting URL and put the earlier run's numeric ID in **resume_run_id**. The run ID is the final number in `https://github.com/OWNER/REPO/actions/runs/RUN_ID`. The earlier checkpoint artifact must still be available. Artifacts are configured for 14-day retention, subject to repository settings.

The new run downloads progress only. Older findings stay in their earlier run's report artifact; download all runs whose evidence you need to retain. A hard runner termination or failed artifact upload cannot guarantee recovery of work that never reached the artifact store. Normal deadline handling and cancellation save cooperatively, and completed batches are written before the next batch begins.

## Limits that still apply

Each batch bounds retained link evidence to 25,000 references and about 20 MiB. A page that cannot fit by itself is recorded as unavailable with a reason, rather than retried forever or silently called complete. Completed identities and the pending queue have no fixed cumulative URL-count cap. Available browser memory, storage, and disk space still set practical limits. Portable JSON imports and local HTTP resume requests retain their separate 100 MiB byte limit.

Sitemap discovery reads up to 200 documents and 50,000 previously unknown eligible locations per batch, with a 10 MB decoded-document limit. Unfinished sitemap URLs remain in the checkpoint. Later batches revisit them, filter already known entries before counting the new-location budget, and continue discovering beyond the initial 50,000. Invalid XML, access failures, and out-of-scope sitemap entries do not become successful audits.

A processed discovered queue does not prove that every URL exists in it. Pages absent from links and sitemaps, authenticated content, and JavaScript-only navigation may remain unknown. No mode claims search ranking, actual search index status, or full browser interaction coverage.

## 日本語

「サイト全体を調べる」は、250ページずつを目安に保存しながら続けます。「停止」後に保存を待てば、履歴の「続きから再開」で未処理のURLへ進めます。画面を急に閉じた場合は、最後に保存できた回からの再開です。

結果には保存した全回の合計を表示し、詳しい一覧と検索は10回分ずつ読み込みます。表示する範囲を切り替えるか、回を指定すると、以前の指摘と根拠を開けます。読み込んでいない回も保存したままで、最後の回が0件でも以前の19件などは消えません。候補URLには転送や画像などが混ざることがあり、候補数がそのままHTMLページ数になるわけではありません。

v0.6.5では、Web版・PC版の画面で自動継続するとき、検査済み・未検査の全URLや全回の目次を毎回作り直して保存しません。巡回の状態を引き継ぎ、今回の結果と変わったURLだけを一緒に保存します。再開・読み込みのときに一度だけ全体を確認し、再開後の最初の結果を保存したら、再び変更分だけの保存へ戻ります。画像などがHTMLを返しても、その中のリンクをページとして巡回し始めることはありません。

保存や読み込みが30秒を超える場合は処理を止め、エラーを表示します。未保存の結果は、別の回を開いても保持します。「今回の保存をやり直す」は再通信せず同じ結果を保存し、再開前にも未保存の結果を保存します。保存先に接続できないときも、手元の結果と再開データを書き出せます。更新後は同じブラウザーで同じアドレスを開き直し、既存の巡回から再開してください。古いタブが更新を妨げる場合は、そのタブを閉じます。サイトデータを消す必要はありません。消すと保存済みの結果も失われます。

進展がなかった場合は自動継続を一度止めますが、未処理のURLが残っていれば手動で再開できます。0.6.0で「再開不可」と記録された途中データも、残りのURLがあれば再開できます。接続確認に失敗した場合は「検査機能に接続し直す」から接続を確かめ直します。

保存容量が足りない場合は自動継続を止めます。そのときは可能なら画面を閉じる前に、その回の結果と再開用JSONを書き出してください。再開用JSONには処理済みURLと残りのURLが入り、以前の指摘や根拠は入りません。別の回に分かれたページ同士のタイトル・説明文の重複判定は、今回の版では行いません。

全回をまとめたJSONには、保存した指摘と根拠、最新の再開用データを含めます。表示中の10回分を超えて読み集めますが、途中で100 MiBの上限を確認し、超える場合は書き出しを止めます。大きい巡回は各回のJSONと最新の再開用JSONを分けて保存してください。別のブラウザーやPCへ移る場合は、それらをPageGateで開きます。HTMLとMarkdownは表示中の範囲を保存する閲覧・共有用です。JSONの読み込みも100 MiBまでです。

### v0.6.7のAI用保存

「AI用に全結果を保存」は、ボタンを押した時点の最新の保存結果を読み直します。改善候補の欄を開いた時点の古い一覧や、表示している50件だけを使いません。検査が終わって保存待ちの今回分も含め、ファイル内で保存済みと区別します。指摘が記録されているのに中身を読み出せないときは、空のファイルを作らず説明を表示します。保存済みの記録や閲覧中の検索条件は変更しません。


## Remove old saved results (v0.6.9)

In **Recent crawls**, press **Delete** on the unwanted row. For several entries, check them and press **Delete N selected**. There is no confirmation dialog. Each row shows its full URL, date including the year, and saved batch count. All batches, findings and resume records belonging to a selected crawl are deleted together. Earlier standalone results are shown directly in the same history area.

**Select displayed entries** selects the loaded rows only. **Show 10 earlier crawls** and the corresponding earlier-report button reveal more entries; newly revealed entries are not automatically selected. **Clear selection** unchecks selected entries without removing any data.

An entry being checked, saved or exported cannot be deleted until that work finishes. A changed target or storage failure rolls back the entire selected deletion, keeping both its data and UI selection available. After success, the remaining history stays on the same page. There is no undo in the UI; an intentionally reopened JSON backup restores a separate crawl. AI JSONL is for analysis and is not a resume backup.

### 不要な保存の削除

**1件なら、履歴の「削除」を押すだけです。複数なら、チェックして「選択した○件を削除」を押します。** 確認画面はありません。URL・年を含む保存日時・保存回数は履歴の各行に表示します。選んだ巡回の全回の結果・改善候補・再開記録がまとめて消えます。以前の単発結果も、同じ画面に並びます。

「表示中を選択」は、いま表示している行だけを選びます。「以前の巡回をさらに10件表示」で追加した行は、自動では選びません。「選択を解除」はチェックを外すだけです。

検査・保存・AI用書き出し中の履歴は、処理が終わってから削除できます。別のタブで保存内容が更新された場合や、保存先で処理に失敗した場合は、選んだ履歴をすべて残します。削除済みの履歴を画面で元に戻す機能はありません。削除前に書き出したJSONを後から開くと、別の巡回として復元できます。
