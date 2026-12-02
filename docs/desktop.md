# Open PageGate from a GitHub download

[日本語](#日本語) · [Latest downloads](https://github.com/dcftradingcrypt/pagegate/releases/latest)

The portable download includes its own runtime. You do not need to install Node.js or Git, use a terminal on Windows/macOS, register an account, or obtain an API key.

## Choose the download

| Computer | Archive | Open after extracting the entire archive |
| --- | --- | --- |
| Windows, Intel/AMD 64-bit | `PageGate-Windows-x64.zip` | `Start PageGate.cmd` |
| Mac with Apple Silicon (M-series) | `PageGate-macOS-arm64.zip` | `Start PageGate.command` |
| Mac with an Intel processor | `PageGate-macOS-x64.zip` | `Start PageGate.command` |
| Linux, Intel/AMD 64-bit | `PageGate-Linux-x64.tar.gz` | `./PageGate.sh` |

1. Download your archive from **Assets** on the release page. GitHub's automatic **Source code** archive is for developers; choose one of the files above for the ready-to-run app.
2. Extract the **whole** archive. Keep the `runtime` and `app` folders next to the launcher. On Windows, choose **Extract All** first; do not run a file while browsing inside the ZIP.
3. Open the launcher. Your default browser opens PageGate. Paste the website's address and start the scan.

## Check the website from its homepage

Enter the homepage URL. The app follows internal links and discovers pages from sitemaps, so you do not need to paste each page separately. Its initial scope is the website's origin, including when the homepage redirects into a path such as `/home/`. The optional path restriction in check settings can limit the scan to a section.

The whole-site preset saves **250 page records / 2,500 URL-check batches** and continues automatically. Stop, wait for saving, and resume from history. Quick checks use one 500/3,000 batch; custom settings support up to 10,000/100,000 per batch. See [saving and resuming](resuming.md). Results show the discovered pages and coverage limits. A small result can mean that the site has only a few discoverable pages, its navigation depends on JavaScript, or access/scan limits prevented further inspection. Read the coverage explanation before treating the scan as complete. Completing all discovered URLs does not prove that every URL on the site was found.

The optional GitHub Actions workflow uses the same page/check defaults and whole-origin scope. It saves partial results after a shared 28-minute scan budget, before its 35-minute job timeout. The command-line scanner keeps its directory-based default for interior URLs; use `--base-path /` when you want to inspect the whole origin from an interior starting page.

Keep the launch window open while you use PageGate. Close it, or press Ctrl+C, to stop the local app. Closing only the browser tab does not stop the launch window. Nothing is registered to start automatically. Delete the extracted folder to remove the app; browser history can be cleared separately inside PageGate.

Linux file managers differ: some run executable scripts, others show their contents. In the extracted folder, run `./PageGate.sh` in a terminal. Desktop browser opening needs `xdg-open`; if it is absent, open the local URL printed by PageGate yourself.

## If the browser does not open

Copy the `http://127.0.0.1:4390/` address printed in the launch window into your browser. If that port is already used, PageGate chooses another free port and prints the exact address. It never stops the other application.

Your browser stores history under this local address. If PageGate uses a different port, that address has separate history. Close the conflicting process yourself if appropriate, then start PageGate again at its usual port to recover the previous browser history.

## First launch on macOS or Windows

The PageGate launchers are not signed with a commercial publisher certificate, and the macOS archive is not Apple-notarized. Your OS may ask you to confirm the download's source or block its first launch. Review the source and use the operating system's normal per-app approval only if you trust this release. Do not disable your OS security settings globally.

For macOS, see [Apple's guidance for safely opening apps](https://support.apple.com/102445). A company-managed computer may prevent unapproved scripts; follow your organization's normal process. We have not tested every OS warning dialog.

## What stays local

The app serves its interface only on this computer (`127.0.0.1`). It sends HTTP requests to the website you ask it to inspect; website checks therefore require network access. Reports are kept in browser history unless you export them. PageGate does not send your report to a PageGate cloud service, and this download does not depend on the managed ChatGPT Site.

## Supported builds and verification

The release workflow builds and tests Windows x64, macOS arm64/x64, and Linux x64. It extracts each archive to a folder whose name contains spaces, launches the actual included script and runtime, checks the local API and web assets, scans the included broken-site fixture, and checks a Japanese HTML export. A failed matrix job prevents publication of the release.

The runtime is the unmodified Node.js binary installed by [`actions/setup-node`](https://github.com/actions/setup-node), with its matching license and third-party notices. `build.json` records the app version, source commit, runtime version, platform, architecture, and runtime SHA-256. `SHA256SUMS.txt` on the release lists hashes for the complete downloadable archives. Supported OS versions follow the bundled Node.js runtime's [platform requirements](https://github.com/nodejs/node/blob/v24.x/BUILDING.md#platform-list); an archive for the right CPU does not make an obsolete OS compatible.

The app itself is MIT licensed. The `licenses` folder contains runtime/dependency licenses. Building a portable package is a developer task:

```sh
npm ci --ignore-scripts
npm run build:desktop
python scripts/archive-desktop.py
npm run test:desktop -- --archive
```

Build on the target OS and CPU. The script bundles the Node.js runtime currently running it; public release jobs use Node.js 24. Python is used only while creating/testing archives, not when a user runs the download.

## 日本語

**GitHubのリリースからダウンロードし、展開して起動するだけで使える版です。Node.js・Gitのインストールやアカウント登録は不要です。**

1. [最新のダウンロード](https://github.com/dcftradingcrypt/pagegate/releases/latest)で、自分のOS用のファイルを選びます。`Source code` ではなく、`PageGate-Windows-x64.zip` などを選んでください。
2. ファイルをすべて展開します。Windowsでは「すべて展開」を使ってください。
3. Windowsは `Start PageGate.cmd`、Macは `Start PageGate.command` を開きます。Linuxは展開したフォルダーで `./PageGate.sh` を実行します。
4. 開いたブラウザーに、調べたいサイトのホームページのURLを入力します。

内部リンクとサイトマップをたどるため、調べたいページを1件ずつ入力する必要はありません。初期設定はサイト全体を対象に、**250ページ・2,500件のURL確認**を目安に保存して自動継続します。停止後も、履歴から続きへ進めます。特定の配下だけに絞りたい場合は、検査設定のパス制限を指定してください。

結果では、発見したページと調べられた範囲を確認できます。上限に達した場合や、アクセス制限などで調べられない部分がある場合は、その理由を表示します。JavaScriptで作られるリンクや、どこからもリンクされていないページなど、発見できないURLもあります。

使用中は起動用ウィンドウを開いたままにします。閉じると終了します。ブラウザーのタブを閉じるだけでは、起動用ウィンドウは終了しません。自動起動の登録は行いません。

自動でブラウザーが開かない場合は、起動用ウィンドウに出た `http://127.0.0.1:…/` のアドレスをブラウザーへ貼り付けてください。通常のポートが使用中なら、別の空きポートで起動します。履歴はブラウザーとアドレスごとに保存されるため、ポートが変わると以前の履歴は表示されません。

Mac向けの起動用ファイルはAppleの公証を受けていません。初回起動時に確認が必要な場合があります。配布元を確認し、信頼できる場合だけOS標準の方法で許可してください。OS全体の保護を無効にする必要はありません。詳しくは[Appleの説明](https://support.apple.com/ja-jp/102445)を確認してください。

検査にはインターネット接続が必要です。検査結果をPageGateの外部サーバーへ送る仕組みはなく、結果はブラウザーの履歴に残ります。必要な場合だけレポートを書き出せます。
