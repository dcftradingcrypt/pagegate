const START_COMMAND = 'npx --yes --package=github:dcftradingcrypt/pagegate pagegate serve --open';
const MAX_IMPORT_BYTES = 100 * 1024 * 1024;
const MAX_REPORT_ITEMS = 1000000;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const number = value => Number.isFinite(Number(value)) ? Number(value).toLocaleString(state.lang === 'ja' ? 'ja-JP' : 'en-US') : '0';
const dictionary = {
  en: {
    brandSub:'RELEASE CHECKER',reportNav:'Release report',scanNav:'New check',connecting:'Connecting',localMode:'Local workspace',staticMode:'Report viewer',workspaceLabel:'YOUR RELEASE, UNDER REVIEW',reportTitle:'Know what needs fixing.',reportSubtitle:'Broken destinations. Exact source evidence. A clear next step.',openReport:'Open report',exportReport:'Export report',htmlReport:'HTML report',htmlHint:'Open in any browser',markdownReport:'Markdown brief',markdownHint:'Share with a developer',jsonReport:'JSON snapshot',jsonHint:'Compare your next release',localCalloutTitle:'Check your own website.',localCalloutText:'Start the local app, enter a URL, and get a real report.',copyCommand:'Copy start command',loadingReport:'Opening the example report…',scanEyebrow:'BEFORE YOU HIT PUBLISH',scanTitle:'Check what changed.',scanSubtitle:'Give your preview a check. Compare it with production to find new problems.',startTitle:'Your website. Checked locally.',startExplanation:'This hosted page opens reports. The local app can fetch your website, inspect its links, and show the exact HTML behind each problem.',startStep1:'Run this in your terminal',nodeRequirement:'Requires Node.js 22 or newer and Git. First run downloads PageGate.',startStep2:'Open the local address printed in your terminal',startStep2Text:'Enter your current site and an optional production baseline. Results stay on your machine unless you choose to share them.',viewExample:'View the example',openYourReport:'Open your own report',whatYouGet:'WHAT YOU GET',lessGuessing:'Less searching. More fixing.',featureLinks:'Find broken destinations',featureLinksText:'Check pages, images, scripts, stylesheets, and page anchors.',featureCompare:'See what is new',featureCompareText:'Keep new regressions separate from existing issues and checks that could not finish.',featureEvidence:'Hand over the evidence',featureEvidenceText:'Copy exact URLs, referring pages, served HTML, and a suggested fix.',staticScope:'PageGate checks HTTP responses and served HTML. It does not run JavaScript, submit forms, or test checkout flows.',targetSection:'Choose your websites',currentUrl:'Current or preview URL',currentHelp:'PageGate follows links within this URL’s directory and origin.',baselineUrl:'Production / baseline URL',optional:'OPTIONAL',baselineHelp:'Compare the same pages across both sites to separate new and existing problems.',useLoaded:'Use the open report as the baseline',useLoadedHint:'The current scan in the open report becomes your saved baseline.',scopeSection:'Set the check scope',maxPages:'Maximum pages',maxChecks:'Maximum destinations',externalLabel:'Also check external destinations',externalHelp:'Requests the exact linked URL; does not crawl external websites.',privateLabel:'Allow local / private network addresses',privateHelp:'Enable only when checking your own localhost or internal development site.',advancedLabel:'Important links & advanced options',basePath:'Crawl base path',basePathHelp:'Leave empty to use the start URL’s directory.',criticalLinks:'Important link rules (JSON)',criticalHelp:'Require a specific destination to remain linked from a page. This checks the served HTML, not an interactive purchase or signup.',robotsLabel:'Respect robots.txt',robotsHelp:'Disallowed pages are left unverified.',scanPrivacy:'Checks run on this machine. No account or API key needed.',runCheck:'Run release check',howItWorks:'HOW THE CHECK WORKS',oneUsefulList:'One useful list of fixes.',how1:'Fetch actual pages',how1Text:'Read the HTML and follow links inside your chosen scope.',how2:'Check each destination',how2Text:'Keep confirmed failures separate from blocked or unfinished requests.',how3:'Show what changed',how3Text:'Compare against your baseline and attach source evidence to every issue.',footerText:'Evidence you can act on.',openSource:'Open source',importEyebrow:'PICK UP WHERE YOU LEFT OFF',importTitle:'Open a PageGate report',close:'Close',importExplanation:'Open a JSON snapshot from a previous check. Your file is read in this browser.',chooseFile:'Choose a JSON file',dropFile:'or drop it here',orPaste:'OR PASTE JSON',pasteLabel:'Report JSON',loadExample:'Load example report',openPasted:'Open pasted report',demoTag:'EXAMPLE',demoLabel:'Real scan of an intentionally broken local fixture.',demoExtra:'No user website was checked.',loadedFile:'Opened report',localReport:'Local check',reloadExample:'Reload example',fixNew:'{n} new issue{plural} to fix',fixCurrent:'{n} issue{plural} to fix',existingTitle:'No new blockers found',incompleteTitle:'Some checks are still unverified',clearTitle:'No broken destinations found',needsAttention:'ACTION REQUIRED',reviewNeeded:'REVIEW NEEDED',checkedScope:'WITHIN THE CHECKED SCOPE',existingEyebrow:'EXISTING ISSUES REMAIN',newVerdict:'These confirmed failures appeared in this release. Start with the evidence below.',currentVerdict:'These confirmed failures need attention. Open an issue to see where it is linked.',existingVerdict:'{n} existing error{plural} remain. Review them before deciding to publish.',incompleteVerdict:'The scan could not verify everything. Missing results are not proof that a problem is fixed.',clearVerdict:'The requested checks found no confirmed broken destinations. Review the scope and any warnings below.',pagesChecked:'Pages fetched',destinations:'Destinations checked',affectedPages:'Affected pages',unverified:'Unverified checks',baseline:'BASELINE',current:'CURRENT',checked:'Checked',coverageIncomplete:'Coverage is incomplete.',coverageIncompleteText:'Some pages or destinations could not be verified.',coverageReview:'Review coverage',coverageComplete:'Requested checks completed.',coverageCompleteText:'Results apply to the configured scope and served HTML.',issues:'Issues',pages:'Pages',links:'Destinations',groupedHint:'Grouped by destination, with source evidence',added:'New',existing:'Existing',resolved:'Resolved',notRechecked:'Not rechecked',allIssues:'All issues',searchIssues:'Search issues, URLs, or source text…',searchPages:'Search page URLs or titles…',searchLinks:'Search destinations or results…',queueLabel:'FIX QUEUE',queueCount:'{n} issue{plural}',pageCount:'{n} page{plural}',refCount:'{n} reference{plural}',severityError:'ERROR',severityWarning:'WARNING',severityInfo:'INFO',copyUrl:'Copy URL',targetLabel:'DESTINATION',statusUnknown:'No HTTP status',redirects:'Redirect chain',finalUrl:'Final destination',responseType:'Response type',suggestedFix:'Suggested next step',sourceEvidence:'Source evidence',servedHtml:'Line numbers refer to served HTML',line:'Line {n}',openSourcePage:'Open source page',copyFix:'Copy fix brief',copyFixHint:'Ready for an issue or a developer.',noEvidence:'No referring HTML was captured for this finding. Review the target and crawl coverage.',historicalEvidence:'Evidence shown here comes from the baseline scan.',resolvedHint:'This condition was rechecked and no longer reproduced.',notRecheckedHint:'There was not enough current evidence to confirm a fix.',emptyNew:'No new issues in this view',emptyResolved:'No confirmed resolutions yet',emptyUnverified:'No previous issues left unchecked',emptyIssues:'No issues match this view',emptySearch:'Try a different search or another filter.',emptyClean:'Use Pages and Destinations to inspect exactly what was checked.',selectIssue:'Select an issue to inspect',selectIssueHint:'The source evidence and next step will appear here.',pageTitle:'PAGE / TITLE',httpStatus:'HTTP',parseState:'HTML',references:'REFERENCES',anchors:'ANCHORS',destinationHeader:'DESTINATION',resultHeader:'RESULT',typeHeader:'CONTENT TYPE',notChecked:'Not checked',complete:'Complete',truncated:'Truncated',unavailable:'Unavailable','not-html':'Not HTML',ok:'OK',broken:'Broken',skipped:'Skipped',unverifiedResult:'Unverified',showingRows:'Showing {visible} of {total} {kind}',pageRows:'pages',linkRows:'destinations',noPages:'No pages match this search',noLinks:'No destinations match this search',coverageTitle:'Coverage & check settings',coverageShort:'HTTP + served HTML',scopeDetails:'Scope',coverageNotes:'Coverage notes',startUrl:'Start URL',scopePath:'Base path',pagesLimit:'Page limit',checksLimit:'Destination limit',externalChecks:'External requests',robotsRespected:'robots.txt',enabled:'Enabled',disabled:'Disabled',respected:'Respected',notRespected:'Not respected',cancelled:'Cancelled',pageLimitHit:'Page limit reached',checkLimitHit:'Destination limit reached',skippedCount:'Skipped checks',noCoverageNotes:'No additional coverage notes were recorded.',previousCoverage:'Baseline coverage was incomplete.',coverageDisclaimer:'A successful HTTP response is not proof that JavaScript, forms, checkout, or the visual layout work. Source positions describe the returned HTML, not files in your repository.',noReport:'Open a report to get started',noReportHint:'Load the example or import a JSON snapshot from a local check.',demoUnavailable:'The example report could not be loaded. You can still open a saved JSON report or start a local check.',copied:'Copied to clipboard.',copyFailed:'Copy failed. Select the text and copy it manually.',reportLoaded:'Report opened.',downloaded:'Export prepared.',noExport:'Open a report before exporting.',invalidReport:'This is not a valid PageGate schemaVersion 1 report.',invalidJson:'The JSON could not be read. Check for missing quotes, commas, or braces.',tooLarge:'This report is too large. Maximum file size is 20 MB.',pasteEmpty:'Paste a JSON report first.',loadFailed:'Could not load the report.',urlInvalid:'Enter a complete http:// or https:// URL.',urlCredentials:'URLs containing usernames or passwords are not supported.',criticalInvalid:'Important link rules must be an array of objects with id, label, sourcePath, destination, and a positive minOccurrences.',noBaseline:'Open a report before using it as your baseline.',scanStarting:'Starting the check…',scanBaseline:'Checking the baseline',scanCurrent:'Checking the current website',scanRunning:'Checking your release',scanDone:'Check complete',scanCancelled:'Check cancelled',scanFailed:'The check could not finish',cancelCheck:'Cancel check',cancelling:'Cancelling…',progressPages:'PAGES FETCHED',progressChecks:'DESTINATIONS CHECKED',progressFindings:'FINDINGS',waitingPage:'Waiting for the first response…',boundedHint:'Only completed requests count. The number of destinations can grow as pages are discovered.',cancelledHint:'Partial results are kept. Unfinished checks remain unverified.',viewResults:'View results',scanUnavailable:'Start the local app to run a real website check.',connectionFailed:'The local server could not be reached. Check that it is still running.',requestFailed:'Request failed ({status}).',scanInProgress:'A check is already running.',loadedBaseline:'Loaded baseline: {url}',cancelFailed:'Could not cancel the check. It may already have finished.',ruleHttp:'Destination returns a missing-page response',ruleServer:'Destination returns a server error',ruleRedirect:'Redirect could not be completed',ruleAnchor:'Page anchor is missing',ruleRoute:'Previously linked page is missing',ruleCritical:'Required link is missing',ruleAsset:'Asset returns an HTML page',ruleUnverified:'Destination could not be verified',fixHttp:'Restore the missing resource or update the referring links to the correct destination.',fixServer:'Check the destination server and repeat this request after the server responds normally.',fixRedirect:'Correct the redirect loop or chain, then point referring links at the final destination.',fixAnchor:'Restore the matching id/name in the target HTML or update the referring fragment.',fixRoute:'Restore this route or provide an intentional redirect from the old URL.',fixCritical:'Restore the required destination on the configured source page, or update the rule if the change is intentional.',fixAsset:'Return the intended asset with the correct content type; check for a fallback HTML page.',fixUnverified:'Review the recorded reason, then retry with access and network conditions that allow this request.',briefHeading:'PageGate fix brief',briefRule:'Rule',briefSeverity:'Severity',briefSource:'Referring page',briefEvidence:'Served HTML evidence',briefNext:'Next step',briefCoverage:'Coverage',briefIncomplete:'Incomplete — do not treat unverified checks as passing.',briefComplete:'Completed within the configured scope.',briefGenerated:'Generated',htmlExportTitle:'PageGate release report',noFindings:'No findings in this group.',downloadError:'The export could not be downloaded.',reportReadOnly:'This is a saved report. It does not make requests to the websites shown.',noSourceLine:'Position unavailable',sourceFallback:'Source page',responseReason:'Reason',demoFixture:'Intentionally broken fixture',runningLabel:'RUNNING',cancelledLabel:'PARTIAL RESULT',finishedLabel:'FINISHED',allCount:'{n} total',removedReference:'Removed references can count as resolved only when their source pages were fully re-read.'
  },
  ja: {
    brandSub:'公開前チェック',reportNav:'検査レポート',scanNav:'新しく検査',connecting:'接続確認中',localMode:'ローカルで動作中',staticMode:'レポート閲覧',workspaceLabel:'公開する前に、不具合を確認',reportTitle:'直す場所を、はっきりと。',reportSubtitle:'壊れたリンクと、そのHTML。修正に必要な情報をひとつに。',openReport:'レポートを開く',exportReport:'書き出す',htmlReport:'HTMLレポート',htmlHint:'ブラウザーで開いて共有',markdownReport:'Markdownの修正メモ',markdownHint:'開発者に渡す',jsonReport:'JSONの検査記録',jsonHint:'次回の比較に使う',localCalloutTitle:'自分のサイトを検査できます。',localCalloutText:'ローカルアプリを起動し、URLを入れると実際に検査します。',copyCommand:'起動コマンドをコピー',loadingReport:'サンプルの検査結果を読み込み中…',scanEyebrow:'公開ボタンを押す前に',scanTitle:'今回、何が変わった？',scanSubtitle:'公開前のサイトを検査。本番サイトと比べて、新しく増えた問題を見つけます。',startTitle:'自分のサイトを、手元で検査。',startExplanation:'この公開ページでは保存済みレポートを開けます。ローカルアプリなら、サイトを実際に取得し、リンクと問題のあるHTMLを確認できます。',startStep1:'ターミナルでこのコマンドを実行',nodeRequirement:'Node.js 22以上とGitが必要です。初回はPageGateをダウンロードします。',startStep2:'ターミナルに表示されたローカルURLを開く',startStep2Text:'検査したいURLと、必要なら比較用の本番URLを入れます。共有しない限り、結果は自分のパソコンに残ります。',viewExample:'サンプルを見る',openYourReport:'自分のレポートを開く',whatYouGet:'できること',lessGuessing:'探す時間を、直す時間へ。',featureLinks:'壊れたリンクを見つける',featureLinksText:'ページ・画像・スクリプト・CSS・ページ内リンクを確認します。',featureCompare:'今回増えた問題を分ける',featureCompareText:'新しい問題、以前からの問題、確認できなかったものを分けて表示します。',featureEvidence:'修正に必要な情報を渡す',featureEvidenceText:'正確なURL、リンク元、取得したHTML、修正の手がかりをコピーできます。',staticScope:'HTTPの応答と、取得したHTMLを検査します。JavaScriptの実行、フォーム送信、購入操作のテストは行いません。',targetSection:'検査するサイト',currentUrl:'現在のサイト／プレビューのURL',currentHelp:'このURLのフォルダー内で、同じサイトのリンクをたどります。',baselineUrl:'比較する本番サイトのURL',optional:'任意',baselineHelp:'両方のサイトの同じページを比べ、新しく増えた問題を分けます。',useLoaded:'開いているレポートを比較元にする',useLoadedHint:'開いているレポートの最新の検査結果を、保存済みの比較元として使います。',scopeSection:'検査する範囲',maxPages:'ページ数の上限',maxChecks:'リンク先の検査上限',externalLabel:'外部サイトのリンク先も検査する',externalHelp:'リンク先のURLだけを確認します。外部サイト内を巡回することはありません。',privateLabel:'localhost・プライベートIPを許可する',privateHelp:'自分の開発環境や社内サイトを調べるときだけ有効にしてください。',advancedLabel:'必須リンク・詳しい設定',basePath:'巡回するフォルダー',basePathHelp:'空欄なら、開始URLのフォルダーを使います。',criticalLinks:'残すべきリンクのルール（JSON）',criticalHelp:'指定したページに、必要なリンクが残っているか確認します。HTML内のリンクの検査であり、購入や登録の動作確認ではありません。',robotsLabel:'robots.txtを尊重する',robotsHelp:'巡回が禁止されたページは未確認のままにします。',scanPrivacy:'このパソコンで検査します。アカウントやAPIキーは不要です。',runCheck:'公開前チェックを開始',howItWorks:'検査の流れ',oneUsefulList:'直すことが、ひと目でわかる。',how1:'実際のページを取得',how1Text:'HTMLを読み、指定した範囲内のリンクをたどります。',how2:'リンク先を確認',how2Text:'確認できた不具合と、アクセス制限や未完了の検査を分けます。',how3:'変化と根拠を表示',how3Text:'比較元との差を調べ、問題ごとに該当するHTMLを添えます。',footerText:'修正につながる、確かな手がかり。',openSource:'オープンソース',importEyebrow:'前の検査から、続ける',importTitle:'PageGateのレポートを開く',close:'閉じる',importExplanation:'保存したJSONファイルを開きます。ファイルはこのブラウザー内で読み込みます。',chooseFile:'JSONファイルを選ぶ',dropFile:'または、ここにドロップ',orPaste:'JSONを貼り付けても開けます',pasteLabel:'レポートのJSON',loadExample:'サンプルを読み込む',openPasted:'貼り付けた結果を開く',demoTag:'サンプル',demoLabel:'意図的に壊したテストサイトの、実際の検査結果です。',demoExtra:'利用者のサイトを検査した結果ではありません。',loadedFile:'読み込んだレポート',localReport:'ローカルの検査結果',reloadExample:'再読み込み',fixNew:'今回増えた要修正：{n}件',fixCurrent:'修正が必要な問題：{n}件',existingTitle:'新しい重大な問題はありません',incompleteTitle:'まだ確認できていない項目があります',clearTitle:'壊れたリンク先は見つかりませんでした',needsAttention:'修正が必要です',reviewNeeded:'確認が必要です',checkedScope:'今回検査できた範囲の結果',existingEyebrow:'以前からの問題が残っています',newVerdict:'今回の変更で増えた、確認済みの不具合です。下の根拠から修正を始められます。',currentVerdict:'実際に確認できた不具合です。項目を開くと、どこからリンクされているか確認できます。',existingVerdict:'以前からのエラーが{n}件残っています。公開前に内容を確認してください。',incompleteVerdict:'すべての項目は確認できていません。結果がないことは、修正された証拠にはなりません。',clearVerdict:'今回の検査では、確定したリンク切れはありません。対象範囲と警告も確認してください。',pagesChecked:'取得したページ',destinations:'検査したリンク先',affectedPages:'影響するページ',unverified:'確認できなかった項目',baseline:'比較元',current:'現在',checked:'検査日時',coverageIncomplete:'検査は一部未完了です。',coverageIncompleteText:'確認できなかったページやリンク先があります。',coverageReview:'範囲を確認',coverageComplete:'指定した検査が完了しました。',coverageCompleteText:'設定した範囲と、取得したHTMLについての結果です。',issues:'問題',pages:'ページ',links:'リンク先',groupedHint:'同じリンク先の問題をまとめて表示',added:'新規',existing:'継続',resolved:'解消',notRechecked:'再確認できず',allIssues:'すべての問題',searchIssues:'問題・URL・HTMLを検索…',searchPages:'ページのURL・タイトルを検索…',searchLinks:'リンク先・結果を検索…',queueLabel:'修正する項目',queueCount:'{n}件',pageCount:'{n}ページ',refCount:'{n}か所',severityError:'エラー',severityWarning:'警告',severityInfo:'情報',copyUrl:'URLをコピー',targetLabel:'リンク先',statusUnknown:'HTTP応答なし',redirects:'転送の経路',finalUrl:'最終URL',responseType:'応答の種類',suggestedFix:'修正の手がかり',sourceEvidence:'根拠となるHTML',servedHtml:'行番号は取得したHTML内の位置です',line:'{n}行目',openSourcePage:'リンク元を開く',copyFix:'修正メモをコピー',copyFixHint:'開発者やIssueへ、そのまま渡せます。',noEvidence:'この問題を参照するHTMLは記録されていません。対象URLと検査範囲を確認してください。',historicalEvidence:'ここに表示する根拠は、比較元の検査記録です。',resolvedHint:'今回、再確認できた範囲では、この問題は解消しています。',notRecheckedHint:'修正されたと判断するための現在の根拠が足りません。',emptyNew:'この表示に新しい問題はありません',emptyResolved:'確認できた解消項目はありません',emptyUnverified:'再確認できなかった以前の問題はありません',emptyIssues:'この条件に一致する問題はありません',emptySearch:'別の言葉で検索するか、表示する区分を変えてください。',emptyClean:'「ページ」と「リンク先」で、何を確認したか詳しく見られます。',selectIssue:'問題を選んで確認',selectIssueHint:'該当するHTMLと、修正の手がかりを表示します。',pageTitle:'ページ／タイトル',httpStatus:'HTTP',parseState:'HTML',references:'リンク数',anchors:'ページ内の目印',destinationHeader:'リンク先',resultHeader:'結果',typeHeader:'応答の種類',notChecked:'未検査',complete:'解析済み',truncated:'途中まで',unavailable:'取得できず','not-html':'HTML以外',ok:'正常',broken:'不具合',skipped:'対象外',unverifiedResult:'未確認',showingRows:'{total}件中{visible}件の{kind}を表示',pageRows:'ページ',linkRows:'リンク先',noPages:'一致するページがありません',noLinks:'一致するリンク先がありません',coverageTitle:'検査範囲と設定',coverageShort:'HTTPと取得したHTML',scopeDetails:'対象範囲',coverageNotes:'検査の補足',startUrl:'開始URL',scopePath:'対象フォルダー',pagesLimit:'ページ上限',checksLimit:'リンク先上限',externalChecks:'外部リンクの検査',robotsRespected:'robots.txt',enabled:'有効',disabled:'無効',respected:'尊重',notRespected:'無視',cancelled:'中断',pageLimitHit:'ページ上限に到達',checkLimitHit:'リンク先上限に到達',skippedCount:'対象外の項目',noCoverageNotes:'追加の補足はありません。',previousCoverage:'比較元の検査にも、確認できなかった範囲があります。',coverageDisclaimer:'HTTPの成功は、JavaScript・フォーム・購入操作・見た目の動作を保証しません。表示する行番号は返されたHTMLの位置で、リポジトリ内のファイル位置ではありません。',noReport:'レポートを開いて始める',noReportHint:'サンプルを読み込むか、ローカルで検査したJSONファイルを開いてください。',demoUnavailable:'サンプルを読み込めませんでした。保存済みのJSONを開くか、ローカルアプリで検査できます。',copied:'コピーしました。',copyFailed:'コピーできませんでした。文字を選択して手動でコピーしてください。',reportLoaded:'レポートを開きました。',downloaded:'書き出しを用意しました。',noExport:'先にレポートを開いてください。',invalidReport:'PageGateのschemaVersion 1のレポートとして読み込めません。',invalidJson:'JSONを読み取れませんでした。引用符・カンマ・括弧を確認してください。',tooLarge:'ファイルが大きすぎます。上限は20MBです。',pasteEmpty:'先にJSONを貼り付けてください。',loadFailed:'レポートを読み込めませんでした。',urlInvalid:'http://またはhttps://で始まる完全なURLを入力してください。',urlCredentials:'ユーザー名やパスワードを含むURLは使えません。',criticalInvalid:'必須リンクは、id・label・sourcePath・destinationと正のminOccurrencesを含む配列にしてください。',noBaseline:'比較元にするレポートを先に開いてください。',scanStarting:'検査を開始しています…',scanBaseline:'比較元のサイトを検査中',scanCurrent:'現在のサイトを検査中',scanRunning:'公開前チェックを実行中',scanDone:'検査が完了しました',scanCancelled:'検査を中断しました',scanFailed:'検査を完了できませんでした',cancelCheck:'検査を中断',cancelling:'中断しています…',progressPages:'取得したページ',progressChecks:'検査したリンク先',progressFindings:'検出した問題',waitingPage:'最初の応答を待っています…',boundedHint:'完了した検査だけを数えています。ページが見つかると、検査対象も増えます。',cancelledHint:'途中の結果を残しました。未完了の項目は未確認のままです。',viewResults:'結果を見る',scanUnavailable:'実際のサイト検査にはローカルアプリを起動してください。',connectionFailed:'ローカルサーバーに接続できません。起動しているか確認してください。',requestFailed:'通信に失敗しました（{status}）。',scanInProgress:'検査はすでに実行中です。',loadedBaseline:'読み込んだ比較元：{url}',cancelFailed:'中断できませんでした。すでに完了している可能性があります。',ruleHttp:'リンク先のページが見つかりません',ruleServer:'リンク先でサーバーエラーが発生',ruleRedirect:'転送を完了できません',ruleAnchor:'ページ内リンクの目印がありません',ruleRoute:'以前のページが見つかりません',ruleCritical:'必要なリンクがありません',ruleAsset:'画像やスクリプトの代わりにHTMLが返されています',ruleUnverified:'リンク先を確認できませんでした',fixHttp:'不足しているページやファイルを戻すか、リンク元を正しいURLに修正してください。',fixServer:'リンク先のサーバーを確認し、正常な応答に戻ってから再検査してください。',fixRedirect:'循環や長すぎる転送を修正し、リンクを最終URLへ向けてください。',fixAnchor:'移動先のHTMLに対応するid/nameを戻すか、リンク元の#以降を修正してください。',fixRoute:'このURLのページを戻すか、意図した移動先への転送を設定してください。',fixCritical:'指定ページに必要なリンクを戻してください。意図した変更ならルールを更新してください。',fixAsset:'本来の画像・JS・CSSを正しい種類で返してください。共通のHTMLページに置き換わっていないか確認してください。',fixUnverified:'記録された理由を確認し、アクセス権やネットワークを整えてから再検査してください。',briefHeading:'PageGate 修正メモ',briefRule:'ルール',briefSeverity:'重要度',briefSource:'リンク元ページ',briefEvidence:'取得したHTMLの根拠',briefNext:'修正の手がかり',briefCoverage:'検査範囲',briefIncomplete:'未完了 — 未確認の項目を成功扱いにしないでください。',briefComplete:'設定した範囲内で完了しました。',briefGenerated:'作成日時',htmlExportTitle:'PageGate 公開前チェック',noFindings:'この区分に問題はありません。',downloadError:'書き出しファイルを取得できませんでした。',reportReadOnly:'保存された検査結果です。ここに表示したサイトへの通信は行いません。',noSourceLine:'位置の記録なし',sourceFallback:'リンク元ページ',responseReason:'理由',demoFixture:'意図的に壊したテストサイト',runningLabel:'検査中',cancelledLabel:'途中の結果',finishedLabel:'完了',allCount:'合計{n}件',removedReference:'リンクの削除を解消と判断するには、以前のリンク元ページを完全に再取得する必要があります。'
  }
};

Object.assign(dictionary.en,{baselineCoverage:'Baseline coverage',currentCoverage:'Current coverage',coverageFinished:'Complete',coverageNotFinished:'Incomplete',baselineNotes:'Notes from the baseline check',contractInherit:'Leave empty to keep a saved baseline’s rules. Enter [] to remove them.',originalDetail:'Original analyzer message',runOnGitHub:'Run on GitHub',githubAccessNote:'Repository access or your own fork required.'});
Object.assign(dictionary.ja,{baselineCoverage:'比較元の検査範囲',currentCoverage:'現在の検査範囲',coverageFinished:'完了',coverageNotFinished:'未完了',baselineNotes:'比較元の検査の補足',contractInherit:'空欄なら保存済み比較元のルールを引き継ぎます。[] を入れるとルールを解除します。',originalDetail:'解析結果の原文',runOnGitHub:'GitHubで検査',githubAccessNote:'リポジトリへのアクセス権限、または自分のフォークが必要です。'});

Object.assign(dictionary.en,{
  scanNav:'Check a website',reportNav:'Results',scanTitle:'Paste a URL. Find what needs fixing.',scanSubtitle:'Check broken links and missing pages, then see exactly where to fix them.',currentUrl:'Website URL',runCheck:'Check website',quickHelp:'A website address is all you need. Results appear here when the check finishes.',comparisonOptions:'Compare with another version',scopeOptions:'Check settings',scopeDefault:'Up to {n} pages',comparePrevious:'Compare with the previous check',previousChecked:'Checked {date}',hostedMode:'Online checker',hostedPrivacy:'PageGate fetches public URLs. Results stay in this browser. Keep this tab open during the check.',localPrivacy:'Checks run on your computer. Results are saved in this browser.',quickBenefitLinks:'Broken links & files',quickBenefitCompare:'Changes since last time',quickBenefitFix:'The exact place to fix',historyTitle:'Recent checks',historyHint:'Your last 10 checks, saved in this browser.',historyEmpty:'Your checks will appear here. Next time, compare with one click.',historyOpen:'View results',historyRecheck:'Compare & check again',historyIssues:'{n} to fix',historyUnknown:'{n} unverified',historyClear:'No confirmed errors',historyTemporary:'History could not be saved on this browser. You can still view and export the result.',recheck:'Check again',onlineOpen:'Open the web app',onlineAccess:'Access permission is required for this hosted app. The source and local app are open to everyone.',onlineTitle:'Check a website without installing anything.',onlineText:'Open the online checker, enter your URL, and read the results on the same screen.',localAlternative:'Use the app on your computer',localReport:'Website check',connectionFailed:'PageGate could not be reached. Check your connection and try again.',runFailed:'The check could not finish. Your earlier results are still available.',historySaved:'Saved in this browser',historySession:'Available in this session',showHtml:'Show HTML details',noReport:'Your results will appear here',noReportHint:'Start with a website URL, or open a saved report.',viewExample:'See an example',staticCallout:'The online checker is ready to use.',retainedResults:'Previous results remain available while the new check runs.'
});
Object.assign(dictionary.ja,{
  scanNav:'サイトを検査',reportNav:'検査結果',scanTitle:'URLを入れて、直す場所を確認。',scanSubtitle:'リンク切れや消えたページを見つけ、修正に必要な情報をその場で確認できます。',currentUrl:'検査するサイトのURL',runCheck:'検査する',quickHelp:'サイトのアドレスだけで始められます。終わると、この画面に結果が出ます。',comparisonOptions:'別のサイト・更新前の状態と比べる',scopeOptions:'検査の設定',scopeDefault:'最大{n}ページ',comparePrevious:'前回の結果と比較する',previousChecked:'前回の検査：{date}',hostedMode:'オンラインで検査',hostedPrivacy:'PageGateが公開URLを取得し、結果はこのブラウザーに保存します。検査中はこのタブを開いておいてください。',localPrivacy:'このパソコンで検査し、結果はこのブラウザーに保存します。',quickBenefitLinks:'リンク・ファイルの取得失敗',quickBenefitCompare:'前回から増えた問題',quickBenefitFix:'修正する場所と手がかり',historyTitle:'最近の検査',historyHint:'直近10件を、このブラウザーに保存します。',historyEmpty:'検査すると、ここに履歴が残ります。次回はワンクリックで比較できます。',historyOpen:'結果を見る',historyRecheck:'前回と比較して検査',historyIssues:'要修正 {n}件',historyUnknown:'未確認 {n}件',historyClear:'確定エラーなし',historyTemporary:'このブラウザーには履歴を保存できませんでした。今回の結果は表示・書き出しできます。',recheck:'もう一度検査',onlineOpen:'Web版を開く',onlineAccess:'Web版の利用にはアクセス権が必要です。ソースとPC版は一般公開しています。',onlineTitle:'インストールせず、サイトを検査。',onlineText:'オンライン版を開いてURLを入れると、その場で検査結果を見られます。',localAlternative:'自分のパソコンで使う場合',localReport:'サイトの検査結果',connectionFailed:'PageGateに接続できませんでした。接続を確認して、もう一度お試しください。',runFailed:'検査を完了できませんでした。以前の結果はそのまま残っています。',historySaved:'このブラウザーに保存済み',historySession:'この画面の履歴',showHtml:'HTMLの詳細を見る',severityError:'要修正',severityWarning:'要確認',severityInfo:'補足',sourceEvidence:'このリンクがある場所',servedHtml:'HTMLの詳細も確認できます',ruleHttp:'リンク先が見つかりません',ruleServer:'リンク先のサーバーがエラーを返しました',ruleRoute:'以前あったページが見つかりません',ruleAnchor:'ページ内の移動先が見つかりません',ruleCritical:'必要なリンクが見つかりません',noReport:'検査結果がここに表示されます',noReportHint:'サイトのURLを入れて検査するか、保存済みの結果を開いてください。',viewExample:'結果のサンプルを見る',staticCallout:'オンライン版ですぐに検査できます。',retainedResults:'検査中も、以前の結果を確認できます。'
});


Object.assign(dictionary.en,{
  brandSub:'SITE IMPROVEMENT CHECKER',workspaceLabel:'FROM FINDINGS TO FIXES',reportSubtitle:'SEO, page usability, and broken links. See what to change, why, and where.',scanEyebrow:'A CLEARER NEXT STEP FOR YOUR WEBSITE',scanTitle:'Find your website’s next improvement.',scanSubtitle:'Check SEO settings, broken links, and page details. Get specific places to fix and clear next steps.',quickBenefitSeo:'SEO settings',quickBenefitLinks:'Broken links & files',quickBenefitCompare:'Changes since last time',quickBenefitFix:'Where and how to fix',staticScope:'Checks HTTP responses and the HTML a server sends. Search rankings, Google indexing, Core Web Vitals, JavaScript behavior, and completed forms are not measured.',downloadTitle:'Download. Open. Enter your URL.',downloadText:'Get the app for Windows, macOS, or Linux from GitHub Releases. The app runs on your computer and opens in your browser.',downloadOpen:'Download PageGate',downloadAccess:'Free and open source. No Node.js installation, Git, API key, or ChatGPT account needed.',downloadStep1:'Download the version for your computer.',downloadStep2:'Extract the archive and open the PageGate launcher.',downloadStep3:'Enter a website URL and start checking.',localAlternative:'Start from a terminal instead',staticCallout:'Check your own website with the desktop app.',staticCalloutText:'This page previews and opens reports. Download PageGate to run a new check.',scanUnavailable:'Download and open PageGate to check a website.',sourceEvidence:'Where this was found',suggestedFix:'What to change',officialGuide:'Read the official guidance',priorityHigh:'Check first',priorityMedium:'Improve next',priorityLow:'Optional improvement',categoryAll:'All checks',categorySeo:'SEO & search',categoryAccessibility:'Accessibility',categoryUsability:'Page usability',categoryLinks:'Links & files',categoryUnknown:'Unverified',categoryLabel:'Filter by check type',confirmedErrors:'Confirmed errors',improvements:'Improvement suggestions',reviewImprovements:'IMPROVEMENTS TO REVIEW',improvementTitle:'{n} improvement suggestion{plural} to review',improvementVerdict:'Start with the highest priority. Some settings may be intentional; each finding explains what to review before changing it.',historyImprovements:'{n} suggestion{plural}',currentAll:'All current findings',seoPages:'Page SEO',seoScope:'SEO checked on {n} page{plural}',seoScopeHint:'Basic settings in served HTML. Suggestions do not predict a ranking change.',seoNotChecked:'This report does not include SEO checks. Run a new check with the latest PageGate.',seoPageIntro:'See each page’s search settings before editing it.',seoPageHint:'These are values observed in the HTML and response headers. Whether Google has indexed the page is not checked.',seoTitle:'Page title',seoDescription:'Search description',seoCanonical:'Preferred URL (canonical)',seoRobots:'Search indexing instructions',seoHeading:'Main headings (H1)',seoMissing:'Not found',seoNotRead:'Not checked',seoNoindex:'noindex is present',seoNoNoindex:'No noindex directive found',seoNoDirective:'No robots directive found',seoNoIndexHint:'Review whether this page should appear in search results.',seoObservedOnly:'This is not a check of Google’s index.',seoCanonicalInvalid:'Invalid canonical URL',seoViewFindings:'View this page’s findings',seoFindingCount:'{n} suggestion{plural}',seoNoFindings:'No SEO suggestions for this page in this report.',seoUnknownPage:'This page was not fully read, or SEO data is absent.',seoNoPages:'No page SEO data in this report',seoNoPagesHint:'Run a new check. Only fully read HTML pages receive SEO checks.',searchSeo:'Search page URL, title, or description…',priorityLabel:'Priority',guideLabel:'Official guidance',issues:'Findings',allIssues:'All findings',queueLabel:'Fixing order',emptyClean:'No findings in this view. Other categories and unchecked pages may still need review.',htmlExportTitle:'PageGate site improvement report',clearTitle:'No findings in the checked scope',clearVerdict:'The checks in this report found no issues. This does not measure search rankings or every website function.',seoRuleCount:'{n} rule types',technicalScope:'Technical SEO and HTML checks',relatedPages:'Pages sharing this finding',seoExampleTitle:'How findings turn into fixes',seoExampleText:'Open the sample to see priority, affected pages, evidence, and a concrete repair step.',seoExampleButton:'Explore the sample report'
});
Object.assign(dictionary.ja,{
  brandSub:'サイト改善チェック',workspaceLabel:'調べた結果を、次の改善へ',reportSubtitle:'SEO、ページの使いやすさ、リンク切れ。直す理由と場所を確認できます。',scanEyebrow:'サイトを良くする、次の一歩',scanTitle:'サイトの改善点を、URLから。',scanSubtitle:'SEOの基本設定、リンク切れ、画像の説明文。直す場所と具体的な手順をまとめて確認できます。',quickBenefitSeo:'SEOの基本設定',quickBenefitLinks:'リンク・ファイルの不具合',quickBenefitCompare:'前回から増えた問題',quickBenefitFix:'直す場所と手順',staticScope:'サーバーが返したHTMLと通信結果を調べます。検索順位、Googleへの登録状況、Core Web Vitals、JavaScriptの動作、フォーム送信の完了は測定しません。',downloadTitle:'ダウンロードして、開くだけ。',downloadText:'Windows・macOS・Linux用のアプリをGitHubから入手できます。パソコン上で起動し、ブラウザーで使います。',downloadOpen:'PageGateをダウンロード',downloadAccess:'無料・オープンソース。Node.jsのインストール、Git、APIキー、ChatGPTのアカウントは不要です。',downloadStep1:'自分のパソコン用のファイルを入手。',downloadStep2:'圧縮ファイルを展開し、PageGateを起動。',downloadStep3:'サイトのURLを入れて、検査を開始。',localAlternative:'ターミナルから起動する場合',staticCallout:'自分のサイトを、PC版で検査できます。',staticCalloutText:'このページではサンプルや保存済みの結果を確認できます。新しく検査するにはアプリを開いてください。',scanUnavailable:'PageGateをダウンロードして開くと、サイトを検査できます。',sourceEvidence:'指摘のある場所',suggestedFix:'どう直すか',officialGuide:'公式の説明を読む',priorityHigh:'先に確認',priorityMedium:'次に改善',priorityLow:'必要に応じて検討',categoryAll:'すべて',categorySeo:'SEO・検索',categoryAccessibility:'読み上げ・利用しやすさ',categoryUsability:'画面の使いやすさ',categoryLinks:'リンク・ファイル',categoryUnknown:'未確認',categoryLabel:'検査の種類で絞り込む',confirmedErrors:'確定した不具合',improvements:'改善の候補',reviewImprovements:'改善の候補が見つかりました',improvementTitle:'確認したい改善点が{n}件あります',improvementVerdict:'「先に確認」から順に見てください。意図した設定の可能性もあるため、変更前に確認することも説明しています。',historyImprovements:'改善候補 {n}件',currentAll:'現在の全項目',seoPages:'ページ別SEO',seoScope:'SEOを{n}ページで検査',seoScopeHint:'取得したHTMLの基本設定を調べた結果です。検索順位が上がることを保証する指摘ではありません。',seoNotChecked:'この結果にはSEO検査が含まれていません。最新版のPageGateで、もう一度検査してください。',seoPageIntro:'直す前に、各ページの検索向け設定を確認。',seoPageHint:'取得したHTMLと応答ヘッダーの値です。Googleに登録されているかどうかは判定していません。',seoTitle:'ページのタイトル',seoDescription:'検索向けの説明文',seoCanonical:'優先するURL（canonical）',seoRobots:'検索への登録に関する指定',seoHeading:'大見出し（H1）',seoMissing:'見つかりません',seoNotRead:'未確認',seoNoindex:'noindexの指定あり',seoNoNoindex:'noindexの指定は見つからず',seoNoDirective:'robotsの指定は見つからず',seoNoIndexHint:'検索結果に出したいページかを確認してください。',seoObservedOnly:'Googleへの登録状況を確認した結果ではありません。',seoCanonicalInvalid:'正しく解釈できないURL',seoViewFindings:'このページの指摘を見る',seoFindingCount:'改善候補 {n}件',seoNoFindings:'この結果では、このページのSEO改善候補はありません。',seoUnknownPage:'HTMLを最後まで読めていないか、SEOの情報がありません。',seoNoPages:'SEOの情報が含まれていません',seoNoPagesHint:'もう一度検査してください。最後まで取得できたHTMLページを対象に調べます。',searchSeo:'URL・タイトル・説明文で検索…',priorityLabel:'確認する順番',guideLabel:'公式の説明',issues:'指摘と改善',allIssues:'すべての指摘',queueLabel:'直す順番',emptyClean:'この表示条件での指摘はありません。ほかの分類や、未確認のページも確認してください。',htmlExportTitle:'PageGate サイト改善レポート',clearTitle:'検査した範囲では、指摘はありません',clearVerdict:'この検査の項目では問題が見つかりませんでした。検索順位やサイトのすべての動作を確認した結果ではありません。',seoRuleCount:'{n}種類のルール',technicalScope:'SEOの基本設定とHTMLを検査',relatedPages:'同じ指摘のあるページ',seoExampleTitle:'見つけたあと、どう直すかまで。',seoExampleText:'サンプルで、優先順・対象ページ・根拠・修正手順を確認できます。',seoExampleButton:'改善レポートのサンプルを見る'
});

Object.assign(dictionary.en,{targetPage:'Affected page',showHtml:'Evidence details',servedHtml:'Recorded evidence',htmlHead:'HTML head',htmlDocument:'Page HTML',responseHeader:'HTTP response header'});
Object.assign(dictionary.ja,{targetPage:'対象ページ',showHtml:'根拠の詳細を見る',servedHtml:'根拠となる記録',htmlHead:'ページの head 部分',htmlDocument:'ページのHTML',responseHeader:'HTTPの応答ヘッダー'});


Object.assign(dictionary.en,{
  scanTitle:'One homepage URL. A site-wide check.',scanSubtitle:'PageGate follows internal links and sitemaps to find pages, then checks their SEO settings and broken links.',quickHelp:'Enter your homepage URL once. Pages on the same origin are discovered automatically; you do not need to enter them one by one.',scopeOptions:'Crawl scope & limits',scopeDefault:'Up to {n} pages',basePath:'Limit the crawl to a folder',basePathHelp:'Leave empty to crawl the whole origin (the same scheme, host, and port). Enter a path such as /docs/ to check only that folder.',sitemapsLabel:'Also discover pages from sitemaps',sitemapsHelp:'Find pages listed in sitemaps, including pages without a link in your menus.',siteCoverageTitle:'How much of the site was checked',siteCoverageSubtitle:'Discovery and audit coverage are separate from the number of findings.',discoveredPages:'Internal URLs found',auditedPages:'HTML & SEO audited',remainingPages:'Not fully audited / excluded',coverageDiscoveredHint:'Candidates found through links, sitemaps, or a saved baseline.',coverageAuditedHint:'HTML fully received and the SEO audit completed.',coverageRemainingHint:'Unvisited, unavailable, or not an HTML page. Each URL has a reason below.',siteScope:'Crawl scope',wholeOrigin:'Whole origin',knownPagesProcessed:'Known candidates processed',discoveryLimited:'Discovery or inspection incomplete',discoveryCancelled:'Stopped before completion',discoveryUnknown:'Discovery coverage was not recorded',discoveryUnknownHint:'This older report lists received pages but cannot show every discovered candidate. Run a new check to get the full inventory.',coverageNoGuarantee:'Pages with no discoverable link or sitemap entry may remain unknown. This is not a claim that every page on the site was found.',showPendingPages:'View remaining / excluded URLs',showDiscoveredPages:'View all discovered URLs',remainingBreakdown:'{unvisited} unvisited · {unavailable} unavailable · {other} non-HTML',sitemapsRead:'Sitemaps read',sitemapUrlCount:'{n} URL{plural} found',sitemapDetails:'Sitemap discovery details',sitemapSource:'Discovered from',sitemapState:'Discovery result',sitemapSourceRobots:'robots.txt',sitemapSourceDefault:'Common sitemap location',sitemapSourceIndex:'Sitemap index',sitemapRead:'Read',sitemapMissing:'Not found',sitemapInvalid:'Could not parse',sitemapBlocked:'Blocked',sitemapUnverified:'Unverified',sitemapSkipped:'Skipped',pageDiscoverySource:'How it was found',pageAuditStatus:'Audit status',pageAuditReason:'Reason / response',pageFilterAll:'All URLs',pageFilterAudited:'Audited',pageFilterPending:'Remaining / excluded',pageFilterUnvisited:'Unvisited',pageFilterUnavailable:'Unavailable',pageFilterNotHtml:'Not an HTML page',pageStateAudited:'HTML & SEO audited',pageStateUnavailable:'Content unavailable',pageStateNotHtml:'Not an HTML page',pageStateUnvisited:'Not visited',sourceEntry:'Entered URL',sourceLink:'Internal link',sourceSitemap:'Sitemap',sourceBaseline:'Saved baseline',sourceContract:'Required link rule',reasonPageLimit:'Page limit reached',reasonCheckLimit:'URL-check limit reached',reasonCancelled:'Check cancelled',reasonRobots:'Blocked by robots.txt',reasonRobotsUnavailable:'Could not verify robots.txt',reasonNotHtml:'Response is not HTML',reasonTruncated:'HTML exceeded the size limit',reasonUnavailable:'Could not read the page fully',reasonOutsideScope:'Outside the chosen scope',auditCompleteNote:'Full HTML read; SEO rules evaluated',discoveryWorking:'Discovering pages and sitemaps…',discoveryStage:'Looking for internal pages',auditStage:'Checking discovered pages',progressDiscovered:'Internal URLs found',progressAudited:'Fully audited',progressRequests:'URL checks',progressSitemaps:'Sitemaps read',progressScopeHint:'The discovered total grows as pages and sitemap files are read.',pageInventoryHint:'Includes candidates that could not be visited. Use the status filters to see the exact URLs and reasons.',recordedPages:'Recorded page responses',coverageDetailsTitle:'Scope, discovery & limits',sitemapEnabled:'Sitemap discovery',discoveryMethodLinks:'Internal links',discoveryMethodBoth:'Internal links + sitemaps',copyCoverage:'Copy coverage summary'
});
Object.assign(dictionary.ja,{
  scanTitle:'トップのURLひとつで、サイト内を検査。',scanSubtitle:'サイト内のリンクとサイトマップからページを探し、SEOの設定やリンク切れをまとめて調べます。',quickHelp:'トップページのURLを1つ入れると、同じサイト内のページを自動で探します。1ページずつ入力する必要はありません。',scopeOptions:'巡回する範囲・上限',scopeDefault:'最大{n}ページ',basePath:'特定のフォルダーだけに絞る',basePathHelp:'空欄なら同じオリジン（通信方式・ホスト名・ポートが同じ範囲）を巡回します。/docs/ などを指定すると、その配下だけを調べます。',sitemapsLabel:'サイトマップからもページを探す',sitemapsHelp:'メニューなどからリンクされていないページも、サイトマップにあれば検査候補に含めます。',siteCoverageTitle:'サイト内をどこまで調べたか',siteCoverageSubtitle:'見つけた範囲・調べられた範囲を、指摘の件数とは別に表示します。',discoveredPages:'見つかった内部URL',auditedPages:'HTML・SEOを検査済み',remainingPages:'未完了・対象外',coverageDiscoveredHint:'リンク・サイトマップ・比較元などから見つかった候補です。',coverageAuditedHint:'HTMLを最後まで取得し、SEOの項目も検査しました。',coverageRemainingHint:'未巡回・取得できず・HTML以外のURLです。下の一覧で理由を確認できます。',siteScope:'巡回する範囲',wholeOrigin:'同じサイト全体',knownPagesProcessed:'見つかった候補の処理は完了',discoveryLimited:'発見・検査に未確認の範囲あり',discoveryCancelled:'途中で検査を停止',discoveryUnknown:'発見した範囲の記録がありません',discoveryUnknownHint:'以前の形式のレポートです。取得したページは確認できますが、発見した候補全体は記録されていません。再検査すると一覧が残ります。',coverageNoGuarantee:'リンクやサイトマップに現れないページは、見つからない場合があります。サイトの全ページを発見したことを保証する表示ではありません。',showPendingPages:'未完了・対象外のURLを見る',showDiscoveredPages:'見つかったURLをすべて見る',remainingBreakdown:'未巡回 {unvisited}・取得できず {unavailable}・HTML以外 {other}',sitemapsRead:'読めたサイトマップ',sitemapUrlCount:'{n}件のURLを発見',sitemapDetails:'サイトマップを調べた記録',sitemapSource:'見つけた場所',sitemapState:'確認結果',sitemapSourceRobots:'robots.txt',sitemapSourceDefault:'一般的なサイトマップの場所',sitemapSourceIndex:'サイトマップの一覧',sitemapRead:'取得・解析済み',sitemapMissing:'見つからず',sitemapInvalid:'解析できず',sitemapBlocked:'アクセス不可',sitemapUnverified:'確認できず',sitemapSkipped:'対象外',pageDiscoverySource:'見つけた経路',pageAuditStatus:'検査の状況',pageAuditReason:'理由・応答',pageFilterAll:'すべてのURL',pageFilterAudited:'検査済み',pageFilterPending:'未完了・対象外',pageFilterUnvisited:'未巡回',pageFilterUnavailable:'取得できず',pageFilterNotHtml:'HTML以外',pageStateAudited:'HTML・SEOを検査済み',pageStateUnavailable:'内容を確認できず',pageStateNotHtml:'HTML以外の形式',pageStateUnvisited:'未巡回',sourceEntry:'入力したURL',sourceLink:'サイト内のリンク',sourceSitemap:'サイトマップ',sourceBaseline:'比較元の記録',sourceContract:'必須リンクの指定',reasonPageLimit:'ページ数の上限に到達',reasonCheckLimit:'URLの検査数の上限に到達',reasonCancelled:'検査をキャンセル',reasonRobots:'robots.txtで巡回を制限',reasonRobotsUnavailable:'robots.txtの内容を確認できず',reasonNotHtml:'HTMLではない応答',reasonTruncated:'HTMLの取得サイズ上限に到達',reasonUnavailable:'ページの内容を最後まで読めず',reasonOutsideScope:'指定した巡回範囲の外',auditCompleteNote:'HTMLを最後まで取得し、SEOの項目を検査',discoveryWorking:'ページとサイトマップを探しています…',discoveryStage:'サイト内のページを探しています',auditStage:'見つかったページを検査しています',progressDiscovered:'見つかった内部URL',progressAudited:'HTML・SEOを検査済み',progressRequests:'URLの検査',progressSitemaps:'読めたサイトマップ',progressScopeHint:'ページやサイトマップを読みながら、発見したURLの数が増えていきます。',pageInventoryHint:'巡回できなかった候補も含みます。状況で絞り込むと、対象のURLと理由を確認できます。',recordedPages:'記録されたページ応答',coverageDetailsTitle:'巡回範囲・発見経路・上限',sitemapEnabled:'サイトマップからの発見',discoveryMethodLinks:'サイト内のリンク',discoveryMethodBoth:'サイト内のリンク＋サイトマップ',copyCoverage:'巡回範囲の要約をコピー'
});

Object.assign(dictionary.en,{excludedUrls:'URLs excluded from discovery',excludedUrlsHint:'Entries outside the crawl scope or with unusable URLs are recorded separately from internal page candidates.',reasonNotVisited:'Not visited',reasonRedirectOutside:'Redirect ends outside the crawl scope',reasonOutsideOrigin:'A different origin',reasonOutsidePath:'Outside the selected folder',reasonInvalidUrl:'Invalid URL',historyCoverage:'HTML & SEO: {audited} / {found} URLs'});
Object.assign(dictionary.ja,{excludedUrls:'発見の対象から除いたURL',excludedUrlsHint:'巡回範囲の外や、URLとして使えない指定です。サイト内のページ候補とは分けて記録しています。',reasonNotVisited:'まだ巡回していません',reasonRedirectOutside:'転送先が巡回範囲の外',reasonOutsideOrigin:'別のオリジンのURL',reasonOutsidePath:'指定したフォルダーの外',reasonInvalidUrl:'URLとして解釈できず',historyCoverage:'HTML・SEO {audited} / {found} URL'});

Object.assign(dictionary.en,{pageStateUnvisited:'HTML not audited',pageFilterUnvisited:'HTML not audited',remainingBreakdown:'{unvisited} HTML not audited · {unavailable} unavailable · {other} non-HTML',coverageRemainingHint:'HTML not audited, content unavailable, or not an HTML page. Each URL has a reason below.',pageInventoryHint:'Includes candidates whose HTML was not fully audited. Use the status filters to see the exact URLs and reasons.'});
Object.assign(dictionary.ja,{pageStateUnvisited:'HTML未検査',pageFilterUnvisited:'HTML未検査',remainingBreakdown:'HTML未検査 {unvisited}・取得できず {unavailable}・HTML以外 {other}',coverageRemainingHint:'HTML未検査・取得できず・HTML以外のURLです。下の一覧で理由を確認できます。',pageInventoryHint:'HTMLを調べきれなかった候補も含みます。状況で絞り込むと、対象のURLと理由を確認できます。'});

Object.assign(dictionary.en,{unverifiedResponses:'Unverified responses'});
Object.assign(dictionary.ja,{unverifiedResponses:'通信結果が不明'});

Object.assign(dictionary.en,{
  scanPresetTitle:'Choose how much to check',presetWhole:'Check the whole site',presetQuick:'Quick check',presetCustom:'Choose limits',presetCustomHint:'Set a page limit or a folder',presetBudget:'Up to {pages} pages · {checks} URL checks',scanBudgetNote:'Scope: {scope}. Up to {pages} page responses and {checks} URL checks. Known pages left at the limit are listed as uninspected.',recheckWhole:'Check the whole site again',recheck:'Recheck with the same settings',historyRecheck:'Same settings + comparison',legacyReportTitle:'This report came from an older scan',legacyReportBody:'Version {version} recorded {pages} page responses and {checks} URL checks. It does not provide the current site-wide discovery record. HTTP 200 only means a URL responded; it does not mean its HTML or SEO was audited.',legacyReportAction:'Start a fresh whole-site check to use the current limits. Your previous report stays in history.',legacyVersionUnknown:'not recorded',legacyReportTag:'Older report',tableRange:'{start}–{end} of {matched}',tableFiltered:'{total} before filtering',tablePrevious:'Previous',tableNext:'Next',tablePage:'Page {page} of {pages}',tableExportAll:'Exports include all rows.',httpOnlyHint:'HTTP status is the response result. Check Pages or Page SEO for HTML and SEO coverage.',legacyCoverageTitle:'Site-wide coverage is not recorded',legacyCoverageVerdict:'This older report cannot confirm that the site was fully inspected. Start a fresh check with the current settings.'
});
Object.assign(dictionary.ja,{
  scanPresetTitle:'調べる量を選ぶ',presetWhole:'サイト全体を調べる',presetQuick:'手早く調べる',presetCustom:'上限を指定する',presetCustomHint:'ページ数やフォルダーを指定',presetBudget:'最大{pages}ページ・URL確認{checks}件',scanBudgetNote:'範囲：{scope}。最大{pages}ページ・URL確認{checks}件まで調べます。上限で残った既知のページは、未検査として一覧に残します。',recheckWhole:'サイト全体を調べ直す',recheck:'同じ設定で再検査',historyRecheck:'同じ設定で比較・再検査',legacyReportTitle:'以前の検査で作られた結果です',legacyReportBody:'バージョン{version}で、ページ応答{pages}件・URL確認{checks}件を記録しています。現在の形式のサイト全体の発見記録はありません。HTTP 200は応答があったという意味で、HTMLやSEOまで検査したことを示しません。',legacyReportAction:'「サイト全体を調べ直す」で、現在の上限を使って新たに検査できます。以前の結果は履歴に残ります。',legacyVersionUnknown:'記録なし',legacyReportTag:'旧形式の結果',tableRange:'{matched}件中 {start}–{end}件を表示',tableFiltered:'絞り込み前は{total}件',tablePrevious:'前へ',tableNext:'次へ',tablePage:'{pages}ページ中 {page}ページ',tableExportAll:'書き出しには全件が含まれます。',httpOnlyHint:'HTTPは通信の結果です。HTML・SEOを調べたかは「ページ」「ページ別SEO」で確認できます。',legacyCoverageTitle:'サイト全体の検査範囲は未記録です',legacyCoverageVerdict:'この旧形式の結果では、サイト全体を調べたか確認できません。現在の設定で新たに検査してください。'
});

const SCAN_PRESETS={whole:{maxPages:5000,maxChecks:50000},quick:{maxPages:500,maxChecks:3000}};
const TABLE_PAGE_SIZE=100;
Object.assign(dictionary.en,{tooLarge:'This report exceeds the 100 MiB import limit.',relatedPagesExcerpt:'Showing {shown} of {total} affected pages.',evidenceExcerpt:'Showing {shown} of {total} evidence records. Exports include all recorded evidence.'});
Object.assign(dictionary.ja,{tooLarge:'読み込めるレポートは100 MiBまでです。',relatedPagesExcerpt:'対象{total}ページのうち{shown}ページを表示しています。',evidenceExcerpt:'根拠{total}件のうち{shown}件を表示しています。書き出しには記録された根拠がすべて含まれます。'});

let initialLanguage = navigator.language?.startsWith('ja') ? 'ja' : 'en';
try { const savedLanguage=localStorage.getItem('pagegate-language');if(['ja','en'].includes(savedLanguage))initialLanguage=savedLanguage; } catch {}
const state = { lang:initialLanguage, mode:'static', token:null, report:null, label:'', isDemo:false, view:'scan', history:[], historyPersistent:true, forcedBaseline:null, inheritedBasePath:null, hostedController:null, explorer:'issues', filter:'added', category:'all', pageFilter:'all', query:'', tablePage:1, selectedKey:null, jobId:null, exportJobId:null, job:null, running:false, cancelling:false, pollGeneration:0, toastTimer:null };
const t = (key, values = {}) => (dictionary[state.lang][key] ?? dictionary.en[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
const pluralValues = n => ({n:number(n),plural:Number(n) === 1 ? '' : 's'});
const scanOf = report => report?.kind === 'comparison' ? report.current : report;
const baselineOf = report => report?.kind === 'comparison' ? report.baseline : null;
const currentScan = () => scanOf(state.report);
const asArray = value => Array.isArray(value) ? value : [];
const stripHash = value => { try { const u = new URL(value);u.hash='';return u.href; } catch { return String(value ?? '').split('#')[0]; } };
const safeUrl = value => { try {const u=new URL(value);return ['http:','https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null;} catch {return null;} };
const displayPath = value => { try {const u=new URL(value);return `${u.pathname}${u.search}${u.hash}` || '/';} catch{return String(value ?? '');} };
const displaySite = value => {try {const u=new URL(value);return `${u.host}${u.pathname === '/' ? '' : u.pathname}${u.search}`;} catch{return String(value ?? '');}};
const urlLink = (url,label,cls='') => {const safe=safeUrl(url);return safe?`<a class="${escapeHtml(cls)}" href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label ?? url)}</a>`:`<span class="${escapeHtml(cls)}">${escapeHtml(label ?? url)}</span>`;};
const dateLabel = date => {const d=new Date(date);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(state.lang==='ja'?'ja-JP':'en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(d):'—';};
const ruleMap = {'http-error':['ruleHttp','fixHttp'],'server-error':['ruleServer','fixServer'],'redirect-error':['ruleRedirect','fixRedirect'],'missing-anchor':['ruleAnchor','fixAnchor'],'missing-route':['ruleRoute','fixRoute'],'critical-link-missing':['ruleCritical','fixCritical'],'asset-type-mismatch':['ruleAsset','fixAsset'],'check-unverified':['ruleUnverified','fixUnverified']};
const findingTitle = finding => state.lang==='ja' && typeof finding.titleJa==='string' ? finding.titleJa : state.lang==='ja' && ruleMap[finding.rule] ? t(ruleMap[finding.rule][0]) : finding.title || t(ruleMap[finding.rule]?.[0] || 'issues');
const findingFix = finding => state.lang==='ja' && typeof finding.fixJa==='string' ? finding.fixJa : state.lang==='ja' && ruleMap[finding.rule] ? t(ruleMap[finding.rule][1]) : finding.fix || t(ruleMap[finding.rule]?.[1] || 'fixUnverified');
const severityLabel = severity => t(severity === 'error'?'severityError':severity === 'warning'?'severityWarning':'severityInfo');

function findingDetail(entry){
  const f=entry.finding;if(state.lang!=='ja')return f.detail;if(typeof f.detailJa==='string')return f.detailJa;
  const check=checkFor(entry),status=check?.status?`HTTP ${check.status}`:null;
  switch(f.rule){
    case 'http-error':return `リンク先が${status||'ページやファイルが見つからない応答'}を返しました。この検査では、参照されているページやファイルを取得できませんでした。`;
    case 'server-error':return `リンク先が${status||'サーバーエラーの応答'}を返しました。サーバー側のエラーとして記録しています。`;
    case 'redirect-error':return `転送先をたどる処理が完了せず、必要な応答を取得できませんでした。${check?.redirectChain?.length?`${check.redirectChain.length}件の転送履歴を記録しています。`:''}下の転送経路と記録された理由を確認してください。`;
    case 'missing-anchor':{
      let fragment='';try{fragment=new URL(f.targetUrl).hash.slice(1);try{fragment=decodeURIComponent(fragment);}catch{}}catch{}
      return `リンク先のHTMLを最後まで読み取りましたが、${fragment?`「${fragment}」に対応する`:'指定された'}id、または旧形式のアンカー名が見つかりませんでした。JavaScriptで後から作る移動先は、この検査の対象外です。`;
    }
    case 'missing-route':return `再確認する対象として指定されたURLが、${status||'ページが見つからない応答'}を返しました。現在のナビゲーションからリンクが消えていても、この経路は検査に含めています。`;
    case 'critical-link-missing':{
      const contract=asArray(entry.scan.config?.criticalLinks).find(rule=>rule&&f.stableKey===`critical-link-missing|${rule.id}`);
      const matches=entry.scan.references.filter(ref=>ref.kind==='link'&&stripHash(ref.sourceUrl)===stripHash(f.sourceUrl)&&ref.targetUrl===f.targetUrl).length;
      return contract?`指定ページからこのリンク先へのリンクが${matches}件見つかりましたが、ルールでは最低${contract.minOccurrences??1}件が必要です。取得したHTML内のリンクだけを数えています。`:'指定ページで、必要なリンク先の条件を満たせませんでした。取得したHTML内のリンクを確認した結果です。';
    }
    case 'asset-type-mismatch':{
      const names={image:'画像',script:'JavaScript',stylesheet:'CSS',media:'メディア',iframe:'埋め込みページ',link:'リンク'};
      const kinds=[...new Set(evidenceFor(entry).map(ref=>names[ref.kind]||ref.kind))].join('・')||'ファイル';
      return `${kinds}として参照されているURLが、${status?`${status}で` : ''}${check?.contentType||'HTML'}を返しました。HTTPの成功だけでは、必要なファイルを取得できたことにはなりません。`;
    }
    case 'check-unverified':{
      if([401,403].includes(check?.status))return `リンク先が${status}を返し、アクセスが許可されませんでした。内容を確認できていないため、リンク切れとは判定していません。`;
      if(check?.status===429)return 'リンク先がHTTP 429を返し、アクセス回数が制限されました。内容を確認できていないため、リンク切れとは判定していません。';
      return `${status?`${status}の応答はありましたが、`:'リンク先への通信で、'}確認に必要な情報を取得できませんでした。下に記録した理由を確認してください。リンク切れと確定した結果ではありません。`;
    }
    default:return f.detail;
  }
}
function originalDetail(entry){return state.lang==='ja'&&entry.finding.detail&&ruleMap[entry.finding.rule]?`<details class="raw-detail"><summary>${escapeHtml(t('originalDetail'))}</summary><p>${escapeHtml(entry.finding.detail)}</p></details>`:'';}

let historyDbPromise;
function openHistoryDb(){
  if(historyDbPromise)return historyDbPromise;
  historyDbPromise=new Promise((resolve,reject)=>{
    if(!globalThis.indexedDB){reject(new Error('History storage unavailable'));return;}
    const request=indexedDB.open('pagegate-history',1);
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('checks'))request.result.createObjectStore('checks',{keyPath:'id'});};
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('History storage unavailable'));
    request.onblocked=()=>reject(new Error('History storage blocked'));
  });
  return historyDbPromise;
}
function cleanHistory(entries){
  return entries.filter(entry=>entry&&typeof entry.id==='string'&&typeof entry.createdAt==='string'&&validateReport(entry.report))
    .sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,10);
}
async function loadHistory(){
  try{
    const db=await openHistoryDb();
    const entries=await new Promise((resolve,reject)=>{const request=db.transaction('checks','readonly').objectStore('checks').getAll();request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
    state.history=cleanHistory([...state.history,...entries.filter(entry=>!state.history.some(current=>current.id===entry.id))]);
  }catch{state.historyPersistent=false;}
  renderHistory();updatePreviousBaseline();
}
async function rememberScan(report){
  const entry={id:globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`,createdAt:scanOf(report).finishedAt||new Date().toISOString(),report};
  state.history=cleanHistory([entry,...state.history]);renderHistory();updatePreviousBaseline();
  try{
    const db=await openHistoryDb();
    const saved=await new Promise((resolve,reject)=>{
      const transaction=db.transaction('checks','readwrite'),store=transaction.objectStore('checks');let items;
      const request=store.getAll();
      request.onsuccess=()=>{
        items=cleanHistory([entry,...request.result.filter(item=>item.id!==entry.id)]);
        const keep=new Set(items.map(item=>item.id));for(const old of request.result)if(!keep.has(old.id))store.delete(old.id);store.put(entry);
      };
      transaction.oncomplete=()=>resolve(items);
      transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);
    });
    state.history=saved;state.historyPersistent=true;
  }catch{state.historyPersistent=false;}
  renderHistory();updatePreviousBaseline();
}
function matchingPrevious(){
  let url;try{url=requireHttpUrl($('#current-url').value);}catch{return null;}
  if(state.forcedBaseline&&stripHash(state.forcedBaseline.startUrl)===url)return state.forcedBaseline;
  return scanOf(state.history.find(entry=>stripHash(scanOf(entry.report).startUrl)===url)?.report)||null;
}
function updatePreviousBaseline(){
  const previous=matchingPrevious(),row=$('#previous-baseline-row');
  row.hidden=!previous;
  const manual=$('#use-loaded-baseline').checked||!!$('#baseline-url').value.trim();
  $('#use-previous-baseline').disabled=manual;
  row.classList.toggle('muted',manual);
  $('#previous-baseline-hint').textContent=previous?t('previousChecked',{date:dateLabel(previous.finishedAt||previous.startedAt)}):'';
}
function renderHistory(){
  const panel=$('#history-panel');panel.hidden=state.mode==='static'&&!state.history.length;
  panel.innerHTML=`<div class="history-heading"><div><h2 id="history-title">${icon('clock')}${escapeHtml(t('historyTitle'))}</h2><p>${escapeHtml(t(state.historyPersistent?'historyHint':'historyTemporary'))}</p></div><span class="history-count">${number(state.history.length)} / 10</span></div>${state.history.length?`<div class="history-list">${state.history.map(entry=>{
    const report=scanOf(entry.report),errors=report.findings.filter(finding=>finding.severity==='error').length,improvements=report.findings.filter(isImprovement).length,unknown=report.coverage.unverified;
    return `<article class="history-row"><div class="history-site"><strong title="${escapeHtml(report.startUrl)}">${escapeHtml(displaySite(report.startUrl))}</strong><span>${escapeHtml(dateLabel(entry.createdAt))} · ${escapeHtml(discoveryOf(report)?t('historyCoverage',{audited:number(discoveryCounts(report).audited),found:number(discoveryCounts(report).found)}):t('pageCount',pluralValues(report.coverage.pagesFetched)))}</span></div><div class="history-status"><span class="pill ${errors?'error':improvements||!report.coverage.complete||isLegacyScan(report)?'warning':'success'}">${escapeHtml(errors?t('historyIssues',{n:number(errors)}):improvements?t('historyImprovements',pluralValues(improvements)):isLegacyScan(report)?t('legacyReportTag'):report.coverage.complete?t('historyClear'):t('coverageNotFinished'))}</span>${unknown?`<span>${escapeHtml(t('historyUnknown',{n:number(unknown)}))}</span>`:''}</div><div class="history-actions"><button class="button secondary small" type="button" data-history-open="${escapeHtml(entry.id)}">${escapeHtml(t('historyOpen'))}</button>${state.mode!=='static'?`<button class="button secondary small" type="button" data-history-whole="${escapeHtml(entry.id)}" ${state.running?'disabled':''}>${escapeHtml(t('recheckWhole'))}</button><button class="button subtle small" type="button" data-history-recheck="${escapeHtml(entry.id)}" ${state.running?'disabled':''}>${escapeHtml(t('historyRecheck'))}</button>`:''}</div></article>`;
  }).join('')}</div>`:`<p class="history-empty">${escapeHtml(t('historyEmpty'))}</p>`}`;
}
function presetBudget(name){
  const requested=SCAN_PRESETS[name]||SCAN_PRESETS.whole;
  return {maxPages:Math.min(requested.maxPages,Number($('#max-pages').max)||10000),maxChecks:Math.min(requested.maxChecks,Number($('#max-checks').max)||100000)};
}
function updateScanBudget(){
  for(const name of Object.keys(SCAN_PRESETS)){
    const budget=presetBudget(name),label=$(`[data-preset-budget="${name}"]`);
    if(label)label.textContent=t('presetBudget',{pages:number(budget.maxPages),checks:number(budget.maxChecks)});
  }
  const scope=$('#base-path').value.trim()||t('wholeOrigin');
  $('#scan-budget-note').textContent=t('scanBudgetNote',{scope,pages:number($('#max-pages').value),checks:number($('#max-checks').value)});
  $('#scope-default').textContent=t('scopeDefault',{n:number($('#max-pages').value)});
}
function selectScanPreset(name){
  $$('input[name="scan-preset"]').forEach(input=>{input.checked=input.value===name;});
  if(SCAN_PRESETS[name]){
    const budget=presetBudget(name);$('#max-pages').value=String(budget.maxPages);$('#max-checks').value=String(budget.maxChecks);
    $('#base-path').value='';state.inheritedBasePath=null;$('#discover-sitemaps').checked=true;
  }else $('#scope-options').open=true;
  updateScanBudget();
}
async function recheckScan(scan,{wholeSite=false}={}){
  if(state.running){setView('scan');notify(t('scanInProgress'));return;}
  const config=scan.config||{};
  $('#current-url').value=scan.startUrl;$('#baseline-url').value='';$('#use-loaded-baseline').checked=false;$('#use-previous-baseline').checked=!wholeSite;
  for(const [key,id,fallback] of [['maxPages','max-pages',5000],['maxChecks','max-checks',50000]]){$(`#${id}`).value=String(Math.min(Number(config[key])||fallback,Number($(`#${id}`).max)));}
  $('#check-external').checked=!!config.checkExternal;$('#allow-private').checked=state.mode==='local'&&!!config.allowPrivate;$('#respect-robots').checked=config.respectRobots!==false;$('#discover-sitemaps').checked=config.discoverSitemaps!==false;
  const inheritedPath=config.basePath&&config.basePath!=='/'?config.basePath:'';
  $('#base-path').value=inheritedPath;state.inheritedBasePath=inheritedPath||null;$('#critical-links').value=Array.isArray(config.criticalLinks)?JSON.stringify(config.criticalLinks,null,2):'';
  if(wholeSite){selectScanPreset('whole');$('#critical-links').value='';$('#check-external').checked=false;$('#respect-robots').checked=true;}
  else selectScanPreset('custom');
  state.forcedBaseline=wholeSite?null:scan;updateBaselineControl();updateScanBudget();setView('scan');await startScan();
}

function translateStatic(){
  document.documentElement.lang=state.lang;
  document.title=state.lang==='ja'?'PageGate — サイトの改善点を、URLから':'PageGate — Find your website’s next improvement';
  $$('[data-i18n]').forEach(el=>{el.textContent=t(el.dataset.i18n);});
  $$('[data-i18n-title]').forEach(el=>{el.title=t(el.dataset.i18nTitle);});
  $('[data-i18n="criticalHelp"]').textContent=`${t('criticalHelp')} ${t('contractInherit')}`;
  $('#language-button').textContent=state.lang==='ja'?'English':'日本語';
  $('#language-button').setAttribute('aria-label',state.lang==='ja'?'Switch to English':'日本語に切り替え');
  renderMode();
  updateScanBudget();
  updateBaselineControl();
}

function setView(view){
  state.view=view==='scan'?'scan':'report';
  $('#report-view').hidden=state.view!=='report';
  $('#scan-view').hidden=state.view!=='scan';
  $$('.main-nav [data-view]').forEach(button=>{const active=button.dataset.view===state.view;button.classList.toggle('active',active);button.setAttribute('aria-current',active?'page':'false');});
  window.scrollTo({top:0,behavior:'auto'});
}

function renderMode(){
  const active=state.mode!=='static',hosted=state.mode==='hosted';
  $('#mode-pill').classList.toggle('local',active);
  $('#mode-pill').innerHTML=`<i></i><span>${escapeHtml(t(hosted?'hostedMode':active?'localMode':'staticMode'))}</span>`;
  $('#static-callout').hidden=active;
  $('#static-start').hidden=active;
  $('#local-start').hidden=!active;
  $('#quick-benefits').hidden=!active;
  $('#private-address-option').hidden=hosted;
  if(hosted)$('#allow-private').checked=false;
  $('#scan-privacy').textContent=t(hosted?'hostedPrivacy':'localPrivacy');
  $('#scope-default').textContent=t('scopeDefault',{n:$('#max-pages').value});
  $$('[data-recheck-current],[data-recheck-whole]').forEach(button=>{button.hidden=!active||!state.report||state.isDemo;});
  renderHistory();
}

function notify(message,error=false){
  clearTimeout(state.toastTimer);
  const toast=$('#toast');toast.textContent=message;toast.classList.toggle('error',error);toast.hidden=false;
  state.toastTimer=setTimeout(()=>{toast.hidden=true;},3500);
}

async function copyText(text){
  try {
    if(navigator.clipboard?.writeText) await navigator.clipboard.writeText(String(text));
    else {
      const area=document.createElement('textarea');area.value=String(text);area.style.position='fixed';area.style.top='-9999px';document.body.append(area);area.select();const success=document.execCommand('copy');area.remove();if(!success)throw new Error('copy');
    }
    notify(t('copied'));
  }catch{notify(t('copyFailed'),true);}
}

function showInlineError(selector,message){const el=$(selector);el.textContent=message;el.hidden=!message;}

function validateScan(scan){
  if(!scan || typeof scan!=='object' || scan.schemaVersion!==1 || scan.kind!=='scan' || typeof scan.startUrl!=='string' || !scan.coverage || typeof scan.coverage.complete!=='boolean') return false;
  const nullableString=value=>value==null||typeof value==='string';
  const nullableNumber=value=>value==null||Number.isFinite(value);
  const position=value=>value==null||Number.isInteger(value)&&value>0;
  if(!['cancelled','pageLimitReached','checkLimitReached'].every(key=>typeof scan.coverage[key]==='boolean'))return false;
  if(!['pagesFetched','checksPerformed','skipped','unverified'].every(key=>Number.isInteger(scan.coverage[key])&&scan.coverage[key]>=0))return false;
  if(!Array.isArray(scan.coverage.notes)||!scan.coverage.notes.every(note=>typeof note==='string'))return false;
  for(const key of ['pages','checks','references','findings'])if(!Array.isArray(scan[key]))return false;
  if(['pages','checks','references','findings'].some(key=>scan[key].length>MAX_REPORT_ITEMS))return false;
  if(!scan.pages.every(p=>p && typeof p.url==='string' && nullableString(p.finalUrl) && nullableNumber(p.status) && typeof p.title==='string' && Array.isArray(p.ids) && p.ids.every(id=>typeof id==='string') && Array.isArray(p.referenceIds) && p.referenceIds.every(id=>typeof id==='string') && ['complete','truncated','unavailable','not-html'].includes(p.parseState)))return false;
  if(!scan.references.every(r=>r && typeof r.id==='string' && typeof r.sourceUrl==='string' && typeof r.targetUrl==='string' && typeof r.snippet==='string' && typeof r.text==='string' && typeof r.tag==='string' && typeof r.attribute==='string' && position(r.line) && position(r.column)))return false;
  if(!scan.checks.every(c=>c && typeof c.requestedUrl==='string' && nullableString(c.finalUrl) && nullableNumber(c.status) && nullableString(c.contentType) && nullableString(c.reason) && ['ok','broken','unverified','skipped'].includes(c.outcome) && Array.isArray(c.redirectChain) && c.redirectChain.every(hop=>hop && typeof hop.url==='string' && nullableNumber(hop.status) && nullableString(hop.location))))return false;
  return scan.findings.every(validateFinding);
}
function validateFinding(f){return !!f && typeof f==='object' && typeof f.stableKey==='string' && typeof f.rule==='string' && typeof f.targetUrl==='string' && typeof f.sourceUrl==='string' && typeof f.title==='string' && typeof f.detail==='string' && typeof f.fix==='string' && ['error','warning','info'].includes(f.severity) && Array.isArray(f.evidenceIds) && f.evidenceIds.every(id=>typeof id==='string');}
function validateReport(report){
  if(!report || report.schemaVersion!==1)return false;
  if(report.kind==='scan')return validateScan(report);
  return report.kind==='comparison' && validateScan(report.baseline) && validateScan(report.current) && report.delta && ['added','existing','resolved','notRechecked'].every(key=>Array.isArray(report.delta[key])&&report.delta[key].every(validateFinding));
}
function parseReport(text){
  if(new Blob([text]).size>MAX_IMPORT_BYTES)throw new Error(t('tooLarge'));
  let report;try{report=JSON.parse(text);}catch{throw new Error(t('invalidJson'));}
  if(!validateReport(report))throw new Error(t('invalidReport'));
  return report;
}
function setReport(report,{label='',isDemo=false,jobId=null}={}){
  state.report=report;state.label=label;state.isDemo=isDemo||report.example?.source==='fixture';state.exportJobId=jobId;state.explorer='issues';state.filter=report.kind==='comparison'?'current':'all';state.category='all';state.pageFilter='all';state.query='';state.tablePage=1;state.selectedKey=null;
  renderReport();updateBaselineControl();$$('[data-recheck-current],[data-recheck-whole]').forEach(button=>{button.hidden=state.mode==='static'||state.isDemo;});
}
function updateBaselineControl(){
  const checkbox=$('#use-loaded-baseline');checkbox.disabled=!state.report;
  if(!state.report)checkbox.checked=false;
  $('#baseline-url').disabled=checkbox.checked;
  $('#baseline-url').required=false;
  $('#loaded-baseline-hint').textContent=state.report?t('loadedBaseline',{url:currentScan().startUrl}):t('useLoadedHint');
  updatePreviousBaseline();
}

async function loadExample({showError=true}={}){
  try{
    const response=await fetch('./examples/demo.json',{cache:'no-cache'});
    if(!response.ok)throw new Error(t('loadFailed'));
    const report=parseReport(await response.text());setReport(report,{isDemo:true});return true;
  }catch(error){
    if(!state.report)renderEmptyReport(t('demoUnavailable'));
    if(showError)notify(t('demoUnavailable'),true);
    return false;
  }
}


const isImprovement = finding => ['seo','accessibility','usability'].includes(finding.category) || finding.rule.startsWith('seo-');
const findingCategory = finding => finding.rule==='check-unverified'?'unknown':['seo','accessibility','usability'].includes(finding.category)?finding.category:finding.rule.startsWith('seo-')?'seo':'links';
const categoryKey = category => ({all:'categoryAll',seo:'categorySeo',accessibility:'categoryAccessibility',usability:'categoryUsability',links:'categoryLinks',unknown:'categoryUnknown'}[category]||'categoryAll');
const findingPriority = finding => ['high','medium','low'].includes(finding.priority)?finding.priority:finding.severity==='error'?'high':finding.severity==='warning'?'medium':'low';
const findingTargetLabel = finding => t(isImprovement(finding)?'targetPage':'targetLabel');
const priorityLabel = finding => t({high:'priorityHigh',medium:'priorityMedium',low:'priorityLow'}[findingPriority(finding)]);
const guidanceLink = finding => safeUrl(finding.guideUrl)?`<p class="guidance-link">${urlLink(finding.guideUrl,t('officialGuide'),'text-link')}${icon('external')}</p>`:'';
function uiGroups(){return state.report?.kind==='comparison'?[{group:'current',findings:currentScan().findings,scan:currentScan()},...reportGroups()]:reportGroups();}
function seoPages(){
  const seen=new Set();return (currentScan()?.pages||[]).filter(page=>{const key=stripHash(page.finalUrl||page.url);if(seen.has(key))return false;seen.add(key);return true;});
}
const scanIndexes=new WeakMap();
function indexesFor(scan){
  if(scanIndexes.has(scan))return scanIndexes.get(scan);
  const refs=new Map(scan.references.map(ref=>[ref.id,ref])),requested=new Map(),final=new Map(),seoByPage=new Map();
  for(const check of scan.checks){const key=stripHash(check.requestedUrl);if(!requested.has(key))requested.set(key,check);if(check.finalUrl&&!final.has(stripHash(check.finalUrl)))final.set(stripHash(check.finalUrl),check);}
  for(const finding of scan.findings){
    if(!isImprovement(finding))continue;
    for(const key of new Set([finding.sourceUrl,finding.targetUrl,...asArray(finding.relatedPages)].filter(Boolean).map(stripHash))){if(!seoByPage.has(key))seoByPage.set(key,[]);seoByPage.get(key).push(finding);}
  }
  const result={refs,requested,final,seoByPage};scanIndexes.set(scan,result);return result;
}
function pageSeoFindings(page){
  const index=indexesFor(currentScan()).seoByPage;
  return [...new Set([...(index.get(stripHash(page.url))||[]),...(index.get(stripHash(page.finalUrl||page.url))||[])])];
}

function reportGroups(){
  if(!state.report)return [];
  if(state.report.kind==='comparison')return ['added','existing','resolved','notRechecked'].map(group=>({group,findings:state.report.delta[group],scan:['resolved','notRechecked'].includes(group)?state.report.baseline:state.report.current}));
  return [{group:'all',findings:state.report.findings,scan:state.report}];
}
function entriesForFilter(){
  const group=uiGroups().find(g=>g.group===state.filter)||uiGroups()[0];
  if(!group)return [];
  const priority={high:0,medium:1,low:2};
  const rank=f=>f.severity==='error'?0:1+priority[findingPriority(f)];
  return group.findings.map((finding,index)=>({finding,index,group:group.group,scan:group.scan,key:`${group.group}:${index}`})).sort((a,b)=>rank(a.finding)-rank(b.finding)||String(a.finding.targetUrl).localeCompare(String(b.finding.targetUrl))||a.finding.rule.localeCompare(b.finding.rule));
}

function evidenceFor(entry){
  const ids=new Set(entry.finding.evidenceIds),seen=new Set(),index=indexesFor(entry.scan);
  const references=[...ids].map(id=>index.refs.get(id)).filter(Boolean);
  const observations=asArray(entry.finding.observations).filter(ref=>ref&&typeof ref.sourceUrl==='string');
  return [...references,...observations].filter(ref=>{const key=JSON.stringify([ref.sourceUrl,ref.line,ref.column,ref.tag,ref.attribute,ref.snippet]);if(seen.has(key))return false;seen.add(key);return true;});
}

function checkFor(entry){const target=stripHash(entry.finding.targetUrl),index=indexesFor(entry.scan);return index.requested.get(target)||index.final.get(target)||null;}
function affectedPages(findings,scan){const refs=new Map(scan.references.map(ref=>[ref.id,ref]));const pages=new Set();for(const f of findings){for(const id of f.evidenceIds){const ref=refs.get(id);if(ref)pages.add(ref.sourceUrl);}if(f.sourceUrl)pages.add(f.sourceUrl);}return pages.size;}
function isLegacyScan(scan){
  const version=String(scan?.toolVersion||'').match(/^(\d+)\.(\d+)/);
  return !discoveryOf(scan)||!!version&&Number(version[1])===0&&Number(version[2])<4;
}
function hasIncompleteCoverage(){return isLegacyScan(currentScan()) || !currentScan()?.coverage.complete || (baselineOf(state.report)&&!baselineOf(state.report).coverage.complete) || (state.report?.kind==='comparison'&&state.report.delta.notRechecked.length>0);}

function verdict(){
  const scan=currentScan(),comparison=state.report.kind==='comparison',newErrors=(comparison?state.report.delta.added:scan.findings).filter(f=>f.severity==='error').length,allErrors=scan.findings.filter(f=>f.severity==='error').length;
  const improvements=scan.findings.filter(isImprovement).length;
  if(newErrors)return {tone:'error',icon:'alert',eyebrow:t('needsAttention'),title:t(comparison?'fixNew':'fixCurrent',pluralValues(newErrors)),description:t(comparison?'newVerdict':'currentVerdict')};
  if(isLegacyScan(scan))return {tone:'warning',icon:'info',eyebrow:t('reviewNeeded'),title:t('legacyCoverageTitle'),description:t('legacyCoverageVerdict')};
  if(hasIncompleteCoverage())return {tone:'warning',icon:'info',eyebrow:t('reviewNeeded'),title:t('incompleteTitle'),description:t('incompleteVerdict')};
  if(allErrors)return {tone:'warning',icon:'alert',eyebrow:t('existingEyebrow'),title:t('existingTitle'),description:t('existingVerdict',pluralValues(allErrors))};
  if(improvements)return {tone:'warning',icon:'search',eyebrow:t('reviewImprovements'),title:t('improvementTitle',pluralValues(improvements)),description:t('improvementVerdict')};
  return {tone:'success',icon:'check',eyebrow:t('checkedScope'),title:t('clearTitle'),description:t('clearVerdict')};
}


function discoveryOf(scan){const discovery=scan?.discovery;return discovery?.version===1&&Array.isArray(discovery.pages)?discovery:null;}
function renderLegacyNotice(scan){
  if(!isLegacyScan(scan))return '';
  return `<section class="legacy-report-notice" aria-label="${escapeHtml(t('legacyReportTitle'))}"><div>${icon('info')}<h2>${escapeHtml(t('legacyReportTitle'))}</h2></div><p>${escapeHtml(t('legacyReportBody',{version:scan.toolVersion||t('legacyVersionUnknown'),pages:number(scan.coverage.pagesFetched),checks:number(scan.coverage.checksPerformed)}))}</p>${state.mode!=='static'&&!state.isDemo?`<p>${escapeHtml(t('legacyReportAction'))}</p><button class="button primary" type="button" data-recheck-whole>${escapeHtml(t('recheckWhole'))}</button>`:''}</section>`;
}
function paginated(rows){
  const pages=Math.max(1,Math.ceil(rows.length/TABLE_PAGE_SIZE));
  state.tablePage=Math.min(Math.max(1,Number(state.tablePage)||1),pages);
  const offset=(state.tablePage-1)*TABLE_PAGE_SIZE;
  return {rows:rows.slice(offset,offset+TABLE_PAGE_SIZE),start:rows.length?offset+1:0,end:Math.min(offset+TABLE_PAGE_SIZE,rows.length),matched:rows.length,page:state.tablePage,pages};
}
function renderPagination(page,total=page.matched){
  return `<div class="table-pagination"><div><strong>${escapeHtml(t('tableRange',{start:number(page.start),end:number(page.end),matched:number(page.matched)}))}</strong>${total!==page.matched?`<span>${escapeHtml(t('tableFiltered',{total:number(total)}))}</span>`:''}<small>${escapeHtml(t('tableExportAll'))}</small></div>${page.pages>1?`<nav aria-label="${escapeHtml(t('tablePage',{page:number(page.page),pages:number(page.pages)}))}"><button class="button secondary small" type="button" data-table-page="${page.page-1}" ${page.page===1?'disabled':''}>${escapeHtml(t('tablePrevious'))}</button><span>${escapeHtml(t('tablePage',{page:number(page.page),pages:number(page.pages)}))}</span><button class="button secondary small" type="button" data-table-page="${page.page+1}" ${page.page===page.pages?'disabled':''}>${escapeHtml(t('tableNext'))}</button></nav>`:''}</div>`;
}
function discoveryRows(scan){return asArray(discoveryOf(scan)?.pages).filter(row=>row&&typeof row.url==='string'&&['audited','unavailable','not-html','unvisited'].includes(row.state));}
function discoveryExclusions(scan){return asArray(discoveryOf(scan)?.excluded).filter(item=>item&&typeof item.url==='string');}
function discoveryCounts(scan){
  const rows=discoveryRows(scan),count=state=>rows.filter(row=>row.state===state).length;
  return {found:rows.length,audited:count('audited'),unvisited:count('unvisited'),unavailable:count('unavailable'),other:count('not-html'),remaining:rows.filter(row=>row.state!=='audited').length,sitemaps:asArray(discoveryOf(scan)?.sitemaps).filter(item=>item?.state==='read').length};
}
function crawlScopeLabel(scan){
  try{return `${new URL(scan.effectiveOrigin||scan.startUrl).origin}${scan.config?.basePath||'/'}`;}catch{return String(scan.startUrl||'');}
}
function discoveryStateLabel(state){return t({audited:'pageStateAudited',unavailable:'pageStateUnavailable','not-html':'pageStateNotHtml',unvisited:'pageStateUnvisited'}[state]||'unverified');}
function discoverySourceLabel(source){return t({entry:'sourceEntry',link:'sourceLink',sitemap:'sourceSitemap',baseline:'sourceBaseline',contract:'sourceContract'}[source]||source);}
function discoveryReason(row){
  if(row.state==='audited')return t('auditCompleteNote');
  const reason=String(row.reason||'');
  if(reason.startsWith('robots-unavailable'))return t('reasonRobotsUnavailable');
  if(reason.startsWith('robots-'))return t('reasonRobots');
  const labels={'page-limit':'reasonPageLimit','check-limit':'reasonCheckLimit',cancelled:'reasonCancelled','not-html':'reasonNotHtml','non-html':'reasonNotHtml','html-unavailable':'reasonUnavailable','not-visited':'reasonNotVisited','redirect-outside-scope':'reasonRedirectOutside','outside-origin':'reasonOutsideOrigin','outside-path':'reasonOutsidePath','invalid-url':'reasonInvalidUrl','body-limit':'reasonTruncated',truncated:'reasonTruncated','outside-scope':'reasonOutsideScope'};
  if(labels[reason])return t(labels[reason]);
  return reason||t(row.state==='not-html'?'reasonNotHtml':'reasonUnavailable');
}
function discoveryStatusLabel(discovery){return t(discovery.status==='cancelled'?'discoveryCancelled':discovery.status==='complete'?'knownPagesProcessed':'discoveryLimited');}
function renderSiteCoverage(scan){
  const discovery=discoveryOf(scan);
  if(!discovery)return `<section class="site-coverage legacy-coverage"><h2>${icon('info')}${escapeHtml(t('discoveryUnknown'))}</h2><p>${escapeHtml(t('discoveryUnknownHint'))}</p></section>`;
  const counts=discoveryCounts(scan),tone=discovery.status==='complete'?'neutral':'warning';
  return `<section class="site-coverage" aria-labelledby="site-coverage-title"><div class="site-coverage-heading"><div><h2 id="site-coverage-title">${icon('layers')}${escapeHtml(t('siteCoverageTitle'))}</h2><p>${escapeHtml(t('siteCoverageSubtitle'))}</p></div><span class="pill ${tone}">${escapeHtml(discoveryStatusLabel(discovery))}</span></div><div class="crawl-scope"><span>${escapeHtml(t('siteScope'))}</span><code>${escapeHtml(crawlScopeLabel(scan))}</code>${scan.config?.basePath==='/'?`<small>${escapeHtml(t('wholeOrigin'))}</small>`:''}</div><div class="site-coverage-counts"><div><strong>${number(counts.found)}</strong><h3>${escapeHtml(t('discoveredPages'))}</h3><p>${escapeHtml(t('coverageDiscoveredHint'))}</p></div><div class="audited"><strong>${number(counts.audited)}</strong><h3>${escapeHtml(t('auditedPages'))}</h3><p>${escapeHtml(t('coverageAuditedHint'))}</p></div><div class="${counts.remaining?'pending':''}"><strong>${number(counts.remaining)}</strong><h3>${escapeHtml(t('remainingPages'))}</h3><p>${escapeHtml(t('remainingBreakdown',{unvisited:number(counts.unvisited),unavailable:number(counts.unavailable),other:number(counts.other)}))}</p></div></div><div class="site-coverage-footer"><div><span>${escapeHtml(t(discovery.method==='links+sitemaps'?'discoveryMethodBoth':'discoveryMethodLinks'))}</span><span>${escapeHtml(t('sitemapsRead'))}: <b>${number(counts.sitemaps)}</b></span>${discoveryExclusions(scan).length?`<button type="button" class="text-button" data-open-coverage>${escapeHtml(t('excludedUrls'))}: ${number(discoveryExclusions(scan).length)}</button>`:''}</div><div class="site-coverage-actions"><button type="button" class="button secondary small" data-show-discovery="${counts.remaining?'pending':'all'}">${escapeHtml(t(counts.remaining?'showPendingPages':'showDiscoveredPages'))}${icon('arrow')}</button><button type="button" class="icon-button" data-copy-coverage title="${escapeHtml(t('copyCoverage'))}" aria-label="${escapeHtml(t('copyCoverage'))}">${icon('copy')}</button></div></div><p class="site-coverage-note">${escapeHtml(t('coverageNoGuarantee'))}</p></section>`;
}
function renderDiscoveryFilters(scan){
  if(state.explorer!=='pages'||!discoveryOf(scan))return '';
  const counts=discoveryCounts(scan),filters=[['all','pageFilterAll',counts.found],['audited','pageFilterAudited',counts.audited],['unvisited','pageFilterUnvisited',counts.unvisited],['unavailable','pageFilterUnavailable',counts.unavailable],['not-html','pageFilterNotHtml',counts.other]];
  if(state.pageFilter==='pending')filters.splice(2,0,['pending','pageFilterPending',counts.remaining]);
  return `<div class="category-filters page-state-filters" role="group" aria-label="${escapeHtml(t('pageAuditStatus'))}">${filters.map(([value,label,count])=>`<button type="button" class="category-filter ${state.pageFilter===value?'active':''}" data-page-filter="${value}" aria-pressed="${state.pageFilter===value}">${escapeHtml(t(label))}<span>${number(count)}</span></button>`).join('')}</div>`;
}
function renderDiscoveredPages(){
  const scan=currentScan(),all=discoveryRows(scan),query=state.query.trim().toLowerCase(),pages=new Map(scan.pages.flatMap(page=>[[stripHash(page.url),page],...(page.finalUrl?[[stripHash(page.finalUrl),page]]:[])])),checks=new Map(scan.checks.map(check=>[stripHash(check.requestedUrl),check]));
  const rows=all.filter(row=>(state.pageFilter==='all'||state.pageFilter==='pending'&&row.state!=='audited'||state.pageFilter===row.state)&&(!query||[row.url,row.reason,discoveryStateLabel(row.state),...asArray(row.sources).map(discoverySourceLabel),pages.get(stripHash(row.url))?.title].join(' ').toLowerCase().includes(query)));
  const pageSet=paginated(rows);
  const table=`<thead><tr><th>${escapeHtml(t('pageTitle'))}</th><th>${escapeHtml(t('pageDiscoverySource'))}</th><th>${escapeHtml(t('pageAuditStatus'))}</th><th>${escapeHtml(t('pageAuditReason'))}</th></tr></thead><tbody>${pageSet.rows.map(row=>{
    const page=pages.get(stripHash(row.url)),check=checks.get(stripHash(row.url)),tone=row.state==='audited'?'success':row.state==='unavailable'?'warning':'neutral';
    return `<tr><td>${page?.title?`<span class="inventory-title">${escapeHtml(page.title)}</span>`:''}${urlLink(row.url,row.url,'inventory-url')}${(row.finalUrl||page?.finalUrl)&&(row.finalUrl||page?.finalUrl)!==row.url?`<span class="inventory-note">→ ${escapeHtml(row.finalUrl||page?.finalUrl)}</span>`:''}</td><td><div class="discovery-source-list">${asArray(row.sources).map(source=>`<span>${escapeHtml(discoverySourceLabel(source))}</span>`).join('')}</div></td><td><span class="pill ${tone}">${escapeHtml(discoveryStateLabel(row.state))}</span></td><td><span class="discovery-reason">${escapeHtml(discoveryReason(row))}</span>${check?.status?`<span class="inventory-note">HTTP ${escapeHtml(check.status)}</span>`:''}</td></tr>`;
  }).join('')}</tbody>`;
  $('#workbench-results').innerHTML=`<p class="page-inventory-hint">${escapeHtml(t('pageInventoryHint'))}</p><div class="inventory-wrap">${rows.length?`<table class="inventory-table discovered-pages-table">${table}</table>`:`<div class="empty-state"><div class="empty-icon">${icon('search')}</div><h3>${escapeHtml(t('noPages'))}</h3><p>${escapeHtml(t('emptySearch'))}</p></div>`}</div>${renderPagination(pageSet,all.length)}`;
}
function renderSitemapDiscovery(scan){
  const discovery=discoveryOf(scan);if(!discovery)return '';
  const excluded=discoveryExclusions(scan);
  const records=asArray(discovery.sitemaps).filter(item=>item&&typeof item.url==='string');
  const label=state=>t({read:'sitemapRead',missing:'sitemapMissing',invalid:'sitemapInvalid',blocked:'sitemapBlocked',unverified:'sitemapUnverified',skipped:'sitemapSkipped'}[state]||'unverified');
  return `<div class="sitemap-discovery"><h4>${escapeHtml(t('sitemapDetails'))}</h4>${records.length?`<ul class="sitemap-records">${records.map(item=>`<li><div>${urlLink(item.url,item.url)}<span class="pill ${item.state==='read'?'success':['invalid','blocked','unverified'].includes(item.state)?'warning':'neutral'}">${escapeHtml(label(item.state))}</span></div><p>${escapeHtml(t({robots:'sitemapSourceRobots',default:'sitemapSourceDefault',index:'sitemapSourceIndex'}[item.source]||'sitemapSource'))}${item.state==='read'?` · ${escapeHtml(t('sitemapUrlCount',pluralValues(item.urlsFound||0)))}`:''}${item.status?` · HTTP ${escapeHtml(item.status)}`:''}${item.reason?` · ${escapeHtml(item.reason)}`:''}</p></li>`).join('')}</ul>`:`<p>${escapeHtml(t(scan.config?.discoverSitemaps===false?'disabled':'sitemapMissing'))}</p>`}${excluded.length?`<div class="excluded-discovery"><h4>${escapeHtml(t('excludedUrls'))} (${number(excluded.length)})</h4><p>${escapeHtml(t('excludedUrlsHint'))}</p>${excluded.length>100?`<p>${escapeHtml(t('tableRange',{start:number(1),end:number(100),matched:number(excluded.length)}))} · ${escapeHtml(t('tableExportAll'))}</p>`:''}<ul>${excluded.slice(0,100).map(item=>`<li>${urlLink(item.url,item.url)}<span>${escapeHtml(discoveryReason(item))}</span>${item.sourceUrl?`<span>${escapeHtml(t('sitemapSource'))}: ${urlLink(item.sourceUrl,item.sourceUrl)}</span>`:''}</li>`).join('')}</ul></div>`:''}${asArray(discovery.notes).length?`<ul class="discovery-notes">${discovery.notes.map(note=>`<li>${escapeHtml(note)}</li>`).join('')}</ul>`:''}</div>`;
}

function renderReport(){
  if(!state.report){renderEmptyReport();return;}
  const scan=currentScan(),base=baselineOf(state.report),v=verdict(),cov=scan.coverage;
  const label=$('#report-label');label.hidden=false;
  label.innerHTML=state.isDemo?`<span class="demo-tag">${escapeHtml(t('demoTag'))}</span>${icon('info')}<span><strong>${escapeHtml(t('demoLabel'))}</strong> ${escapeHtml(t('demoExtra'))}</span><button type="button" data-reload-example>${escapeHtml(t('reloadExample'))}</button>`:`${icon('file')}<span>${escapeHtml(state.exportJobId||state.job?.report===state.report?t('localReport'):t('loadedFile'))}${state.label?`: <strong>${escapeHtml(state.label)}</strong>`:''} · ${escapeHtml(t('reportReadOnly'))}</span>`;
  $('#report-content').innerHTML=`
    ${renderLegacyNotice(scan)}
    ${renderSiteCoverage(scan)}
    <section class="report-summary" aria-label="${escapeHtml(t('reportTitle'))}">
      <div class="verdict-main ${v.tone}"><div class="verdict-icon">${icon(v.icon)}</div><div><div class="verdict-eyebrow">${escapeHtml(v.eyebrow)}</div><h2>${escapeHtml(v.title)}</h2><p>${escapeHtml(v.description)}</p></div></div>
      <div class="summary-metrics">${metric(cov.pagesFetched,'pagesChecked','file')}${metric(scan.findings.filter(f=>f.severity==='error').length,'confirmedErrors','alert')}${metric(scan.findings.filter(isImprovement).length,'improvements','search')}${metric(cov.unverified,'unverifiedResponses','clock')}</div>
      <div class="report-context">${base?`<div class="context-site"><span class="context-label">${escapeHtml(t('baseline'))}</span>${urlLink(base.startUrl,displaySite(base.startUrl),'context-url')}</div>${icon('arrow').replace('class="icon"','class="icon context-arrow"')}`:''}<div class="context-site"><span class="context-label">${escapeHtml(t('current'))}</span>${urlLink(scan.startUrl,displaySite(scan.startUrl),'context-url')}</div><span class="context-time">${icon('clock')}${escapeHtml(t('checked'))} ${escapeHtml(dateLabel(scan.finishedAt||scan.startedAt))}</span></div>
    </section>
    ${hasIncompleteCoverage()?`<div class="coverage-banner">${icon('info')}<span><strong>${escapeHtml(t('coverageIncomplete'))}</strong> ${escapeHtml(t('coverageIncompleteText'))}</span><button type="button" data-open-coverage>${escapeHtml(t('coverageReview'))}</button></div>`:''}
    <div class="seo-scope-bar">${icon('search')}<div><strong>${escapeHtml(scan.seoAudit?.version?t('seoScope',pluralValues(asArray(scan.seoAudit.pagesEvaluated).length)):t('seoNotChecked'))}</strong>${scan.seoAudit?.version?`<span>${escapeHtml(t('seoScopeHint'))}</span>`:''}</div>${scan.seoAudit?.version?`<button type="button" class="text-button" data-explorer="seoPages">${escapeHtml(t('seoPages'))}${icon('arrow')}</button>`:''}</div>
    <section class="report-workbench" id="report-workbench" aria-label="${escapeHtml(t('issues'))}"></section>
    ${renderCoverage(scan,base)}`;
  renderWorkbench();
}
function metric(value,label,iconName){return `<div class="metric">${icon(iconName)}<div class="metric-number">${number(value)}</div><div class="metric-label">${escapeHtml(t(label))}</div></div>`;}
function renderEmptyReport(message=''){
  $('#report-label').hidden=true;
  $('#report-content').innerHTML=`<div class="report-workbench"><div class="empty-state full"><div class="empty-icon">${icon('file')}</div><h3>${escapeHtml(t('noReport'))}</h3><p>${escapeHtml(message||t('noReportHint'))}</p><div class="start-actions"><button type="button" class="button primary" data-import>${escapeHtml(t('openReport'))}</button><button type="button" class="button secondary" data-reload-example>${escapeHtml(t('loadExample'))}</button></div></div></div>`;
}
function renderWorkbench(){
  if(!state.report)return;
  const scan=currentScan(),labels=[['issues','alert',scan.findings.length],['seoPages','search',asArray(scan.seoAudit?.pagesEvaluated).length],['pages','file',discoveryOf(scan)?discoveryRows(scan).length:scan.pages.length],['links','link',scan.checks.length]];
  const searchKey=state.explorer==='issues'?'searchIssues':state.explorer==='seoPages'?'searchSeo':state.explorer==='pages'?'searchPages':'searchLinks';
  const entries=entriesForFilter(),categoryCounts=new Map();for(const {finding} of entries){const key=findingCategory(finding);categoryCounts.set(key,(categoryCounts.get(key)||0)+1);}
  const categories=['all','seo','accessibility','usability','links','unknown'].filter(category=>category==='all'||categoryCounts.has(category)||state.category===category);
  $('#report-workbench').innerHTML=`<div class="workbench-header"><div class="section-tabs" role="tablist" aria-label="${escapeHtml(t('reportNav'))}">${labels.map(([name,iconName,count])=>`<button type="button" role="tab" aria-selected="${state.explorer===name}" class="section-tab ${state.explorer===name?'active':''}" data-explorer="${name}">${icon(iconName)}<span>${escapeHtml(t(name))}</span><span class="count">${number(count)}</span></button>`).join('')}</div></div><div class="workbench-tools">${state.explorer==='issues'?`<div class="filter-tabs" role="tablist" aria-label="${escapeHtml(t('issues'))}">${uiGroups().map(group=>`<button type="button" role="tab" aria-selected="${state.filter===group.group}" class="filter-tab ${state.filter===group.group?'active':''}" data-filter="${group.group}"><span>${escapeHtml(t(group.group==='all'?'allIssues':group.group==='current'?'currentAll':group.group))}</span><span class="filter-count">${number(group.findings.length)}</span></button>`).join('')}</div>`:`<span class="tiny-label">${escapeHtml(t(state.explorer==='seoPages'?'technicalScope':'allCount',{n:number(state.explorer==='pages'?(discoveryOf(scan)?discoveryRows(scan).length:scan.pages.length):scan.checks.length)}))}</span>`}<label class="search-field">${icon('search')}<input id="report-search" type="search" value="${escapeHtml(state.query)}" placeholder="${escapeHtml(t(searchKey))}" aria-label="${escapeHtml(t(searchKey))}"></label></div>${state.explorer==='issues'?`<div class="category-filters" role="group" aria-label="${escapeHtml(t('categoryLabel'))}">${categories.map(category=>`<button type="button" class="category-filter ${state.category===category?'active':''}" data-category="${category}" aria-pressed="${state.category===category}">${escapeHtml(t(categoryKey(category)))}<span>${number(category==='all'?entries.length:categoryCounts.get(category)||0)}</span></button>`).join('')}</div>`:''}${renderDiscoveryFilters(scan)}<div id="workbench-results"></div>`;
  renderResults();
}

function renderResults(){
  if(state.explorer==='seoPages'){renderSeoInventory();return;}
  if(state.explorer==='pages'&&discoveryOf(currentScan())){renderDiscoveredPages();return;}
  if(state.explorer!=='issues'){renderInventory();return;}
  const query=state.query.trim().toLowerCase();
  const entries=entriesForFilter().filter(entry=>(state.category==='all'||findingCategory(entry.finding)===state.category)&&(!query||[findingTitle(entry.finding),entry.finding.rule,entry.finding.targetUrl,entry.finding.sourceUrl,findingDetail(entry),entry.finding.detail,...asArray(entry.finding.relatedPages),...evidenceFor(entry).map(ref=>`${ref.sourceUrl} ${ref.text} ${ref.snippet}`)].join(' ').toLowerCase().includes(query)));
  const pageSet=paginated(entries);
  if(!pageSet.rows.some(entry=>entry.key===state.selectedKey))state.selectedKey=pageSet.rows[0]?.key||null;
  const selected=entries.find(entry=>entry.key===state.selectedKey);
  if(!entries.length){
    const title=query?'emptyIssues':state.filter==='added'?'emptyNew':state.filter==='resolved'?'emptyResolved':state.filter==='notRechecked'?'emptyUnverified':'emptyIssues';
    $('#workbench-results').innerHTML=`<div class="workbench-body"><div class="empty-state full"><div class="empty-icon">${icon(query?'search':'check')}</div><h3>${escapeHtml(t(title))}</h3><p>${escapeHtml(t(query?'emptySearch':'emptyClean'))}</p>${!query?`<button type="button" class="button ghost" data-explorer="seoPages">${escapeHtml(t('seoPages'))}${icon('arrow')}</button>`:''}</div></div>`;return;
  }
  $('#workbench-results').innerHTML=`<div class="workbench-body"><div class="issue-list" aria-label="${escapeHtml(t('queueLabel'))}"><div class="list-caption"><span>${escapeHtml(t('queueLabel'))}</span><span>${escapeHtml(t('queueCount',pluralValues(entries.length)))}</span></div>${pageSet.rows.map(renderIssueRow).join('')}</div><article class="issue-detail" id="issue-detail">${renderIssueDetail(selected)}</article></div>${renderPagination(pageSet)}`;
}

function renderIssueRow(entry){
  const f=entry.finding,refs=evidenceFor(entry),check=checkFor(entry),sourceCount=new Set([...refs.map(r=>r.sourceUrl),...asArray(f.relatedPages),f.sourceUrl].filter(Boolean)).size;
  const historical=['resolved','notRechecked'].includes(entry.group),tone=historical?entry.group:f.severity;
  return `<button type="button" class="issue-row ${entry.key===state.selectedKey?'selected':''}" data-issue-key="${entry.key}" aria-pressed="${entry.key===state.selectedKey}"><span class="issue-status ${tone}">${icon(entry.group==='resolved'?'check':entry.group==='notRechecked'?'clock':f.severity==='error'?'alert':isImprovement(f)?'search':'info')}</span><span class="issue-row-main"><span class="issue-row-head"><h3>${escapeHtml(findingTitle(f))}</h3>${icon('chevron').replace('class="icon"','class="icon row-chevron"')}</span><span class="target-path" title="${escapeHtml(f.targetUrl)}">${escapeHtml(displayPath(f.targetUrl))}</span><span class="issue-row-meta"><span class="priority-label ${findingPriority(f)}">${escapeHtml(historical?t(entry.group):priorityLabel(f))}</span><span>${icon('file')}${escapeHtml(t('pageCount',pluralValues(Math.max(sourceCount,Number(f.relatedPageCount)||0))))}</span><span class="category-label">${escapeHtml(t(categoryKey(findingCategory(f))))}</span></span></span></button>`;
}

function renderIssueDetail(entry){
  if(!entry)return '';
  const f=entry.finding,check=checkFor(entry),refs=evidenceFor(entry),historical=['resolved','notRechecked'].includes(entry.group),sourceCount=new Set([...refs.map(ref=>ref.sourceUrl),...asArray(f.relatedPages)].filter(Boolean)).size;
  return `<div class="detail-topline"><span class="pill ${entry.group==='resolved'?'success':entry.group==='notRechecked'?'neutral':f.severity==='error'?'error':f.severity==='warning'?'warning':'neutral'}">${icon(entry.group==='resolved'?'check':historical?'clock':f.severity==='error'?'alert':'info')}${escapeHtml(historical?t(entry.group):isImprovement(f)?priorityLabel(f):severityLabel(f.severity))}</span><span class="pill neutral">${escapeHtml(t(categoryKey(findingCategory(f))))}</span><span class="detail-id">${String(entry.index+1).padStart(2,'0')}</span></div>
    <h2>${escapeHtml(findingTitle(f))}</h2><p class="issue-description">${escapeHtml(findingDetail(entry))}</p>${originalDetail(entry)}
    ${historical?`<p class="historical-note">${escapeHtml(t(entry.group==='resolved'?'resolvedHint':'notRecheckedHint'))} ${escapeHtml(t('historicalEvidence'))}</p>`:''}
    <div class="fix-card">${icon('arrow')}<div><h3>${escapeHtml(t('suggestedFix'))}</h3><p>${escapeHtml(findingFix(f))}</p>${guidanceLink(f)}</div></div>
    <div class="target-box"><div class="tiny-label">${escapeHtml(findingTargetLabel(f))}</div><div class="target-url-line">${urlLink(f.targetUrl,f.targetUrl)}<button type="button" class="icon-button" data-copy-url="${escapeHtml(f.targetUrl)}" title="${escapeHtml(t('copyUrl'))}">${icon('copy')}</button></div><div class="target-meta"><span>${check?.status?`HTTP ${escapeHtml(check.status)}`:escapeHtml(t('statusUnknown'))}</span>${check?.contentType?`<span>${escapeHtml(check.contentType)}</span>`:''}${check?.reason?`<span>${escapeHtml(check.reason)}</span>`:''}<span>${escapeHtml(f.rule)}</span></div>${check?.finalUrl&&stripHash(check.finalUrl)!==stripHash(f.targetUrl)?`<p class="inventory-note">${escapeHtml(t('finalUrl'))}: ${urlLink(check.finalUrl,check.finalUrl)}</p>`:''}${renderRedirects(check)}</div>
    ${asArray(f.relatedPages).length>1?`<details class="related-pages"><summary>${escapeHtml(t('relatedPages'))} (${number(f.relatedPageCount||f.relatedPages.length)})</summary>${(f.relatedPageCount||f.relatedPages.length)>Math.min(100,f.relatedPages.length)?`<p>${escapeHtml(t('relatedPagesExcerpt',{shown:number(Math.min(100,f.relatedPages.length)),total:number(f.relatedPageCount||f.relatedPages.length)}))}</p>`:''}<ul>${f.relatedPages.slice(0,100).map(url=>`<li>${urlLink(url,url)}</li>`).join('')}</ul></details>`:''}
    <section class="evidence-section"><div class="evidence-heading"><h3>${icon('file')}${escapeHtml(t('sourceEvidence'))}${sourceCount?`<span class="pill neutral">${escapeHtml(t('pageCount',pluralValues(Math.max(sourceCount,Number(f.relatedPageCount)||0))))}</span>`:''}</h3><span>${escapeHtml(t('servedHtml'))}</span></div>${refs.length?`${refs.slice(0,100).map((ref,i)=>renderEvidence(ref,i)).join('')}${refs.length>100?`<p class="page-inventory-hint">${escapeHtml(t('evidenceExcerpt',{shown:number(100),total:number(refs.length)}))}</p>`:''}`:`<div class="no-evidence">${escapeHtml(t('noEvidence'))}${f.sourceUrl?`<p style="margin-top:7px">${urlLink(f.sourceUrl,f.sourceUrl)}</p>`:''}</div>`}</section>
    <div class="detail-actions"><button type="button" class="button primary" data-copy-brief="${entry.key}">${icon('copy')}${escapeHtml(t('copyFix'))}</button><small>${escapeHtml(t('copyFixHint'))}</small></div>`;
}

function renderEvidence(ref,index){
  const position=ref.tag==='HTTP'?t('responseHeader'):Number.isFinite(ref.line)&&ref.line>0?t('line',{n:ref.line}):t('noSourceLine');
  const label=ref.text||t(ref.tag==='head'?'htmlHead':['html','document'].includes(ref.tag)?'htmlDocument':ref.tag==='HTTP'?'responseHeader':'sourceEvidence');
  return `<details class="evidence-card" ${index===0?'open':''}><summary>${icon('chevron')}<span class="evidence-source" title="${escapeHtml(ref.sourceUrl)}">${escapeHtml(displaySite(ref.sourceUrl))}</span><span class="line-tag">${escapeHtml(position)}</span></summary><div class="evidence-card-body"><div class="evidence-info"><span class="evidence-text">${escapeHtml(label)}</span>${urlLink(ref.sourceUrl,t('openSourcePage'),'text-link')}</div><details class="html-evidence"><summary>${escapeHtml(t('showHtml'))}</summary><pre class="source-code"><code>${escapeHtml(ref.snippet)}</code></pre></details></div></details>`;
}
function renderRedirects(check){
  if(!check?.redirectChain?.length)return '';
  return `<details class="redirect-details"><summary>${escapeHtml(t('redirects'))} (${number(check.redirectChain.length)})</summary><ol class="redirect-chain">${check.redirectChain.map(hop=>`<li><b>${escapeHtml(hop.status??'—')}</b><code>${escapeHtml(hop.url)}${hop.location?` → ${escapeHtml(hop.location)}`:''}</code></li>`).join('')}</ol></details>`;
}


function renderSeoInventory(){
  const query=state.query.trim().toLowerCase(),pages=seoPages();
  const textOf=items=>asArray(items).filter(item=>item&&typeof item==='object').map(item=>String(item.text??'')).filter(Boolean);
  const rows=pages.filter(page=>!query||[page.url,page.finalUrl,page.title,...textOf(page.seo?.titleElements),...textOf(page.seo?.descriptions)].join(' ').toLowerCase().includes(query));
  if(!currentScan().seoAudit?.version){$('#workbench-results').innerHTML=`<div class="empty-state full"><div class="empty-icon">${icon('search')}</div><h3>${escapeHtml(t('seoNoPages'))}</h3><p>${escapeHtml(t('seoNoPagesHint'))}</p></div>`;return;}
  const pageSet=paginated(rows);
  const missing=`<span class="seo-missing">${escapeHtml(t('seoMissing'))}</span>`;
  const values=items=>textOf(items).map(text=>`<p>${escapeHtml(text)}</p>`).join('')||missing;
  const fact=(label,value)=>`<div class="seo-fact"><dt>${escapeHtml(t(label))}</dt><dd>${value}</dd></div>`;
  $('#workbench-results').innerHTML=`<div class="seo-inventory"><div class="seo-intro"><h3>${escapeHtml(t('seoPageIntro'))}</h3><p>${escapeHtml(t('seoPageHint'))}</p></div>${rows.length?pageSet.rows.map((page,index)=>{
    const seo=page.seo,complete=page.parseState==='complete'&&seo?.version===1,findings=pageSeoFindings(page);
    const metaRobots=asArray(seo?.robots).filter(item=>item&&typeof item==='object').map(item=>`${item.name||'robots'}: ${item.text||''}`),headers=asArray(seo?.xRobotsTag).filter(item=>typeof item==='string').map(text=>`X-Robots-Tag: ${text}`);
    const robots=[...metaRobots,...headers],noindex=seo?.indexing?.noindex===true||findings.some(f=>f.rule==='seo-noindex');
    const canonical=asArray(seo?.canonicals).filter(item=>item&&typeof item==='object').map(item=>`<p>${item.resolvedUrl?urlLink(item.resolvedUrl,item.resolvedUrl):`<span class="seo-missing">${escapeHtml(item.href||item.text||t('seoCanonicalInvalid'))}</span>`}</p>`).join('')||missing;
    const robotValue=`<span class="pill ${noindex?'warning':'neutral'}">${escapeHtml(t(noindex?'seoNoindex':'seoNoNoindex'))}</span>${robots.length?`<ul class="seo-robots-values">${robots.map(text=>`<li>${escapeHtml(text)}</li>`).join('')}</ul>`:`<p class="seo-note">${escapeHtml(t('seoNoDirective'))}</p>`}<p class="seo-note">${escapeHtml(t(noindex?'seoNoIndexHint':'seoObservedOnly'))}</p>`;
    const h1=asArray(seo?.headings).filter(item=>item?.level===1);
    return `<details class="seo-page-card" ${index===0?'open':''}><summary>${icon('chevron')}<span class="seo-page-heading"><strong>${escapeHtml(page.title||displayPath(page.url))}</strong><span>${escapeHtml(displaySite(page.finalUrl||page.url))}</span></span><span class="pill ${!complete?'neutral':findings.length?'warning':'neutral'}">${escapeHtml(!complete?t('seoNotRead'):t('seoFindingCount',pluralValues(findings.length)))}</span></summary><div class="seo-page-body"><p class="seo-page-url">${urlLink(page.finalUrl||page.url,page.finalUrl||page.url)}</p>${complete?`<dl class="seo-facts">${fact('seoTitle',values(seo.titleElements))}${fact('seoDescription',values(seo.descriptions))}${fact('seoRobots',robotValue)}${fact('seoCanonical',canonical)}${fact('seoHeading',values(h1))}</dl>${findings.length?`<button class="button secondary" type="button" data-seo-issues="${escapeHtml(page.finalUrl||page.url)}">${escapeHtml(t('seoViewFindings'))}${icon('arrow')}</button>`:`<p class="seo-note">${escapeHtml(t('seoNoFindings'))}</p>`}`:`<p class="seo-note">${escapeHtml(t('seoUnknownPage'))}</p>`}</div></details>`;
  }).join(''):`<div class="empty-state"><h3>${escapeHtml(t('noPages'))}</h3><p>${escapeHtml(t('emptySearch'))}</p></div>`}</div>${renderPagination(pageSet,pages.length)}`;
}

function renderInventory(){
  const scan=currentScan(),isPages=state.explorer==='pages',query=state.query.trim().toLowerCase(),all=isPages?scan.pages:scan.checks;
  const rows=all.filter(row=>!query||(isPages?`${row.url} ${row.finalUrl} ${row.title} ${row.status} ${row.parseState}`:`${row.requestedUrl} ${row.finalUrl} ${row.status} ${row.outcome} ${row.contentType} ${row.reason}`).toLowerCase().includes(query));
  const pageSet=paginated(rows);
  const refsByTarget=new Map();for(const ref of scan.references){const key=stripHash(ref.targetUrl);refsByTarget.set(key,(refsByTarget.get(key)||0)+1);}
  let table='';
  if(isPages){table=`<thead><tr><th>${escapeHtml(t('pageTitle'))}</th><th>${escapeHtml(t('httpStatus'))}</th><th>${escapeHtml(t('parseState'))}</th><th>${escapeHtml(t('references'))}</th><th>${escapeHtml(t('anchors'))}</th></tr></thead><tbody>${pageSet.rows.map(page=>`<tr><td><span class="inventory-title">${escapeHtml(page.title||displayPath(page.url))}</span>${urlLink(page.url,page.url,'inventory-url')}${page.finalUrl&&page.finalUrl!==page.url?`<span class="inventory-note">→ ${escapeHtml(page.finalUrl)}</span>`:''}</td><td><span class="pill ${(page.status===404||page.status===410||page.status>=500)?'error':(page.status>=200&&page.status<400)?'success':'neutral'}">${escapeHtml(page.status??'—')}</span></td><td><span class="pill ${page.parseState==='complete'?'success':'neutral'}">${escapeHtml(t(page.parseState))}</span></td><td>${number(page.referenceIds.length)}</td><td>${number(page.ids.length)}</td></tr>`).join('')}</tbody>`;}
  else{table=`<thead><tr><th>${escapeHtml(t('destinationHeader'))}</th><th>${escapeHtml(t('httpStatus'))}</th><th>${escapeHtml(t('resultHeader'))}</th><th>${escapeHtml(t('typeHeader'))}</th></tr></thead><tbody>${pageSet.rows.map(check=>`<tr><td>${urlLink(check.requestedUrl,check.requestedUrl,'inventory-url')}${check.finalUrl&&check.finalUrl!==check.requestedUrl?`<p class="inventory-note">→ ${escapeHtml(check.finalUrl)}</p>`:''}<p class="inventory-note">${escapeHtml(t('refCount',pluralValues(refsByTarget.get(stripHash(check.requestedUrl))||0)))}${check.reason?` · ${escapeHtml(check.reason)}`:''}</p>${renderRedirects(check)}</td><td><span class="pill ${check.outcome==='broken'?'error':check.outcome==='ok'?'success':'neutral'}">${escapeHtml(check.status??'—')}</span></td><td><span class="pill ${check.outcome==='broken'?'error':check.outcome==='ok'?'success':check.outcome==='unverified'?'warning':'neutral'}">${escapeHtml(t(check.outcome==='unverified'?'unverifiedResult':check.outcome))}</span></td><td>${escapeHtml(check.contentType?.split(';')[0]||'—')}</td></tr>`).join('')}</tbody>`;}
  $('#workbench-results').innerHTML=`${!isPages?`<p class="page-inventory-hint">${escapeHtml(t('httpOnlyHint'))}</p>`:''}<div class="inventory-wrap">${rows.length?`<table class="inventory-table">${table}</table>`:`<div class="empty-state"><div class="empty-icon">${icon('search')}</div><h3>${escapeHtml(t(isPages?'noPages':'noLinks'))}</h3><p>${escapeHtml(t('emptySearch'))}</p></div>`}</div>${renderPagination(pageSet,all.length)}`;
}
function renderCoverage(scan,base){
  const c=scan.coverage,config=scan.config||{},notes=[...asArray(c.notes).map(String)];
  if(c.cancelled)notes.unshift(t('cancelled'));if(c.pageLimitReached)notes.unshift(t('pageLimitHit'));if(c.checkLimitReached)notes.unshift(t('checkLimitHit'));if(base&&!base.coverage.complete)notes.push(t('previousCoverage'));
  const fields=[[t('startUrl'),scan.startUrl],[t('scopePath'),config.basePath||'/'],[t('pagesLimit'),`${number(c.pagesFetched)} / ${number(config.maxPages||500)}`],[t('checksLimit'),`${number(c.checksPerformed)} / ${number(config.maxChecks||3000)}`],[t('sitemapEnabled'),t(config.discoverSitemaps!==false?'enabled':'disabled')],[t('externalChecks'),t(config.checkExternal?'enabled':'disabled')],[t('robotsRespected'),t(config.respectRobots!==false?'respected':'notRespected')],[t('skippedCount'),number(c.skipped)],[t('unverified'),number(c.unverified)]];
  const baseNotes=base?[...asArray(base.coverage.notes)]:[];
  if(base?.coverage.cancelled)baseNotes.unshift(t('cancelled'));if(base?.coverage.pageLimitReached)baseNotes.unshift(t('pageLimitHit'));if(base?.coverage.checkLimitReached)baseNotes.unshift(t('checkLimitHit'));
  const baselineBlock=base?`<div class="baseline-coverage"><h4>${escapeHtml(t('baselineCoverage'))} <span class="pill ${base.coverage.complete?'success':'warning'}">${escapeHtml(t(base.coverage.complete?'coverageFinished':'coverageNotFinished'))}</span></h4><p>${escapeHtml(base.startUrl)}</p><p>${escapeHtml(t('pagesChecked'))}: ${number(base.coverage.pagesFetched)} · ${escapeHtml(t('destinations'))}: ${number(base.coverage.checksPerformed)} · ${escapeHtml(t('unverified'))}: ${number(base.coverage.unverified)}</p><ul>${baseNotes.map(note=>`<li>${escapeHtml(note)}</li>`).join('')}</ul></div>`:'';
  return `<details class="coverage-details" id="coverage-details"><summary>${icon('info')}<span>${escapeHtml(t('coverageDetailsTitle'))}</span><span class="coverage-summary-note">${escapeHtml(t('coverageShort'))}</span>${icon('chevron').replace('class="icon"','class="icon chevron"')}</summary><div class="coverage-content"><div><h4>${escapeHtml(t(base?'currentCoverage':'scopeDetails'))} <span class="pill ${c.complete?'success':'warning'}">${escapeHtml(t(c.complete?'coverageFinished':'coverageNotFinished'))}</span></h4><dl>${fields.map(([name,value])=>`<dt>${escapeHtml(name)}</dt><dd style="overflow-wrap:anywhere;max-width:310px;text-align:right">${escapeHtml(value)}</dd>`).join('')}</dl></div><div><h4>${escapeHtml(t('coverageNotes'))}</h4><ul>${notes.length?notes.map(note=>`<li>${escapeHtml(note)}</li>`).join(''):`<li>${escapeHtml(t('noCoverageNotes'))}</li>`}</ul></div>${baselineBlock}${renderSitemapDiscovery(scan)}<p class="scope-note">${escapeHtml(t('coverageDisclaimer'))}</p></div></details>`;
}

function openImport(){showInlineError('#import-error','');$('#report-paste').value='';$('#report-file').value='';$('#import-dialog').showModal();}
function closeImport(){$('#import-dialog').close();}
async function importFile(file){
  if(!file)return;
  try{if(file.size>MAX_IMPORT_BYTES)throw new Error(t('tooLarge'));const report=parseReport(await file.text());setReport(report,{label:file.name});closeImport();setView('report');notify(t('reportLoaded'));}catch(error){showInlineError('#import-error',error.message||t('loadFailed'));}
}
function importPasted(){
  try{const text=$('#report-paste').value.trim();if(!text)throw new Error(t('pasteEmpty'));setReport(parseReport(text));closeImport();setView('report');notify(t('reportLoaded'));}catch(error){showInlineError('#import-error',error.message||t('loadFailed'));}
}

function requireHttpUrl(text){
  let value=String(text).trim();
  if(value.startsWith('//'))value=`https:${value}`;
  else if(!/^[a-z][a-z\d+.-]*:/i.test(value)||/^[^/:?#]+:\d+(?:[/?#]|$)/.test(value))value=`https://${value}`;
  let url;try{url=new URL(value);}catch{throw new Error(t('urlInvalid'));}
  if(!['http:','https:'].includes(url.protocol))throw new Error(t('urlInvalid'));
  if(url.username||url.password)throw new Error(t('urlCredentials'));
  url.hash='';return url.href;
}
function readScanConfig(){
  const startUrl=requireHttpUrl($('#current-url').value.trim());let criticalLinks=[];const rules=$('#critical-links').value.trim();
  if(rules){try{criticalLinks=JSON.parse(rules);}catch{throw new Error(t('criticalInvalid'));}if(!Array.isArray(criticalLinks)||!criticalLinks.every(r=>r&&typeof r.id==='string'&&typeof r.label==='string'&&typeof r.sourcePath==='string'&&typeof r.destination==='string'&&(r.minOccurrences==null||Number.isInteger(r.minOccurrences)&&r.minOccurrences>0)))throw new Error(t('criticalInvalid'));}
  const config={startUrl,maxPages:Number($('#max-pages').value),maxChecks:Number($('#max-checks').value),concurrency:4,timeoutMs:8000,checkExternal:$('#check-external').checked,allowPrivate:$('#allow-private').checked,respectRobots:$('#respect-robots').checked,discoverSitemaps:$('#discover-sitemaps').checked};
  if(rules)config.criticalLinks=criticalLinks;
  const basePath=$('#base-path').value.trim();config.basePath=basePath||'/';
  let baseline=null;
  if($('#use-loaded-baseline').checked){if(!state.report)throw new Error(t('noBaseline'));baseline=currentScan();}
  else if($('#baseline-url').value.trim()){baseline={...config,startUrl:requireHttpUrl($('#baseline-url').value.trim())};if(basePath)delete baseline.basePath;else baseline.basePath='/';}
  else if($('#use-previous-baseline').checked)baseline=matchingPrevious();
  if(state.mode==='hosted')config.allowPrivate=false;
  return {current:config,baseline};
}
async function apiRequest(path,options={}){
  let response;try{response=await fetch(`./api/${path}`,options);}catch{throw new Error(t('connectionFailed'));}
  let body;try{body=await response.json();}catch{throw new Error(t('requestFailed',{status:response.status}));}
  if(!response.ok)throw new Error(body.error||t('requestFailed',{status:response.status}));
  return body;
}
async function startScan(event){
  event?.preventDefault();if(state.mode==='static'){notify(t('scanUnavailable'),true);return;}if(state.running){notify(t('scanInProgress'),true);return;}
  showInlineError('#scan-error','');
  try{
    const payload=readScanConfig();$('#current-url').value=payload.current.startUrl;
    state.running=true;state.cancelling=false;state.jobId=null;state.job={state:'running',phase:'starting',progress:{}};$('#start-button').disabled=true;renderHistory();renderProgress();setView('scan');$('#progress-panel').scrollIntoView({behavior:'smooth',block:'nearest'});
    if(state.mode==='hosted'){
      const controller=new AbortController();state.hostedController=controller;
      const {runHostedCheck}=await import('./runner.js');
      const report=await runHostedCheck(payload,{signal:controller.signal,onProgress:progress=>{state.job={state:'running',phase:progress.phase,progress};renderProgress();}});
      if(!validateReport(report))throw new Error(t('invalidReport'));
      const cancelled=controller.signal.aborted;
      state.job={...state.job,state:cancelled?'cancelled':'done',report};state.running=false;state.cancelling=false;state.hostedController=null;$('#start-button').disabled=false;
      finishScan(report,{cancelled});renderProgress();return;
    }
    const job=await apiRequest('jobs',{method:'POST',headers:{'Content-Type':'application/json','X-PageGate-Token':state.token},body:JSON.stringify(payload)});
    if(!job.id)throw new Error(t('requestFailed',{status:'invalid job'}));
    state.jobId=job.id;if(state.cancelling){state.cancelling=false;await cancelScan();}const generation=++state.pollGeneration;pollJob(job.id,generation);
  }catch(error){state.running=false;state.cancelling=false;state.hostedController=null;state.job={state:'error',progress:state.job?.progress||{},error:error.message||t('runFailed')};$('#start-button').disabled=false;showInlineError('#scan-error',state.job.error);renderHistory();renderProgress();}
}
function finishScan(report,{jobId=null,cancelled=false}={}){
  state.forcedBaseline=null;setReport(report,{jobId});void rememberScan(report);setView('report');notify(t(cancelled?'scanCancelled':'scanDone'));renderHistory();
}
async function pollJob(id,generation){
  let failures=0;
  while(state.running&&generation===state.pollGeneration){
    try{
      const job=await apiRequest(`jobs/${encodeURIComponent(id)}`);if(generation!==state.pollGeneration)return;failures=0;state.job=job;renderProgress();
      if(['done','cancelled','error'].includes(job.state)){
        if(job.report&&!validateReport(job.report))throw new Error(t('invalidReport'));
        state.running=false;state.cancelling=false;$('#start-button').disabled=false;
        if(job.report)finishScan(job.report,{jobId:id,cancelled:job.state==='cancelled'});
        if(job.error)showInlineError('#scan-error',job.error);
        renderHistory();renderProgress();return;
      }
    }catch(error){
      failures++;if(failures>=3){state.running=false;state.cancelling=false;$('#start-button').disabled=false;state.job={...state.job,state:'error',error:error.message};showInlineError('#scan-error',error.message);renderHistory();renderProgress();return;}
    }
    await new Promise(resolve=>setTimeout(resolve,800));
  }
}
async function cancelScan(){
  if(!state.running||state.cancelling)return;
  state.cancelling=true;renderProgress();
  if(state.mode==='hosted'){state.hostedController?.abort();return;}
  if(!state.jobId)return;
  try{await apiRequest(`jobs/${encodeURIComponent(state.jobId)}/cancel`,{method:'POST',headers:{'Content-Type':'application/json','X-PageGate-Token':state.token},body:'{}'});}catch(error){state.cancelling=false;notify(error.message||t('cancelFailed'),true);renderProgress();}
}
function renderProgress(){
  $('#scan-form').setAttribute('aria-busy',String(state.running));
  const panel=$('#progress-panel');if(!state.job||!state.running&&['done','cancelled'].includes(state.job.state)){panel.hidden=true;return;}panel.hidden=false;
  const job=state.job,p=job.progress||{},phase=job.phase||p.phase,stage=p.stage||(!['baseline','current'].includes(p.phase)?p.phase:'');
  const progressUrl=p.url||scanOf(job.report)?.startUrl||(state.running?t('waitingPage'):'');
  const title=job.state==='done'?t('scanDone'):job.state==='cancelled'?t('scanCancelled'):job.state==='error'?t('scanFailed'):phase==='baseline'?t('scanBaseline'):phase==='starting'?t('scanStarting'):stage==='discovering'?t('discoveryWorking'):t('scanCurrent');
  const count=value=>Number.isInteger(value)&&value>=0?number(value):'—';
  panel.innerHTML=`<div class="progress-heading">${state.running?'<span class="spinner"></span>':`<span class="pill ${job.state==='error'?'error':job.state==='cancelled'?'warning':'success'}">${icon(job.state==='error'?'alert':job.state==='cancelled'?'clock':'check')}</span>`}<div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(job.state==='cancelled'?t('cancelledHint'):job.state==='done'?t('scanDone'):t('progressScopeHint'))}</p></div>${state.running?`<button class="button danger small" type="button" data-cancel ${state.cancelling?'disabled':''}>${icon('stop')}${escapeHtml(t(state.cancelling?'cancelling':'cancelCheck'))}</button>`:job.report?`<button class="button secondary small" type="button" data-view="report">${escapeHtml(t('viewResults'))}</button>`:''}</div><div class="progress-stats discovery-progress-stats"><div><strong>${count(p.discoveredPages)}</strong><span>${escapeHtml(t('progressDiscovered'))}</span></div><div><strong>${count(p.auditedPages)}</strong><span>${escapeHtml(t('progressAudited'))}</span></div><div><strong>${count(p.checks)}</strong><span>${escapeHtml(t('progressRequests'))}</span></div></div>${state.running?`<div class="discovery-progress-stage"><span>${icon(stage==='discovering'?'search':'file')}${escapeHtml(t(stage==='discovering'?'discoveryStage':'auditStage'))}</span><span>${escapeHtml(t('progressSitemaps'))}: <b>${count(p.sitemapsRead)}</b></span></div>`:''}${progressUrl?`<div class="progress-url">${escapeHtml(progressUrl)}</div>`:''}${job.error?`<p class="progress-note">${escapeHtml(job.error)}</p>`:''}${state.running?'<div class="progress-indicator"></div>':''}`;
}

function markdownSafe(value){return String(value??'').replace(/([\\`*_{}\[\]<>])/g,'\\$1').replace(/\r?\n/g,' ');}
function codeFence(source){const runs=String(source??'').match(/`+/g)||[];const fence='`'.repeat(Math.max(3,...runs.map(run=>run.length+1)));return `${fence}html\n${source}\n${fence}`;}

function coverageMarkdown(scan,{inventory='none'}={}){
  const discovery=discoveryOf(scan);
  let text=`## ${t('siteCoverageTitle')}\n\n${t('siteScope')}: ${markdownSafe(crawlScopeLabel(scan))}\n\n`;
  if(!discovery)return text+`${t('discoveryUnknownHint')}\n`;
  const counts=discoveryCounts(scan);
  text+=`${discoveryStatusLabel(discovery)}\n\n- ${t('discoveredPages')}: ${counts.found}\n- ${t('auditedPages')}: ${counts.audited}\n- ${t('remainingPages')}: ${counts.remaining}\n- ${t('remainingBreakdown',{unvisited:counts.unvisited,unavailable:counts.unavailable,other:counts.other})}\n- ${t('sitemapsRead')}: ${counts.sitemaps}\n- ${t('excludedUrls')}: ${discoveryExclusions(scan).length}\n\n${t('coverageNoGuarantee')}\n`;
  if(inventory!=='none'){
    const rows=discoveryRows(scan).filter(row=>inventory!=='pending'||row.state!=='audited');
    text+=`\n### ${t(inventory==='pending'?'showPendingPages':'showDiscoveredPages')} (${rows.length})\n\n`;
    for(const row of rows)text+=`- ${markdownSafe(row.url)} — ${discoveryStateLabel(row.state)}; ${markdownSafe(discoveryReason(row))}; ${asArray(row.sources).map(source=>markdownSafe(discoverySourceLabel(source))).join(', ')}\n`;
    if(!rows.length)text+=`${t('noFindings')}\n`;
    text+=`\n### ${t('sitemapDetails')}\n\n`;
    for(const item of asArray(discovery.sitemaps).filter(item=>item&&typeof item.url==='string'))text+=`- ${markdownSafe(item.url)} — ${markdownSafe(item.state)}${item.reason?`: ${markdownSafe(item.reason)}`:''}\n`;
  }
  if(inventory!=='none'&&discoveryExclusions(scan).length){text+=`\n### ${t('excludedUrls')}\n\n${t('excludedUrlsHint')}\n\n`;for(const item of discoveryExclusions(scan))text+=`- ${markdownSafe(item.url)} — ${markdownSafe(discoveryReason(item))}${item.sourceUrl?`; ${t('sitemapSource')}: ${markdownSafe(item.sourceUrl)}`:''}\n`;}
  for(const note of asArray(discovery.notes))text+=`\n- ${markdownSafe(note)}\n`;
  return text;
}
function coverageExportHtml(scan){
  const discovery=discoveryOf(scan);
  if(!discovery)return `<section><h2>${escapeHtml(t('siteCoverageTitle'))}</h2><p>${escapeHtml(t('discoveryUnknownHint'))}</p></section>`;
  const counts=discoveryCounts(scan);
  return `<section><h2>${escapeHtml(t('siteCoverageTitle'))}</h2><p>${escapeHtml(discoveryStatusLabel(discovery))}</p><dl><dt>${escapeHtml(t('siteScope'))}</dt><dd>${escapeHtml(crawlScopeLabel(scan))}</dd><dt>${escapeHtml(t('discoveredPages'))}</dt><dd>${number(counts.found)}</dd><dt>${escapeHtml(t('auditedPages'))}</dt><dd>${number(counts.audited)}</dd><dt>${escapeHtml(t('remainingPages'))}</dt><dd>${number(counts.remaining)} (${escapeHtml(t('remainingBreakdown',{unvisited:counts.unvisited,unavailable:counts.unavailable,other:counts.other}))})</dd><dt>${escapeHtml(t('sitemapsRead'))}</dt><dd>${number(counts.sitemaps)}</dd></dl><p>${escapeHtml(t('coverageNoGuarantee'))}</p><h3>${escapeHtml(t('showDiscoveredPages'))}</h3><table><thead><tr><th>URL</th><th>${escapeHtml(t('pageAuditStatus'))}</th><th>${escapeHtml(t('pageAuditReason'))}</th><th>${escapeHtml(t('pageDiscoverySource'))}</th></tr></thead><tbody>${discoveryRows(scan).map(row=>`<tr><td>${urlLink(row.url,row.url)}</td><td>${escapeHtml(discoveryStateLabel(row.state))}</td><td>${escapeHtml(discoveryReason(row))}</td><td>${asArray(row.sources).map(source=>escapeHtml(discoverySourceLabel(source))).join(' / ')}</td></tr>`).join('')}</tbody></table>${renderSitemapDiscovery(scan)}</section>`;
}

function fixBrief(entry,{includeCoverage=true}={}){
  const f=entry.finding,check=checkFor(entry),refs=evidenceFor(entry);let text=`## ${markdownSafe(findingTitle(f))}\n\n${markdownSafe(findingDetail(entry))}\n\n- ${t('briefRule')}: ${markdownSafe(f.rule)}\n- ${t('briefSeverity')}: ${severityLabel(f.severity)}\n- ${findingTargetLabel(f)}: ${markdownSafe(f.targetUrl)}\n- HTTP: ${check?.status??t('statusUnknown')}\n`;
  if(check?.finalUrl)text+=`- ${t('finalUrl')}: ${markdownSafe(check.finalUrl)}\n`;
  if(check?.reason)text+=`- ${t('responseReason')}: ${markdownSafe(check.reason)}\n`;
  text+=`\n- ${t('priorityLabel')}: ${priorityLabel(f)}\n\n### ${t('briefNext')}\n\n${markdownSafe(findingFix(f))}\n`;
  if(safeUrl(f.guideUrl))text+=`\n${t('guideLabel')}: ${markdownSafe(f.guideUrl)}\n`;
  if(asArray(f.relatedPages).length>1)text+=`\n### ${t('relatedPages')}\n\n${f.relatedPages.map(url=>`- ${markdownSafe(url)}`).join('\n')}\n`;
  if(['resolved','notRechecked'].includes(entry.group))text+=`\n${t('historicalEvidence')}\n`;
  for(const ref of refs)text+=`\n### ${t('briefEvidence')}\n\n${t('briefSource')}: ${markdownSafe(ref.sourceUrl)}\n\n${Number.isFinite(ref.line)&&ref.line>0?t('line',{n:ref.line}):t('noSourceLine')} · ${t('servedHtml')}\n\n${codeFence(ref.snippet)}\n`;
  if(!refs.length)text+=`\n${t('noEvidence')}\n${f.sourceUrl?`${t('briefSource')}: ${markdownSafe(f.sourceUrl)}\n`:''}`;
  if(includeCoverage)text+=`\n${coverageMarkdown(entry.scan)}`;
  return text;
}
function makeMarkdown(){
  const scan=currentScan(),v=verdict();let text=`# ${t('htmlExportTitle')}\n\n**${markdownSafe(v.title)}**\n\n${markdownSafe(v.description)}\n\n${t('current')}: ${markdownSafe(scan.startUrl)}\n`;
  if(baselineOf(state.report))text+=`${t('baseline')}: ${markdownSafe(baselineOf(state.report).startUrl)}\n`;
  text+=`${t('briefGenerated')}: ${markdownSafe(scan.finishedAt||scan.startedAt)}\n\n## ${t('briefCoverage')}\n\n${hasIncompleteCoverage()?t('briefIncomplete'):t('briefComplete')}\n\n- ${t('pagesChecked')}: ${scan.coverage.pagesFetched}\n- ${t('destinations')}: ${scan.coverage.checksPerformed}\n- ${t('unverified')}: ${scan.coverage.unverified}\n\n${t('coverageDisclaimer')}\n`;
  if(state.isDemo)text+=`\n> ${t('demoLabel')} ${t('demoExtra')}\n`;
  for(const [label,report] of [[t('currentCoverage'),scan],[t('baselineCoverage'),baselineOf(state.report)]]){
    if(!report)continue;const coverage=report.coverage;
    text+=`\n### ${label}: ${t(coverage.complete?'coverageFinished':'coverageNotFinished')}\n\n${markdownSafe(report.startUrl)}\n\n- ${t('pagesChecked')}: ${coverage.pagesFetched}\n- ${t('destinations')}: ${coverage.checksPerformed}\n- ${t('unverified')}: ${coverage.unverified}\n`;
    if(coverage.cancelled)text+=`- ${t('cancelled')}\n`;if(coverage.pageLimitReached)text+=`- ${t('pageLimitHit')}\n`;if(coverage.checkLimitReached)text+=`- ${t('checkLimitHit')}\n`;
    for(const note of asArray(coverage.notes))text+=`- ${markdownSafe(note)}\n`;
  }
  text+=`\n${coverageMarkdown(scan,{inventory:'all'})}\n`;
  for(const group of reportGroups()){text+=`\n# ${t(group.group==='all'?'allIssues':group.group)} (${group.findings.length})\n\n`;if(!group.findings.length)text+=`${t('noFindings')}\n`;for(let index=0;index<group.findings.length;index++)text+=fixBrief({finding:group.findings[index],scan:group.scan,group:group.group,index},{includeCoverage:false})+'\n';}
  return text;
}
function makeHtml(){
  const scan=currentScan(),v=verdict();const groups=reportGroups().map(group=>`<section><h2>${escapeHtml(t(group.group==='all'?'allIssues':group.group))} <small>${number(group.findings.length)}</small></h2>${group.findings.length?group.findings.map((f,index)=>{const entry={finding:f,scan:group.scan,group:group.group,index},check=checkFor(entry);return `<article><span class="badge">${escapeHtml(isImprovement(f)?priorityLabel(f):severityLabel(f.severity))} · ${escapeHtml(f.rule)}</span><h3>${escapeHtml(findingTitle(f))}</h3><p>${escapeHtml(findingDetail(entry))}</p>${originalDetail(entry)}<dl><dt>${escapeHtml(findingTargetLabel(f))}</dt><dd>${urlLink(f.targetUrl,f.targetUrl)}</dd><dt>HTTP</dt><dd>${escapeHtml(check?.status??t('statusUnknown'))}</dd></dl>${check?.reason?`<p>${escapeHtml(t('responseReason'))}: ${escapeHtml(check.reason)}</p>`:''}${renderRedirects(check)}<div class="fix"><b>${escapeHtml(t('suggestedFix'))}</b><p>${escapeHtml(findingFix(f))}</p>${guidanceLink(f)}</div>${['resolved','notRechecked'].includes(group.group)?`<p>${escapeHtml(t('historicalEvidence'))}</p>`:''}${evidenceFor(entry).map(ref=>`<h4>${escapeHtml(t('sourceEvidence'))}</h4><p>${urlLink(ref.sourceUrl,ref.sourceUrl)} · ${escapeHtml(Number.isFinite(ref.line)&&ref.line>0?t('line',{n:ref.line}):t('noSourceLine'))}</p><pre><code>${escapeHtml(ref.snippet)}</code></pre>`).join('')}</article>`;}).join(''):`<p>${escapeHtml(t('noFindings'))}</p>`}</section>`).join('');
  const coverageBlocks=[[t('currentCoverage'),scan],[t('baselineCoverage'),baselineOf(state.report)]].filter(([,report])=>report).map(([label,report])=>`<section><h2>${escapeHtml(label)} <small>${escapeHtml(t(report.coverage.complete?'coverageFinished':'coverageNotFinished'))}</small></h2><p>${escapeHtml(report.startUrl)}</p><p>${escapeHtml(t('pagesChecked'))}: ${number(report.coverage.pagesFetched)} · ${escapeHtml(t('destinations'))}: ${number(report.coverage.checksPerformed)} · ${escapeHtml(t('unverified'))}: ${number(report.coverage.unverified)}</p><ul>${report.coverage.cancelled?`<li>${escapeHtml(t('cancelled'))}</li>`:''}${report.coverage.pageLimitReached?`<li>${escapeHtml(t('pageLimitHit'))}</li>`:''}${report.coverage.checkLimitReached?`<li>${escapeHtml(t('checkLimitHit'))}</li>`:''}${asArray(report.coverage.notes).map(note=>`<li>${escapeHtml(note)}</li>`).join('')}</ul></section>`).join('');
  return `<!doctype html><html lang="${state.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><title>${escapeHtml(t('htmlExportTitle'))}</title><style>body{font:16px/1.65 system-ui,sans-serif;color:#1d2943;background:#f4f5f9;margin:0}main{max-width:1000px;margin:auto;padding:36px 24px}header,section{background:white;border:1px solid #e0e4ed;border-radius:12px;padding:26px;margin-bottom:20px}header{border-top:5px solid #5658df}h1{font-size:30px;letter-spacing:-1px;margin:0 0 12px}h2{font-size:22px;margin:0 0 15px}h3{font-size:18px;margin:9px 0}h4{font-size:12px;margin:19px 0 6px}p{margin:8px 0;color:#6c7890}a{color:#5257c8;overflow-wrap:anywhere}article{padding:20px 0;border-top:1px solid #e9ecf3}article:first-of-type{border-top:0}pre{background:#1c253b;color:#d3daf5;padding:16px;border-radius:7px;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.7 monospace}dl{display:grid;grid-template-columns:120px 1fr;gap:8px}dt{color:#8a94a7;font-size:12px}dd{margin:0;overflow-wrap:anywhere}small{font-size:12px;color:#939caf}table{width:100%;border-collapse:collapse;font-size:12px}td,th{text-align:left;padding:10px 7px;border-bottom:1px solid #e9ecf3;overflow-wrap:anywhere}th{font-size:12px;color:#8994a8}.badge{background:#eef0fb;padding:4px 7px;border-radius:4px;color:#6a7196;font-size:12px}.fix{background:#f0f1fc;border-radius:7px;padding:13px 15px;margin:14px 0}.fix b{font-size:12px}.fixture{background:#fff4dd;padding:9px 12px;border-radius:6px}.muted{color:#8791a4}details{margin-top:10px}.redirect-chain{padding-left:15px}.redirect-chain code{font-size:12px;overflow-wrap:anywhere}.redirect-chain b{margin-right:8px}@media(max-width:600px){main{padding:15px}header,section{padding:18px}dl{grid-template-columns:1fr;gap:3px}h1{font-size:25px}}@media print{body{background:white}header,section{border:0;padding:10px 0}article{break-inside:avoid}a{color:inherit}}</style></head><body><main><header><span class="badge">PAGEGATE · ${escapeHtml(t('brandSub'))}</span><h1>${escapeHtml(v.title)}</h1><p>${escapeHtml(v.description)}</p>${state.isDemo?`<p class="fixture">${escapeHtml(t('demoLabel'))} ${escapeHtml(t('demoExtra'))}</p>`:''}<dl>${baselineOf(state.report)?`<dt>${escapeHtml(t('baseline'))}</dt><dd>${urlLink(baselineOf(state.report).startUrl,baselineOf(state.report).startUrl)}</dd>`:''}<dt>${escapeHtml(t('current'))}</dt><dd>${urlLink(scan.startUrl,scan.startUrl)}</dd><dt>${escapeHtml(t('briefGenerated'))}</dt><dd>${escapeHtml(scan.finishedAt||scan.startedAt)}</dd><dt>${escapeHtml(t('pagesChecked'))}</dt><dd>${number(scan.coverage.pagesFetched)}</dd><dt>${escapeHtml(t('destinations'))}</dt><dd>${number(scan.coverage.checksPerformed)}</dd></dl><p><b>${escapeHtml(hasIncompleteCoverage()?t('briefIncomplete'):t('briefComplete'))}</b></p><p class="muted">${escapeHtml(t('coverageDisclaimer'))}</p></header>${coverageExportHtml(scan)}${coverageBlocks}${groups}<section><h2>${escapeHtml(t('pages'))}</h2><table><thead><tr><th>${escapeHtml(t('pageTitle'))}</th><th>HTTP</th><th>${escapeHtml(t('parseState'))}</th></tr></thead><tbody>${scan.pages.map(p=>`<tr><td>${escapeHtml(p.title||'')}<br>${urlLink(p.url,p.url)}</td><td>${escapeHtml(p.status??'—')}</td><td>${escapeHtml(t(p.parseState))}</td></tr>`).join('')}</tbody></table></section><section><h2>${escapeHtml(t('links'))}</h2><table><thead><tr><th>${escapeHtml(t('destinationHeader'))}</th><th>HTTP</th><th>${escapeHtml(t('resultHeader'))}</th></tr></thead><tbody>${scan.checks.map(c=>`<tr><td>${urlLink(c.requestedUrl,c.requestedUrl)}${c.reason?`<br>${escapeHtml(c.reason)}`:''}</td><td>${escapeHtml(c.status??'—')}</td><td>${escapeHtml(t(c.outcome==='unverified'?'unverifiedResult':c.outcome))}</td></tr>`).join('')}</tbody></table></section><p class="muted">PageGate ${escapeHtml(scan.toolVersion||'0.1.0')} · ${escapeHtml(t('reportReadOnly'))}</p></main></body></html>`;
}
function saveBlob(blob,name){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function exportReport(format){
  $('#export-menu').open=false;if(!state.report){notify(t('noExport'),true);return;}
  const extension=format==='markdown'?'md':format;
  try{
    if(state.mode==='local'&&state.exportJobId){const response=await fetch(`./api/jobs/${encodeURIComponent(state.exportJobId)}/export?format=${encodeURIComponent(format)}&lang=${encodeURIComponent(state.lang)}`);if(!response.ok)throw new Error(t('downloadError'));saveBlob(await response.blob(),`pagegate-report.${extension}`);}
    else{const value=format==='json'?JSON.stringify(state.report,null,2):format==='markdown'?makeMarkdown():makeHtml();const type=format==='json'?'application/json':format==='markdown'?'text/markdown':'text/html';saveBlob(new Blob([value],{type:`${type};charset=utf-8`}),`pagegate-report.${extension}`);}
    notify(t('downloaded'));
  }catch(error){notify(error.message||t('downloadError'),true);}
}

document.addEventListener('click',async event=>{
  const button=event.target.closest('button,[data-view]');
  if(!button)return;
  if(button.hasAttribute('data-view')){setView(button.dataset.view);return;}
  if(button.hasAttribute('data-history-open')){const entry=state.history.find(item=>item.id===button.dataset.historyOpen);if(entry){setReport(entry.report,{label:t(state.historyPersistent?'historySaved':'historySession')});setView('report');}return;}
  if(button.hasAttribute('data-history-whole')){const entry=state.history.find(item=>item.id===button.dataset.historyWhole);if(entry)await recheckScan(scanOf(entry.report),{wholeSite:true});return;}
  if(button.hasAttribute('data-history-recheck')){const entry=state.history.find(item=>item.id===button.dataset.historyRecheck);if(entry)await recheckScan(scanOf(entry.report));return;}
  if(button.hasAttribute('data-recheck-whole')){if(currentScan())await recheckScan(currentScan(),{wholeSite:true});return;}
  if(button.hasAttribute('data-recheck-current')){if(currentScan())await recheckScan(currentScan());return;}
  if(button.hasAttribute('data-load-example')){if(await loadExample())setView('report');return;}
  if(button.hasAttribute('data-import')){openImport();return;}
  if(button.hasAttribute('data-copy-command')){await copyText(START_COMMAND);return;}
  if(button.hasAttribute('data-export')){await exportReport(button.dataset.export);return;}
  if(button.hasAttribute('data-table-page')){state.tablePage=Number(button.dataset.tablePage);state.selectedKey=null;renderResults();$('#report-workbench').scrollIntoView({behavior:'smooth',block:'start'});return;}
  if(button.hasAttribute('data-show-discovery')){state.explorer='pages';state.pageFilter=button.dataset.showDiscovery;state.query='';state.tablePage=1;renderWorkbench();$('#report-workbench').scrollIntoView({behavior:'smooth',block:'start'});return;}
  if(button.hasAttribute('data-page-filter')){state.pageFilter=button.dataset.pageFilter;state.tablePage=1;renderWorkbench();return;}
  if(button.hasAttribute('data-copy-coverage')){if(currentScan())await copyText(coverageMarkdown(currentScan(),{inventory:'pending'}));return;}
  if(button.hasAttribute('data-filter')){state.filter=button.dataset.filter;state.selectedKey=null;state.tablePage=1;renderWorkbench();return;}
  if(button.hasAttribute('data-category')){state.category=button.dataset.category;state.selectedKey=null;state.tablePage=1;renderWorkbench();return;}
  if(button.hasAttribute('data-seo-issues')){state.explorer='issues';state.filter=state.report.kind==='comparison'?'current':'all';state.category='all';state.query=button.dataset.seoIssues;state.selectedKey=null;state.tablePage=1;renderWorkbench();$('#report-workbench').scrollIntoView({behavior:'smooth',block:'start'});return;}
  if(button.hasAttribute('data-explorer')){state.explorer=button.dataset.explorer;state.query='';state.tablePage=1;renderWorkbench();return;}
  if(button.hasAttribute('data-issue-key')){state.selectedKey=button.dataset.issueKey;renderResults();return;}
  if(button.hasAttribute('data-copy-url')){await copyText(button.dataset.copyUrl);return;}
  if(button.hasAttribute('data-copy-brief')){const entry=entriesForFilter().find(e=>e.key===button.dataset.copyBrief);if(entry)await copyText(fixBrief(entry));return;}
  if(button.hasAttribute('data-open-coverage')){const details=$('#coverage-details');details.open=true;details.scrollIntoView({behavior:'smooth',block:'nearest'});return;}
  if(button.hasAttribute('data-reload-example')){await loadExample();return;}
  if(button.hasAttribute('data-cancel')){await cancelScan();return;}
});
document.addEventListener('input',event=>{
  if(event.target.id==='report-search'){state.query=event.target.value;state.tablePage=1;clearTimeout(state.searchTimer);state.searchTimer=setTimeout(renderResults,150);}
  if(event.target.id==='current-url'){state.forcedBaseline=null;if(state.inheritedBasePath&&$('#base-path').value===state.inheritedBasePath)$('#base-path').value='';state.inheritedBasePath=null;updatePreviousBaseline();updateScanBudget();}
  if(['max-pages','max-checks','base-path'].includes(event.target.id)){state.inheritedBasePath=null;selectScanPreset('custom');}
  if(event.target.id==='baseline-url')updatePreviousBaseline();
});
document.addEventListener('change',event=>{
  if(event.target.name==='scan-preset')selectScanPreset(event.target.value);
  if(event.target.id==='discover-sitemaps')selectScanPreset('custom');
});
document.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  const active=event.target;if(active.getAttribute?.('role')!=='tab')return;
  const tabs=$$('[role="tab"]',active.parentElement);const index=tabs.indexOf(active);if(index<0)return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;tabs[next].click();
  const selector=tabs[next].dataset.filter?`[data-filter="${tabs[next].dataset.filter}"]`:`[data-explorer="${tabs[next].dataset.explorer}"]`;$(selector)?.focus();
});
$('#language-button').addEventListener('click',()=>{state.lang=state.lang==='en'?'ja':'en';try{localStorage.setItem('pagegate-language',state.lang);}catch{}translateStatic();if(state.report)renderReport();else renderEmptyReport();renderProgress();});
$('#close-import').addEventListener('click',closeImport);
$('#import-dialog').addEventListener('click',event=>{if(event.target===$('#import-dialog')){const r=event.target.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)closeImport();}});
$('#report-file').addEventListener('change',event=>importFile(event.target.files?.[0]));
$('#import-paste').addEventListener('click',importPasted);
$('#load-demo').addEventListener('click',async()=>{if(await loadExample()){closeImport();setView('report');}});
$('#file-drop').addEventListener('dragover',event=>{event.preventDefault();event.currentTarget.classList.add('dragover');});
$('#file-drop').addEventListener('dragleave',event=>{event.currentTarget.classList.remove('dragover');});
$('#file-drop').addEventListener('drop',event=>{event.preventDefault();event.currentTarget.classList.remove('dragover');importFile(event.dataTransfer.files?.[0]);});
$('#use-loaded-baseline').addEventListener('change',updateBaselineControl);
$('#scan-form').addEventListener('submit',startScan);
window.addEventListener('beforeunload',event=>{if(state.running){event.preventDefault();event.returnValue='';}});
document.addEventListener('click',event=>{if(!event.target.closest('#export-menu'))$('#export-menu').open=false;});

async function detectLocalMode(){
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),5000);
  try{
    const response=await fetch('./api/status',{signal:controller.signal,cache:'no-store'});
    if(response.ok&&response.headers.get('content-type')?.includes('application/json')){
      const result=await response.json();
      if(result.mode==='hosted'||result.mode==='local'&&typeof result.token==='string'){
        state.mode=result.mode;state.token=result.token||null;$('#version-label').textContent=result.version||'0.5.0';
        for(const [key,id] of [['maxPages','max-pages'],['maxChecks','max-checks']]){const limit=result.limits?.[key];if(Number.isInteger(limit)&&limit>0){$(`#${id}`).max=String(limit);$(`#${id}`).value=String(Math.min(Number($(`#${id}`).value),limit));}}
      }
    }
  }catch{}finally{clearTimeout(timeout);renderMode();updateScanBudget();}
}
translateStatic();setView(location.hash==='#report'?'report':'scan');renderEmptyReport();
await Promise.allSettled([detectLocalMode(),loadHistory()]);
if(location.hash==='#example'){await loadExample({showError:false});setView('report');}
