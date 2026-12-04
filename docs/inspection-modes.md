# URLごとの構造・クロール・SEO検査

## v0.6.14で代表だけを選ぶ検査を撤回

v0.6.13の「構成・SEOの問題を探す」は、入力した範囲を詳しく調べ、ほかの反復するURL形式から代表を選んでいました。この分け方では、代表に選ばれなかったURLだけのnoindex、canonicalの矛盾、リンクの不具合などを確認できません。クローラーが利用しやすいサイトかを調べる目的に合わないため、v0.6.14では新規検査・再検査・再開のすべてから代表抽出を撤回しました。

数字ID、UUID、ページ番号、言語、クエリーの形が似ていることは、HTMLやSEO設定が同じである証拠にはなりません。現在の検査は、指定範囲内で発見した別々のHTML URLを検査します。noindexやcanonicalの宣言だけを理由に、そのURLを取得済み・検査不要と判定することもありません。

`inspectionMode: "diagnostic"` / `--inspection diagnostic` は旧設定を読み込むために受け付けますが、実行時は `full` に置き換えます。古い結果の設定や選定記録そのものは書き換えません。

## 検査に必要なものと、省ける作業

| 対象 | 扱い |
| --- | --- |
| 指定範囲内の別々のHTML URL | URLごとに取得・SEO設定・リンクを確認。形式や言語では除外しない |
| robots.txtで取得が制限されたURL | 設定に従い取得を控え、適用ルールと未確認の状態を残す |
| noindex・nofollow・canonicalの宣言 | 記録・検査する。巡回制限、検索掲載、正規URLの希望を混同しない |
| 同じ取得URLを指す複数のリンク | 同一巡回内で検査済みなら、通常のリンク発見で再び検査待ちへ入れない。各リンク元の証拠は残す |
| `#見出し`だけが異なるURL | HTTP取得を共用し、各アンカーの存在を調べる |
| 画像・CSS・スクリプトなどの参照 | 応答・型などを確認し、本文を読み込まない。HTMLが返ってもその中のリンクへは巡回を広げない |
| リンクやサイトマップが指す `.svg` などのURL | 拡張子だけではファイルと決めない。実際にHTMLならHTML・SEOを調べる |
| 404・410・429・500など、2xx以外の応答 | ステータス・ヘッダー・転送・robotsの証拠を残し、HTMLエラー本文の読み込みを省く |
| 200で返るHTML | 「Not found」などの文面であっても本文を読む。HTTPエラー応答と混同しない |
| 指定範囲外・外部サイト | 既存の範囲設定に従う。外部リンクを確認する設定でも、そのサイト全体へ巡回を広げない |

HTML取得が必要になったURLに、画像などとして開始済みの通信がある場合は、必要な本文を取得してから解析します。ヘッダーだけの空本文を正常なHTMLとして扱いません。

未確認の転送元を後の回で検査すると、すでに検査した終点へ再び通信する場合があります。通常のリンクの重複排除と、転送を含む全通信の完全な再利用は同じではありません。

保存は通常、変更されたURLを追記します。250ページ・2,500件などの上限は1回の保存までの処理量です。累計URL数を打ち切る制限でも、代表を選ぶ条件でもありません。ユーザーが指定した巡回範囲と1回の上限は維持します。

## 旧版が省いたURLを戻す

旧代表検査の結果と履歴には、**「省いたURLを戻して検査」**を表示します。省かれたURLと通信だけ確認したページをHTML検査待ちへ戻し、検査済みHTMLと既存の指摘は維持します。通常の再開経路に古い設定が残っていても、代表抽出は再開しません。

旧版では、拡張子だけでページをファイル扱いした場合もありました。復帰時は保存済みの各回を順に読み、実リンク・サイトマップ・応答の記録から、HTML検査待ちへ戻すべきURLを確認します。

- ページのリンクやサイトマップの根拠があり、HTMLまたは型不明なら、ページとして検査待ちへ戻します。
- 保存した応答でPDFや画像などの非HTMLと確認できるものは、ファイルとしての確認を維持します。
- 画像などの参照しかなく、履歴も完全なら、その参照の確認を維持します。
- 履歴が欠けていて役割を確定できないURLは、未確認の警告を残します。残りの処理が終わっても、全HTMLの検査完了とは表示しません。

旧方式からの移行は、次の保存で完全なチェックポイントとして確定します。その後は通常の差分追記へ戻ります。準備中の停止、保存失敗、別タブとの競合があっても、保存済みの旧記録を失わないようにします。チェックポイントだけを持ち込んで過去の根拠がない場合は、その不足も隠しません。

画面・HTML・Markdown・AI用保存には、旧版が省いた範囲が未検査であることを示します。古い `inspection.planComplete` / `inspectionComplete` は当時の代表処理が終わった記録にすぎず、`crawlComplete` の代わりにはしません。

別の回でrobots.txtに止められたページなど、本文を確認できていないページも累計に残します。最後の回が成功して検査待ちが0件になっても、全回のHTML・SEOを確認できたことにはなりません。完全なチェックポイントでも小さい差分保存でも、画面・レポート・AI用保存が同じ未確認状態を示すようにしました。

## 大量のURLの意味

記事数とサイト全体のURL数は同じではありません。言語版、人物や商品ページ、一覧のページ送り、絞り込み条件などが、別のURLを持つ場合があります。一方で、不要な組み合わせや誤ったリンクがURLを増やしている可能性もあります。URL数が多いだけで正常・異常を断定したり、URL形式が似ているだけで削ったりはしません。

PageGateが現在記録する発見元・リンク元・応答・SEO設定を根拠として確認してください。この修正は、URL増加の原因を自動確定する機能ではありません。Googleへの実際の登録状況、検索順位、JavaScript実行結果も測定しません。既存の検査項目と限界は [巡回条件・SEO](crawl-details.md) に記載しています。

## Verification

Regression coverage verifies individual numeric, language and query URLs; a noindex and canonical conflict hidden between former representatives; navigation through a noindex page; HTTP failures beyond old representatives; HTML served at file-shaped URLs; asset fallback HTML; fragment request sharing; in-flight promotion from a resource request; finite pagination across batches; redirected entry scope; and asynchronous restoration without losing URL identities.

Saved-state tests cover old snapshots and deltas, evidence-based resource recovery, gaps in historical evidence, rollback after a failed save, a full migration snapshot followed by ordinary deltas, browser stop/cancellation, and preservation of completed HTML and saved findings. Transport tests verify that non-2xx HTML bodies remain unread while status and headers survive, and 2xx HTML is still read. See `test/inspection-*.test.mjs`, `test/ui-inspection-plan.test.mjs` and `test/transport-html-body.test.mjs`.
