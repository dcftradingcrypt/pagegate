# PageGate

**サイトの「直すべきところ」を見つける道具です。リンク切れも、SEOの改善候補も、前回からの変化も、一つの画面で確認できます。**

アプリを開いてトップページのURLを入れると、内部リンクとサイトマップからサイト内の各ページを探し、**どのページを、なぜ、どう直すか**を表示します。配布版には実行に必要なものを同梱しています。利用登録、APIキー、Node.jsやGitのインストールは不要です。有料AI APIも使いません。

**[PageGateをダウンロード](https://github.com/dcftradingcrypt/pagegate/releases/latest)** · [結果のサンプルを見る](https://dcftradingcrypt.github.io/pagegate/) · [English](README.md)

![PageGateのSEO検査と改善候補](docs/screenshot-audit-ja.jpg)

## 使い方は3つ

1. 自分のPC用のファイルをダウンロードし、展開します。
2. `PageGate` フォルダの起動ファイルを開きます。いつものブラウザが開きます。
3. 調べたいサイトのURLを入れ、**「検査する」**を押します。その画面に結果が出ます。

| PC | ダウンロード | 開くファイル |
| --- | --- | --- |
| Windows x64 | [PageGate-Windows-x64.zip](https://github.com/dcftradingcrypt/pagegate/releases/latest/download/PageGate-Windows-x64.zip) | `Start PageGate.cmd` |
| Mac・Appleシリコン | [PageGate-macOS-arm64.zip](https://github.com/dcftradingcrypt/pagegate/releases/latest/download/PageGate-macOS-arm64.zip) | `Start PageGate.command` |
| Mac・Intel | [PageGate-macOS-x64.zip](https://github.com/dcftradingcrypt/pagegate/releases/latest/download/PageGate-macOS-x64.zip) | `Start PageGate.command` |
| Linux x64 | [PageGate-Linux-x64.tar.gz](https://github.com/dcftradingcrypt/pagegate/releases/latest/download/PageGate-Linux-x64.tar.gz) | `./PageGate.sh` を実行 |

利用中は起動時のウィンドウを開いておき、終わるときに閉じるかCtrl+Cを押します。配布物は署名付きインストーラーではなく、必要な実行環境をまとめたフォルダです。初回にOSの確認が出る場合があります。[起動方法と困ったときの説明](docs/desktop.md)も用意しています。

検査は自分のPC上で行い、指定したサイトへアクセスします。結果を分析サービスへ送る仕組みはありません。各回の検査結果と再開用の記録を、そのブラウザに保存します。履歴には最近使った巡回を10件表示しますが、同じ巡回の11回目以降も、それ以前の結果を消さずに保存します。

## URLを一つ入れると、サイト内を巡回

![サイト内の発見数・検査済み数・未確認のページを表示](docs/screenshot-crawl-ja.jpg)

トップページから見つけた内部リンクをたどり、その先のページにあるリンクも続けて調べます。さらに `robots.txt` に書かれたサイトマップを読み、分割されたサイトマップもたどります。指定されたサイトマップを読めない場合は、標準の `/sitemap.xml` も確認します。**メニューにはなく、サイトマップにだけ載っているページも検査対象**です。

結果には **「見つかったページ候補」「HTML・SEOを確認できたページ」「HTML未確認のページ」** を表示します。ページ一覧には実際のURL、見つけた場所、検査状況、確認できなかった理由が残ります。トップページが `/home/` などへ転送されても、そのフォルダ内だけに巡回範囲が狭まらないようにしました。

**確認できなかったURLは、理由と次の対応まで表示します。** 「未検査」「確認・対応が必要」「画像やPDFなど通常の対象外」を分け、理由を選ぶと該当するURLとHTTP応答などの根拠を確認できます。未検査なら続きから再開し、取得に失敗したURLなら原因を確認して個別に再検査できます。保存した全回の結果と、HTML・Markdownの書き出しにも理由と対応を含めます。古い記録に根拠が残っていない場合は、そのことを明示します。[詳しい説明](docs/crawling.md#why-a-url-was-not-audited-and-what-to-do)

**「巡回条件・SEO」では、クローラーが動いた条件まで確認できます。** 実際に使った範囲・上限・待ち時間と、URLごとの発見元、robots.txtの適用ルール、転送、HTMLの取得状態、noindex・nofollow・canonicalを表示します。PageGateの巡回とGooglebot向けの設定を区別し、記録のない情報は「記録なし」と示します。[巡回条件と判定根拠の説明](docs/crawl-details.md)

**250ページ・2,500件のURL確認を目安に区切り、保存してから次へ自動で進みます。** 5,000ページで全体を打ち切る方式ではありません。途中で止めても、履歴の**「続きから再開」**で、確認済みページを飛ばして残りを調べます。画面を閉じる前には停止して保存完了を待ってください。突然閉じた場合も、最後に保存できた回から再開できます。

短い検査は500ページ・3,000件を1回だけ調べます。手動設定の上限は1回あたり10,000ページ・100,000件です。ページ内のリンクが非常に多い場合は、それより早く保存して続きを回します。通信失敗やアクセス制限で調べられないURLは、理由を残して未確認にします。保存容量が足りない場合は自動継続を止め、再開用JSONの書き出しを案内します。[再開・保存の説明](docs/resuming.md)

通常は同じサイト全体を対象とし、必要な場合だけ詳細設定のパスで範囲を絞れます。別のサブドメインは別サイトとして扱います。サイト内リンクにもサイトマップにも出ないURLは発見できないため、存在する全URLの発見を保証するものではありません。[巡回範囲の詳しい仕様](docs/crawling.md)

旧版の結果を開いた場合は「サイト全体を調べ直す」を使うと、以前の40ページ設定やフォルダー制限を引き継がず、現在の設定で検査します。保存済みの結果自体が自動で再検査されることはありません。

![サイト全体の検査設定](docs/screenshot-scan-ja.jpg)

![累計の進み具合と、保存した各回の指摘](docs/screenshot-batches-ja.jpg)

## 何を改善できるか

| 調べる項目 | 分かること・次にすること |
| --- | --- |
| ページのタイトル・説明文 | 空欄、未設定、複数指定、他ページとの重複を見つけ、書き直すページを確認 |
| 検索への公開設定 | HTMLやHTTPヘッダーの `noindex` を見つけ、検索に出さない設定が意図どおりか確認 |
| 正規URLの指定 | 未設定、不正なURL、複数指定の食い違いなどを確認 |
| 見出し・画像の説明 | 主見出しや画像の代替文の不足を確認。飾り画像の `alt=""` は自動で不具合扱いにしない |
| 言語・スマホ向けの設定 | 読み上げやスマホ表示に関係するHTML設定を確認 |
| 構造化データ | JSON-LDの構文ミスを、該当する記述と一緒に表示 |
| リンク・画像・転送・ページ内リンク | 実際に取得できなかったURLと、直す元のページを表示 |
| 消えたページ・大事なリンク | メニューから外した旧ページや、守るよう指定したリンクも再確認 |

指摘には**優先度・根拠・該当ページ・直し方**を付け、SEO項目からは公式の説明も開けます。ページ一覧では、取得したタイトルや説明文、検索設定を見比べられます。

結果を開くと、**保存した全回の指摘と改善候補をまとめて表示**します。最後の回に新しい指摘がなくても、以前に見つかった改善候補は一覧と書き出しに残ります。各回だけの結果も選べます。SEOの重複判定自体は、その回で取得したページ同士が対象です。別の回に分かれたページ同士のタイトル・説明文の重複は判定していません。

検索に出さないページもあるため、設定を一律に悪いとは判定しません。独自の「SEO点数」で順位を予測することもしません。SEOの改善候補と、実際のリンク切れなどの不具合を分けて表示します。

前回と比べると、**今回見つかった指摘／残っている指摘／改善を確認した指摘／再確認できなかった指摘**に分かれます。読み込めなかったページを「改善済み」にすることはありません。

[検査の仕様](docs/checks.md) · [SEOの判定根拠と限界](docs/seo.md) · [GitHub上位100件の調査](research/TOP100.ja.md)

## Node.jsを使う場合・開発する場合

すでに **Node.js 22以上とGit** があれば、次のコマンドで起動できます。

```sh
npx --yes --package=github:dcftradingcrypt/pagegate pagegate serve --open
```

このGitHubリポジトリのコードを使います。npmで単に `npx pagegate` と実行する案内ではありません。ソースから使う場合はこちらです。

```sh
git clone https://github.com/dcftradingcrypt/pagegate.git
cd pagegate
npm ci --ignore-scripts
npm start
```

## GitHub Actionsから使う場合

リポジトリをForkし、**Actions → Check a website → Run workflow** にURLを入力して実行できます。所有者はそのまま実行できます。Artifactsの **pagegate-report** を展開し、`index.html` から各回の結果を開きます。検査が残っていたら、同じURLで再実行し、`resume_run_id` に前回の実行IDを入れます。前回の再開用記録を読み込み、未処理のURLへ進みます。

Actionsの1回の実行は初期設定5,000ページ・50,000件のURL確認、最長28分です。検査結果は250ページずつを目安に保存します。**pagegate-checkpoint** には、小さな再開用JSONだけが入り、PC版やCLIにも持ち込めます。前の実行の指摘は前のArtifactsに残るため、必要な実行分を保存してください。

GitHubの実行権限とActionsの利用条件に従います。結果には検査先URLやHTML抜粋が入るため、GitHubへ保存したくない検査はPC上のアプリを使ってください。定期実行は設定していません。

## 結果を渡す

- **HTML**：一つのファイルで開ける報告書。画面の言語に合わせて日本語でも保存できます。
- **Markdown**：開発担当者に渡す修正メモ。直し方とHTMLの根拠が付きます。
- **JSON**：次回の比較にも使える詳しい結果。

公開ページのサンプルは、付属のテストサイトを実際に検査した結果です。SEO設定やリンクを意図的に壊した架空サイトであり、実在する企業の不具合ではありません。

## 大事なリンクを守る

たとえば「トップページの問い合わせリンクが `/contact/` を指していること」を指定できます。画面の詳細設定へ以下を入れるか、ファイルとして保存し、CLIの `--contracts` で読み込みます。

```json
[
  {
    "id": "contact-from-home",
    "label": "トップの問い合わせ先を守る",
    "sourcePath": "/",
    "destination": "/contact/",
    "minOccurrences": 1
  }
]
```

外部のストアやダウンロード先は、完全なURLを指定できます。URLのホストやアプリID、クエリを勝手に同じ扱いにしません。これはHTML内のリンクの確認であり、購入完了の検査ではありません。

## コマンドで使う

サイト全体を保存しながら続けて調べる場合：

```sh
node bin/pagegate.mjs scan https://example.com --all
```

途中で止めた続きから再開する場合：

```sh
node bin/pagegate.mjs scan https://example.com --all --continue reports/pagegate-crawl/checkpoint.json
```

各回の報告書は `reports/pagegate-crawl/` の中に保存されます。`index.html` から一覧を開けます。`--continue` だけなら続きの1回分、`--all` も付ければ残りを自動で続けます。継続と前回比較は別の操作です。

公開前後を比べる場合：

```sh
node bin/pagegate.mjs scan https://preview.example.com --baseline https://example.com --markdown reports/fixes.md
```

前回の結果と比べる場合：

```sh
node bin/pagegate.mjs scan http://localhost:3000 --allow-private --baseline reports/previous.json
```

初期設定ではJSONとHTMLを `reports/` に保存します。比較時は、新しい確定エラーがある場合だけ終了コード1を返します。未完了・確認不能は2、選んだ範囲で新しい確定エラーがない場合は0です。前からある問題は比較レポートに残ります。SEOや使いやすさの改善候補だけでは終了コード1にはしません。0はSEOの合格や、サイトの全機能が動くことを意味しません。

## 調べられる範囲

配信されたHTMLとHTTP応答を検査します。検索エンジンに実際に登録されているか、検索順位、キーワード需要、文章の質、Core Web Vitalsは測定しません。JavaScriptを動かした後にだけ現れるリンク、ログイン、フォーム送信、予約・購入の完了は検査しません。画像そのものの破損や、すべての「見た目だけ404」も判定できません。

初期設定は1回あたり250ページ・2,500件のURL確認です。アプリは保存後に次の回へ進み、CLIは `--all` で自動継続します。1回あたり最大10,000ページ・100,000件まで指定でき、同時通信数の初期値は4です。各回の参照記録は25,000件・根拠の記録量は約20 MiBを上限に区切ります。判明済みURLは累計100万件までで、上限や保存容量による未完了を隠しません。URL検査数にはサイトマップの取得を含みます。外部サイトのリンクは明示的に有効にした場合だけ通信します。robots.txtに従い、403・429・タイムアウトなどは「確認不能」として残します。localhostや社内ネットワークは `--allow-private` を指定した場合だけ利用できます。

画面とGitHub Actionsは同じサイト全体を初期範囲にしています。CLI/APIでは、従来のプレビュー比較を保つため、入力URLのディレクトリを初期範囲として使います。途中のページからサイト全体を調べたい場合は `--base-path /` を指定してください。`--no-sitemaps` を付けるとサイトマップを使わずに巡回します。

サイト上の行番号は、**取得したHTMLの行**です。Reactなどの元ソースの行番号を推測して表示することはありません。

公開GitHub Pagesはサンプルと報告書を見る場所です。実際のURL検査には配布版アプリかGitHub Actionsを使います。自分のサーバーへ配置したい場合は [Web版の配置方法](docs/hosted.md) を参照してください。

## 開発・検証

```sh
npm ci --ignore-scripts
npm test
npm run demo:generate
npm run build
```

実HTTPテストサイトで、ページ消失、共有リンク、画像、見出し、リダイレクト、上限、中断、通信不能、比較、保存まで確認しています。仕様と限界は [docs/checks.md](docs/checks.md) を参照してください。

MITライセンス。サイト検査の既存製品としてSiteOne、Lychee、Linkinatorがあります。PageGateは、サイトを調べ、SEOとリンクの改善候補を確認し、前回と比べて修正を進める流れをまとめたアプリです。
