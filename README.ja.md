# PageGate

**サイトを更新したときに、今回壊れた場所と、直す場所を見つける道具です。**

本番URLと更新版URLを入れると、切れたリンク・消えたページ・読み込めない画像などを調べます。結果には、参照元ページ、リンクの文字、配信されたHTMLの行番号と抜粋が付きます。

[画面とレポートを見る](https://dcftradingcrypt.github.io/pagegate/) · [English](README.md) · [検査の仕様](docs/checks.md) · [GitHub上位100件の調査](research/TOP100.ja.md)

![PageGateの画面](docs/screenshot-ja.jpg)

## 使い始める

Node.js 22以上とGitが入っていれば、WindowsのPowerShell、Mac/Linuxのターミナルで次を実行します。

```sh
npx --yes --package=github:dcftradingcrypt/pagegate pagegate serve
```

ブラウザで **http://127.0.0.1:4390/** を開きます。日本語へ切り替え、調べたいURLと、比較したい本番URLを入力して開始します。比較せず一つのサイトを調べることもできます。

このコマンドは、このGitHubリポジトリのコードを取得します。npmで単に `npx pagegate` と実行する案内ではありません。現在、npmの同名パッケージとして公開していません。

コードを手元に置く場合はこちらです。

```sh
git clone https://github.com/dcftradingcrypt/pagegate.git
cd pagegate
npm ci --ignore-scripts
npm start
```

有料API、APIキー、ユーザー登録は不要です。検査は起動したPC上で行い、調べた内容を分析サービスへ送信しません。

## どんな仕事を減らすか

| よくある事故 | 出てくる結果 |
| --- | --- |
| 申込ボタンのURLに入力ミスがある | 壊れたURLと、そのボタンがあるページ・HTML行 |
| 料金ページを消し、メニューからも外してしまった | 以前のページ一覧を使って、消えたURLを再確認 |
| 共通フッターのリンクが全ページで切れている | 同じ原因を一つにまとめ、影響する場所を一覧表示 |
| 画像URLが画像ではなくエラーページを返す | HTTP 200でも、明らかなHTMLへの置き換わりを検出 |
| 見出しのIDを変えた | 存在しない見出しへ飛ぼうとするリンクを表示 |
| 大事なダウンロード先が別のURLに変わった | 登録した「守るリンク」が消えたことを表示 |

**今回増えた問題／前から残っている問題／直ったことを確認した問題／今回は再確認できなかった問題**を分けます。通信できなかっただけの場所を、直ったとは表示しません。

## PCに入れずGitHubから使う

このリポジトリをForkし、**Actions → Check a website → Run workflow** を開きます。調べたいURLと、必要なら本番URLを入力して実行します。完了後、Artifactsの **pagegate-report** をダウンロードし、`pagegate.html` を開きます。

リポジトリの所有者は、そのまま同じ画面から実行できます。GitHubの実行権限とActionsの利用条件に従います。結果には検査先のURLやHTML抜粋が入るため、GitHubへ保存したくない場合はPC上のアプリを使ってください。自動の定期実行は設定していません。

## 結果を渡す

- **HTML**：一つのファイルで開ける報告書。スクリプトは含みません。
- **Markdown**：開発担当者に渡す修正メモ。参照元とHTML抜粋が付きます。
- **JSON**：詳しい結果。次回の比較に利用できます。

公開ページでは、JSONファイルを読み込むか、内容を貼り付けて確認できます。公開デモには、付属のテストサイトを実際に検査した結果を使っています。意図的に壊した架空サイトの結果であり、実在する企業サイトの不具合ではありません。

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

```sh
node bin/pagegate.mjs scan https://preview.example.com --baseline https://example.com --markdown reports/fixes.md
```

前回の結果と比べる場合：

```sh
node bin/pagegate.mjs scan http://localhost:3000 --allow-private --baseline reports/previous.json
```

初期設定ではJSONとHTMLを `reports/` に保存します。比較時は、新しい確定エラーがある場合だけ終了コード1を返します。未完了・確認不能は2、選んだ範囲で新しい確定エラーがない場合は0です。前からある問題は比較レポートに残ります。

## 調べられる範囲

配信されたHTMLとHTTP応答を検査します。JavaScriptを動かした後にだけ現れるリンク、ログイン、フォーム送信、予約・購入の完了は検査しません。画像そのものの破損や、すべての「見た目だけ404」も判定できません。

初期設定は40ページ・400の検査先・同時4通信です。外部サイトのリンクは一覧へ記録し、明示的に有効にした場合だけ通信します。robots.txtに従い、403・429・タイムアウトなどは「確認不能」として残します。localhostや社内ネットワークは `--allow-private` を指定した場合だけ利用できます。プロキシ必須のネットワークには初版では対応していません。

サイト上の行番号は、**取得したHTMLの行**です。Reactなどの元ソースの行番号を推測して表示することはありません。

公開ページはレポートを見る場所です。実際にURLを検査するには、PC上のアプリかGitHubの実行画面を使います。

## 開発・検証

```sh
npm ci --ignore-scripts
npm test
npm run demo:generate
npm run build
```

実HTTPテストサイトで、ページ消失、共有リンク、画像、見出し、リダイレクト、上限、中断、通信不能、比較、保存まで確認しています。仕様と限界は [docs/checks.md](docs/checks.md) を参照してください。

MITライセンス。サイト検査の既存製品としてSiteOne、Lychee、Linkinatorがあります。PageGateは、更新前後を比べて修正へ進む流れに集中した初版です。機能全般で既存製品より優れているという主張や、スター数・収益の保証はしていません。
