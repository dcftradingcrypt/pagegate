# 構成・SEO診断と全URL検査

PageGate 0.6.13 separates two purposes. The browser defaults to **Find structure and SEO problems**. **Inspect every URL individually** retains the full crawl. The CLI/API default remains `full` for compatibility; pass `inspectionMode: "diagnostic"` or `--inspection diagnostic` explicitly.

## 何を調べるか

| URLの種類 | 構成・SEO診断での扱い |
| --- | --- |
| 入力した範囲の記事・ページと各言語版 | HTML・SEOとリンクを検査 |
| 独立した静的ページ・ナビゲーション | HTML・SEOとリンクを検査 |
| 範囲外に反復する数字ID・UUID・クエリーのURL形式 | 言語と形式ごとに代表を選び、HTML・SEOを検査 |
| 取得したHTMLにある実際のリンク先 | 少なくともHTTP応答を確認。サイトマップ既知でも省かない |
| 画像・CSS・JavaScript・PDFなど | GETの状態・転送・応答形式を確認し、本文を読み込まず閉じる |
| サイトマップだけにある反復形式の代表以外 | URLを保存。個別の応答・HTML・SEOは未確認 |

`/blog`、`/blog/`、`/blog/article.html` から始める場合、詳しく調べる範囲は `/blog/` と対応する各言語版です。`/blogger/` は含めません。トップ `/` の場合は主要ページと形式別の代表を調べます。別途指定した巡回範囲、同一サイト、robots.txtの制約は維持します。

この選択はサイト内の構成とSEOの問題を見つけるためのものです。全URLの不具合を列挙する必要がある場合は **全URLを個別に検査** を選びます。代表が正常でも、ほかのURLが正常だとは断定しません。noindex、nofollow、canonicalだけを理由に対象を除外する仕組みではありません。

## 代表の選び方

同じ言語・同じURL形式について、実際に見つけたURLを文字と数字の順に並べ、先頭・次・末尾から最大3件を選びます。URLを推測して作ることはありません。「末尾」は発見済みの集合内での順序であり、サイトの最後のページを確認した意味ではありません。

読み進めるたびに代表が増え続けないよう、一度選んだ代表は固定します。その後に見つけたURLと群の件数は引き続き保存します。サイトマップの読み取りが残っている間は、形式別の代表選定を待ちます。記事や明示した重要ページはその間も検査できます。

実際のリンク切れを隠さないため、代表以外でもHTML内にリンクがあればHTTP応答を確認します。リンクを先に見つけ、後から同じURLをサイトマップで見つけた場合も、必要な通信確認を取り消しません。通信だけを確認したリンク先のHTMLからは、さらに巡回を広げません。

ページ内の `#見出し` を確かめる場合はHTMLが必要です。非代表の対象もHTMLを取得しますが、その補足取得からさらに続くページ内リンクは通信確認に止め、無限のページ送りを作りません。この取得理由をURL詳細へ残します。HTTP応答だけを取得中に見出し確認が必要になった場合は、本文を改めて取得してから解析します。空の本文を正常なHTMLとして解析することはありません。

## 記事・言語・クエリーを混同しない

各言語の代表は別々に選びます。`?p=123` のように記事を識別する可能性があるクエリーは、重点範囲内やルートでは全HTMLの対象です。重点範囲内でも、パラメーターが追跡用の名前だけの場合は代表選定の対象になります。URLを書き換えたり、パラメーターを削除して異なるURLを同一と扱ったりはしません。

既知のファイル拡張子は通信確認の候補に分けますが、実際の応答形式はHTTPで確認します。画像やスクリプトがHTMLを返す場合は、既存の不具合判定を残します。拡張子だけで正常と判定しません。

## 画面・保存・AI出力

結果では以下を分けます。

- HTML・SEOを確認したページ
- リンク・ファイルの通信だけを確認したURL
- 個別に取得していないURL
- 選んだ検査対象の残り

個別未取得のURLは `omitted` に保持し、検査済みに数えません。通信だけのリンクは `linkOnlyPending` / `linkOnlyChecked` で区別します。代表の形式、言語、選んだ実URLは `inspectionGroups` に保存します。

累計の `known` は、HTML検査済み・その他処理済み・検査待ち・通信確認済み・個別未取得の互いに重ならない集合の合計です。途中保存では変更したURLと群だけを追記します。個別未取得が百万件になっても、毎回その全一覧を書き直しません。初回に既存の大きな台帳を分類する際は処理を分け、ブラウザーへ制御を返します。

選んだ診断対象の処理完了は `inspection.planComplete` です。未取得URLや通信確認だけのページがある場合、全HTMLの検査完了や `discoveryComplete` にはしません。AI向け出力でも `inspectionComplete` と `crawlComplete` を分け、方針・代表・個別未取得の件数を渡します。全URLの一覧は再開用記録に残ります。

## 過去の巡回を切り替える

旧結果を開くだけでは検査方法は変わりません。履歴の **構成・SEOに絞って再開** で明示的に切り替えます。過去の指摘と検査済みURLを維持し、残りを選び直します。

旧台帳には各URLのリンク元がないため、検査待ちの候補がHTML内の実リンクだったのか、サイトマップだけに載っていたのかを判別できない場合があります。こうした候補も代表以外は個別未取得になり得ます。切替時と保存結果にこの制限を示します。古いURL数上限の取りこぼしを復旧する処理が実際のHTMLリンクを回収できた場合は、既知の個別未取得URLでも通信確認へ戻します。

診断後は **全URLを個別に検査して続ける** で切り替えられます。保存した個別未取得URLと、応答だけ確認したリンク先をHTML検査待ちへ戻します。実ファイルの通信確認や、HTML検査済みのページは繰り返しません。モード切替は完全なチェックポイントを保存する境界とし、通常の小さい差分だけで大量の役割変更を装いません。

## Verification

The synthetic integration fixture discovers 2,013 unique URL identities: eleven section pages, one independent static page, two thousand catalog URLs across two languages, and one image. The diagnostic mode reads 18 HTML pages, checks the image response, and retains the other 1,994 catalog identities without individual requests. This is a fixture measurement, not a prediction for any production site.

Regression coverage includes real linked 404s in both sitemap/link discovery orders, HTML-returning assets, in-flight fragment promotion, finite fragment chains, entry redirects and resume, explicit scope and required pages, asynchronous classification, delta persistence through IndexedDB, rollback, and switching back to full inspection without losing identities or repeating completed HTML work. See `test/inspection-*.test.mjs` and `test/ui-inspection-plan.test.mjs`.
