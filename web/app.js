import { mountGscPanel, gscStrings } from './gsc-panel.js';
import { diagnoseCoverage, summarizeCoverage } from './coverage-diagnosis.js';
import { crawlSettings, inspectCrawlUrl, crawlDetailRows, crawlDetailRow, compactCrawlDetails, validCrawlDiagnostics } from './crawl-details.js';
import { openCrawlDatabase, storageTransaction, readCrawlRecord, readLegacyHistory, readLegacyHistoryIdentity, deleteSavedHistory, assertCrawlSessionAvailable } from './session-store.js';
import { rekeySavedCrawl } from './history-identity.js';
import { CHECKPOINT_JOURNAL_STORES, stageCheckpointWrite, discardStagedCheckpointWrite, prepareCheckpointWrite, readJournalCheckpoint, readCheckpointHead } from './checkpoint-journal.js';
import { querySessionFindings, createSessionFindingsCache } from './session-findings.js';
import { exportAiFindings } from './ai-findings-export.js';
import { LEGACY_URL_LIMIT_WARNING, legacyUrlLossStatus, validateCrawlRecovery } from './crawl-recovery.js';
import { recoverLegacyStoredCrawl, recoverRetiredInspection } from './crawl-recovery-store.js';
import { validateUrlGrowthState } from './url-growth-state.js';
import { renderUrlGrowth, urlGrowthMarkdown } from './url-growth-view.js';
import { crawlIntegrity, unavailablePageCount, crawlUrlCounts, resourceProgressCounts, holdProgressCounts, crawlStopReason } from './crawl-integrity.js';
import { validateInspectionPolicy, validateInspectionGroup, validateInspectionSummary } from './inspection-plan.js';
import { validateInspectionResourceRecovery } from './inspection-recovery.js';
const START_COMMAND = 'npx --yes --package=github:dcftradingcrypt/pagegate pagegate serve --open';
const MAX_IMPORT_BYTES = 100 * 1024 * 1024;
const MAX_REPORT_ITEMS = 1000000;
const SESSION_WINDOW_SIZE = 10;
const PROGRESS_RENDER_INTERVAL_MS = 100;
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const numberFormats = {ja:new Intl.NumberFormat('ja-JP'),en:new Intl.NumberFormat('en-US')};
const number = value => Number.isFinite(Number(value)) ? numberFormats[state.lang==='ja'?'ja':'en'].format(Number(value)) : '0';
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

const SCAN_PRESETS={whole:{maxPages:250,maxChecks:2500},quick:{maxPages:500,maxChecks:3000}};
const TABLE_PAGE_SIZE=100;
Object.assign(dictionary.en,{tooLarge:'This report exceeds the 100 MiB import limit.',relatedPagesExcerpt:'Showing {shown} of {total} affected pages.',evidenceExcerpt:'Showing {shown} of {total} evidence records. Exports include all recorded evidence.'});
Object.assign(dictionary.ja,{tooLarge:'読み込めるレポートは100 MiBまでです。',relatedPagesExcerpt:'対象{total}ページのうち{shown}ページを表示しています。',evidenceExcerpt:'根拠{total}件のうち{shown}件を表示しています。書き出しには記録された根拠がすべて含まれます。'});

Object.assign(dictionary.en,{
  presetWhole:'Check the whole site',presetAutoBudget:'{pages} pages per batch · continue automatically',autoContinue:'Save each batch and keep checking',autoContinueHint:'Saved results are kept while remaining URLs are inspected. Stop at any time and resume from saved progress.',autoBudgetNote:'Scope: {scope}. Each batch checks up to {pages} pages and {checks} URLs. After saving it, PageGate continues with the remaining queue. Keep this tab open.',maxPages:'Page limit per batch',maxChecks:'URL-check limit per batch',resumeSession:'Resume remaining pages',sessionHistory:'Recent crawl sessions',sessionHistoryHint:'The 10 most recently used sessions are listed here. Earlier batches stay saved; open one from its session.',olderReports:'Earlier saved reports',batchLabel:'Batch {n}',openBatch:'Open batch',batchFindings:'This batch’s findings',cumulativeTitle:'Progress across saved batches',cumulativeAudited:'HTML & SEO audited so far',cumulativeKnown:'Known URL candidates',cumulativePending:'Known URLs remaining',cumulativeOther:'Unavailable or non-HTML',sessionThroughBatch:'Cumulative counts through batch {n}. Findings below belong to this batch.',discoveryPending:'Page discovery is still incomplete. More URLs may appear.',discoveryFinished:'Page discovery has finished within the recorded scope.',sessionPause:'Paused with remaining pages',sessionNoProgress:'Automatic checking stopped because the remaining queue did not advance. Review the recorded reasons before resuming.',batchSaving:'Saving this batch before continuing…',storageStop:'This batch could not be saved. Automatic checking has stopped. Export the JSON result, which includes the resume checkpoint, before closing this tab.',resumeUnavailable:'Saved progress could not be loaded. Open an exported JSON result or start a new check.',sessionSnapshot:'Saved batch {n}',sessionBatchCount:'{n} saved batches',checkpointExport:'Download resume checkpoint',checkpointExportHint:'Preserves the remaining queue and completed-page identities.',saveCurrentJson:'Save this batch and checkpoint as JSON',checkpointLoaded:'Resume checkpoint loaded.',checkpointImport:'This is a resume checkpoint. Open the local or hosted app to resume it.',checkpointNeedsReport:'Use Resume remaining pages to continue from this checkpoint.',sessionNoBaseline:'Automatic continuation is available for scans without a comparison baseline.',batchCurrentOnly:'SEO rules are evaluated on the pages fetched in each batch. Duplicate metadata between different batches is not evaluated.',allSessions:'More saved sessions',sessionSaved:'Batch saved',sessionScope:'Same crawl scope; completed pages are skipped.'
});
Object.assign(dictionary.ja,{
  presetWhole:'サイト全体を調べる',presetAutoBudget:'{pages}ページずつ保存して自動継続',autoContinue:'保存しながら続けて調べる',autoContinueHint:'保存済みの検査結果を引き継いで、残りを調べます。途中で止めても、保存した続きから再開できます。',autoBudgetNote:'範囲：{scope}。1回につき最大{pages}ページ・URL確認{checks}件を検査し、保存してから残りを続けます。検査中はこのタブを開いておいてください。',maxPages:'1回の検査のページ上限',maxChecks:'1回の検査のURL確認上限',resumeSession:'続きから再開',sessionHistory:'最近の巡回',sessionHistoryHint:'最近使った10件の巡回を表示します。各回の結果は、10回を超えてもその巡回の中に保存されます。',olderReports:'以前に保存した結果',batchLabel:'{n}回目',openBatch:'この回の結果を見る',batchFindings:'今回の指摘・改善候補',cumulativeTitle:'保存した結果を含む進み具合',cumulativeAudited:'これまでにHTML・SEOを検査',cumulativeKnown:'判明済みのURL候補',cumulativePending:'判明済みで未確認のURL',cumulativeOther:'取得できず・HTML以外',sessionThroughBatch:'{n}回目までの累計です。下の指摘・改善候補は今回の検査分です。',discoveryPending:'ページの発見も未完了です。候補がさらに増える場合があります。',discoveryFinished:'記録した範囲内で、ページの発見処理は完了しています。',sessionPause:'未検査のページを残して停止',sessionNoProgress:'残りのページ・サイトマップの処理が進まなかったため、自動継続を止めました。記録された理由を確認してから再開してください。',batchSaving:'次へ進む前に、今回の結果を保存しています…',storageStop:'今回の結果を保存できなかったため、自動継続を止めました。閉じる前に、再開用の記録を含むJSONを書き出してください。',resumeUnavailable:'保存した続きの記録を読み込めませんでした。書き出したJSONを開くか、新しく検査してください。',sessionSnapshot:'保存した{n}回目の結果',sessionBatchCount:'{n}回分を保存',checkpointExport:'再開用の記録をダウンロード',checkpointExportHint:'残りのURLと、検査済みのURLを保存します。',saveCurrentJson:'今回の結果と再開記録をJSONで保存',checkpointLoaded:'再開用の記録を読み込みました。',checkpointImport:'再開用の記録です。PC版かWeb版で開くと続けられます。',checkpointNeedsReport:'「続きから再開」で、この記録から検査を続けられます。',sessionNoBaseline:'自動継続は、比較元を指定しない検査で利用できます。',batchCurrentOnly:'SEOの判定は、各回で取得したページを対象にしています。別の回に分かれたページ同士の重複は判定していません。',allSessions:'以前の巡回も表示',sessionSaved:'今回の結果を保存済み',sessionScope:'同じ範囲の巡回を続け、検査済みのページは再取得しません。'
});

Object.assign(dictionary.en,{remaining:'Remaining URLs (latest)',latestPending:'Latest queue after batch {n}, including pending page and asset requests. This list is separate from the batch report below.',showLatestPending:'View the latest remaining URLs',batchInventoryHint:'This inventory contains URLs attempted or newly discovered in this batch. The latest remaining queue is shown separately.',batchCoverageTitle:'Coverage in this batch',cumulativeOtherDetail:'{unavailable} unavailable · {nonHtml} non-HTML',checkpointOnly:'This file saves resume information; earlier batch reports are not included.',batchResultLabel:'Batch {n} · findings in this batch',sessionProgressSaving:'Batch {n} · {audited} audited so far · {pending} known pages remaining'});
Object.assign(dictionary.ja,{remaining:'残りのURL（最新）',latestPending:'{n}回目の後に残った最新の検査待ちURLです。ページと画像などの確認待ちを含み、今回のレポートとは別に表示しています。',showLatestPending:'最新の未検査URLを見る',batchInventoryHint:'今回、取得を試みたURLと新たに見つけたURLの一覧です。最新の検査待ちURLは別に表示します。',batchCoverageTitle:'今回、どこまで調べたか',cumulativeOtherDetail:'取得できず {unavailable}・HTML以外 {nonHtml}',checkpointOnly:'このファイルは再開用の情報です。以前の各回のレポートは含みません。',batchResultLabel:'{n}回目 · 今回の指摘・改善候補',sessionProgressSaving:'{n}回目 · これまでに検査{audited}ページ · 判明済みの残り{pending}URL'});

Object.assign(dictionary.en,{pendingExportHint:'Download the resume checkpoint to save the complete remaining queue.',pendingUrlState:'Awaiting check',storageBlocked:'Another older PageGate tab is preventing the history update. Close that tab and reload this page.',progressDiscovered:'URL candidates in this batch',progressAudited:'Audited in this batch',progressRequests:'URL checks performed',progressScopeHint:'Candidates include unfinished URLs from earlier batches and newly discovered URLs. The remaining queue can grow while new URLs are found.'});
Object.assign(dictionary.ja,{pendingExportHint:'残りの全URLは「再開用の記録をダウンロード」で保存できます。',pendingUrlState:'確認待ち',storageBlocked:'別のタブで開いた旧版のPageGateが履歴の更新を止めています。そのタブを閉じてから、ここを再読み込みしてください。',progressDiscovered:'今回のURL候補',progressAudited:'今回のHTML・SEO検査',progressRequests:'実施したURL確認',progressScopeHint:'URL候補には前回からの続きと、新しく見つけた分を含みます。新しいURLの発見により、残りが増える場合があります。'});

Object.assign(dictionary.en,{savedFindingsTitle:'Findings across saved batches',savedFindingTotals:'{errors} errors · {improvements} improvement suggestions (sum of batch counts)',savedFindingScope:'{saved} of {total} batches are saved and included. Counts may include repeated findings.',savedFindingMissing:'Results from {missing} missing batches are not included.',savedFindingUnavailable:'No saved-batch summary is available in this browser. The report below covers this batch only.',savedFindingUnknown:'Some saved batches do not have recorded finding counts.',problemBatchLabel:'Choose a batch with findings',problemBatchOption:'Batch {batch} · {errors} errors · {improvements} suggestions',openProblemBatch:'Open a batch with findings',earlierFindingsTitle:'Saved batches contain findings to review',earlierFindingsVerdict:'Across the saved batches: {errors} errors and {improvements} improvement suggestions, counting each batch separately. Open a batch with findings to review its evidence.',missingBatchesTitle:'Earlier batch results are not fully available',missingBatchesVerdict:'This batch does not establish that the whole crawl is clear. Some earlier results or finding counts are missing from this browser.',latestProgressSnapshot:'Progress and saved finding totals are current through batch {latest}. The report below shows batch {viewed}.',latestQueueFinished:'The latest saved checkpoint has no queue that can be continued.',batchErrors:'Errors in this batch',batchImprovements:'Suggestions in this batch',batchPages:'Page responses in this batch',batchUnverified:'Unverified responses in this batch'});
Object.assign(dictionary.ja,{savedFindingsTitle:'保存した各回の指摘をまとめて確認',savedFindingTotals:'不具合 延べ{errors}件・改善候補 延べ{improvements}件',savedFindingScope:'通算{total}回のうち、保存済み{saved}回分を集計しています。同じ指摘が重複する場合があります。',savedFindingMissing:'未保存の{missing}回分の結果は、集計に含みません。',savedFindingUnavailable:'このブラウザーには、各回をまとめた保存記録がありません。下に表示するのは今回の検査結果です。',savedFindingUnknown:'指摘の件数が記録されていない回があります。',problemBatchLabel:'指摘を記録した回',problemBatchOption:'{batch}回目 · 不具合{errors}件・候補{improvements}件',openProblemBatch:'指摘のある回を開く',earlierFindingsTitle:'保存した検査結果に、確認する指摘があります',earlierFindingsVerdict:'保存した各回を合わせて、不具合は延べ{errors}件、改善候補は延べ{improvements}件です。「指摘のある回を開く」で、対象と根拠を確認してください。',missingBatchesTitle:'以前の回の結果を、すべて確認できません',missingBatchesVerdict:'今回の結果だけでは、巡回全体に指摘がないと判断できません。このブラウザーには、以前の回の結果や指摘件数が一部残っていません。',latestProgressSnapshot:'全体の進み具合と指摘の集計は、最新の保存{latest}回目までです。下のレポートは{viewed}回目の結果です。',latestQueueFinished:'最新の保存記録では、続けられる検査待ちURLはありません。',batchErrors:'今回の不具合',batchImprovements:'今回の改善候補',batchPages:'今回取得したページ',batchUnverified:'今回の通信確認不能'});

Object.assign(dictionary.en,{sessionAllResults:'All saved findings',sessionAllHint:'The findings below include every available saved batch. Counts include repeated findings; each item keeps its original evidence.',sessionAllMetric:'Suggestions across saved batches',sessionAllErrors:'Errors across saved batches',sessionAllUnverified:'Unverified responses across saved batches',sessionAllLoaded:'Results from {saved} of {total} batches are included.',sessionMissingEvidence:'Results from {missing} batches are unavailable. The visible counts are incomplete, not a clean result.',sessionBatchView:'Showing batch {n} only. Other saved findings are available in All saved findings.',sessionChooseBatch:'Inspect pages and requests from one batch',sessionEvidenceBatch:'Recorded in batch {n}',sessionEvidenceOnly:'This saved copy contains the findings and their evidence. The full page and request inventories for this batch are not included.',sessionExportHint:'JSON includes the saved findings, their evidence, and the latest available resume checkpoint.',sessionImportSaved:'Saved findings and resume checkpoint imported.',sessionLoading:'Opening saved findings…',sessionPartialExport:'This file includes available evidence only. Missing batches remain unknown.',sessionExportNoCheckpoint:'No resume checkpoint is available. The exported findings remain readable.',sessionTotalCoverage:'Coverage across the saved crawl',sessionStoredFindings:'Saved findings (all batches)',sessionStoredBatch:'This batch only'});
Object.assign(dictionary.ja,{sessionAllResults:'保存した指摘をすべて見る',sessionAllHint:'下の一覧には、保存した各回の指摘をまとめて表示します。件数は延べ件数で、指摘ごとに見つかった回と根拠を確認できます。',sessionAllMetric:'これまでの改善候補',sessionAllErrors:'これまでの不具合',sessionAllUnverified:'これまでの通信確認不能',sessionAllLoaded:'通算{total}回のうち、{saved}回分の結果を表示しています。',sessionMissingEvidence:'{missing}回分の結果を読み込めません。表示件数は確認できた分だけで、全体に問題がないという意味ではありません。',sessionBatchView:'{n}回目だけを表示しています。ほかの回の指摘は「保存した指摘をすべて見る」で確認できます。',sessionChooseBatch:'各回のページ・通信結果を確認',sessionEvidenceBatch:'{n}回目の検査で記録',sessionEvidenceOnly:'この保存データには、指摘とその根拠が含まれています。この回の全ページ・全通信の一覧は含まれません。',sessionExportHint:'JSONには、保存した指摘と根拠、取得できる最新の再開用データを含めます。',sessionImportSaved:'保存した指摘と再開用データを読み込みました。',sessionLoading:'保存した指摘を開いています…',sessionPartialExport:'このファイルには取得できた根拠だけを含めています。不足している回は未確認です。',sessionExportNoCheckpoint:'再開用データはありません。書き出した指摘は閲覧できます。',sessionTotalCoverage:'保存した巡回全体の範囲',sessionStoredFindings:'保存した指摘（すべての回）',sessionStoredBatch:'この回だけ'});

Object.assign(dictionary.en,{connectionUnavailable:'Scanner connection unavailable',connectionRetry:'Reconnect to the scanner',connectionRetryHint:'The saved results are still available. Reconnect, then choose Resume remaining pages to continue the same saved queue.',resumeViewerHint:'This page can view reports but cannot run a scan. Download the resume checkpoint, open PageGate on your computer, and import that JSON file to continue.',resumeNothingRemaining:'There are no remaining requests in this checkpoint. Some pages could not be verified; review their recorded reasons instead of treating the scan as clear.',connectionChecking:'Checking the scanner connection…'});
Object.assign(dictionary.ja,{connectionUnavailable:'検査機能に接続できません',connectionRetry:'検査機能に接続し直す',connectionRetryHint:'保存済みの結果は残っています。接続し直してから「続きから再開」を押すと、保存した残りのURLを続けて調べられます。',resumeViewerHint:'このページは結果の閲覧用です。「再開用の記録をダウンロード」でJSONを保存し、PC版のPageGateでそのJSONを開くと、続きから検査できます。',resumeNothingRemaining:'この記録には続けられる検査待ちURLが残っていません。確認できなかったページは、記録された理由を確認してください。検査全体が問題なしという意味ではありません。',connectionChecking:'検査機能への接続を確認しています…'});

Object.assign(dictionary.en,{jsonReport:'JSON results & resume data',jsonHint:'Open in PageGate to continue'});
Object.assign(dictionary.ja,{jsonReport:'JSONの結果・再開データ',jsonHint:'PageGateで開いて引き継ぐ'});

Object.assign(dictionary.en,{coverage:'Reasons & next steps',coverageTitle:'Why these URLs were not fully audited',coverageIntro:'The total includes waiting URLs and resources outside HTML checks. Open a reason to see its URLs and what to do next.',coveragePending:'Waiting for inspection',coverageReview:'Reasons and next steps',coverageNeedsReview:'Check or repair',coverageOutside:'Outside HTML inspection',coverageUnknown:'Reason not fully recorded',coverageOpen:'See reasons and actions for each URL',coverageReason:'What was observed',coverageNext:'What to do next',coverageEvidence:'Recorded response',coverageOwner:'Who can act',coverageMissing:'Some earlier diagnostic records or the latest queue are unavailable. These are the URLs with saved evidence; missing details are not proof of success.',coverageScopeSession:'Current state of the latest saved queue. Earlier waiting states are removed after a URL is audited.',coverageScopeBatch:'These reasons describe the selected batch. A later batch may already have inspected a waiting URL.',coverageNone:'No unaudited URLs are recorded in this view.',coverageSearch:'Search URLs, reasons, or next steps…',coverageAuxiliary:'Sitemaps and crawl-scope exclusions',coverageAuxiliaryHint:'These records describe discovery and scope. They are separate from the page URL totals above.',coverageSettings:'Review crawl settings',coverageRecheck:'Recheck this URL',coverageRecheckHint:'Starts a new one-page check. Its linked resources may also be requested. The saved crawl stays unchanged.',coverageResumeHint:'Resume continues waiting URLs. URLs recorded as unavailable need a separate recheck after their cause is addressed.',coverageSettingsHint:'Review these settings before starting a new check. Saved results remain available in history.',coverageExportLimit:'This reading copy lists the first {n} URL details of {total}. Reason counts cover all saved URLs. Export JSON to retain the complete queue and diagnostic records.',coverageAuxiliaryLimited:'Only the stored examples of scope exclusions are available; the original report omitted further examples.',coverageNoRaw:'No detailed response was saved.',coverageFilterAll:'All reasons',coverageCopy:'Copy reason and next step',coverageRawReason:'Recorded reason code',coverageCount:'{n} URLs',coverageActions:'Available actions'});
Object.assign(dictionary.ja,{coverage:'未完了の理由・対応',coverageTitle:'調べきれなかった理由と、次にすること',coverageIntro:'合計には、検査待ちのURLや、画像などHTML検査の対象外も含まれます。理由を選ぶと、該当URLと対応方法を確認できます。',coveragePending:'続けて検査する',coverageReview:'理由と対応を見る',coverageNeedsReview:'確認・対応が必要',coverageOutside:'HTML検査の対象外',coverageUnknown:'理由の記録が不足',coverageOpen:'URLごとの理由と対応を見る',coverageReason:'確認できたこと・理由',coverageNext:'次にすること',coverageEvidence:'記録された応答',coverageOwner:'対応する人',coverageMissing:'以前の詳しい記録や最新の検査待ち一覧が一部ありません。表示するのは保存された根拠があるURLです。記録がない部分を正常とは判断できません。',coverageScopeSession:'最新の保存記録をもとにした状況です。後の回で検査できたURLは、以前の「検査待ち」から外しています。',coverageScopeBatch:'選んだ回の時点での理由です。検査待ちのURLが、後の回ですでに確認されている場合があります。',coverageNone:'この表示範囲には、HTML未検査のURLは記録されていません。',coverageSearch:'URL・理由・対応方法を検索…',coverageAuxiliary:'サイトマップ・巡回範囲の確認',coverageAuxiliaryHint:'ページを探す処理や、巡回範囲の記録です。上のページURL件数とは別に表示します。',coverageSettings:'巡回の設定を確認する',coverageRecheck:'このURLを再検査',coverageRecheckHint:'新しい検査として1ページを確認します。そのページが参照するファイルも通信確認する場合があります。元の巡回結果は残ります。',coverageResumeHint:'「続きから再開」は検査待ちのURLを続けます。取得できなかったURLは、原因を確認した後に個別に再検査してください。',coverageSettingsHint:'設定を確認してから、新しい検査を開始してください。保存した結果は履歴に残ります。',coverageExportLimit:'この閲覧用ファイルには、全{total}件のうち先頭{n}件のURL詳細を載せています。理由別件数は全件分です。完全な待ち一覧と診断記録はJSONで保存できます。',coverageAuxiliaryLimited:'巡回範囲外のURLは、保存されている例だけを表示しています。元の記録には省略された例があります。',coverageNoRaw:'詳しい応答は保存されていません。',coverageFilterAll:'すべての理由',coverageCopy:'理由と対応をコピー',coverageRawReason:'記録された理由コード',coverageCount:'{n}件のURL',coverageActions:'この画面でできること'});

Object.assign(dictionary.en,{coverageAuxiliaryOpen:'View sitemap and scope records',coverageAuxiliaryExportLimit:'This file includes the first {n} of {total} recorded sitemap and scope URLs. The complete saved records are available in JSON.',coverageSearchEmpty:'No URLs match this search',coverageInventoryAction:'Reason and next step',coverageMissingCount:'Known records only',sourcePage:'Source URL',coverageSettingsTitle:'Coverage & check settings'});
Object.assign(dictionary.ja,{coverageAuxiliaryOpen:'サイトマップ・巡回範囲の記録を見る',coverageAuxiliaryExportLimit:'このファイルには、保存されているサイトマップ・巡回範囲の記録、全{total}件のうち先頭{n}件を載せています。保存された全記録はJSONで確認できます。',coverageSearchEmpty:'検索条件に合うURLがありません',coverageInventoryAction:'理由と次の対応',coverageMissingCount:'分かっている記録のみ',sourcePage:'記載元のURL',coverageSettingsTitle:'検査範囲と設定'});
Object.assign(dictionary.en,{
  crawlDetails:'Crawl conditions & SEO',crawlDetailsTitle:'Inspect the conditions behind each URL',crawlDetailsIntro:'See the actual settings, discovery route, robots rules, HTTP response, and search directives recorded by this check. Opening these details does not fetch the website.',crawlSearch:'Search recorded URLs or page titles…',crawlSettingsTitle:'Settings used for this observation',crawlSettingsAll:'All crawl settings and limits',crawlSettingsHistorical:'These are settings and observations from the saved check, not a fresh inspection of the website.',crawlSelect:'Inspect crawl conditions',crawlSelected:'Conditions for this URL',crawlFilter:'Filter by saved state',crawlAll:'All recorded URLs',crawlUrls:'Known URLs',crawlUrlCount:'{n} recorded URLs',crawlNoUrl:'No recorded URL matches this search',crawlSourceBatch:'Observed in batch {n}',crawlQueueCurrent:'The waiting/processed state comes from the latest saved checkpoint.',crawlObserved:'Recorded observation',crawlDerived:'Determined from saved settings',crawlUnknown:'Not recorded',crawlInformation:'Explanation',crawlPass:'Passed this condition',crawlBlocked:'Not permitted by this condition',crawlWarning:'Review this condition',crawlEvidence:'Evidence and original values',crawlRobotsDocuments:'robots.txt documents used',crawlRawRobots:'Saved robots.txt excerpt',crawlRawTrace:'Actual request-policy decisions',crawlRawTraceHint:'These decisions describe PageGate requests. A Googlebot rule comparison uses the same saved file; no request was made as Googlebot.',crawlRawOmitted:'The saved evidence is bounded. Additional text or decisions were omitted.',crawlSourceExcerpt:'Showing {shown} saved examples from {total} referring pages.',crawlSources:'How this URL was discovered',crawlConditionsCopy:'Copy crawl conditions',crawlExportLimit:'This reading copy includes detailed crawl conditions for {shown} of {total} recorded URLs. Export JSON to retain all available observations and the latest queue.',crawlMissing:'This older result does not contain all crawl-rule evidence. Unrecorded rules and responses are shown as unknown.',crawlGoSettings:'Inspect settings',crawlScopeSession:'Saved session: the latest observation for each URL',crawlScopeBatch:'Selected batch only',crawlPolicyMissing:'The robots.txt document was not retained in this older result.',crawlNoResponse:'No HTTP response recorded',crawlEvidenceDate:'Observation time',crawlOutside:'Outside HTML checks',crawlRecordState:'Saved state',crawlInspectHint:'Choose a URL to see each condition and its evidence. Search covers the complete loaded URL list.',crawlLatestState:'The latest checkpoint records this URL as: {state}. The detailed response below belongs to the indicated batch.',crawlStopReasons:'Where this batch stopped',crawlCurrentUrl:'Selected URL',crawlExportAll:'JSON includes the complete saved records. Reading exports contain a bounded detail excerpt.'
});
Object.assign(dictionary.ja,{
  crawlDetails:'巡回条件・SEO',crawlDetailsTitle:'このURLを調べる条件を、記録から確認',crawlDetailsIntro:'実際に使った設定、URLの見つけ方、robots.txtのルール、HTTP応答、検索向けの指定を確認できます。この画面を開くだけではサイトへ再アクセスしません。',crawlSearch:'記録されたURL・ページ名を検索…',crawlSettingsTitle:'この記録で使った巡回条件',crawlSettingsAll:'巡回設定と上限をすべて見る',crawlSettingsHistorical:'保存した検査時点の設定と観測結果です。現在のサイトを改めて検査した結果ではありません。',crawlSelect:'巡回条件を見る',crawlSelected:'このURLの巡回条件',crawlFilter:'記録された状態で絞る',crawlAll:'記録された全URL',crawlUrls:'判明しているURL',crawlUrlCount:'{n}件のURL',crawlNoUrl:'検索条件に合う記録がありません',crawlSourceBatch:'{n}回目の検査で記録',crawlQueueCurrent:'検査待ち・処理済みの状況は、最新の保存記録を使っています。',crawlObserved:'実際の検査記録',crawlDerived:'保存した設定から判定',crawlUnknown:'記録なし・未確認',crawlInformation:'条件の説明',crawlPass:'この条件を通過',crawlBlocked:'この条件では通過不可',crawlWarning:'確認が必要',crawlEvidence:'根拠と元の値',crawlRobotsDocuments:'判断に使ったrobots.txt',crawlRawRobots:'保存したrobots.txtの内容',crawlRawTrace:'実際のアクセス時の判定記録',crawlRawTraceHint:'PageGateがアクセスする際の判定です。Googlebotのルール比較は同じ保存ファイルを使った確認で、Googlebotとして通信した結果ではありません。',crawlRawOmitted:'保存量の上限により、一部の本文や判定記録は省略されています。',crawlSourceExcerpt:'記録されたリンク元{total}件のうち、保存された例を{shown}件表示しています。',crawlSources:'このURLを見つけた場所',crawlConditionsCopy:'巡回条件をコピー',crawlExportLimit:'この閲覧用ファイルには、記録された全{total}件のうち{shown}件の詳しい巡回条件を載せています。保存された全観測結果と最新の待ち一覧はJSONで引き継げます。',crawlMissing:'古い結果には、巡回ルールの詳しい根拠が残っていない場合があります。記録されていないルールや応答は未確認として表示します。',crawlGoSettings:'使った設定を確認',crawlScopeSession:'保存した全回から、URLごとの最後の記録を表示',crawlScopeBatch:'選んだ回の記録だけを表示',crawlPolicyMissing:'この古い結果にはrobots.txtの本文が保存されていません。',crawlNoResponse:'HTTP応答の記録なし',crawlEvidenceDate:'検査した時刻',crawlOutside:'HTML検査の対象外',crawlRecordState:'保存された状態',crawlInspectHint:'URLを選ぶと、条件ごとの判定と根拠を確認できます。検索は読み込んだURL全件が対象です。',crawlLatestState:'最新の保存記録では「{state}」です。下の詳しい応答は、表示した回の検査記録です。',crawlStopReasons:'この回で止まった条件',crawlCurrentUrl:'選択中のURL',crawlExportAll:'JSONには保存された全記録を含めます。閲覧用の書き出しでは詳細の掲載数に上限があります。'
});
Object.assign(dictionary.en,{sessionWindow:'Showing saved batches {from}–{to} of {total}',sessionWindowHint:'Totals include every saved batch. Findings, search and detailed evidence below cover the displayed batches. Choose another range to inspect earlier or later records.',sessionWindowPrevious:'Previous 10 batches',sessionWindowNext:'Next 10 batches',sessionWindowGo:'Show this range',sessionBatchNumber:'Batch number',savedBatchMetric:'Saved batches',sessionWindowExport:'This reading copy contains details from batches {from}–{to}. The summary totals cover the whole saved crawl.',sessionLoading:'Opening saved results…',sessionOpenDuringScan:'Stop the check to open saved details. Your saved progress remains available.',storageTimeout:'Saving did not finish within 30 seconds. Automatic checking has stopped. Retry saving, or download this batch and its resume data.',storageRetry:'Retry saving this batch',storageRetryDone:'This batch is saved. You can resume the remaining URLs.',savingHint:'Saving this batch and the remaining queue. If storage does not respond within 30 seconds, checking will pause.',stoppingSaveHint:'Stopping after this batch is saved. No further scan will start.',saveCurrentBatch:'Download this batch and resume data',exportTooLarge:'The saved crawl is larger than the 100 MiB JSON limit. Download individual batches and the latest resume data instead. All saved batches remain in this browser.',sessionRangeUnavailable:'That batch is not in the saved history.'});
Object.assign(dictionary.ja,{sessionWindow:'保存した全{total}回のうち、{from}〜{to}回目を表示',sessionWindowHint:'合計件数は保存した全回分です。下の指摘・検索・詳しい根拠は、表示中の回が対象です。前後の回も切り替えて確認できます。',sessionWindowPrevious:'前の10回分',sessionWindowNext:'次の10回分',sessionWindowGo:'この回から表示',sessionBatchNumber:'回数を指定',savedBatchMetric:'保存した回数',sessionWindowExport:'この閲覧用ファイルの詳細は、{from}〜{to}回目の記録です。合計件数は保存した全回分です。',sessionLoading:'保存した結果を開いています…',sessionOpenDuringScan:'保存した詳細を見るには、検査を中断してください。保存済みの進み具合は残ります。',storageTimeout:'30秒以内に保存が完了しなかったため、自動検査を止めました。保存をやり直すか、今回の結果と再開データをダウンロードしてください。',storageRetry:'今回の保存をやり直す',storageRetryDone:'今回の結果を保存しました。「続きから再開」で残りを調べられます。',savingHint:'今回の結果と、残りのURLを保存しています。保存先から30秒以内に応答がなければ、自動検査を止めます。',stoppingSaveHint:'今回の保存が終わったところで中断します。次の検査には進みません。',saveCurrentBatch:'今回の結果・再開データを保存',exportTooLarge:'全件のJSONが100 MiBの上限を超えます。各回の結果と最新の再開データを分けて保存してください。ブラウザー内の保存済み結果は残っています。',sessionRangeUnavailable:'指定した回は、保存済みの履歴にありません。'});
let initialLanguage = navigator.language?.startsWith('ja') ? 'ja' : 'en';
Object.assign(dictionary.en,{resourceStateChecked:'Resource HTTP check recorded',resourceStatePending:'Resource HTTP check pending',cumulativeResourceCount:'{n} resource HTTP checks recorded'});
Object.assign(dictionary.ja,{resourceStateChecked:'ファイルの通信確認済み',resourceStatePending:'ファイルの通信確認待ち',cumulativeResourceCount:'ファイルの通信確認済み {n}'});
Object.assign(dictionary.en,{
  cumulativeAudited:'HTML-inspected URLs',cumulativeKnown:'All known URLs',cumulativePending:'All URLs awaiting checks',cumulativePendingPages:'Page URLs awaiting inspection',cumulativePendingResources:'File URLs awaiting checks',cumulativeCheckedResources:'File URLs checked',countNotRecorded:'Not recorded',
  pendingBreakdown:'Page URLs awaiting inspection: {pages} · File URLs awaiting checks: {files}',pendingBreakdownUnknown:'All URLs awaiting checks: {pending} · Page/file breakdown not recorded',
  urlCountHint:'Counts refer to URLs, not products or articles. Different URLs count separately even when their content is the same. All known URLs include files; images, CSS and other file checks are excluded from the HTML-inspected total.',
  urlGrowthPause:'Automatic checking paused because a link nests a return URL repeatedly and may generate more URL variants. Review the source link under Improvements. Saved results and remaining URLs are retained.',
  sessionProgressSaving:'Batch {n} · HTML-inspected URLs: {audited} · {remaining}',progressDiscovered:'Page candidates found this batch',progressAudited:'HTML-inspected URLs this batch'
});
Object.assign(dictionary.ja,{
  cumulativeAudited:'HTMLを検査したURL',cumulativeKnown:'判明済み全URL',cumulativePending:'未確認の全URL',cumulativePendingPages:'確認待ちページURL',cumulativePendingResources:'ファイル確認待ち',cumulativeCheckedResources:'ファイル通信確認済み',countNotRecorded:'内訳未記録',
  pendingBreakdown:'確認待ちページURL {pages} · ファイル確認待ち {files}',pendingBreakdownUnknown:'未確認の全URL {pending} · ページとファイルの内訳は未記録',
  urlCountHint:'商品や記事の数ではなく、URLの数です。同じ内容でもURLが異なれば別に数えます。判明済み全URLには画像・CSSなども含みますが、ファイル確認はHTMLを検査した数に含みません。',
  urlGrowthPause:'戻り先URLが入れ子になり、別URLが増える構造のあるリンクを見つけたため、自動継続を一時停止しました。「改善候補」で原因のリンクを確認してください。保存済みの結果と残りのURLは保持しています。',
  sessionProgressSaving:'{n}回目 · HTMLを検査したURL {audited} · {remaining}',progressDiscovered:'今回見つけたページ候補',progressAudited:'今回HTMLを検査したURL'
});

Object.assign(dictionary.en,{
  cumulativeRunnablePages:'Page URLs waiting for inspection',cumulativeHeldPages:'Held URLs · not inspected',
  pendingWithHolds:'Pages waiting: {pages} · Held: {held} · Files waiting: {files}',
  urlGrowthHeldEnd:'Automatic work ended with an uninspected area. URLs held because of reproduced URL growth remain saved as uninspected.',
  urlGrowthHeldState:'Held after recurring URL generation was reproduced · HTML uninspected',
  progressRequests:'Response checks this batch (including reuse)',classificationWorking:'Classifying saved pending URLs',classificationHint:'Matching saved URLs against the reproduced growth evidence. Pending URLs and original findings stay saved.',
});
Object.assign(dictionary.ja,{
  cumulativeRunnablePages:'通常のページ検査待ち',cumulativeHeldPages:'追加巡回を保留・未検査',
  pendingWithHolds:'通常のページ検査待ち {pages} · 保留 {held} · ファイル確認待ち {files}',
  urlGrowthHeldEnd:'自動検査を終了しました。未確認の範囲があります。URLの増殖を再現して保留したURLは、未検査のまま保存しています。',
  urlGrowthHeldState:'URLが増える経路として保留・HTML未検査',
  progressRequests:'今回の応答確認（再利用を含む）',classificationWorking:'保存済みの検査待ちURLを分類しています',classificationHint:'保存したURLを、再現済みの増殖の条件と照合しています。未検査のURLと以前の結果は保持し、変更分を保存して続けます。',
});

Object.assign(dictionary.en,{storageConflict:'Another PageGate tab has saved different or newer progress for this crawl. Download this unsaved batch and checkpoint, then reload to use the latest committed progress.'});
Object.assign(dictionary.ja,{storageConflict:'別のPageGateタブで、この巡回の異なる結果または先の結果が保存されました。未保存の今回分と再開データを書き出してから、画面を開き直すと最新の保存済み結果を使えます。'});
try { const savedLanguage=localStorage.getItem('pagegate-language');if(['ja','en'].includes(savedLanguage))initialLanguage=savedLanguage; } catch {}
Object.assign(dictionary.en, {
  "improvementTab": "Improvements",
  "openImprovementCount": "View {n} improvement findings",
  "viewImprovements": "View improvements",
  "improvementSavedScope": "Saved improvements",
  "improvementHeading": "See what to improve, and how.",
  "improvementExplanation": "Choose a finding to see the problem, the affected page, and the next step. Some settings may be intentional and need no change.",
  "improvementTotalLabel": "Improvements recorded across this crawl",
  "improvementAllBatches": "All {n} batches saved when this view was opened. Repeated findings in different batches are counted separately.",
  "improvementSingleReport": "Findings recorded in the open report.",
  "improvementSearchScope": "Search covers every saved batch. Results are shown 50 at a time.",
  "improvementSearch": "Search problems, URLs, or HTML evidence",
  "improvementSearching": "Searched {done} of {total} saved batches…",
  "improvementLoading": "Reading saved improvements…",
  "improvementCancel": "Cancel reading",
  "improvementReadFailed": "Could not read improvements",
  "retryImprovements": "Try reading again",
  "improvementMissing": "Details from {n} batches could not be read (batches {batches}). Available findings are shown; the recorded total has not been fully verified.",
  "improvementRange": "{from}–{to} of {total} findings",
  "improvementFilteredRange": "Search results {from}–{to}",
  "improvementMoreMatches": "More matching findings are available",
  "improvementPrevious": "Previous 50",
  "improvementNext": "Next 50",
  "improvementUnavailable": "Missing details prevent us from confirming whether findings are present",
  "improvementNoMatch": "No improvements match these filters",
  "improvementNone": "No improvements were recorded",
  "improvementChangeFilters": "Change the search text or category to view other findings.",
  "improvementNoneHint": "This view uses saved results. It does not establish that uninspected pages have no problems.",
  "improvementWhy": "Why review this",
  "improvementWhere": "Affected page",
  "improvementAction": "What to change",
  "improvementEvidence": "View HTML evidence and detailed check records",
  "improvementSearchCancelled": "Reading cancelled. Your saved results remain available.",
  "aiExportTitle": "Give the complete findings to AI",
  "aiExportHint": "Export the latest saved findings and evidence when you press this button, including any completed current batch that is still waiting to be saved. The file is compressed. If your AI cannot open it, extract it and attach the JSONL file inside.",
  "aiExportButton": "Save all findings for AI",
  "aiExportMenuHint": "All saved findings and evidence · compressed file",
  "aiExportProgress": "Exporting {done} of {total} batches; {findings} findings written…",
  "aiExportPreparing": "Reading the latest saved results for this crawl…",
  "aiExportScope": "Export: {url} · through batch {batch}",
  "aiExportMemory": "Includes {n} completed batches that are still waiting to be saved in this browser. They are identified in the file.",
  "aiExportEmpty": "The recorded findings could not be read, so no empty file was downloaded. Your saved results are unchanged. Try reading the results again.",
  "aiExportConflict": "This tab and the saved history contain different results for the same batch. Download the unsaved batch with “Download this batch and resume data” before reloading the saved results.",
  "aiExportCancel": "Cancel export",
  "aiExportDone": "Exported {n} findings from all {batches} batches, including {improvements} improvements.",
  "aiExportIncomplete": "Exported {n} available findings. Some batches or evidence are missing, so this is incomplete. The file’s final summary identifies the missing records.",
  "aiExportCancelled": "Export cancelled. Your saved results remain available.",
  "aiExportTooLarge": "The compressed file exceeds 100 MiB, so the export stopped. Your saved results remain available.",
  "aiExportUnsupported": "This browser cannot create a compressed file. Open the app in a current browser that supports compression."
});
Object.assign(dictionary.ja, {
  "improvementTab": "改善候補",
  "openImprovementCount": "改善候補 {n}件の内容を見る",
  "viewImprovements": "改善候補を見る",
  "improvementSavedScope": "保存した改善候補",
  "improvementHeading": "どこを、どう良くするか。",
  "improvementExplanation": "候補を選ぶと、何が問題か・どのページか・どう直すかを確認できます。設定が意図どおりなら、変更する必要がない候補もあります。",
  "improvementTotalLabel": "これまでの改善候補（延べ件数）",
  "improvementAllBatches": "この欄を開いた時点の全{n}回分。同じ指摘が別の回にもある場合は、それぞれ数えています。",
  "improvementSingleReport": "開いているレポートに記録された候補です。",
  "improvementSearchScope": "保存した全回分が対象です。50件ずつ表示します。",
  "improvementSearch": "問題の内容・URL・HTMLの根拠を検索",
  "improvementSearching": "保存した{total}回分のうち、{done}回分を検索済み…",
  "improvementLoading": "保存した改善候補を読み込んでいます…",
  "improvementCancel": "読み込みを中止",
  "improvementReadFailed": "改善候補を読み込めませんでした",
  "retryImprovements": "もう一度読み込む",
  "improvementMissing": "{n}回分の詳しい結果を読み込めませんでした（{batches}回目）。読めた候補を表示しています。合計件数に含まれる内容をすべて確認できた状態ではありません。",
  "improvementRange": "全{total}件のうち {from}〜{to}件目",
  "improvementFilteredRange": "検索結果の {from}〜{to}件目",
  "improvementMoreMatches": "続きの候補があります",
  "improvementPrevious": "前の50件",
  "improvementNext": "次の50件",
  "improvementUnavailable": "詳しい記録が不足しているため、候補の有無を確認できません",
  "improvementNoMatch": "条件に合う改善候補がありません",
  "improvementNone": "保存された改善候補はありません",
  "improvementChangeFilters": "検索する言葉や分類を変えると、ほかの候補を確認できます。",
  "improvementNoneHint": "この表示は保存された検査結果に基づきます。未検査のページに問題がないことを示すものではありません。",
  "improvementWhy": "なぜ確認するのか",
  "improvementWhere": "どのページか",
  "improvementAction": "どう直すか",
  "improvementEvidence": "根拠のHTML・詳しい検査記録を見る",
  "improvementSearchCancelled": "読み込みを中止しました。保存済みの結果は残っています。",
  "aiExportTitle": "結果をまとめてAIへ渡す",
  "aiExportHint": "押した時点の最新の保存結果から、不具合・改善候補・未確認の指摘と根拠を全回分まとめます。検査が終わって保存待ちの今回分も含めます。AIが圧縮ファイルを読めない場合は、解凍して中のJSONLファイルを添付してください。",
  "aiExportButton": "AI用に全結果を保存",
  "aiExportMenuHint": "全保存回の指摘と根拠・圧縮ファイル",
  "aiExportProgress": "全{total}回のうち {done}回分、指摘 {findings}件を書き出しています…",
  "aiExportPreparing": "この巡回の最新の保存結果を読み込んでいます…",
  "aiExportScope": "書き出し対象：{url} · {batch}回目まで",
  "aiExportMemory": "ブラウザーへの保存待ちの{n}回分も含めました。ファイル内に保存待ちと記載しています。",
  "aiExportEmpty": "記録された指摘の中身を読み出せなかったため、空のファイルは保存しませんでした。保存済みの記録は変更していません。もう一度読み込みを試してください。",
  "aiExportConflict": "このタブと保存済みの履歴に、同じ回数で異なる結果があります。「今回の結果・再開データを保存」で未保存の今回分を残してから、保存済みの結果を開き直してください。",
  "aiExportCancel": "書き出しを中止",
  "aiExportDone": "全{batches}回分の指摘 {n}件を書き出しました（改善候補 {improvements}件）。",
  "aiExportIncomplete": "読めた指摘 {n}件を書き出しました。読めない回や不足した根拠があるため、全件ではありません。欠けた記録はファイル末尾の集計に記載しています。",
  "aiExportCancelled": "書き出しを中止しました。保存済みの結果は残っています。",
  "aiExportTooLarge": "圧縮後のファイルが100 MiBを超えたため、書き出しを中止しました。保存済みの結果は残っています。",
  "aiExportUnsupported": "このブラウザーでは圧縮ファイルを作れません。対応する新しいブラウザーで開いてください。"
});

Object.assign(dictionary.ja,{refreshImprovements:'最新の保存分を読み直す',improvementIndexIncomplete:'保存回の一覧が一部不足しています。読み取れた候補は表示できますが、全件がそろったことを確認できないため、AI用の全結果は書き出せません。'});
Object.assign(dictionary.en,{refreshImprovements:'Refresh saved results',improvementIndexIncomplete:'The saved-batch index is incomplete. Available findings can be shown, but the complete AI export is unavailable because not all saved batches can be accounted for.'});
Object.assign(dictionary.ja,{
  deleteSession:'削除',deleteLegacy:'削除',deletingHistory:'削除中…',historyDeleted:'選んだ保存を削除しました。',historyDeletedRefresh:'削除は完了しました。表示が更新されない場合は、ページを再読み込みしてください。',
  historyDeleteBusy:'検査・保存・書き出し中の履歴は、処理が終わってから削除できます。保存待ちの場合は、先に保存をやり直してください。',historyDeleteChanged:'別のタブで保存内容が更新されました。更新後の履歴を確認して、もう一度「削除」を押してください。',historyDeleteFailed:'削除できませんでした。選んだ保存はすべて残っています。もう一度お試しください。',sessionDeleted:'この巡回は削除されています。履歴から別の巡回を選んでください。',historyDeleting:'この保存を削除しています。完了するまでお待ちください。',
  moreSessions:'以前の巡回をさらに10件表示',moreLegacyReports:'以前の保存結果をさらに10件表示',historyMoreFailed:'以前の保存を読み込めませんでした。もう一度お試しください。',sessionHistoryHint:'1件なら右の「削除」。まとめて消す場合は、チェックして「選択した件数を削除」を押してください。',
  historyDeleteScope:'削除すると、その履歴の全回の結果・改善候補・再開記録が消えます。',historySelectVisible:'表示中を選択',historyClearSelection:'選択を解除',historyDeleteSelected:'選択した{n}件を削除',historySelectEntry:'削除する履歴を選択：{url}・{date}',historyBusyLabel:'処理中のため削除できません',historySelectionGroup:'保存履歴の選択と削除',
  deletedBackupRestored:'削除前のバックアップを、別の巡回として読み込みました。'
});
Object.assign(dictionary.en,{
  deleteSession:'Delete',deleteLegacy:'Delete',deletingHistory:'Deleting…',historyDeleted:'The selected saved history was deleted.',historyDeletedRefresh:'Deletion is complete. Reload the page if the display has not updated.',
  historyDeleteBusy:'History being checked, saved or exported can be deleted after that work finishes. Retry any pending save first.',historyDeleteChanged:'Another tab updated this history. Review the updated entry and press Delete again.',historyDeleteFailed:'Deletion failed. All selected history is still saved. Please try again.',sessionDeleted:'This crawl has been deleted. Choose another crawl from history.',historyDeleting:'This saved history is being deleted. Please wait until it finishes.',
  moreSessions:'Show 10 earlier crawls',moreLegacyReports:'Show 10 earlier saved reports',historyMoreFailed:'Earlier history could not be loaded. Please try again.',sessionHistoryHint:'Press Delete beside one entry, or check several entries and delete the selection together.',
  historyDeleteScope:'Deleting an entry removes all its batches, findings and resume records.',historySelectVisible:'Select displayed entries',historyClearSelection:'Clear selection',historyDeleteSelected:'Delete {n} selected',historySelectEntry:'Select saved history to delete: {url}, {date}',historyBusyLabel:'Cannot delete while work is in progress',historySelectionGroup:'Select and delete saved history',
  deletedBackupRestored:'The deleted crawl’s backup was imported as a separate crawl.'
});
Object.assign(dictionary.en,{coverageSummaryHint:'Saved totals. Open the details to see each URL, its reason, and the next step.',coverageOtherResults:'URLs without an HTML audit',crawlFocusedHint:'Saved evidence for the selected URL.',crawlOpenInventory:'Show all recorded URLs'});
Object.assign(dictionary.ja,{coverageSummaryHint:'保存済みの件数です。詳細を開くと、URLごとの理由と対応方法を確認できます。',coverageOtherResults:'HTML検査に進まなかったURL',crawlFocusedHint:'選んだURLの保存済みの記録です。',crawlOpenInventory:'記録したURLをすべて見る'});
Object.assign(dictionary.en, {
  crawlIncompleteStop:'The recorded pending queue has ended, but this crawl is incomplete. Review the unresolved discovery reasons.',
  crawlLossStop:'PageGate previously discarded discovered URLs. The recorded queue has ended; missing destinations remain unknown. This crawl is incomplete.',
  crawlRecoveryWorking:'Restoring URLs from saved records…',crawlRecoveryHint:'Reading the affected saved results and restoring their recorded links. Previously inspected pages stay completed.',
  crawlRecoveryProgress:'Read {n} saved batches; inspecting batch {batch}.',crawlRecoveryCancelled:'URL recovery was stopped. The original saved results and queue remain available.',
  crawlRecoveryChanged:'The saved crawl changed in another tab during recovery. Resume again from its latest saved state.',
  historyIncomplete:'Incomplete: open the results to see the recorded reasons.',historyUrlLoss:'PageGate failed to retain some discovered URLs. The omitted count is unknown.',
  aiCrawlIncomplete:'The file records that the crawl is incomplete, including its reasons.',aiCrawlUnknown:'The file cannot establish whether the crawl completed.',aiCrawlLoss:'The file includes PageGate’s dropped-URL problem and the recovery evidence; omitted destinations remain unknown.',
});
Object.assign(dictionary.ja, {
  crawlIncompleteStop:'記録された検査待ちURLの処理は終わりましたが、巡回は未完了です。残っている発見処理の問題を確認してください。',
  crawlLossStop:'PageGateが過去に発見したURLを保存していませんでした。登録済みの検査待ちは処理しましたが、未登録分は不明なため、この巡回は未完了です。',
  crawlRecoveryWorking:'保存した記録から、抜けたURLを戻しています…',crawlRecoveryHint:'影響のある保存結果を読み、記録されたリンクを検査待ちに戻します。検査済みページの状態を引き継ぎます。',
  crawlRecoveryProgress:'保存結果を{n}回分確認しました。{batch}回目を確認中です。',crawlRecoveryCancelled:'URLの復旧を中断しました。元の保存結果と検査待ちURLは残っています。',
  crawlRecoveryChanged:'復旧中に、別のタブで保存結果が更新されました。最新の保存結果から、もう一度再開してください。',
  historyIncomplete:'未完了です。結果を開くと、記録された理由を確認できます。',historyUrlLoss:'PageGateが一部の発見URLを保存していません。未登録分の件数は不明です。',
  aiCrawlIncomplete:'ファイルには、巡回が未完了であることと、その理由も含めました。',aiCrawlUnknown:'巡回が完了したか判断できる記録はありません。その状態もファイルに含めました。',aiCrawlLoss:'PageGateによるURLの取りこぼしと復旧の根拠も含めました。未登録分は不明です。',
});
Object.assign(dictionary.en, {
  scanPresetTitle:'How to continue', presetWhole:'Inspect the whole site', quickHelp:'Enter one URL for the website. PageGate finds URLs from links and sitemaps on the same site. The scope is shown in the settings below.',
  inspectionIntroTitle:'What is inspected', inspectionIntro:'For each in-scope HTML URL, check robots.txt, search-listing directives, canonical URLs, internal links and responses. File bodies and duplicate requests to the same URL are skipped; URL formats and languages do not exclude HTML pages.',
  inspectionTitle:'Scope of the earlier inspection', inspectionLegacyWarning:'The earlier inspection omitted some URLs', inspectionLegacyRecord:'This is a record of the earlier representative inspection',
  inspectionLegacyBody:'The earlier version selected representatives by URL format. Omitted pages and pages checked only for their response have no HTML or SEO audit. Restore them to the pending queue while keeping the pages and findings already inspected.',
  inspectionHtml:'URLs with HTML and SEO inspected', inspectionLinks:'Response checked; HTML and SEO uninspected', inspectionOmitted:'URLs not fetched individually', inspectionPending:'Work still pending in that record',
  inspectionScope:'Earlier detailed section: {path}', inspectionScopeRoot:'The earlier version inspected main pages and URL-format representatives', inspectionGroups:'{n} recorded URL-format groups',
  inspectionCaution:'A representative result does not establish that other URLs have the same content or work correctly. Individual HTML and SEO results are missing for the URLs that were skipped.',
  inspectionResumeFull:'Restore omitted URLs and inspect', inspectionOmittedOpen:'View previously omitted URLs', inspectionGroupTitle:'URLs selected by the earlier version', inspectionGroupHint:'These groups were changed in the displayed batch. The resume record contains the latest recorded groups.', inspectionPattern:'Recorded URL format', inspectionRepresentative:'Previously selected URLs', inspectionGroupTotal:'Known URLs', inspectionNoGroups:'This batch has no changed representative groups.',
  inspectionPartialTitle:'The earlier inspection left some HTML and SEO uninspected', inspectionPartialText:'The earlier representative selection does not establish an individual result for every HTML URL. The recorded omissions and response-only checks remain visible above.', inspectionShowGroups:'Show the earlier selection record',
  inspectionSelectionReason:'The earlier version selected the first, second and last discovered URL in natural URL order for each repeated format. The current inspection does not exclude HTML URLs solely by their format or language.',
  inspectionProgress:'Earlier record: {pending} pending; {omitted} individually unfetched; {links} response-only HTML URLs.', inspectionHistory:'Earlier representative inspection: review its uninspected scope.', inspectionInvalid:'The saved inspection plan is invalid.', inspectionOmittedState:'Uninspected because the earlier version omitted it',
  inspectionRestoreWorking:'Restoring omitted URLs to the inspection queue…', inspectionRestoreHint:'Reading saved link and response evidence. Completed HTML and SEO inspections are retained.', inspectionRestoreProgress:'Read {n} saved batches; reviewing batch {batch}.', inspectionRestoreCancelled:'Restoring the omitted URLs was stopped. Saved results remain available.',
  resumePreparing:'Preparing to resume the saved check…', resumePreparingHint:'Reading the inspected and remaining URLs. New page checks begin when preparation finishes.', resumeJournalProgress:'Reading saved progress: batch {n} of {total}.', resumeUrlProgress:'Preparing saved URL records: {n} of {total}.', resumeCancelled:'Resume preparation was stopped. Saved results remain available.',
  storageMemory:'The browser ran out of memory while copying data for saving. The last successful save remains available. This batch has not been saved yet.',
  resumeReadingProgress:'Reading saved progress: {percent}%.', storagePreparingProgress:'Preparing saved progress: {n} of {total} records.', storagePreparingChunks:'Preparing saved progress: {n} data blocks written.',
});
Object.assign(dictionary.ja, {
  scanPresetTitle:'検査の進め方', presetWhole:'サイト全体を調べる', quickHelp:'サイトのURLを1つ入力してください。同じサイト内のリンクとサイトマップからURLを探します。実際の範囲は下の設定で確認できます。',
  inspectionIntroTitle:'検査する内容', inspectionIntro:'範囲内のHTMLについて、robots.txt・検索への掲載指定・canonical・内部リンク・応答をURLごとに確認します。ファイル本文と同じURLの重複取得は省きます。URLの形式や言語だけを理由に、HTMLの検査を省くことはありません。',
  inspectionTitle:'以前の検査で調べた範囲', inspectionLegacyWarning:'以前の検査で一部のURLを省いていました', inspectionLegacyRecord:'以前の代表検査の記録です',
  inspectionLegacyBody:'旧版はURLの形式ごとに代表を選んで調べていました。省かれたページと、通信だけを確認したページのHTML・SEOは未検査です。検査済みのページと保存した結果を引き継ぎ、残りを検査待ちに戻せます。',
  inspectionHtml:'HTML・SEOを確認したURL', inspectionLinks:'通信だけでHTML・SEOは未検査', inspectionOmitted:'個別に取得しなかったURL', inspectionPending:'当時の検査待ち',
  inspectionScope:'旧版で詳しく調べた範囲：{path}', inspectionScopeRoot:'旧版では主要ページとURL形式ごとの代表を調べていました', inspectionGroups:'記録されたURL形式のグループ {n}件',
  inspectionCaution:'代表の結果から、ほかのURLも同じ内容・正常だとは判断できません。省いたURLには、個別のHTML・SEOの検査結果がありません。',
  inspectionResumeFull:'省いたURLを戻して検査', inspectionOmittedOpen:'省かれていたURLを見る', inspectionGroupTitle:'旧版が代表に選んだURL', inspectionGroupHint:'表示中の回で更新したグループです。最新の記録は「再開用の記録をダウンロード」に含まれます。', inspectionPattern:'記録されたURLの形式', inspectionRepresentative:'旧版が選んだURL', inspectionGroupTotal:'判明済みのURL数', inspectionNoGroups:'この回で変更された代表グループの記録はありません。',
  inspectionPartialTitle:'旧版の検査でHTML・SEOが未確認のURLがあります', inspectionPartialText:'代表を選んだ結果だけでは、すべてのHTMLの確認は終わっていません。省いたURLと通信だけを確認したURLの記録を、上に表示しています。', inspectionShowGroups:'旧版の代表URLと選定記録を見る',
  inspectionSelectionReason:'旧版は発見済みURLを文字と数字の順に並べ、形式ごとに先頭・次・末尾を選んでいました。現在の検査では、URLの形式や言語だけを理由にHTMLを対象から外しません。',
  inspectionProgress:'旧記録：検査待ち {pending}件・個別取得なし {omitted}件・通信だけを確認したHTML {links}件', inspectionHistory:'旧版の代表検査の記録です。未検査の範囲を確認してください。', inspectionInvalid:'保存した検査計画を読み取れません。', inspectionOmittedState:'旧版が省いたため未検査',
  inspectionRestoreWorking:'省かれたURLを検査待ちへ戻しています…', inspectionRestoreHint:'保存したリンクと通信記録を確認しています。検査済みのHTML・SEOは引き継ぎます。', inspectionRestoreProgress:'保存結果を{n}回分読みました。{batch}回目を確認中です。', inspectionRestoreCancelled:'省いたURLを戻す処理を中断しました。保存した結果は残っています。',
  resumePreparing:'保存した続きから再開する準備をしています…', resumePreparingHint:'検査済みと未検査のURLを読み込んでいます。新しいページの検査は、準備が終わってから始まります。', resumeJournalProgress:'保存した記録を読み込み中：{n} / {total}回', resumeUrlProgress:'再開するURLの記録を準備中：{n} / {total}件', resumeCancelled:'再開の準備を中断しました。保存した結果は残っています。',
  storageMemory:'保存するデータの複製中に、ブラウザーのメモリーが足りなくなりました。最後に成功した保存は残っています。今回の結果は、まだ保存できていません。',
  resumeReadingProgress:'保存した記録を読み込み中：{percent}%', storagePreparingProgress:'再開用の記録を保存する準備：{n} / {total}件', storagePreparingChunks:'再開用の記録を保存する準備：データを{n}個書き込みました',
});
Object.assign(dictionary.en,gscStrings.en);
Object.assign(dictionary.ja,gscStrings.ja);
const state = { historyLimit:10,legacyHistoryLimit:10,historyHasMore:false,legacyHistoryHasMore:false,historyGeneration:0,historyDeletion:null,historySelection:new Set(),historyDeleteError:'',deletedSessionIds:new Set(),deletedLegacyIds:new Set(),openedLegacyId:null,improvements:null,improvementsGeneration:0,improvementsController:null,improvementsRequest:null,improvementsSearchTimer:null,aiExport:null,sessions:[],legacyHistory:[],checkpoint:null,activeConfig:null,autoRun:false,stopRequested:false,persistenceError:false,pauseReason:'',pauseBatch:null,sessionFindings:null,coverageCheckpoint:null,coverageModelCache:null,coverageFilter:'all',crawlModelCache:null,crawlFocusedRow:null,crawlUrl:null,crawlFilter:'all',findingsGeneration:0,reportScope:'batch',lang:initialLanguage, mode:'static', token:null, report:null, label:'', isDemo:false, view:'scan', history:[], historyPersistent:true, forcedBaseline:null, inheritedBasePath:null, hostedController:null, explorer:'issues', filter:'added', category:'all', pageFilter:'all', query:'', tablePage:1, selectedKey:null, jobId:null, exportJobId:null, job:null, running:false, cancelling:false, pollGeneration:0, toastTimer:null };
const t = (key, values = {}) => {const name=String(key??''),local=dictionary[state.lang]||dictionary.en,text=Object.hasOwn(local,name)?local[name]:Object.hasOwn(dictionary.en,name)?dictionary.en[name]:name;return String(text).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));};
const pluralValues = n => ({n:number(n),plural:Number(n) === 1 ? '' : 's'});
const scanOf = report => report?.kind === 'comparison' ? report.current : report;
const baselineOf = report => report?.kind === 'comparison' ? report.baseline : null;
const currentScan = () => scanOf(state.report);
let searchEvidence;
const asArray = value => Array.isArray(value) ? value : [];
const stripHash = value => { try { const u = new URL(value);u.hash='';return u.href; } catch { return String(value ?? '').split('#')[0]; } };
const safeUrl = value => { try {const u=new URL(value);return ['http:','https:'].includes(u.protocol) && !u.username && !u.password ? u.href : null;} catch {return null;} };
const displayPath = value => { try {const u=new URL(value);return `${u.pathname}${u.search}${u.hash}` || '/';} catch{return String(value ?? '');} };
const displaySite = value => {try {const u=new URL(value);return `${u.host}${u.pathname === '/' ? '' : u.pathname}${u.search}`;} catch{return String(value ?? '');}};
const urlLink = (url,label,cls='') => {const safe=safeUrl(url);return safe?`<a class="${escapeHtml(cls)}" href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label ?? url)}</a>`:`<span class="${escapeHtml(cls)}">${escapeHtml(label ?? url)}</span>`;};
const dateLabel = date => {const d=new Date(date);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(state.lang==='ja'?'ja-JP':'en-US',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(d):'—';};
const ruleMap = {'http-error':['ruleHttp','fixHttp'],'server-error':['ruleServer','fixServer'],'redirect-error':['ruleRedirect','fixRedirect'],'missing-anchor':['ruleAnchor','fixAnchor'],'missing-route':['ruleRoute','fixRoute'],'critical-link-missing':['ruleCritical','fixCritical'],'asset-type-mismatch':['ruleAsset','fixAsset'],'check-unverified':['ruleUnverified','fixUnverified']};
const findingTitle = finding => state.lang==='ja' && typeof finding.titleJa==='string' ? finding.titleJa : state.lang==='ja' && ruleMap[finding.rule] ? t(ruleMap[finding.rule][0]) : finding.title || t(ruleMap[finding.rule]?.[0] || 'issues');
const findingFix = finding => {
  if(['seo-title-duplicate','seo-description-duplicate'].includes(finding.rule))return state.lang==='ja'
    ?'まず同じ一覧のページ送りか確認してください。ページ送りなら、タイトル・説明文が同じという理由だけで変える必要はありません。内容や目的が異なる独立したページなら、それぞれの内容が伝わる文章を検討します。各ページの正しい代表URLも確認してください。重複だけで順位の低下とは断定できません。'
    :'First check whether these are pages in the same paginated list. Pagination can use the same titles and descriptions; this alone does not require a change. For independent pages with different purposes, consider text describing each page. Verify the correct canonical URL for each page. Repeated metadata alone does not prove a ranking penalty.';
  return state.lang==='ja' && typeof finding.fixJa==='string' ? finding.fixJa : state.lang==='ja' && ruleMap[finding.rule] ? t(ruleMap[finding.rule][1]) : finding.fix || t(ruleMap[finding.rule]?.[1] || 'fixUnverified');
};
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

let historyDbPromise,hostedRunnerPromise;
const batchCommitIds=new WeakMap(),legacyReportIds=new WeakMap(),legacyHistoryMetadata=new Map();
function rememberLegacyIdentity(report,id){legacyReportIds.set(report,id);const scan=scanOf(report);if(scan&&scan!==report)legacyReportIds.set(scan,id);}
function batchCommitId(report){if(!batchCommitIds.has(report))batchCommitIds.set(report,globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`);return batchCommitIds.get(report);}
function storageFailureMessage(error){return error.code==='PAGEGATE_SESSION_DELETED'?t('sessionDeleted'):error.code==='PAGEGATE_CRAWL_CONFLICT'?t('storageConflict'):error.code==='PAGEGATE_STORAGE_TIMEOUT'?t('storageTimeout'):/out of memory|memory allocation/iu.test(String(error?.message||''))?t('storageMemory'):`${t('storageStop')}${error.code==='PAGEGATE_STORAGE_BLOCKED'?' '+t('storageBlocked'):''}`;}
function openHistoryDb(){
  if(historyDbPromise)return historyDbPromise;
  const pending=openCrawlDatabase(globalThis.indexedDB,{...state.storageOptions,blockedMessage:t('storageBlocked'),onVersionChange:()=>{historyDbPromise=null;}});
  historyDbPromise=pending;
  pending.catch(()=>{if(historyDbPromise===pending)historyDbPromise=null;});
  return pending;
}
async function databaseGet(store,key){
  const db=await openHistoryDb();return readCrawlRecord(db,store,key,state.storageOptions);
}
function historyError(code,key){return Object.assign(new Error(t(key)),{code});}
function assertSessionReadable(record,id=record?.id){
  try{assertCrawlSessionAvailable(state.deletedSessionIds.has(id)?{deleted:true}:record);}
  catch(error){if(error.code==='PAGEGATE_SESSION_DELETED')error.message=t('sessionDeleted');throw error;}
  if(historyTargetBeingDeleted('session',id))throw historyError('PAGEGATE_HISTORY_DELETING','historyDeleting');
  return record;
}
async function availableSession(id,options=state.storageOptions){
  assertSessionReadable(null,id);
  const db=await openHistoryDb();
  return assertSessionReadable(await readCrawlRecord(db,'crawlSessions',id,options),id);
}
function assertLegacyReadable(id){
  if(!id)return;
  if(state.deletedLegacyIds.has(id))throw historyError('PAGEGATE_SESSION_DELETED','sessionDeleted');
  if(historyTargetBeingDeleted('legacy',id))throw historyError('PAGEGATE_HISTORY_DELETING','historyDeleting');
}
function progressOf(scan){const value=scan?.continuation||scan?.crawlProgress;return value?.version===1&&typeof value.sessionId==='string'&&Number.isInteger(value.batch)?value:null;}
function validInspectionEvidence(value){
  if(!value||typeof value!=='object')return false;
  try{
    if(value.inspectionPolicy!=null)validateInspectionPolicy(value.inspectionPolicy);
    if(value.inspectionResourceRecovery!=null)validateInspectionResourceRecovery(value.inspectionResourceRecovery,value);
    if(value.inspection!=null)validateInspectionSummary(value.inspection);
    for(const groups of [value.inspectionGroups,value.inspection?.groups])if(groups!==undefined){if(!Array.isArray(groups))return false;for(const group of groups)if(!validateInspectionGroup(group))return false;}
    if(value.inspection?.groupScope!==undefined&&value.inspection.groupScope!=='batch'&&value.inspection.groupScope!=='session')return false;
    for(const name of ['omitted','linkOnlyPending','linkOnlyChecked'])if(value[name]!==undefined&&(!Array.isArray(value[name])||value[name].some(url=>typeof url!=='string'||!/^https?:\/\/[^\s]+$/u.test(url))))return false;
    if(['inspectionGroups','omitted','linkOnlyPending','linkOnlyChecked'].some(name=>value[name]!==undefined)&&!value.inspectionPolicy)return false;
    if(value.omitted&&value.counts?.omitted!==undefined&&value.counts.omitted!==value.omitted.length)return false;
    if(value.inspection&&Array.isArray(value.omitted)&&value.inspection.omitted!==value.omitted.length)return false;
    if(value.inspection&&Array.isArray(value.linkOnlyChecked)&&value.inspection.linkChecks!==value.linkOnlyChecked.length)return false;
    if(value.inspection&&Array.isArray(value.inspectionGroups)&&value.inspection.groupCount!==value.inspectionGroups.length)return false;
    if(value.inspection&&(value.inspection.omitted||value.inspection.linkChecks)&&(value.discoveryComplete===true||value.coverage?.complete===true))return false;
    return true;
  }catch{return false;}
}
function inspectionFor(scan=currentScan(),session=undefined){
  const observed=progressOf(scan);if(session===undefined)session=sessionFor(scan);
  const same=session&&(!observed&&!scan?.startUrl||observed&&(session.id||session.sessionId)===observed.sessionId&&session.latestBatch>=observed.batch);
  const progress=same?session:observed,summary=progress?.inspection||(!same?scan?.inspection:null);
  if(summary?.mode!=='diagnostic')return null;
  try{validateInspectionSummary(summary);}catch{return null;}
  return {...summary,sessionId:progress?.sessionId||progress?.id||null,counts:progress?.counts||{},groups:asArray(scan?.inspection?.groups)};
}
function usesRetiredInspection(value){return value?.inspection?.mode==='diagnostic'||value?.inspectionPolicy?.mode==='diagnostic'||value?.config?.inspectionMode==='diagnostic';}
function inspectionResumeButton(value,{primary=false}={}){
  const id=value?.sessionId||value?.id;if(!id||state.mode==='static')return '';
  if(!usesRetiredInspection(value))return '';
  const restorable=value.inspection?.omitted||value.counts?.omitted||value.inspection?.linkChecks||value.counts?.checkedResources||hasRemaining(value);
  return restorable?`<button class="button ${primary?'primary':'secondary'} small" type="button" data-session-full="${escapeHtml(id)}" ${state.running?'disabled':''}>${escapeHtml(t('inspectionResumeFull'))}</button>`:'';
}
function renderInspectionSummary(scan=currentScan(),session=undefined,{actions=true}={}){
  const inspection=inspectionFor(scan,session);if(!inspection)return '';
  const counts=inspection.counts,groups=inspection.groups;
  return `<section class="inspection-summary" aria-labelledby="inspection-summary-title"><h2 id="inspection-summary-title">${escapeHtml(t('inspectionTitle'))}</h2><p><strong>${escapeHtml(t(inspection.omitted||inspection.linkChecks?'inspectionLegacyWarning':'inspectionLegacyRecord'))}</strong></p><p>${escapeHtml(t('inspectionLegacyBody'))}</p><p>${escapeHtml(inspection.focusPath?t('inspectionScope',{path:inspection.focusPath}):t('inspectionScopeRoot'))}</p><div class="inspection-counts"><div><strong>${number(counts.audited||0)}</strong><span>${escapeHtml(t('inspectionHtml'))}</span></div><div><strong>${number(inspection.linkChecks)}</strong><span>${escapeHtml(t('inspectionLinks'))}</span></div><div><strong>${number(inspection.omitted)}</strong><span>${escapeHtml(t('inspectionOmitted'))}</span></div><div><strong>${number(inspection.activePending)}</strong><span>${escapeHtml(t('inspectionPending'))}</span></div></div><p>${escapeHtml(t('inspectionCaution'))}</p><p>${escapeHtml(t('inspectionGroups',{n:number(inspection.groupCount)}))}</p><details><summary>${escapeHtml(t('inspectionShowGroups'))}</summary><p>${escapeHtml(t('inspectionSelectionReason'))}</p><p>${escapeHtml(t('inspectionGroupHint'))}</p>${groups.length?`<div class="inventory-wrap"><table class="inventory-table"><thead><tr><th>${escapeHtml(t('inspectionPattern'))}</th><th>${escapeHtml(t('inspectionGroupTotal'))}</th><th>${escapeHtml(t('inspectionRepresentative'))}</th></tr></thead><tbody>${groups.map(group=>`<tr><td><code>${escapeHtml(group.pattern)}</code><span class="inventory-note">${escapeHtml(group.language)}</span></td><td>${number(group.total)}</td><td>${asArray(group.selected).map(url=>urlLink(url,url,'inventory-url')).join('<br>')}</td></tr>`).join('')}</tbody></table></div>`:`<p>${escapeHtml(t('inspectionNoGroups'))}</p>`}</details>${actions&&inspection.sessionId?`<div class="session-actions">${inspection.omitted?`<button type="button" class="button secondary small" data-inspection-omitted="${escapeHtml(inspection.sessionId)}">${escapeHtml(t('inspectionOmittedOpen'))}</button>`:''}${inspectionResumeButton({...inspection,id:inspection.sessionId,inspection})}</div>`:''}</section>`;
}
function inspectionMarkdown(scan=currentScan()){
  const inspection=inspectionFor(scan);if(!inspection)return '';
  return `\n## ${t('inspectionTitle')}\n\n${t(inspection.omitted||inspection.linkChecks?'inspectionLegacyWarning':'inspectionLegacyRecord')}\n\n${t('inspectionLegacyBody')}\n\n${inspection.focusPath?t('inspectionScope',{path:inspection.focusPath}):t('inspectionScopeRoot')}\n\n- ${t('inspectionHtml')}: ${inspection.counts.audited||0}\n- ${t('inspectionLinks')}: ${inspection.linkChecks}\n- ${t('inspectionOmitted')}: ${inspection.omitted}\n- ${t('inspectionPending')}: ${inspection.activePending}\n\n${t('inspectionCaution')}\n\n${t('inspectionSelectionReason')}\n\n${inspection.groups.map(group=>`- ${markdownSafe(group.pattern)} (${markdownSafe(group.language)}): ${group.total}; ${group.selected.map(markdownSafe).join(', ')}`).join('\n')}\n`;
}
function urlCountValue(value){return value==null?t('countNotRecorded'):number(value);}
function urlCountEntries(progress,{totals=false}={}){
  const c=crawlUrlCounts(progress),holds=progress?.heldPageCount!==undefined||Array.isArray(progress?.heldPageUrls);
  return [['cumulativeAudited',c.auditedHtmlUrls],...(holds?[['cumulativeRunnablePages',c.runnablePageUrls],['cumulativeHeldPages',c.heldPageUrls]]:[['cumulativePendingPages',c.pendingPageUrls]]),['cumulativePendingResources',c.pendingResourceUrls],...(totals?[['cumulativeKnown',c.knownUrls],['cumulativePending',c.pendingUrls],['cumulativeCheckedResources',c.checkedResourceUrls]]:[['cumulativeKnown',c.knownUrls]])];
}
function pendingCountsText(progress){const c=crawlUrlCounts(progress);return c.heldPageUrls>0?t('pendingWithHolds',{pages:urlCountValue(c.runnablePageUrls),held:number(c.heldPageUrls),files:urlCountValue(c.pendingResourceUrls)}):c.pendingPageUrls===null?t('pendingBreakdownUnknown',{pending:urlCountValue(c.pendingUrls)}):t('pendingBreakdown',{pages:number(c.pendingPageUrls),files:number(c.pendingResourceUrls)});}
function urlCountsText(progress){return urlCountEntries(progress,{totals:true}).map(([label,value])=>`${t(label)}: ${urlCountValue(value)}`).join(' · ');}
function urlCountsMarkdown(progress){return urlCountEntries(progress,{totals:true}).map(([label,value])=>`- ${t(label)}: ${urlCountValue(value)}`).join('\n')+`\n\n${t('urlCountHint')}`;}
function progressSummary(checkpoint){return {version:1,sessionId:checkpoint.sessionId,batch:checkpoint.batch,startUrl:checkpoint.startUrl,origin:checkpoint.origin,basePath:checkpoint.basePath,counts:{...checkpoint.counts},...resourceProgressCounts(checkpoint),...holdProgressCounts(checkpoint),...(checkpoint.urlGrowth?{urlGrowth:checkpoint.urlGrowth}:{}),canContinue:checkpoint.canContinue,discoveryComplete:checkpoint.discoveryComplete,discoveryIssues:[...(checkpoint.discoveryIssues||[])],...(checkpoint.crawlRecovery?{crawlRecovery:checkpoint.crawlRecovery}:{}),...(checkpoint.inspection?{inspection:checkpoint.inspection}:{}),...(checkpoint.inspectionPolicy?{inspectionPolicy:checkpoint.inspectionPolicy}:{}),pendingSitemapCount:checkpoint.pendingSitemapCount??checkpoint.pendingSitemaps?.length??0,unavailable:unavailablePageCount(checkpoint)??0,nonHtml:checkpoint.nonHtml??checkpoint.processedOther?.filter(item=>item.state==='not-html').length??0};}
function validCheckpoint(value){return !!value&&value.version===1&&typeof value.sessionId==='string'&&Number.isInteger(value.batch)&&typeof value.startUrl==='string'&&typeof value.basePath==='string'&&['audited','processedOther','pending','pendingSitemaps','reviewedSitemaps'].every(key=>Array.isArray(value[key]))&&typeof value.canContinue==='boolean'&&validRecovery(value.crawlRecovery,value)&&validInspectionEvidence(value)&&validGrowthEvidence(value);}
function hasBatchCheckpoint(scan){const delta=scan?.continuationDelta,progress=progressOf(scan);return validCheckpoint(scan?.continuation)||!!(progress&&delta?.kind==='crawl-checkpoint-delta'&&delta.sessionId===progress.sessionId&&delta.batch===progress.batch);}
function hasRemaining(value){
  if(!value)return false;
  if(Array.isArray(value.pending)||Array.isArray(value.pendingSitemaps))return !!(value.pending?.length||value.pendingSitemaps?.length);
  return !!(value.canContinue||value.counts?.pending>0||value.pendingSitemapCount>0||value.canContinue===false&&value.discoveryComplete===false&&value.pendingSitemapCount==null);
}
function validGrowthEvidence(value,scan=null){
  try{
    if(value?.urlGrowth!==undefined)validateUrlGrowthState(value.urlGrowth,{origin:value.origin||scan?.effectiveOrigin||new URL(scan?.startUrl||value.startUrl).origin});
    const held=value?.heldPageCount??value?.heldPageUrls?.length;
    if(held!==undefined){
      if(!Number.isSafeInteger(held)||held<0||!value.counts||held>value.counts.pending-(value.pendingResourceCount??value.pendingResources?.length??0))return false;
      if(value.runnablePendingCount!==undefined&&value.runnablePendingCount!==value.counts.pending-held)return false;
      if(held&&(!value.urlGrowth?.causes?.length||value.discoveryComplete||scan?.coverage.complete))return false;
    }
    if(value?.urlGrowth?.limitation&&scan?.coverage.complete)return false;
    return true;
  }catch{return false;}
}
function validRecovery(value,scope=null){try{return value==null||!!validateCrawlRecovery(value,scope);}catch{return false;}}
function needsLegacyRecovery(value){return !!value&&legacyUrlLossStatus(value)==='present'&&(!value.crawlRecovery||!validRecovery(value.crawlRecovery));}
function canResumeSaved(value){return needsLegacyRecovery(value)||((holdProgressCounts(value).heldPageCount||0)>0?value.canContinue===true:hasRemaining(value));}
function renderCrawlIntegrity(scan=currentScan(),session=undefined,{actions=true}={}){
  const info=crawlIntegrity(scan,session===undefined?sessionFor(scan):session,{lang:state.lang});if(!info)return '';
  return `<section class="crawl-integrity" role="alert"><h2>${escapeHtml(info.title)}</h2><p>${escapeHtml(info.message)}</p>${info.recoveryMessage?`<p>${escapeHtml(info.recoveryMessage)}</p>`:''}${info.gapMessage?`<p>${escapeHtml(info.gapMessage)}</p>`:''}${info.waitingMessage?`<p>${escapeHtml(info.waitingMessage)}</p>`:''}${actions&&info.recoverable&&info.sessionId?`<button type="button" class="button primary" data-session-resume="${escapeHtml(info.sessionId)}" ${state.running?'disabled':''}>${escapeHtml(info.action)}</button>`:''}${info.issues.length?`<details><summary>${escapeHtml(info.rawLabel)}</summary><ul>${info.issues.map(issue=>`<li>${escapeHtml(issue)}</li>`).join('')}</ul></details>`:''}</section>`;
}
function sessionBatchCount(session){return session?.savedBatchCount??asArray(session?.batches).length;}
function compactSessionMetadata(session,items=session.batches||[]){
  const valid=value=>Number.isInteger(value)&&value>=0;
  const problems=items.filter(item=>item.errors>0||item.improvements>0);
  const result={...session,metadataVersion:1,batches:items.slice(-SESSION_WINDOW_SIZE),savedBatchCount:items.length,problemBatchCount:problems.length,problemBatches:problems.slice(0,SESSION_WINDOW_SIZE),findingTotals:{errors:items.reduce((sum,item)=>sum+(valid(item.errors)?item.errors:0),0),improvements:items.reduce((sum,item)=>sum+(valid(item.improvements)?item.improvements:0),0),unknown:items.some(item=>!valid(item.errors)||!valid(item.improvements))}};
  delete result.metadataLoaded;return result;
}
function appendBatchMetadata(previous,metadata,item){
  const base=previous?.metadataVersion===1?previous:compactSessionMetadata(previous||{batches:[]});
  const problem=item.errors>0||item.improvements>0;
  return {...metadata,metadataVersion:1,batches:[...base.batches,item].slice(-SESSION_WINDOW_SIZE),savedBatchCount:sessionBatchCount(base)+1,problemBatchCount:base.problemBatchCount+(problem?1:0),problemBatches:problem?[...base.problemBatches,item].slice(0,SESSION_WINDOW_SIZE):base.problemBatches,findingTotals:{errors:base.findingTotals.errors+item.errors,improvements:base.findingTotals.improvements+item.improvements,unknown:base.findingTotals.unknown}};
}
async function completeSessionMetadata(session,options=state.storageOptions){
  assertSessionReadable(session);
  if(!session||session.metadataVersion!==1||session.metadataLoaded)return session;
  const db=await openHistoryDb(),batches=await storageTransaction(db,'crawlBatchMetadata','readonly',(tx,{guard})=>{
    const items=[],request=tx.objectStore('crawlBatchMetadata').index('sessionId').openCursor(IDBKeyRange.only(session.id));
    request.onsuccess=guard(()=>{const cursor=request.result;if(!cursor)return;const {sessionId,...item}=cursor.value;items.push(item);cursor.continue();});return items;
  },options);
  assertSessionReadable(session);return {...session,batches,metadataLoaded:true};
}
async function loadHistory(){
  const generation=++state.historyGeneration;
  try{
    const db=await openHistoryDb();
    const sessions=await storageTransaction(db,'crawlSessions','readonly',(tx,{setResult,guard})=>{const items=[],request=tx.objectStore('crawlSessions').index('updatedAt').openCursor(null,'prev');request.onsuccess=guard(()=>{const cursor=request.result;if(!cursor||items.length>state.historyLimit){setResult(items);return;}if(!cursor.value.deleted&&!state.deletedSessionIds.has(cursor.value.id))items.push(cursor.value);cursor.continue();});},state.storageOptions);
    // Read date/id keys first. Repeated history refreshes reuse small display
    // metadata instead of cloning every visible standalone report again.
    const legacy=await readLegacyHistory(db,{limit:state.legacyHistoryLimit+1,cache:legacyHistoryMetadata,excludeIds:state.deletedLegacyIds},state.storageOptions);
    if(generation!==state.historyGeneration)return false;
    state.historyHasMore=sessions.length>state.historyLimit;state.sessions=sessions.slice(0,state.historyLimit);
    state.legacyHistoryHasMore=legacy.length>state.legacyHistoryLimit;state.legacyHistory=legacy.slice(0,state.legacyHistoryLimit);state.historyPersistent=true;
  }catch{if(generation!==state.historyGeneration)return false;state.historyPersistent=false;}
  renderHistory();updatePreviousBaseline();return state.historyPersistent;
}
async function showMoreHistory(kind){
  const key=kind==='legacy'?'legacyHistoryLimit':'historyLimit',previous=state[key];state[key]+=10;
  if(!await loadHistory()){state[key]=previous;throw new Error(t('historyMoreFailed'));}
}
async function saveCrawlBatch(report,config,autoContinue,{baseCheckpoint=state.runtimeBaseCheckpoint,recoveryBase=null}={}){
  const scan=scanOf(report),checkpoint=progressOf(scan);if(!hasBatchCheckpoint(scan))throw new Error('No resume checkpoint was returned.');
  const commitId=batchCommitId(report);
  const stopReason=(holdProgressCounts(checkpoint).heldPageCount||0)>0&&!checkpoint.canContinue?'url-growth-held':null;
  const progress=progressSummary(checkpoint),batchReport={...scan,crawlProgress:progress,batchSession:{...scan.batchSession,sessionId:checkpoint.sessionId,batch:checkpoint.batch,stopReason}};delete batchReport.continuation;delete batchReport.continuationDelta;
  let baseline=report.baseline;if(baseline?.continuation){baseline={...baseline,crawlProgress:progressSummary(baseline.continuation)};delete baseline.continuation;}
  const storedReport=report.kind==='comparison'?{...report,baseline,current:batchReport}:batchReport;
  const db=await openHistoryDb(),updatedAt=scan.finishedAt||new Date().toISOString();
  const transitionBase=scan.scopeTransition?(await readJournalCheckpoint(db,checkpoint.sessionId,state.storageOptions))||baseCheckpoint:null;
  const staged=await stageCheckpointWrite(db,{checkpoint:scan.continuation,delta:scan.continuationDelta,baseCheckpoint},{...state.storageOptions,keyRange:IDBKeyRange,onProgress:progress=>{
    state.storageOptions?.onProgress?.(progress);
    if(state.running&&state.job?.state==='saving'){
      const url=Number.isInteger(progress.processed)&&Number.isInteger(progress.total)?t('storagePreparingProgress',{n:number(progress.processed),total:number(progress.total)}):t('storagePreparingChunks',{n:number(progress.chunks||0)});
      state.job={...state.job,progress:{...state.job.progress,url}};scheduleProgressRender();
    }
  }});
  let metadata;
  try{metadata=await storageTransaction(db,['crawlSessions','crawlBatches','crawlBatchMetadata',...CHECKPOINT_JOURNAL_STORES],'readwrite',(tx,controls)=>{
    const {setResult,guard}=controls,sessions=tx.objectStore('crawlSessions'),batches=tx.objectStore('crawlBatches'),batchMetadata=tx.objectStore('crawlBatchMetadata');
    const request=sessions.get(checkpoint.sessionId);
    request.onsuccess=guard(()=>{
      const previous=request.result;assertSessionReadable(previous,checkpoint.sessionId);
      if(previous&&previous.latestBatch>=checkpoint.batch){
        // A retry of this exact committed result is idempotent. Another tab
        // can reach the same batch number with a different frontier; accepting
        // that result would let later deltas corrupt the committed journal.
        if(previous.latestBatch===checkpoint.batch&&previous.lastCommitId===commitId){setResult(previous);return;}
        throw Object.assign(new Error(t('storageConflict')),{code:'PAGEGATE_CRAWL_CONFLICT'});
      }
      if(recoveryBase&&(!!previous!==recoveryBase.exists||previous?.latestBatch!==recoveryBase.latestBatch||previous?.updatedAt!==recoveryBase.updatedAt||previous?.lastCommitId!==recoveryBase.lastCommitId))throw Object.assign(new Error(t('crawlRecoveryChanged')),{code:'PAGEGATE_CRAWL_CONFLICT'});
      const batchMeta={batch:checkpoint.batch,commitId,stopReason,finishedAt:updatedAt,pages:scan.coverage.pagesFetched,audited:scan.seoAudit?.pagesEvaluated?.length||0,errors:scan.findings.filter(f=>f.severity==='error').length,improvements:scan.findings.filter(isImprovement).length,findings:scan.findings.length,unverified:scan.coverage.unverified,checks:scan.coverage.checksPerformed};
      const result=appendBatchMetadata(previous,{id:checkpoint.sessionId,startUrl:checkpoint.startUrl,createdAt:previous?.createdAt||scan.startedAt||updatedAt,updatedAt,latestBatch:checkpoint.batch,lastCommitId:commitId,stopReason,counts:{...checkpoint.counts},unavailable:progress.unavailable,nonHtml:progress.nonHtml,pendingSitemapCount:progress.pendingSitemapCount,...resourceProgressCounts(progress),...holdProgressCounts(progress),...(progress.urlGrowth?{urlGrowth:progress.urlGrowth}:{}),canContinue:checkpoint.canContinue,discoveryComplete:checkpoint.discoveryComplete,discoveryIssues:progress.discoveryIssues,...(progress.crawlRecovery?{crawlRecovery:progress.crawlRecovery}:{}),inspection:progress.inspection,inspectionPolicy:progress.inspectionPolicy,config:{...config,releaseUrlGrowthHolds:undefined,startUrl:checkpoint.startUrl,basePath:checkpoint.basePath},autoContinue:config.releaseUrlGrowthHolds?(previous?.autoContinue??true):!!autoContinue},batchMeta);
      // Migrate the small legacy batch index once. Subsequent commits append
      // one index entry and replace only constant-size session totals.
      if(previous&&previous.metadataVersion!==1)for(const item of asArray(previous.batches))batchMetadata.put({sessionId:checkpoint.sessionId,...item});
      batchMetadata.add({sessionId:checkpoint.sessionId,...batchMeta});
      batches.add({sessionId:checkpoint.sessionId,batch:checkpoint.batch,createdAt:updatedAt,report:storedReport});
      prepareCheckpointWrite(tx,controls,{checkpoint:scan.continuation,delta:scan.continuationDelta,baseCheckpoint,scopeTransition:scan.scopeTransition,transitionBase,staged});
      sessions.put(result);setResult(result);
    });
  },state.storageOptions);}finally{await discardStagedCheckpointWrite(db,staged,{...state.storageOptions,keyRange:IDBKeyRange}).catch(()=>{});}
  // A successful save ends at the atomic commit. Rendering or loading earlier
  // reports must never turn a committed batch into a reported storage failure.
  const recent=[metadata,...state.sessions.filter(item=>item.id!==metadata.id)].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));state.historyHasMore=state.historyHasMore||recent.length>state.historyLimit;state.sessions=recent.slice(0,state.historyLimit);state.historyPersistent=true;state.checkpoint=progress;state.lastSavedCheckpoint=progress;
  // The committed journal now owns the full ledger. Keep only the current
  // report and its small totals in UI state, alongside the live crawler Sets.
  if(state.report===report){state.report=storedReport;state.coverageModelCache=null;state.crawlModelCache=null;}
  if(state.job?.report===report)state.job={...state.job,report:storedReport};
  if(state.runtimeProgress?.sessionId===checkpoint.sessionId||state.runtimeBaseCheckpoint?.sessionId===checkpoint.sessionId)state.runtimeBaseCheckpoint=null;
  if(state.importedCheckpoint?.checkpoint?.sessionId===checkpoint.sessionId&&state.importedCheckpoint.checkpoint.batch<=checkpoint.batch)state.importedCheckpoint=null;
  if(state.pendingSave?.report===report)state.pendingSave=null;
  if(recoveryBase&&state.runtimeRecoveryBase===recoveryBase)state.runtimeRecoveryBase=null;
  rememberOpenedSession(checkpoint.sessionId);return metadata;
}
async function persistPendingSave(){
  const pending=state.pendingSave;if(!pending)return;
  await saveCrawlBatch(pending.report,pending.config,pending.automatic,{baseCheckpoint:pending.baseCheckpoint,recoveryBase:pending.recoveryBase});
  state.persistenceError=false;
}
async function rememberScan(report){
  // Legacy/comparison snapshots without continuation are retained without bulk-loading earlier reports.
  const entry={id:globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`,createdAt:scanOf(report).finishedAt||new Date().toISOString(),report};
  const db=await openHistoryDb();await storageTransaction(db,'checks','readwrite',tx=>{tx.objectStore('checks').put(entry);},state.storageOptions);
  rememberLegacyIdentity(report,entry.id);if(state.report===report)state.openedLegacyId=entry.id;
  const scan=scanOf(report),metadata={id:entry.id,createdAt:entry.createdAt,startUrl:scan.startUrl,pages:scan.coverage.pagesFetched};legacyHistoryMetadata.set(entry.id,metadata);const recent=[metadata,...state.legacyHistory];state.legacyHistoryHasMore=state.legacyHistoryHasMore||recent.length>state.legacyHistoryLimit;state.legacyHistory=recent.slice(0,state.legacyHistoryLimit);
}
// Keep finding evidence, not every page and every checked URL, in the session view.
// Each context remains separate: reference IDs are local to a batch.
function findingSnapshot(scan){
  const ids=new Set(scan.findings.flatMap(f=>f.evidenceIds)),targets=new Set(scan.findings.map(f=>stripHash(f.targetUrl)));
  const result={schemaVersion:1,kind:'scan',toolVersion:scan.toolVersion,startUrl:scan.startUrl,effectiveOrigin:scan.effectiveOrigin,startedAt:scan.startedAt,finishedAt:scan.finishedAt,config:scan.config,coverage:{...scan.coverage},findings:scan.findings,references:scan.references.filter(ref=>ids.has(ref.id)),checks:scan.checks.filter(check=>targets.has(stripHash(check.requestedUrl))||check.finalUrl&&targets.has(stripHash(check.finalUrl))),pages:[],evidenceOnly:true};
  const progress=progressOf(scan);if(progress)result.crawlProgress=scan.continuation?progressSummary(scan.continuation):{...progress};
  if(progress&&scan.batchSession)result.batchSession={sessionId:progress.sessionId,batch:progress.batch,stopReason:crawlStopReason(scan)};
  if(scan.seoAudit)result.seoAudit={version:scan.seoAudit.version,pagesEvaluated:[]};
  result.coverageDiagnostics=compactCoverageDiagnostics(scan);
  result.crawlDiagnostics=compactCrawlDetails(scan);
  return result;
}
const sessionStatistics=new WeakMap();
function sessionFindingStats(summary=state.sessionFindings){
  if(!summary)return null;
  if(sessionStatistics.has(summary))return sessionStatistics.get(summary);
  const scans=[...summary.batches.values()],findings=scans.flatMap(scan=>scan.findings),saved=summary.windowed?summary.metadata.batches.length:scans.length;
  const totals=summary.windowed?savedSessionFindings(summary.metadata):null;
  const result={errors:totals?.errors??findings.filter(f=>f.severity==='error').length,improvements:totals?.improvements??findings.filter(isImprovement).length,findings:findings.length,saved,total:summary.latestBatch,missing:Math.max(0,summary.latestBatch-saved)+(summary.windowed?summary.missingBatches?.length||0:0),loaded:scans.length,unverified:scans.reduce((sum,scan)=>sum+scan.coverage.unverified,0)};
  sessionStatistics.set(summary,result);return result;
}
function sessionView(){return state.reportScope==='session'&&state.sessionFindings?.id===progressOf(currentScan())?.sessionId;}
function rememberOpenedSession(id){try{localStorage.setItem('pagegate-last-session',id);}catch{}}
async function collectSessionFindings(session,{latest=null,offset=0,all=false,generation=null}={}){
  const items=[...session.batches].sort((a,b)=>a.batch-b.batch),windowed=!all&&items.length>SESSION_WINDOW_SIZE;
  offset=windowed?Math.max(0,Math.min(Math.trunc(Number(offset)||0),Math.floor((items.length-1)/SESSION_WINDOW_SIZE)*SESSION_WINDOW_SIZE)):0;
  const selected=windowed?items.slice(offset,offset+SESSION_WINDOW_SIZE):items,batches=new Map(),missingBatches=[];
  const old=state.sessionFindings?.id===session.id?state.sessionFindings:null;
  for(const batch of selected){
    if(generation!=null&&generation!==state.findingsGeneration)return null;
    if(old?.batches.has(batch.batch)){batches.set(batch.batch,old.batches.get(batch.batch));continue;}
    const candidate=progressOf(scanOf(latest))?.batch===batch.batch?latest:(await databaseGet('crawlBatches',[session.id,batch.batch]))?.report;
    const scan=scanOf(candidate);
    if(scan&&validateScan(scan)&&progressOf(scan)?.sessionId===session.id&&progressOf(scan)?.batch===batch.batch)batches.set(batch.batch,findingSnapshot(scan));
    else missingBatches.push(batch.batch);
    // Storage reads yield too, but an explicit yield also covers cached/imported
    // reports and keeps range navigation responsive while preparing evidence.
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  return {id:session.id,latestBatch:session.latestBatch,batches,metadata:session,windowed,offset,windowSize:SESSION_WINDOW_SIZE,batchCount:items.length,from:selected[0]?.batch||0,to:selected.at(-1)?.batch||0,missingBatches};
}
async function openSession(sessionId,{latest=null,show=true,offset=0}={}){
  const generation=++state.findingsGeneration,session=await completeSessionMetadata(await availableSession(sessionId));
  if(!session)throw new Error(t('resumeUnavailable'));
  let report=latest||(await databaseGet('crawlBatches',[sessionId,session.latestBatch]))?.report;
  if(!report){for(const batch of [...session.batches].sort((a,b)=>b.batch-a.batch)){const candidate=(await databaseGet('crawlBatches',[sessionId,batch.batch]))?.report;if(candidate&&validateReport(candidate)){report=candidate;break;}}}
  if(!report)throw new Error(t('resumeUnavailable'));
  const summary=await collectSessionFindings(session,{latest:report,offset,generation});
  if(!summary||generation!==state.findingsGeneration)return;
  // Check deletion again after report reads without replaying the URL ledger.
  await availableSession(sessionId);if(generation!==state.findingsGeneration)return;
  // Opening findings needs report evidence and small totals, not a replay of
  // every completed/waiting URL. Read that ledger only for an explicit URL
  // inventory, resume or export. Reuse an already loaded matching snapshot.
  const checkpoint=state.coverageCheckpoint;
  state.coverageCheckpoint=checkpoint?.sessionId===sessionId&&checkpoint.batch===session.latestBatch?checkpoint:null;
  state.sessions=[session,...state.sessions.filter(item=>item.id!==sessionId)].slice(0,state.historyLimit);
  setReport(report,{label:t('sessionAllResults'),scope:report.kind==='comparison'?'batch':'session',summary});
  rememberOpenedSession(sessionId);if(show)setView('report');
}
function sessionWindowNote(summary=state.sessionFindings){
  return summary?.windowed?t('sessionWindowExport',{from:number(summary.from),to:number(summary.to)}):'';
}
function renderSessionWindow(){
  const summary=state.sessionFindings;if(!sessionView()||!summary?.windowed)return '';
  const values={from:number(summary.from),to:number(summary.to),total:number(summary.batchCount)};
  return `<section class="session-window" aria-label="${escapeHtml(t('sessionAllResults'))}"><h3>${escapeHtml(t('sessionWindow',values))}</h3><p>${escapeHtml(t('sessionWindowHint'))}</p><div class="session-actions"><button type="button" class="button secondary small" data-session-window="${escapeHtml(summary.id)}" data-offset="${Math.max(0,summary.offset-SESSION_WINDOW_SIZE)}" ${summary.offset===0?'disabled':''}>${escapeHtml(t('sessionWindowPrevious'))}</button><button type="button" class="button secondary small" data-session-window="${escapeHtml(summary.id)}" data-offset="${summary.offset+SESSION_WINDOW_SIZE}" ${summary.offset+SESSION_WINDOW_SIZE>=summary.batchCount?'disabled':''}>${escapeHtml(t('sessionWindowNext'))}</button><label for="session-window-batch">${escapeHtml(t('sessionBatchNumber'))}</label><input id="session-window-batch" class="text-input batch-number" type="number" min="1" max="${summary.latestBatch}" value="${summary.from}" inputmode="numeric"><button type="button" class="button secondary small" data-session-jump="${escapeHtml(summary.id)}">${escapeHtml(t('sessionWindowGo'))}</button></div></section>`;
}
async function restoreSession(){
  if(state.report||!state.sessions.length)return false;
  let id;try{id=localStorage.getItem('pagegate-last-session');}catch{}
  const session=state.sessions.find(item=>item.id===id)||state.sessions[0];
  try{await openSession(session.id);return true;}catch{return false;}
}
async function openSavedBatch(sessionId,batch){
  if(!Number.isInteger(Number(batch))||Number(batch)<1)throw new Error(t('sessionRangeUnavailable'));
  const generation=++state.findingsGeneration;await availableSession(sessionId);const saved=await databaseGet('crawlBatches',[sessionId,Number(batch)]);if(!saved?.report)throw new Error(t('resumeUnavailable'));
  if(generation!==state.findingsGeneration)return;
  setReport(saved.report,{label:t('sessionSnapshot',{n:number(batch)})});rememberOpenedSession(sessionId);setView('report');
}
async function openLegacyReport(id){assertLegacyReadable(id);const saved=await databaseGet('checks',id);assertLegacyReadable(id);if(!saved?.report)throw new Error(t('resumeUnavailable'));rememberLegacyIdentity(saved.report,id);return saved.report;}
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
function savedSessionFindings(session,expectedBatch=session?.latestBatch||0){
  if(session?.metadataVersion===1&&session.findingTotals){const total=Math.max(expectedBatch,session.latestBatch),saved=sessionBatchCount(session);return {batches:session.batches,total,saved,missing:Math.max(0,total-saved),...session.findingTotals,problemBatches:session.problemBatches,problemBatchCount:session.problemBatchCount};}
  const byBatch=new Map();for(const item of asArray(session?.batches))if(Number.isInteger(item?.batch)&&item.batch>0)byBatch.set(item.batch,item);
  const batches=[...byBatch.values()].sort((a,b)=>a.batch-b.batch),valid=value=>Number.isInteger(value)&&value>=0,total=batches.reduce((highest,item)=>Math.max(highest,item.batch),Math.max(Number(expectedBatch)||0,Number(session?.latestBatch)||0));
  const errors=batches.reduce((sum,item)=>sum+(valid(item.errors)?item.errors:0),0),improvements=batches.reduce((sum,item)=>sum+(valid(item.improvements)?item.improvements:0),0),unknown=batches.some(item=>!valid(item.errors)||!valid(item.improvements));
  const problemBatches=batches.filter(item=>item.errors>0||item.improvements>0);return {batches,total,saved:batches.length,missing:Math.max(0,total-batches.length),errors,improvements,unknown,problemBatches,problemBatchCount:problemBatches.length};
}
function sessionFor(scan){const id=progressOf(scan)?.sessionId;return state.sessions.find(session=>session.id===id)||null;}
function renderBatchPicker(items,id,{first=false,problems=false,total=items.length,max=null}={}){
  const ordered=[...items].sort((a,b)=>first?a.batch-b.batch:b.batch-a.batch),value=ordered[0]?.batch||1;
  if(total>SESSION_WINDOW_SIZE)return `<label class="batch-number-label" for="${escapeHtml(id)}">${escapeHtml(t('sessionBatchNumber'))}<input class="text-input batch-number" id="${escapeHtml(id)}" type="number" min="1" max="${max??items.reduce((max,item)=>Math.max(max,item.batch),1)}" value="${value}" inputmode="numeric"></label>`;
  return `<select class="text-input batch-select" id="${escapeHtml(id)}">${ordered.map(batch=>`<option value="${batch.batch}">${escapeHtml(problems?t('problemBatchOption',{batch:number(batch.batch),errors:number(batch.errors),improvements:number(batch.improvements)}):t('batchLabel',{n:number(batch.batch)}))}</option>`).join('')}</select>`;
}
function renderSavedFindings(session,{compact=false,expectedBatch=0}={}){
  if(!session)return `<div class="saved-findings unknown"><p>${escapeHtml(t('savedFindingUnavailable'))}</p></div>`;
  const stats=savedSessionFindings(session,expectedBatch),context=compact?'history':'report',selectId=`problem-${context}-${session.id}`;
  return `<div class="saved-findings ${compact?'compact':''} ${stats.errors||stats.improvements||stats.missing||stats.unknown?'attention':''}">${!compact?`<h3>${escapeHtml(t('savedFindingsTitle'))}</h3>`:''}<strong>${escapeHtml(t('savedFindingTotals',{errors:number(stats.errors),improvements:number(stats.improvements)}))}</strong><p>${escapeHtml(t('savedFindingScope',{saved:number(stats.saved),total:number(stats.total)}))}${stats.missing?` ${escapeHtml(t('savedFindingMissing',{missing:number(stats.missing)}))}`:''}${stats.unknown?` ${escapeHtml(t('savedFindingUnknown'))}`:''}</p><button type="button" class="button secondary small" data-open-improvements="${escapeHtml(session.id)}">${escapeHtml(t('viewImprovements'))} (${number(stats.improvements)})</button>${stats.problemBatches.length?`<div class="problem-batch-actions"><label class="sr-only" for="${escapeHtml(selectId)}">${escapeHtml(t('problemBatchLabel'))}</label>${renderBatchPicker(stats.problemBatches,selectId,{first:true,problems:true,total:stats.problemBatchCount,max:session.latestBatch})}<button class="button secondary small" type="button" data-problem-session="${escapeHtml(session.id)}" data-problem-select="${escapeHtml(selectId)}">${escapeHtml(t('openProblemBatch'))}</button></div>`:''}</div>`;
}
function historyTargetBusy(kind,id){
  if(kind==='legacy')return !!(state.running&&(state.openedLegacyId===id||state.job?.report&&legacyReportIds.get(state.job.report)===id)||state.aiExport?.running&&state.aiExport.legacyId===id);
  if(progressOf(scanOf(state.pendingSave?.report))?.sessionId===id)return true;
  if(state.aiExport?.running&&state.aiExport.sessionId===id)return true;
  if(!state.running)return false;
  const active=[state.checkpoint?.sessionId,state.runtimeProgress?.sessionId,state.runtimeBaseCheckpoint?.sessionId,state.pauseSessionId,progressOf(scanOf(state.job?.report))?.sessionId].filter(Boolean);
  return active.includes(id)||!active.length&&progressOf(currentScan())?.sessionId===id;
}
function requireHistoryTargetIdle(kind,id){if(historyTargetBusy(kind,id))throw historyError('PAGEGATE_HISTORY_BUSY','historyDeleteBusy');}
function historyDateLabel(value){const d=new Date(value);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat(state.lang==='ja'?'ja-JP':'en-US',{year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(d):'—';}
function historySelectionKey(kind,id){return JSON.stringify([kind,id]);}
function selectedHistoryEntries(){return [...state.historySelection].map(key=>{const [kind,id]=JSON.parse(key);return {kind,id};});}
function historyTargetBeingDeleted(kind,id){return !!(id&&state.historyDeletion?.working&&state.historyDeletion.entries.some(entry=>entry.kind===kind&&entry.id===id));}
function visibleHistoryEntries(){return [...state.sessions.map(item=>({kind:'session',id:item.id})),...state.legacyHistory.map(item=>({kind:'legacy',id:item.id}))];}
function toggleHistorySelection(kind,id,checked){
  if(state.historyDeletion?.working||!['session','legacy'].includes(kind)||typeof id!=='string'||!id)return;
  const key=historySelectionKey(kind,id);
  if(checked){if(!visibleHistoryEntries().some(entry=>entry.kind===kind&&entry.id===id)||historyTargetBusy(kind,id))return;state.historySelection.add(key);}
  else state.historySelection.delete(key);
  renderHistorySelection();
}
function selectVisibleHistory(checked=true){
  if(state.historyDeletion?.working)return;
  for(const {kind,id} of visibleHistoryEntries()){
    const key=historySelectionKey(kind,id);
    if(checked&&!historyTargetBusy(kind,id))state.historySelection.add(key);
    else if(!checked)state.historySelection.delete(key);
  }
  renderHistorySelection();
}
function clearHistorySelection(){if(state.historyDeletion?.working)return;state.historySelection.clear();renderHistorySelection();}
function renderHistorySelection(){
  const working=!!state.historyDeletion?.working,selected=selectedHistoryEntries(),busy=selected.some(entry=>historyTargetBusy(entry.kind,entry.id));
  const canSelect=visibleHistoryEntries().some(entry=>!historyTargetBusy(entry.kind,entry.id));
  const toolbar=$('#history-toolbar');
  if(toolbar)toolbar.innerHTML=`<button class="button secondary small" type="button" data-select-visible ${working||!canSelect?'disabled':''}>${escapeHtml(t('historySelectVisible'))}</button><button class="text-button" type="button" data-clear-history-selection ${working||!selected.length?'disabled':''}>${escapeHtml(t('historyClearSelection'))}</button><button class="button danger small" type="button" data-delete-selected ${working||busy||!selected.length?'disabled':''}>${escapeHtml(t(working?'deletingHistory':'historyDeleteSelected',{n:number(selected.length)}))}</button>`;
  for(const checkbox of $$('[data-select-history]')){
    const {selectHistory:kind,historyId:id}=checkbox.dataset,checked=state.historySelection.has(historySelectionKey(kind,id));
    checkbox.checked=checked;checkbox.disabled=working||!checked&&historyTargetBusy(kind,id);checkbox.closest('.history-row')?.classList.toggle('selected',checked);
  }
}
async function deleteSelectedHistory(){return deleteHistoryEntries(selectedHistoryEntries());}
function clearDeletedHistory(kind,id){
  state.historyGeneration++;state.findingsGeneration++;
  const currentMatches=kind==='legacy'?state.openedLegacyId===id:progressOf(currentScan())?.sessionId===id;
  const improvementMatches=kind==='session'&&state.improvements?.sessionId===id||kind==='legacy'&&currentMatches;
  if(kind==='session'){
    state.deletedSessionIds.add(id);state.sessions=state.sessions.filter(item=>item.id!==id);
    for(const key of ['checkpoint','lastSavedCheckpoint','coverageCheckpoint','pendingCheckpoint','runtimeProgress','runtimeBaseCheckpoint'])if(state[key]?.sessionId===id)state[key]=null;
    if(state.importedCheckpoint?.checkpoint?.sessionId===id){state.importedCheckpoint=null;}
    if(state.resumeConnectionSession===id)state.resumeConnectionSession=null;
    if(state.pauseSessionId===id){state.pauseSessionId=null;state.pauseReason='';state.pauseBatch=null;state.persistenceError=false;state.activeConfig=null;state.crawlRuntime=null;state.runtimeExport=null;}
    if(state.sessionFindings?.id===id)state.sessionFindings=null;
    if(progressOf(state.forcedBaseline)?.sessionId===id)state.forcedBaseline=null;
    if(progressOf(scanOf(state.job?.report))?.sessionId===id&&!state.running){state.job=null;state.jobId=null;}
    try{if(localStorage.getItem('pagegate-last-session')===id)localStorage.removeItem('pagegate-last-session');}catch{}
  }else{
    state.deletedLegacyIds.add(id);legacyHistoryMetadata.delete(id);state.legacyHistory=state.legacyHistory.filter(item=>item.id!==id);
    if(state.forcedBaseline&&legacyReportIds.get(state.forcedBaseline)===id)state.forcedBaseline=null;
    if(state.job?.report&&legacyReportIds.get(state.job.report)===id&&!state.running){state.job=null;state.jobId=null;}
  }
  if(improvementMatches)cancelImprovements({clear:true});
  if(kind==='session'&&state.aiExport?.sessionId===id||kind==='legacy'&&state.aiExport?.legacyId===id){state.aiExport.controller?.abort();state.aiExport=null;}
  if(currentMatches){
    state.report=null;state.openedLegacyId=null;state.label='';state.isDemo=false;state.exportJobId=null;state.reportScope='batch';state.sessionFindings=null;state.coverageModelCache=null;state.crawlModelCache=null;state.crawlFocusedRow=null;state.crawlUrl=null;state.selectedKey=null;state.query='';state.tablePage=1;state.explorer='issues';state.reportNeedsRender=false;
    state.view='scan';
  }else if(improvementMatches){state.explorer='issues';if(!state.report)state.view='scan';}
  state.historySelection.delete(historySelectionKey(kind,id));
  return currentMatches||improvementMatches;
}
function renderAfterHistoryDeletion(viewChanged,previousView){
  if(!state.importedCheckpoint)$('#checkpoint-import-panel').hidden=true;
  if(!state.report){$('#report-label').hidden=true;$$('[data-recheck-current],[data-recheck-whole]').forEach(button=>{button.hidden=true;});renderEmptyReport(t('historyDeleted'));}
  else if(viewChanged)renderReport();
  if(viewChanged&&previousView!==state.view)setView(state.view);
  renderAiExportStatus();updateBaselineControl();renderHistory();renderProgress();
}
async function deleteHistoryEntries(requested){
  if(state.historyDeletion?.working)throw historyError('PAGEGATE_HISTORY_DELETING','historyDeleting');
  const unique=new Map();
  for(const entry of asArray(requested)){
    if(!['session','legacy'].includes(entry?.kind)||typeof entry.id!=='string'||!entry.id)throw new TypeError('A saved history identity is required.');
    unique.set(historySelectionKey(entry.kind,entry.id),{kind:entry.kind,id:entry.id});
  }
  const entries=[...unique.values()];if(!entries.length)return false;
  // Lock every selected identity before yielding. Resume/export/save paths use
  // this same membership check; metadata reads below do not re-enter that lock.
  state.historyDeletion={entries,working:true};state.historyDeleteError='';
  try{
    for(const entry of entries)requireHistoryTargetIdle(entry.kind,entry.id);
    renderHistory();
    const selection={sessions:[],legacy:[]},db=await openHistoryDb();
    for(const {kind,id} of entries){
      const saved=kind==='session'?await readCrawlRecord(db,'crawlSessions',id,state.storageOptions):await readLegacyHistoryIdentity(db,id,{...state.storageOptions,createdAtHint:state.legacyHistory.find(item=>item.id===id)?.createdAt});
      if(kind==='session')selection.sessions.push(saved&&!saved.deleted?{sessionId:id,expectedUpdatedAt:saved.updatedAt,expectedLatestBatch:saved.latestBatch,expectedSavedBatchCount:sessionBatchCount(saved)}:{sessionId:id});
      else selection.legacy.push(saved?{id,expectedCreatedAt:saved.createdAt}:{id});
    }
    for(const entry of entries)requireHistoryTargetIdle(entry.kind,entry.id);
    await deleteSavedHistory(db,selection,{...state.storageOptions,keyRange:IDBKeyRange});
  }catch(error){
    state.historyDeletion=null;
    const message=error.code==='PAGEGATE_HISTORY_CHANGED'?t('historyDeleteChanged'):error.code==='PAGEGATE_HISTORY_BUSY'?t('historyDeleteBusy'):error.code==='PAGEGATE_STORAGE_TIMEOUT'?t('storageTimeout'):t('historyDeleteFailed');
    error.message=message;state.historyDeleteError=message;
    try{renderHistory();showInlineError('#history-delete-error',message);}catch{}
    throw error;
  }
  // The write has committed. Clear all requested identities, including stale
  // entries already deleted by another tab, before doing any DOM work.
  state.historyDeletion=null;const previousView=state.view;let viewChanged=false;
  for(const {kind,id} of entries)viewChanged=clearDeletedHistory(kind,id)||viewChanged;
  try{renderAfterHistoryDeletion(viewChanged,previousView);await loadHistory();}
  catch{notify(t('historyDeletedRefresh'),true);return true;}
  notify(t('historyDeleted'));return true;
}
function historyRowSelection(kind,id,url,date){
  const selected=state.historySelection.has(historySelectionKey(kind,id)),disabled=!!state.historyDeletion?.working||!selected&&historyTargetBusy(kind,id);
  return `<label class="history-select"><input type="checkbox" data-select-history="${kind}" data-history-id="${escapeHtml(id)}" ${selected?'checked':''} ${disabled?'disabled':''} aria-label="${escapeHtml(t('historySelectEntry',{url,date:historyDateLabel(date)}))}"></label>`;
}
function historyDeleteButton(kind,id){
  const busy=historyTargetBusy(kind,id),working=historyTargetBeingDeleted(kind,id);
  return `<button class="button danger small history-delete-button" type="button" data-delete-${kind}="${escapeHtml(id)}" ${busy||state.historyDeletion?.working?'disabled':''}>${escapeHtml(t(working?'deletingHistory':kind==='session'?'deleteSession':'deleteLegacy'))}</button>${busy?`<small class="history-delete-busy">${escapeHtml(t('historyBusyLabel'))}</small>`:''}`;
}
function renderHistory(){
  const panel=$('#history-panel');panel.hidden=state.mode==='static'&&!state.sessions.length&&!state.legacyHistory.length;
  const sessions=state.sessions.map(session=>`<article class="history-row ${state.historySelection.has(historySelectionKey('session',session.id))?'selected':''}">${historyRowSelection('session',session.id,session.startUrl,session.updatedAt)}<div class="history-site"><strong class="history-url">${escapeHtml(session.startUrl)}</strong><span>${escapeHtml(historyDateLabel(session.updatedAt))} · ${escapeHtml(t('sessionBatchCount',{n:number(sessionBatchCount(session))}))}</span><span>${escapeHtml(t('cumulativeAudited'))}: ${number(session.counts?.audited||0)} · ${escapeHtml(pendingCountsText(session))}</span>${renderSavedFindings(session,{compact:true})}${session.discoveryComplete===false||session.crawlRecovery?`<p class="history-integrity">${escapeHtml(t(legacyUrlLossStatus(session)==='present'||session.crawlRecovery?'historyUrlLoss':session.inspection?'inspectionHistory':'historyIncomplete',{n:number(session.inspection?.omitted||0)}))}</p>`:''}</div><div class="history-actions"><button class="button primary small" type="button" data-session-all="${escapeHtml(session.id)}" ${state.running?'disabled':''}>${escapeHtml(t('sessionAllResults'))}</button>${inspectionResumeButton(session)}${canResumeSaved(session)&&!usesRetiredInspection(session)?`<button class="button secondary small" type="button" data-session-resume="${escapeHtml(session.id)}" ${state.running?'disabled':''}>${escapeHtml(t('resumeSession'))}</button>`:''}<details><summary>${escapeHtml(t('sessionChooseBatch'))}</summary><label class="sr-only" for="session-batch-${escapeHtml(session.id)}">${escapeHtml(t('openBatch'))}</label>${renderBatchPicker(session.batches,`session-batch-${session.id}`,{total:sessionBatchCount(session),max:session.latestBatch})}<button class="button secondary small" type="button" data-session-open="${escapeHtml(session.id)}">${escapeHtml(t('openBatch'))}</button></details>${historyDeleteButton('session',session.id)}</div></article>`).join('');
  const legacy=state.legacyHistory.map(entry=>`<article class="history-row ${state.historySelection.has(historySelectionKey('legacy',entry.id))?'selected':''}">${historyRowSelection('legacy',entry.id,entry.startUrl,entry.createdAt)}<div class="history-site"><strong class="history-url">${escapeHtml(entry.startUrl)}</strong><span>${escapeHtml(historyDateLabel(entry.createdAt))} · ${number(entry.pages)} ${escapeHtml(t('pages'))}</span></div><div class="history-actions"><button class="button secondary small" type="button" data-history-open="${escapeHtml(entry.id)}">${escapeHtml(t('historyOpen'))}</button>${state.mode!=='static'?`<button class="button secondary small" type="button" data-history-whole="${escapeHtml(entry.id)}">${escapeHtml(t('recheckWhole'))}</button><button class="button subtle small" type="button" data-history-recheck="${escapeHtml(entry.id)}">${escapeHtml(t('historyRecheck'))}</button>`:''}${historyDeleteButton('legacy',entry.id)}</div></article>`).join('');
  panel.innerHTML=`<div class="history-heading"><div><h2 id="history-title">${icon('clock')}${escapeHtml(t('sessionHistory'))}</h2><p>${escapeHtml(t(state.historyPersistent?'sessionHistoryHint':'historyTemporary'))}</p></div></div>${sessions||legacy?`<div id="history-toolbar" class="history-toolbar" role="group" aria-label="${escapeHtml(t('historySelectionGroup'))}"></div><p class="history-delete-scope">${escapeHtml(t('historyDeleteScope'))}</p>`:''}<div id="history-delete-error" class="inline-error" role="alert" hidden></div>${sessions?`<div class="history-list">${sessions}</div>`:`<p class="history-empty">${escapeHtml(t('historyEmpty'))}</p>`}${state.historyHasMore?`<button class="button secondary small history-more" type="button" data-history-more="session">${escapeHtml(t('moreSessions'))}</button>`:''}${legacy?`<section class="legacy-history"><h3>${escapeHtml(t('olderReports'))}</h3>${legacy}${state.legacyHistoryHasMore?`<button class="button secondary small history-more" type="button" data-history-more="legacy">${escapeHtml(t('moreLegacyReports'))}</button>`:''}</section>`:''}`;
  renderHistorySelection();showInlineError('#history-delete-error',state.historyDeleteError);
}

function presetBudget(name){
  const requested=SCAN_PRESETS[name]||SCAN_PRESETS.whole;
  return {maxPages:Math.min(requested.maxPages,Number($('#max-pages').max)||10000),maxChecks:Math.min(requested.maxChecks,Number($('#max-checks').max)||100000)};
}
function updateScanBudget(){
  for(const name of Object.keys(SCAN_PRESETS)){
    const budget=presetBudget(name),label=$(`[data-preset-budget="${name}"]`);
    if(label)label.textContent=t(name==='whole'?'presetAutoBudget':'presetBudget',{pages:number(budget.maxPages),checks:number(budget.maxChecks)});
  }
  const scope=$('#base-path').value.trim()||t('wholeOrigin');
  $('#scan-budget-note').textContent=t($('#auto-continue').checked?'autoBudgetNote':'scanBudgetNote',{scope,pages:number($('#max-pages').value),checks:number($('#max-checks').value)});
  $('#scope-default').textContent=t('scopeDefault',{n:number($('#max-pages').value)});
}
function selectScanPreset(name){
  $$('input[name="scan-preset"]').forEach(input=>{input.checked=input.value===name;});
  if(SCAN_PRESETS[name]){
    const budget=presetBudget(name);$('#max-pages').value=String(budget.maxPages);$('#max-checks').value=String(budget.maxChecks);
    $('#base-path').value='';state.inheritedBasePath=null;$('#discover-sitemaps').checked=true;$('#auto-continue').checked=name==='whole';if(name==='whole'){$('#baseline-url').value='';$('#use-loaded-baseline').checked=false;$('#use-previous-baseline').checked=false;}
  }else $('#scope-options').open=true;
  updateScanBudget();
}
async function recheckScan(scan,{wholeSite=false}={}){
  if(state.running){setView('scan');notify(t('scanInProgress'));return;}
  const config=scan.config||{};
  $('#current-url').value=scan.startUrl;$('#baseline-url').value='';$('#use-loaded-baseline').checked=false;$('#use-previous-baseline').checked=!wholeSite;
  for(const [key,id,fallback] of [['maxPages','max-pages',250],['maxChecks','max-checks',2500]]){$(`#${id}`).value=String(Math.min(Number(config[key])||fallback,Number($(`#${id}`).max)));}
  $('#check-external').checked=!!config.checkExternal;$('#allow-private').checked=state.mode==='local'&&!!config.allowPrivate;$('#respect-robots').checked=config.respectRobots!==false;$('#discover-sitemaps').checked=config.discoverSitemaps!==false;
  const inheritedPath=config.basePath&&config.basePath!=='/'?config.basePath:'';
  $('#base-path').value=inheritedPath;state.inheritedBasePath=inheritedPath||null;$('#critical-links').value=Array.isArray(config.criticalLinks)?JSON.stringify(config.criticalLinks,null,2):'';
  if(wholeSite){selectScanPreset('whole');$('#critical-links').value='';$('#check-external').checked=false;$('#respect-robots').checked=true;}
  else{selectScanPreset('custom');$('#auto-continue').checked=false;}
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
  if(state.view==='report'&&state.reportNeedsRender&&state.report)renderReport();
  $('#report-view').hidden=state.view!=='report';
  $('#scan-view').hidden=state.view!=='scan';
  $$('.main-nav [data-view]').forEach(button=>{const active=button.dataset.view===state.view;button.classList.toggle('active',active);button.setAttribute('aria-current',active?'page':'false');});
  window.scrollTo({top:0,behavior:'auto'});
}

function renderMode(){
  const active=state.mode!=='static',hosted=state.mode==='hosted',connecting=!active&&(!state.connectionState||state.connectionState==='connecting');
  $('#mode-pill').classList.toggle('local',active);
  $('#mode-pill').innerHTML=`<i></i><span>${escapeHtml(t(connecting?'connecting':hosted?'hostedMode':active?'localMode':state.connectionState==='unavailable'?'connectionUnavailable':'staticMode'))}</span>`;
  $('#static-callout').hidden=active||connecting;
  $('#static-start').hidden=active||connecting;
  $('#local-start').hidden=!active;
  $('#quick-benefits').hidden=!active;
  $('#private-address-option').hidden=hosted;
  if(hosted)$('#allow-private').checked=false;
  $('#scan-privacy').textContent=t(hosted?'hostedPrivacy':'localPrivacy');
  $('#scope-default').textContent=t('scopeDefault',{n:$('#max-pages').value});
  $$('[data-recheck-current],[data-recheck-whole]').forEach(button=>{button.hidden=!active||!state.report||state.isDemo;});
  renderHistory();
  renderConnectionNotice();
}
function renderConnectionNotice(){
  const panel=$('#connection-notice');if(!panel)return;
  const connecting=state.connectionState==='connecting',needed=state.mode==='static'&&(state.connectionState==='unavailable'||state.resumeConnectionSession||connecting);
  panel.hidden=!needed;if(!needed)return;
  const viewer=state.connectionState==='viewer',sessionId=state.resumeConnectionSession;
  panel.innerHTML=`<h2>${escapeHtml(t(connecting?'connectionChecking':viewer?'staticMode':'connectionUnavailable'))}</h2>${connecting?'':`<p>${escapeHtml(t(viewer?'resumeViewerHint':'connectionRetryHint'))}</p><div class="session-actions"><button type="button" class="button secondary" data-retry-connection>${escapeHtml(t('connectionRetry'))}</button>${sessionId?`<button type="button" class="button primary" data-checkpoint-export="${escapeHtml(sessionId)}">${escapeHtml(t('checkpointExport'))}</button>`:''}${viewer?`<a class="button secondary" href="https://github.com/dcftradingcrypt/pagegate/releases/latest" target="_blank" rel="noopener noreferrer">${escapeHtml(t('downloadOpen'))}</a>`:''}</div>`}`;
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
  if(!validRecovery(scan.crawlRecovery,progressOf(scan))||!validInspectionEvidence(scan))return false;
  if(scan.config?.inspectionMode!==undefined&&!['diagnostic','full'].includes(scan.config.inspectionMode))return false;
  for(const progress of [scan.continuation,scan.crawlProgress])if(progress&&(!validInspectionEvidence(progress)||!validGrowthEvidence(progress,scan)))return false;
  for(const progress of [scan.continuation,scan.crawlProgress])if(progress&&!validRecovery(progress.crawlRecovery,progress))return false;
  const nullableString=value=>value==null||typeof value==='string';
  const nullableNumber=value=>value==null||Number.isFinite(value);
  const position=value=>value==null||Number.isInteger(value)&&value>0;
  if(!['cancelled','pageLimitReached','checkLimitReached'].every(key=>typeof scan.coverage[key]==='boolean'))return false;
  if(!['pagesFetched','checksPerformed','skipped','unverified'].every(key=>Number.isInteger(scan.coverage[key])&&scan.coverage[key]>=0))return false;
  if(!Array.isArray(scan.coverage.notes)||!scan.coverage.notes.every(note=>typeof note==='string'))return false;
  for(const key of ['pages','checks','references','findings'])if(!Array.isArray(scan[key]))return false;
  if(['pages','checks','references','findings'].some(key=>scan[key].length>MAX_REPORT_ITEMS))return false;
  if(scan.discovery?.resources!==undefined&&(!Array.isArray(scan.discovery.resources)||scan.discovery.resources.length>MAX_REPORT_ITEMS||scan.discovery.resources.some(row=>!row||typeof row.url!=='string'||row.role!=='resource'||!['checked-resource','unvisited','unavailable'].includes(row.state))))return false;
  if(!scan.pages.every(p=>p && typeof p.url==='string' && nullableString(p.finalUrl) && nullableNumber(p.status) && typeof p.title==='string' && Array.isArray(p.ids) && p.ids.every(id=>typeof id==='string') && Array.isArray(p.referenceIds) && p.referenceIds.every(id=>typeof id==='string') && ['complete','truncated','unavailable','not-html'].includes(p.parseState)))return false;
  if(!scan.references.every(r=>r && typeof r.id==='string' && typeof r.sourceUrl==='string' && typeof r.targetUrl==='string' && typeof r.snippet==='string' && typeof r.text==='string' && typeof r.tag==='string' && typeof r.attribute==='string' && position(r.line) && position(r.column)))return false;
  if(!scan.checks.every(c=>c && typeof c.requestedUrl==='string' && nullableString(c.finalUrl) && nullableNumber(c.status) && nullableString(c.contentType) && nullableString(c.reason) && ['ok','broken','unverified','skipped'].includes(c.outcome) && Array.isArray(c.redirectChain) && c.redirectChain.every(hop=>hop && typeof hop.url==='string' && nullableNumber(hop.status) && nullableString(hop.location))))return false;
  return diagnosticSnapshotValid(scan.coverageDiagnostics)&&crawlSnapshotValid(scan.crawlDiagnostics)&&scan.findings.every(validateFinding);
}
function validateFinding(f){return !!f && typeof f==='object' && typeof f.stableKey==='string' && typeof f.rule==='string' && typeof f.targetUrl==='string' && typeof f.sourceUrl==='string' && typeof f.title==='string' && typeof f.detail==='string' && typeof f.fix==='string' && ['error','warning','info'].includes(f.severity) && Array.isArray(f.evidenceIds) && f.evidenceIds.every(id=>typeof id==='string');}
function validateReport(report){
  if(!report || report.schemaVersion!==1)return false;
  if(report.savedCrawl&&!validateSavedCrawl(report.savedCrawl,scanOf(report)))return false;
  if(report.kind==='scan')return validateScan(report);
  return report.kind==='comparison' && validateScan(report.baseline) && validateScan(report.current) && report.delta && ['added','existing','resolved','notRechecked'].every(key=>Array.isArray(report.delta[key])&&report.delta[key].every(validateFinding));
}
function validateSavedCrawl(bundle,scan){
  if(!bundle||bundle.version!==1||typeof bundle.sessionId!=='string'||!Number.isInteger(bundle.latestBatch)||bundle.latestBatch<1||!Array.isArray(bundle.batches)||bundle.batches.length>MAX_REPORT_ITEMS)return false;
  if(progressOf(scan)?.sessionId!==bundle.sessionId||progressOf(scan).batch>bundle.latestBatch)return false;
  const scope=value=>{
    const start=safeUrl(value?.startUrl),origin=safeUrl(value?.effectiveOrigin??value?.origin??start),rawPath=value?.config?.basePath??value?.basePath??value?.crawlProgress?.basePath??'/';
    if(!start||!origin||typeof rawPath!=='string'||!rawPath.startsWith('/')||rawPath.startsWith('//')||/[?#\\]/u.test(rawPath))return null;
    const path=new URL(rawPath,'https://scope.example').pathname;
    return JSON.stringify([stripHash(start),new URL(origin).origin,path.endsWith('/')?path:`${path}/`]);
  };
  const expected=scope(scan);if(!expected)return false;
  if(bundle.config&&(bundle.config.startUrl!=null&&stripHash(safeUrl(bundle.config.startUrl))!==stripHash(safeUrl(scan.startUrl))||bundle.config.basePath!=null&&scope({...scan,config:bundle.config})!==expected))return false;
  const seen=new Set();for(const item of bundle.batches){if(!item||!Number.isInteger(item.batch)||item.batch<1||item.batch>bundle.latestBatch||seen.has(item.batch)||!validateScan(item.report)||progressOf(item.report)?.sessionId!==bundle.sessionId||progressOf(item.report)?.batch!==item.batch||scope(item.report)!==expected)return false;seen.add(item.batch);}
  return bundle.checkpoint==null||validCheckpoint(bundle.checkpoint)&&bundle.checkpoint.sessionId===bundle.sessionId&&bundle.checkpoint.batch===bundle.latestBatch&&scope(bundle.checkpoint)===expected;
}
function parseReport(text){
  if(new Blob([text]).size>MAX_IMPORT_BYTES)throw new Error(t('tooLarge'));
  let report;try{report=JSON.parse(text);}catch{throw new Error(t('invalidJson'));}
  if(!validateReport(report))throw new Error(t('invalidReport'));
  return report;
}
function setReport(report,{label='',isDemo=false,jobId=null,scope='batch',summary=null,render=true,preserveImprovements=false}={}){
  assertSessionReadable(null,progressOf(scanOf(report))?.sessionId);const legacyId=legacyReportIds.get(report)||null;assertLegacyReadable(legacyId);state.openedLegacyId=legacyId;
  const keepImprovements=preserveImprovements||(state.running&&state.explorer==='improvements'&&state.improvements?.sessionId===progressOf(scanOf(report))?.sessionId);
  const previousQuery=state.query,previousSelection=state.selectedKey;
  if(!keepImprovements)cancelImprovements({clear:true});
  reportGroupCache.delete(report);comparisonGroupCache.delete(report);if(summary)sessionStatistics.delete(summary);
  state.findingsGeneration++;state.reportScope=scope;state.coverageModelCache=null;state.coverageFilter='all';state.crawlModelCache=null;state.crawlFocusedRow=null;state.crawlUrl=null;state.crawlFilter='all';state.sessionFindings=summary;
  state.pendingCheckpoint=null;state.report=report;state.label=label;state.isDemo=isDemo||report.example?.source==='fixture';state.exportJobId=jobId;state.explorer='issues';state.filter=report.kind==='comparison'?'current':'all';state.category='all';state.pageFilter='all';state.query='';state.tablePage=1;state.selectedKey=null;
  if(keepImprovements){state.explorer='improvements';state.query=previousQuery;state.selectedKey=previousSelection;}
  state.reportNeedsRender=!render&&!keepImprovements;if(render)renderReport();if(!state.running)updateBaselineControl();$$('[data-recheck-current],[data-recheck-whole]').forEach(button=>{button.hidden=state.mode==='static'||state.isDemo;});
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
  if(state.running){notify(t('sessionOpenDuringScan'));return false;}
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
const reportGroupCache=new WeakMap(),comparisonGroupCache=new WeakMap(),sortedFindingEntries=new WeakMap();
function uiGroups(){
  const groups=reportGroups();if(state.report?.kind!=='comparison')return groups;
  if(!comparisonGroupCache.has(state.report))comparisonGroupCache.set(state.report,[{group:'current',findings:currentScan().findings,scan:currentScan()},...groups]);
  return comparisonGroupCache.get(state.report);
}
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
  const summary=sessionView()?state.sessionFindings:null,cached=reportGroupCache.get(state.report);
  if(cached?.summary===summary)return cached.groups;
  let groups;
  if(state.report.kind==='comparison')groups=['added','existing','resolved','notRechecked'].map(group=>({group,findings:state.report.delta[group],scan:['resolved','notRechecked'].includes(group)?state.report.baseline:state.report.current}));
  else if(summary){const entries=[...summary.batches.entries()].sort((a,b)=>a[0]-b[0]).flatMap(([batch,scan])=>scan.findings.map((finding,index)=>({finding,index,batch,group:'all',scan,key:`all:${batch}:${index}`})));groups=[{group:'all',findings:entries.map(entry=>entry.finding),entries,scan:currentScan()}];}
  else groups=[{group:'all',findings:state.report.findings,scan:state.report}];
  reportGroupCache.set(state.report,{summary,groups});return groups;
}
function entriesForFilter(){
  const groups=uiGroups(),group=groups.find(g=>g.group===state.filter)||groups[0];
  if(!group)return [];
  if(sortedFindingEntries.has(group))return sortedFindingEntries.get(group);
  const priority={high:0,medium:1,low:2},rank=f=>f.severity==='error'?0:1+priority[findingPriority(f)];
  // Preserve the evidence/export order. Only the display index is sorted once
  // per immutable report/window; selecting a row reuses that index.
  const entries=(group.entries?[...group.entries]:group.findings.map((finding,index)=>({finding,index,group:group.group,scan:group.scan,key:`${group.group}:${index}`}))).sort((a,b)=>rank(a.finding)-rank(b.finding)||String(a.finding.targetUrl).localeCompare(String(b.finding.targetUrl))||a.finding.rule.localeCompare(b.finding.rule));
  sortedFindingEntries.set(group,entries);return entries;
}

function evidenceFor(entry){
  const ids=new Set(entry.finding.evidenceIds),seen=new Set(),index=indexesFor(entry.scan);
  const references=[...ids].map(id=>index.refs.get(id)).filter(Boolean);
  const observations=asArray(entry.finding.observations).filter(ref=>ref&&typeof ref.sourceUrl==='string');
  return [...references,...observations].filter(ref=>{const key=JSON.stringify([ref.sourceUrl,ref.line,ref.column,ref.tag,ref.attribute,ref.snippet]);if(seen.has(key))return false;seen.add(key);return true;});
}

function checkFor(entry){const target=stripHash(entry.finding.targetUrl),index=indexesFor(entry.scan);return index.requested.get(target)||index.final.get(target)||null;}
function affectedPages(findings,scan){const refs=new Map(scan.references.map(ref=>[ref.id,ref]));const pages=new Set();for(const f of findings){for(const id of f.evidenceIds){const ref=refs.get(id);if(ref)pages.add(ref.sourceUrl);}if(f.sourceUrl)pages.add(f.sourceUrl);}return pages.size;}
function renderSessionScope(scan,session){
  const progress=progressOf(scan);if(!progress)return '';
  const totals=sessionView()?sessionFindingStats():null;
  return `<div class="saved-findings ${totals?.missing?'attention':''}"><h3>${escapeHtml(t(sessionView()?'sessionStoredFindings':'sessionStoredBatch'))}</h3><p>${escapeHtml(t(sessionView()?'sessionAllHint':'sessionBatchView',{n:number(progress.batch)}))}</p>${totals?`<strong>${escapeHtml(t('savedFindingTotals',{errors:number(totals.errors),improvements:number(totals.improvements)}))}</strong><p>${escapeHtml(t('sessionAllLoaded',{saved:number(totals.saved),total:number(totals.total)}))}</p>${totals.missing?`<p role="status">${escapeHtml(t('sessionMissingEvidence',{missing:number(totals.missing)}))}</p>`:''}`:''}${!sessionView()&&session?`<button class="button primary small" type="button" data-session-all="${escapeHtml(session.id)}" ${state.running?'disabled':''}>${escapeHtml(t('sessionAllResults'))}</button>`:''}${sessionView()&&session?`<details><summary>${escapeHtml(t('sessionChooseBatch'))}</summary><label class="sr-only" for="report-batch-choice">${escapeHtml(t('openBatch'))}</label>${renderBatchPicker(session.batches,'report-batch-choice',{total:sessionBatchCount(session),max:session.latestBatch})}<button class="button secondary small" type="button" data-session-view-batch="${escapeHtml(session.id)}">${escapeHtml(t('openBatch'))}</button></details>`:''}${scan.evidenceOnly&&!sessionView()?`<p>${escapeHtml(t('sessionEvidenceOnly'))}</p>`:''}</div>`;
}
function savedPauseMessage(scan,session=sessionFor(scan)){
  const progress=progressOf(scan),useLatest=session&&session.latestBatch>=(progress?.batch||0);
  const reason=useLatest?(session.stopReason===undefined&&session.latestBatch===progress?.batch?crawlStopReason(scan):session.stopReason):crawlStopReason(scan);
  return reason==='url-growth-held'?t('urlGrowthHeldEnd'):reason==='url-growth-review'?t('urlGrowthPause'):'';
}
function renderContinuation(scan){
  const viewed=progressOf(scan);if(!viewed)return '';
  const session=sessionFor(scan),useLatest=session&&session.latestBatch>=viewed.batch,progress=useLatest?{...viewed,batch:session.latestBatch,counts:session.counts,...resourceProgressCounts(session.latestBatch===viewed.batch?{...viewed,...session}:session),...holdProgressCounts(session.latestBatch===viewed.batch?{...viewed,...session}:session),unavailable:session.unavailable,nonHtml:session.nonHtml,pendingSitemapCount:session.pendingSitemapCount,canContinue:session.canContinue,discoveryComplete:session.discoveryComplete,inspection:session.inspection}:viewed;
  const counts=progress.counts||{},unavailable=unavailablePageCount(progress)??0,nonHtml=progress.nonHtml??progress.processedOther?.filter(item=>item.state==='not-html').length??0;
  const currentPause=state.pauseSessionId===progress.sessionId&&(state.pauseBatch==null||state.pauseBatch===progress.batch)?state.pauseReason:'';
  const pauseMessage=currentPause||savedPauseMessage(scan);
  return `<section class="continuation-summary"><div class="site-coverage-heading"><div><h2>${escapeHtml(t('cumulativeTitle'))}</h2><p>${escapeHtml(t(sessionView()?'sessionAllLoaded':progress.batch===viewed.batch?'sessionThroughBatch':'latestProgressSnapshot',{n:number(progress.batch),latest:number(progress.batch),viewed:number(viewed.batch),saved:number(sessionFindingStats()?.saved||0),total:number(progress.batch)}))}</p></div><span class="pill ${progress.canContinue||!progress.discoveryComplete?'warning':'neutral'}">${escapeHtml(t('batchLabel',{n:number(progress.batch)}))}</span></div><div class="site-coverage-counts">${urlCountEntries(progress).map(([label,value])=>`<div><strong>${escapeHtml(urlCountValue(value))}</strong><h3>${escapeHtml(t(label))}</h3></div>`).join('')}</div><p class="site-coverage-note">${escapeHtml(t('cumulativePending'))}: ${number(counts.pending||0)} · ${escapeHtml(t('urlCountHint'))}</p><p class="site-coverage-note">${escapeHtml(t('cumulativeOtherDetail',{unavailable:number(unavailable),nonHtml:number(nonHtml)}))}${counts.checkedResources?` · ${escapeHtml(t('cumulativeResourceCount',{n:number(counts.checkedResources)}))}`:''} · ${escapeHtml(t(progress.inspection?'inspectionPartialText':progress.discoveryComplete?'discoveryFinished':'discoveryPending'))}</p>${sessionView()?'':renderSavedFindings(session,{expectedBatch:progress.batch})}${renderSessionScope(scan,session)}${useLatest&&!hasRemaining(progress)&&hasRemaining(viewed)?`<p class="site-coverage-note">${escapeHtml(t('latestQueueFinished'))}</p>`:''}${pauseMessage?`<p class="session-stop-note" role="status">${escapeHtml(pauseMessage)}</p>`:''}<div class="session-actions">${state.persistenceError&&state.pauseSessionId===progress.sessionId?`<button class="button primary" type="button" data-retry-save ${state.running?'disabled':''}>${escapeHtml(t('storageRetry'))}</button><button class="button secondary" type="button" data-export-current>${escapeHtml(t('saveCurrentBatch'))}</button>`:''}${inspectionResumeButton({...progress,inspection:session?.inspection||progress.inspection,config:session?.config||scan.config})}${canResumeSaved(progress)&&!usesRetiredInspection(progress)?`<button class="button primary" type="button" data-session-resume="${escapeHtml(progress.sessionId)}" ${state.running?'disabled':''}>${escapeHtml(t('resumeSession'))}</button>`:''}<button class="button secondary" type="button" data-session-pending="${escapeHtml(progress.sessionId)}">${escapeHtml(t('showLatestPending'))}</button><button class="button secondary" type="button" data-checkpoint-export="${escapeHtml(progress.sessionId)}">${escapeHtml(t('checkpointExport'))}</button><button class="button secondary" type="button" data-export-current>${escapeHtml(t('saveCurrentBatch'))}</button></div><p class="site-coverage-note">${escapeHtml(t('batchCurrentOnly'))}</p></section>`;
}
function growthProgress(scan=currentScan(),session=sessionFor(scan)){
  const progress=progressOf(scan);if(!progress)return null;
  return session&&session.latestBatch>=progress.batch?{...progress,...holdProgressCounts(session),canContinue:session.canContinue,counts:session.counts}:progress;
}
function renderGrowthSummary(scan=currentScan(),{actions=true}={}){
  const progress=growthProgress(scan);return renderUrlGrowth(progress,{lang:state.lang,running:state.running,sessionId:progress?.sessionId,actions});
}
function renderGlobalPending(){
  const checkpoint=state.pendingCheckpoint;if(!checkpoint)return;
  const held=new Set(checkpoint.heldPageUrls||[]),query=state.query.trim().toLowerCase(),rows=checkpoint.pending.filter(url=>!query||url.toLowerCase().includes(query)),pageSet=paginated(rows);
  $('#workbench-results').innerHTML=`<p class="page-inventory-hint">${escapeHtml(t('latestPending',{n:number(checkpoint.batch)}))}</p><div class="inventory-wrap"><table class="inventory-table"><thead><tr><th>URL</th><th>${escapeHtml(t('pageAuditStatus'))}</th></tr></thead><tbody>${pageSet.rows.map(url=>`<tr><td>${urlLink(url,url)}</td><td>${escapeHtml(t(held.has(url)?'urlGrowthHeldState':'pendingUrlState'))}</td></tr>`).join('')}</tbody></table></div>${renderPagination(pageSet,checkpoint.pending.length,{exportHint:'pendingExportHint'})}`;
}
function isLegacyScan(scan){
  const version=String(scan?.toolVersion||'').match(/^(\d+)\.(\d+)/);
  return !discoveryOf(scan)||!!version&&Number(version[1])===0&&Number(version[2])<4;
}
function hasIncompleteCoverage(){if(sessionView()&&sessionFindingStats().missing)return true;const scan=currentScan(),progress=progressOf(scan),session=sessionFor(scan);return !!progress&&(progress.canContinue||!progress.discoveryComplete||(unavailablePageCount(session)??unavailablePageCount(progress)??0)>0) || isLegacyScan(currentScan()) || !currentScan()?.coverage.complete || (baselineOf(state.report)&&!baselineOf(state.report).coverage.complete) || (state.report?.kind==='comparison'&&state.report.delta.notRechecked.length>0);}

function verdict(){
  if(sessionView()){const totals=sessionFindingStats();if(totals.errors)return {tone:'error',icon:'alert',eyebrow:t('needsAttention'),title:t('fixCurrent',pluralValues(totals.errors)),description:t('sessionAllHint')};if(totals.missing)return {tone:'warning',icon:'info',eyebrow:t('reviewNeeded'),title:t('missingBatchesTitle'),description:t('sessionMissingEvidence',{missing:number(totals.missing)})};if(totals.improvements)return {tone:'warning',icon:'search',eyebrow:t('reviewImprovements'),title:t('improvementTitle',pluralValues(totals.improvements)),description:t('sessionAllHint')};}
  const scan=currentScan(),comparison=state.report.kind==='comparison',newErrors=(comparison?state.report.delta.added:scan.findings).filter(f=>f.severity==='error').length,allErrors=scan.findings.filter(f=>f.severity==='error').length;
  const improvements=scan.findings.filter(isImprovement).length;
  if(newErrors)return {tone:'error',icon:'alert',eyebrow:t('needsAttention'),title:t(comparison?'fixNew':'fixCurrent',pluralValues(newErrors)),description:t(comparison?'newVerdict':'currentVerdict')};
  if(isLegacyScan(scan))return {tone:'warning',icon:'info',eyebrow:t('reviewNeeded'),title:t('legacyCoverageTitle'),description:t('legacyCoverageVerdict')};
  if(hasIncompleteCoverage())return {tone:'warning',icon:'info',eyebrow:t('reviewNeeded'),title:t('incompleteTitle'),description:t('incompleteVerdict')};
  if(allErrors)return {tone:'warning',icon:'alert',eyebrow:t('existingEyebrow'),title:t('existingTitle'),description:t('existingVerdict',pluralValues(allErrors))};
  if(improvements)return {tone:'warning',icon:'search',eyebrow:t('reviewImprovements'),title:t('improvementTitle',pluralValues(improvements)),description:t('improvementVerdict')};
  const progress=progressOf(scan),session=sessionFor(scan),saved=progress?savedSessionFindings(session,progress.batch):null;
  if(saved&&(saved.errors||saved.improvements))return {tone:'warning',icon:'alert',eyebrow:t('reviewNeeded'),title:t('earlierFindingsTitle'),description:t('earlierFindingsVerdict',{errors:number(saved.errors),improvements:number(saved.improvements)})};
  if(progress&&progress.batch>1&&(!session||saved.missing||saved.unknown))return {tone:'warning',icon:'info',eyebrow:t('reviewNeeded'),title:t('missingBatchesTitle'),description:t('missingBatchesVerdict')};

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
function renderPagination(page,total=page.matched,{exportHint='tableExportAll'}={}){
  return `<div class="table-pagination"><div><strong>${escapeHtml(t('tableRange',{start:number(page.start),end:number(page.end),matched:number(page.matched)}))}</strong>${total!==page.matched?`<span>${escapeHtml(t('tableFiltered',{total:number(total)}))}</span>`:''}<small>${escapeHtml(t(exportHint))}</small></div>${page.pages>1?`<nav aria-label="${escapeHtml(t('tablePage',{page:number(page.page),pages:number(page.pages)}))}"><button class="button secondary small" type="button" data-table-page="${page.page-1}" ${page.page===1?'disabled':''}>${escapeHtml(t('tablePrevious'))}</button><span>${escapeHtml(t('tablePage',{page:number(page.page),pages:number(page.pages)}))}</span><button class="button secondary small" type="button" data-table-page="${page.page+1}" ${page.page===page.pages?'disabled':''}>${escapeHtml(t('tableNext'))}</button></nav>`:''}</div>`;
}
function discoveryRows(scan){return asArray(discoveryOf(scan)?.pages).filter(row=>row&&typeof row.url==='string'&&['audited','unavailable','not-html','unvisited','not-selected'].includes(row.state));}
function resourceRows(scan){return asArray(discoveryOf(scan)?.resources).filter(row=>row&&typeof row.url==='string'&&row.role==='resource'&&['checked-resource','unvisited','unavailable'].includes(row.state));}
function discoveryExclusions(scan){return asArray(discoveryOf(scan)?.excluded).filter(item=>item&&typeof item.url==='string');}
function discoveryCounts(scan){
  const rows=discoveryRows(scan),count=state=>rows.filter(row=>row.state===state).length;
  return {found:rows.length,audited:count('audited'),unvisited:count('unvisited'),unavailable:count('unavailable'),other:count('not-html'),omitted:count('not-selected'),remaining:rows.filter(row=>row.state!=='audited'&&row.state!=='not-selected').length,sitemaps:asArray(discoveryOf(scan)?.sitemaps).filter(item=>item?.state==='read').length};
}
function crawlScopeLabel(scan){
  try{return `${new URL(scan.effectiveOrigin||scan.startUrl).origin}${scan.config?.basePath||'/'}`;}catch{return String(scan.startUrl||'');}
}
function discoveryStateLabel(state){return t({audited:'pageStateAudited',unavailable:'pageStateUnavailable','not-html':'pageStateNotHtml',unvisited:'pageStateUnvisited','checked-resource':'resourceStateChecked','not-selected':'inspectionOmittedState'}[state]||'unverified');}
function discoverySourceLabel(source){return t({entry:'sourceEntry',link:'sourceLink',sitemap:'sourceSitemap',baseline:'sourceBaseline',contract:'sourceContract'}[source]||source);}
function crawlSnapshotValid(value){return value==null||validCrawlDiagnostics(value);}

function mergeCrawlDiagnostics(existing,incoming){
  if(!incoming||!crawlSnapshotValid(incoming))return existing;
  if(!existing||!crawlSnapshotValid(existing))return incoming;
  const merge=(old,added)=>{
    const value={...old};
    for(const key of ['role','finalUrl','status','parseState','reason','contentType','outcome','seo','sourceUrls','sources','robots','redirectChain','xRobotsTag','linkHeader','robotsOmitted','readMode','requestCount','cacheHits','sourceCount','source','parentUrl','googlebot','rawText','rawTextTruncated','fetchedAt','selectedAgents','rules','rulesOmitted','crawlDelay','crawlDelayOmitted','mode','selection','groupCount','ruleCount']){
      if(value[key]==null||value[key]===''||Array.isArray(value[key])&&!value[key].length){if(added[key]!=null)value[key]=added[key];}
    }
    for(const key of ['robotsOmitted','rulesOmitted','crawlDelayOmitted','sourceCount'])if(Number.isFinite(value[key])&&Number.isFinite(added[key]))value[key]=Math.max(value[key],added[key]);
    return value;
  };
  const union=(saved,added,key)=>{const rows=new Map(asArray(saved).map(row=>[row[key],row]));for(const row of asArray(added))rows.set(row[key],rows.has(row[key])?merge(rows.get(row[key]),row):row);return [...rows.values()];};
  const oldTrace=existing.crawlTrace,newTrace=incoming.crawlTrace;
  const trace=oldTrace&&newTrace?{...newTrace,...oldTrace,robots:union(oldTrace.robots,newTrace.robots,'url'),robotsOmitted:Math.max(oldTrace.robotsOmitted||0,newTrace.robotsOmitted||0),decisionsOmitted:Math.max(oldTrace.decisionsOmitted||0,newTrace.decisionsOmitted||0)}:oldTrace||newTrace;
  return {version:1,pages:union(existing.pages,incoming.pages,'url'),checks:union(existing.checks,incoming.checks,'requestedUrl'),discovery:{pages:union(existing.discovery?.pages,incoming.discovery?.pages,'url'),resources:union(existing.discovery?.resources,incoming.discovery?.resources,'url'),sitemaps:union(existing.discovery?.sitemaps,incoming.discovery?.sitemaps,'url'),excluded:union(existing.discovery?.excluded,incoming.discovery?.excluded,'url')},...(trace?{crawlTrace:trace}:{})};
}
function crawlViewModel(){
  const scan=currentScan(),session=sessionView(),summary=session?state.sessionFindings:null,checkpoint=session?currentCoverageCheckpoint(scan):scan?.continuation;
  const cached=state.crawlModelCache;
  if(cached?.scan===scan&&cached.summary===summary&&cached.checkpoint===checkpoint&&cached.session===session)return cached.model;
  const indexed=new Map(),records=session?[...summary.batches.entries()].sort((a,b)=>a[0]-b[0]):[[progressOf(scan)?.batch||0,scan]];
  for(const [batch,context] of records)for(const row of crawlDetailRows(context))if(row&&typeof row.url==='string')indexed.set(row.url,{...row,batch,scan:context});
  if(checkpoint){
    for(const url of asArray(checkpoint.audited)){const old=indexed.get(url);indexed.set(url,{...old,url,state:'audited',reason:null,scan:old?.scan||scan,batch:old?.batch||0});}
    for(const item of asArray(checkpoint.processedOther)){const old=indexed.get(item.url);indexed.set(item.url,{...old,...item,scan:old?.scan||scan,batch:old?.batch||0});}
    const linkOnly=new Set(checkpoint.linkOnlyChecked||[]);
    for(const url of asArray(checkpoint.checkedResources)){const old=indexed.get(url);indexed.set(url,{...old,url,state:'checked-resource',role:'resource',reason:linkOnly.has(url)?'inspection-link-only':null,scan:old?.scan||scan,batch:old?.batch||0});}
    const resources=new Set(checkpoint.pendingResources||[]),held=new Set(checkpoint.heldPageUrls||[]);
    for(const url of asArray(checkpoint.pending)){const old=indexed.get(url);indexed.set(url,{...old,url,state:'unvisited',role:resources.has(url)?'resource':'page',reason:held.has(url)?'url-growth-held':old?.state==='unvisited'&&old.reason!=='url-growth-held'?old.reason:null,scan:old?.scan||scan,batch:old?.batch||0});}
    for(const url of asArray(checkpoint.omitted)){const old=indexed.get(url);indexed.set(url,{...old,url,state:'not-selected',role:'page',reason:'inspection-not-selected',scan:old?.scan||scan,batch:old?.batch||0});}
  }
  if(!indexed.has(scan.startUrl))indexed.set(scan.startUrl,{url:scan.startUrl,state:'unknown',scan,batch:progressOf(scan)?.batch||0});
  const model={rows:[...indexed.values()],indexed,session,checkpoint,contexts:new Map()};state.crawlModelCache={scan,summary,checkpoint,session,model};return model;
}
const crawlContexts=new WeakMap();
function crawlContext(row){
  const scan=row.scan||currentScan(),checkpoint=sessionView()?currentCoverageCheckpoint():scan?.continuation;
  if(!checkpoint||scan.continuation===checkpoint)return scan;
  // A single selected URL must not build the full inventory just to attach
  // its checkpoint to the immutable response evidence.
  const cached=crawlContexts.get(scan);if(cached?.checkpoint===checkpoint)return cached.context;
  const context={...scan,continuation:checkpoint};crawlContexts.set(scan,{checkpoint,context});return context;
}
function focusedCrawlRow(url){
  const scan=currentScan(),records=sessionView()?[...state.sessionFindings.batches.entries(),[progressOf(scan)?.batch||0,scan]].sort((a,b)=>b[0]-a[0]):[[progressOf(scan)?.batch||0,scan]];
  let selected=null;
  for(const [batch,context] of records){
    const row=crawlDetailRow(context,url,{checkpoint:null});
    if(row&&(!selected||row.observed)){selected={...row,scan:context,batch};if(row.observed)break;}
  }
  const context=selected?.scan||scan,checkpoint=sessionView()?currentCoverageCheckpoint():scan?.continuation;
  return {...(crawlDetailRow(context,url,{checkpoint})||{url,state:'unknown',reason:null}),scan:context,batch:selected?.batch||0};
}

function crawlRowState(row){return row.state==='audited'?t('pageStateAudited'):row.reason==='inspection-link-only'?t('inspectionLinks'):row.state==='not-selected'?t('inspectionOmittedState'):row.state==='checked-resource'?t('resourceStateChecked'):row.state==='not-html'||row.state==='redirect-alias'?t('crawlOutside'):row.state==='unvisited'?t(row.role==='resource'?'resourceStatePending':'pageStateUnvisited'):row.state==='unavailable'?t('pageStateUnavailable'):t('crawlUnknown');}
function crawlSettingsHtml(scan,{expanded=false}={}){
  const settings=crawlSettings(scan,{lang:state.lang});
  const cards=asArray(settings.settings).filter(item=>['origin','basePath','respectRobots','maxPages','maxChecks','timeoutMs'].includes(item.key)),table=asArray(settings.settings).map(item=>`<div class="crawl-setting"><dt>${escapeHtml(item.label)}</dt><dd><strong>${escapeHtml(item.value)}</strong>${item.detail?`<p>${escapeHtml(item.detail)}</p>`:''}${item.evidence?`<small>${escapeHtml(item.evidence)}</small>`:''}</dd></div>`).join('');
  return `<section class="crawl-settings-panel"><div class="crawl-section-heading"><div><h3>${escapeHtml(t('crawlSettingsTitle'))}</h3><p>${escapeHtml(settings.summary||t('crawlSettingsHistorical'))}</p></div><span class="pill neutral">${escapeHtml(scan.toolVersion||t('crawlUnknown'))}</span></div><div class="crawl-setting-cards">${cards.map(item=>`<div><span>${escapeHtml(item.label)}</span><strong>${escapeHtml(item.value)}</strong></div>`).join('')}</div><details ${expanded?'open':''}><summary>${escapeHtml(t('crawlSettingsAll'))}</summary><dl class="crawl-settings-grid">${table}</dl>${asArray(settings.stopReasons).length?`<p><strong>${escapeHtml(t('crawlStopReasons'))}:</strong> ${settings.stopReasons.map(escapeHtml).join(' / ')}</p>`:''}${[...asArray(settings.behavior),...asArray(settings.limitations)].length?`<ul class="crawl-limitations">${[...asArray(settings.behavior),...asArray(settings.limitations)].map(text=>`<li>${escapeHtml(text)}</li>`).join('')}</ul>`:''}</details></section>`;
}
function crawlGateHtml(gate){
  const tone=['pass','blocked','warning','unknown','info'].includes(gate.status)?gate.status:'unknown',basis=gate.basis==='observed'?'crawlObserved':gate.basis==='derived'?'crawlDerived':gate.basis==='unknown'?'crawlUnknown':'crawlInformation';
  return `<li class="crawl-gate ${tone}" data-crawl-gate="${escapeHtml(gate.id)}"><div class="crawl-gate-head"><h4>${escapeHtml(gate.label)}</h4><span class="pill ${tone==='blocked'||tone==='warning'?'warning':tone==='pass'?'success':'neutral'}">${escapeHtml(t({pass:'crawlPass',blocked:'crawlBlocked',warning:'crawlWarning',unknown:'crawlUnknown',info:'crawlInformation'}[tone]))}</span></div><strong class="crawl-gate-summary">${escapeHtml(gate.summary)}</strong>${gate.detail?`<p>${escapeHtml(gate.detail)}</p>`:''}<small class="crawl-basis">${escapeHtml(t(basis))}</small>${asArray(gate.evidence).length?`<details><summary>${escapeHtml(t('crawlEvidence'))}</summary><ul class="crawl-evidence-list">${gate.evidence.map(value=>`<li><code>${escapeHtml(typeof value==='string'?value:JSON.stringify(value))}</code></li>`).join('')}</ul></details>`:''}</li>`;
}
function crawlPolicyHtml(scan,url){
  const policies=asArray(crawlSettings(scan,{lang:state.lang}).policies),origin=safeUrl(url)?new URL(url).origin:null;
  const relevant=policies.filter(policy=>!origin||policy.origin===origin||safeUrl(policy.url)&&new URL(policy.url).origin===origin);
  if(!relevant.length)return `<p class="crawl-unknown-note">${escapeHtml(t('crawlPolicyMissing'))}</p>`;
  return `<details class="crawl-policy-documents"><summary>${escapeHtml(t('crawlRobotsDocuments'))} (${number(relevant.length)})</summary>${relevant.map(policy=>`<article><h4>${urlLink(policy.url||policy.finalUrl||'',policy.url||policy.finalUrl||t('crawlUnknown'))}</h4><p>${policy.status!=null?`HTTP ${escapeHtml(policy.status)}`:escapeHtml(t('crawlNoResponse'))}${policy.fetchedAt?` · ${escapeHtml(t('crawlEvidenceDate'))}: ${escapeHtml(dateLabel(policy.fetchedAt))}`:''}</p>${policy.finalUrl&&policy.finalUrl!==policy.url?`<p>${escapeHtml(t('finalUrl'))}: ${urlLink(policy.finalUrl,policy.finalUrl)}</p>`:''}${policy.rawText!=null?`<details><summary>${escapeHtml(t('crawlRawRobots'))}</summary><pre class="crawl-raw"><code>${escapeHtml(policy.rawText)}</code></pre></details>`:''}${policy.rawTextTruncated||policy.rulesOmitted||policy.crawlDelayOmitted?`<p>${escapeHtml(t('crawlRawOmitted'))}</p>`:''}</article>`).join('')}</details>`;
}
function crawlSourceEvidence(source){return [source.line!=null?`${state.lang==='ja'?'HTMLの行':'HTML line'} ${source.line}`:'',source.tag?`<${source.tag}>`:'',source.attribute?`${source.attribute}`:'',source.rel!=null?`rel="${source.rel}"${source.relTruncated?' …':''}`:''].filter(Boolean).join(' · ');}
function crawlUrlHtml(row,{actions=true}={}){
  const scan=crawlContext(row),detail=inspectCrawlUrl(scan,row.url,{lang:state.lang});
  return `<article class="crawl-url-detail" ${actions?'id="crawl-url-detail"':''}><div class="crawl-detail-heading"><span class="tiny-label">${escapeHtml(t('crawlSelected'))}</span><h3>${urlLink(row.url,row.url)}</h3><p>${escapeHtml(row.batch?t('crawlSourceBatch',{n:number(row.batch)}):t('crawlQueueCurrent'))}${row.scan?.finishedAt?` · ${escapeHtml(dateLabel(row.scan.finishedAt))}`:''}</p></div>${detail.currentStateDiffers?`<p class="crawl-unknown-note">${escapeHtml(t('crawlLatestState',{state:crawlRowState({state:detail.currentState})}))}</p>`:''}<ol class="crawl-gates">${asArray(detail.gates).map(crawlGateHtml).join('')}</ol>${asArray(detail.sources).length?`<section class="crawl-sources"><h4>${escapeHtml(t('crawlSources'))}</h4><ul>${detail.sources.map(source=>`<li>${escapeHtml(source.label||'')}${source.url?` ${urlLink(source.url,source.url)}`:''}${crawlSourceEvidence(source)?`<small><code>${escapeHtml(crawlSourceEvidence(source))}</code></small>`:''}</li>`).join('')}</ul>${detail.sourceCount>detail.sources.length?`<p>${escapeHtml(t('crawlSourceExcerpt',{shown:number(detail.sources.length),total:number(detail.sourceCount)}))}</p>`:''}</section>`:''}${crawlPolicyHtml(scan,row.url)}${asArray(detail.robots).length?`<details><summary>${escapeHtml(t('crawlRawTrace'))}</summary><p>${escapeHtml(t('crawlRawTraceHint'))}</p><pre class="crawl-raw"><code>${escapeHtml(JSON.stringify(detail.robots,null,2))}</code></pre></details>`:''}${asArray(detail.guides).length?`<ul class="crawl-guides">${detail.guides.map(guide=>`<li>${urlLink(guide.url,guide.label||guide.url)}</li>`).join('')}</ul>`:''}${actions?`<div class="crawl-detail-actions"><button class="button secondary small" type="button" data-crawl-copy="${escapeHtml(row.url)}">${escapeHtml(t('crawlConditionsCopy'))}</button>${['unavailable','unknown'].includes(row.state)&&safeUrl(row.url)?`<button class="button secondary small" type="button" data-coverage-recheck="${escapeHtml(row.url)}" ${state.running?'disabled':''}>${escapeHtml(t('coverageRecheck'))}</button>`:''}</div>`:''}</article>`;
}
function crawlUrlMarkdown(row){
  const detail=inspectCrawlUrl(crawlContext(row),row.url,{lang:state.lang});let text=`### ${markdownSafe(row.url)}\n\n${row.batch?t('crawlSourceBatch',{n:row.batch}):t('crawlQueueCurrent')}\n`;
  if(detail.currentStateDiffers)text+=`\n${t('crawlLatestState',{state:crawlRowState({state:detail.currentState})})}\n`;
  for(const gate of asArray(detail.gates)){text+=`\n#### ${markdownSafe(gate.label)}\n\n${markdownSafe(gate.summary)}\n\n${markdownSafe(gate.detail||'')}\n`;for(const evidence of asArray(gate.evidence))text+=`\n- ${markdownSafe(typeof evidence==='string'?evidence:JSON.stringify(evidence))}`;text+='\n';}
  if(asArray(detail.sources).length)text+=`\n${t('crawlSources')}:\n${detail.sources.map(source=>`- ${markdownSafe(source.label||'')} ${markdownSafe(source.url||'')} ${markdownSafe(crawlSourceEvidence(source))}`).join('\n')}\n`;
  return text;
}
function crawlStateGroup(row){if(row.reason==='inspection-link-only')return 'not-selected';return ['audited','unvisited','unavailable','not-selected'].includes(row.state)?row.state:['not-html','redirect-alias','excluded','checked-resource'].includes(row.state)?'outside':'unknown';}
function renderCrawlDetails(){
  if(state.crawlFocusedRow){
    const row=state.crawlFocusedRow;
    $('#workbench-results').innerHTML=`<div class="crawl-details-intro"><h3>${escapeHtml(t('crawlDetailsTitle'))}</h3><p>${escapeHtml(t('crawlFocusedHint'))}</p><button type="button" class="button secondary small" data-crawl-inventory>${escapeHtml(t('crawlOpenInventory'))}</button></div>${crawlSettingsHtml(crawlContext(row))}${crawlUrlHtml(row)}`;
    return;
  }
  const model=crawlViewModel(),query=state.query.trim().toLowerCase(),rows=model.rows.filter(row=>(state.crawlFilter==='all'||crawlStateGroup(row)===state.crawlFilter)&&(!query||[row.url,row.title,row.state,row.reason].join(' ').toLowerCase().includes(query))),page=paginated(rows);
  const filters=[['all','crawlAll'],['audited','pageStateAudited'],['unvisited','pageStateUnvisited'],['unavailable','pageStateUnavailable'],['not-selected','inspectionOmittedState'],['outside','crawlOutside'],['unknown','crawlUnknown']],counts=new Map();for(const row of model.rows){const group=crawlStateGroup(row);counts.set(group,(counts.get(group)||0)+1);}const filterHtml=`<div class="category-filters crawl-state-filters" role="group" aria-label="${escapeHtml(t('crawlFilter'))}">${filters.filter(([name])=>name==='all'||counts.has(name)).map(([name,label])=>`<button type="button" class="category-filter ${state.crawlFilter===name?'active':''}" data-crawl-filter="${name}" aria-pressed="${state.crawlFilter===name}">${escapeHtml(t(label))}<span>${number(name==='all'?model.rows.length:counts.get(name)||0)}</span></button>`).join('')}</div>`;
  let selected=model.indexed.get(state.crawlUrl);if(!selected||!rows.some(row=>row.url===selected.url))selected=rows[0]||null;state.crawlUrl=selected?.url||null;
  $('#workbench-results').innerHTML=`<div class="crawl-details-intro"><h3>${escapeHtml(t('crawlDetailsTitle'))}</h3><p>${escapeHtml(t('crawlDetailsIntro'))}</p><p>${escapeHtml(model.session&&state.sessionFindings?.windowed?t('sessionWindowHint'):t(model.session?'crawlScopeSession':'crawlScopeBatch'))}</p></div>${crawlSettingsHtml(selected?crawlContext(selected):currentScan())}${filterHtml}<p class="page-inventory-hint">${escapeHtml(t('crawlInspectHint'))}</p><div class="crawl-inspection-layout"><section class="crawl-url-list" aria-label="${escapeHtml(t('crawlUrls'))}">${page.rows.length?page.rows.map(row=>`<button type="button" class="crawl-url-choice ${selected?.url===row.url?'selected':''}" data-crawl-url="${escapeHtml(row.url)}" aria-pressed="${selected?.url===row.url}"><span>${escapeHtml(row.title||displayPath(row.url))}</span><small>${escapeHtml(row.url)}</small><em>${escapeHtml(crawlRowState(row))}${row.batch?` · ${escapeHtml(t('batchLabel',{n:number(row.batch)}))}`:''}</em></button>`).join(''):`<p class="empty-state">${escapeHtml(t('crawlNoUrl'))}</p>`}</section>${selected?crawlUrlHtml(selected):''}</div>${renderPagination(page,model.rows.length,{exportHint:'crawlExportAll'})}`;
}
async function openCrawlDetails(url){
  if(url){
    state.crawlFocusedRow=focusedCrawlRow(url);state.crawlUrl=state.crawlFocusedRow.url;state.crawlFilter='all';state.explorer='crawlDetails';state.query='';state.tablePage=1;
    renderWorkbench();$('#report-workbench')?.scrollIntoView({behavior:'smooth',block:'start'});return;
  }
  state.crawlFocusedRow=null;
  const generation=state.findingsGeneration,scan=currentScan(),id=progressOf(scan)?.sessionId;
  if(sessionView()&&id&&!currentCoverageCheckpoint(scan)){try{const checkpoint=await latestCheckpoint(id,scan.continuation);if(generation!==state.findingsGeneration)return;state.coverageCheckpoint=checkpoint;state.crawlModelCache=null;}catch(error){if(error.code==='PAGEGATE_SESSION_DELETED'||error.code==='PAGEGATE_HISTORY_DELETING'){notify(error.message,true);return;}}}
  if(generation!==state.findingsGeneration||scan!==currentScan())return;
  const model=crawlViewModel();if(url&&!model.indexed.has(url)){const row={url,state:'unknown',scan,batch:0};model.indexed.set(url,row);model.rows.push(row);}state.crawlUrl=url||null;state.crawlFilter='all';state.explorer='crawlDetails';state.query='';state.tablePage=1;renderWorkbench();$('#report-workbench')?.scrollIntoView({behavior:'smooth',block:'start'});
}
const CRAWL_EXPORT_DETAIL_LIMIT=500;
function crawlDetailsExportRows(){const rows=crawlViewModel().rows,observed=rows.filter(row=>row.state!=='unvisited'),waiting=rows.filter(row=>row.state==='unvisited');return {total:rows.length,rows:[...observed,...waiting].slice(0,CRAWL_EXPORT_DETAIL_LIMIT)};}
function crawlDetailsMarkdown(){
  const scan=currentScan(),settings=crawlSettings(scan,{lang:state.lang}),items=crawlDetailsExportRows();let text=`## ${t('crawlDetails')}\n\n${t('crawlSettingsHistorical')}\n\n`;
  for(const setting of asArray(settings.settings))text+=`- **${markdownSafe(setting.label)}:** ${markdownSafe(setting.value)} — ${markdownSafe(setting.detail||'')}\n`;
  if(asArray(settings.stopReasons).length)text+=`\n${t('crawlStopReasons')}: ${settings.stopReasons.map(markdownSafe).join(' / ')}\n`;
  for(const limitation of [...asArray(settings.behavior),...asArray(settings.limitations)])text+=`\n- ${markdownSafe(limitation)}\n`;
  if(items.total>items.rows.length)text+=`\n${t('crawlExportLimit',{shown:items.rows.length,total:items.total})}\n`;
  return `${text}\n${items.rows.map(crawlUrlMarkdown).join('\n')}`;
}
function crawlDetailsHtml(){const items=crawlDetailsExportRows();return `<section><h2>${escapeHtml(t('crawlDetails'))}</h2><p>${escapeHtml(t('crawlSettingsHistorical'))}</p>${crawlSettingsHtml(currentScan(),{expanded:true})}${items.total>items.rows.length?`<p><b>${escapeHtml(t('crawlExportLimit',{shown:number(items.rows.length),total:number(items.total)}))}</b></p>`:''}${items.rows.map(row=>crawlUrlHtml(row,{actions:false})).join('')}</section>`;}

function compactCoverageDiagnostics(scan){
  if(scan?.coverageDiagnostics?.version===1)return scan.coverageDiagnostics;
  const checks=new Map(asArray(scan?.checks).map(check=>[check.requestedUrl,check]));
  const pages=new Map(asArray(scan?.pages).map(page=>[page.url,page]));
  const compact=(row,kind='page')=>{const check=checks.get(row.url),page=pages.get(row.url);return {url:row.url,state:row.state,...(row.role?{role:row.role}:{}),reason:String(row.reason||check?.reason||page?.reason||''),kind,status:row.status??check?.status??page?.status??null,contentType:row.contentType??check?.contentType??null,finalUrl:row.finalUrl??check?.finalUrl??page?.finalUrl??null,...(row.sourceUrl?{sourceUrl:row.sourceUrl}:{}),...(row.source?{source:row.source}:{}),...(row.parentUrl?{parentUrl:row.parentUrl}:{})};};
  const rows=[...discoveryRows(scan),...resourceRows(scan)].filter(row=>row.state!=='audited'&&row.state!=='unvisited').map(row=>compact(row));
  if(!discoveryOf(scan))for(const page of asArray(scan?.pages)){if(page.parseState==='complete')continue;rows.push(compact({url:page.url,state:page.parseState==='not-html'?'not-html':'unavailable',reason:page.reason||checks.get(page.url)?.reason||'html-unavailable'}));}
  const auxiliary=[...asArray(discoveryOf(scan)?.sitemaps).filter(item=>typeof item?.url==='string').map(item=>compact(item,'sitemap')),...discoveryExclusions(scan).map(item=>compact({...item,state:'excluded'},'excluded'))];
  return {version:1,rows,auxiliary,exclusionsOmitted:Math.max(0,(discoveryOf(scan)?.excludedCount||0)-discoveryExclusions(scan).length)};
}
function diagnosticRecordValid(row){return !!row&&typeof row==='object'&&typeof row.url==='string'&&typeof row.state==='string'&&typeof row.reason==='string'&&(row.role==null||['page','resource'].includes(row.role))&&['page','sitemap','excluded'].includes(row.kind)&&[row.contentType,row.finalUrl,row.sourceUrl,row.source,row.parentUrl].every(value=>value==null||typeof value==='string')&&(row.status==null||Number.isFinite(row.status));}
function diagnosticSnapshotValid(value){return !value||value.version===1&&Array.isArray(value.rows)&&Array.isArray(value.auxiliary)&&value.rows.every(diagnosticRecordValid)&&value.auxiliary.every(diagnosticRecordValid)&&(value.exclusionsOmitted==null||Number.isInteger(value.exclusionsOmitted)&&value.exclusionsOmitted>=0);}
function currentCoverageCheckpoint(scan=currentScan()){
  const progress=progressOf(scan),id=progress?.sessionId;
  const latestBatch=sessionView()&&scan===currentScan()?Math.max(progress?.batch||0,state.sessionFindings?.latestBatch||0,sessionFor(scan)?.latestBatch||0):progress?.batch||0;
  return [scan?.continuation,state.coverageCheckpoint,state.checkpoint,state.importedCheckpoint?.checkpoint].filter(value=>validCheckpoint(value)&&value.sessionId===id&&value.batch>=latestBatch).sort((a,b)=>b.batch-a.batch)[0]||null;
}

function diagnosticSignature(row){return [row.kind||'page',row.role||'page',row.state,row.reason||'',row.status??'',row.contentType||'',row.source||''].join('\u0000');}
function coverageModel(scan=currentScan()){
  const session=sessionView()&&scan===currentScan(),checkpoint=session?currentCoverageCheckpoint(scan):null,summary=session?state.sessionFindings:null;
  const cached=state.coverageModelCache;
  if(cached?.scan===scan&&cached.session===session&&cached.checkpoint===checkpoint&&cached.findings===summary&&cached.lang===state.lang)return cached.model;
  const observations=new Map(),auxiliaryIndex=new Map();let exclusionsOmitted=0;
  for(const item of session?[...summary.batches.values()]:[scan]){
    const diagnostic=compactCoverageDiagnostics(item);exclusionsOmitted+=diagnostic.exclusionsOmitted||0;
    for(const row of diagnostic.rows)if(diagnosticRecordValid(row))observations.set(row.url,row);
    for(const row of diagnostic.auxiliary)if(diagnosticRecordValid(row))auxiliaryIndex.set(`${row.kind}:${row.url}`,row);
  }
  let rows=[],incomplete=false;
  if(session&&checkpoint){
    const latestRows=progressOf(scan)?.batch===checkpoint.batch?new Map([...discoveryRows(scan),...resourceRows(scan)].map(row=>[row.url,row])):new Map();
    const resources=new Set(checkpoint.pendingResources||[]),held=new Set(checkpoint.heldPageUrls||[]);
    rows=checkpoint.pending.map(url=>({url,state:'unvisited',role:resources.has(url)?'resource':'page',reason:held.has(url)?'url-growth-held':latestRows.get(url)?.state==='unvisited'&&latestRows.get(url)?.reason!=='url-growth-held'?String(latestRows.get(url).reason||'not-visited'):'not-visited',kind:'page'}));
    for(const item of checkpoint.processedOther)rows.push({...observations.get(item.url),url:item.url,state:item.state,reason:String(item.reason||observations.get(item.url)?.reason||''),kind:'page'});
    for(const url of asArray(checkpoint.omitted))rows.push({url,state:'not-selected',reason:'inspection-not-selected',kind:'page'});
    const linkOnly=new Set(checkpoint.linkOnlyChecked||[]);
    for(const url of asArray(checkpoint.checkedResources))rows.push({...observations.get(url),url,state:'checked-resource',role:'resource',reason:linkOnly.has(url)?'inspection-link-only':'',kind:'page'});
    for(const url of checkpoint.pendingSitemaps){const key=`sitemap:${url}`,old=auxiliaryIndex.get(key);auxiliaryIndex.set(key,{...old,url,state:'unvisited',reason:old?.state!=='read'?old?.reason||'not-visited':'not-visited',kind:'sitemap'});}
  }else if(session){
    rows=[...observations.values()];
    for(const row of [...discoveryRows(scan),...resourceRows(scan)].filter(row=>row.state==='unvisited'))rows.push({...row,kind:'page'});
    incomplete=true;
  }else if(discoveryOf(scan)){
    const checks=new Map(scan.checks.map(check=>[check.requestedUrl,check]));
    rows=[...discoveryRows(scan),...resourceRows(scan)].filter(row=>row.state!=='audited').map(row=>({...observations.get(row.url),...row,kind:'page',reason:String(row.reason||checks.get(row.url)?.reason||''),status:row.status??checks.get(row.url)?.status??null,contentType:row.contentType??checks.get(row.url)?.contentType??null,finalUrl:row.finalUrl??checks.get(row.url)?.finalUrl??null}));
  }else{rows=[...observations.values()];incomplete=true;}
  const diagnosticCache=new Map(),groups=new Map(),counts={pending:0,review:0,outside:0,unknown:0,audited:0},buckets={review:[],unknown:[],pending:[],outside:[],audited:[]};
  for(const row of rows){
    const key=diagnosticSignature(row);let diagnosis=diagnosticCache.get(key);
    if(!diagnosis){diagnosis=diagnoseCoverage(row,{lang:state.lang,kind:row.kind||'page'});diagnosticCache.set(key,diagnosis);}
    const group=diagnosis.group in counts?diagnosis.group:'unknown';counts[group]++;buckets[group].push({...row,diagnosisId:diagnosis.id,group});
    const previous=groups.get(diagnosis.id);if(previous)previous.count++;else groups.set(diagnosis.id,{...diagnosis,count:1});
  }
  rows=[...buckets.review,...buckets.unknown,...buckets.pending,...buckets.outside,...buckets.audited];
  const rank={review:0,unknown:1,pending:2,outside:3,audited:4};
  const auxiliary=[...auxiliaryIndex.values()].filter(row=>row.kind!=='sitemap'||row.state!=='read'||row.reason);
  const model={rows,auxiliary,incomplete,exclusionsOmitted,scope:session?'session':'batch',summary:{total:rows.length,notAudited:rows.length-counts.audited,counts,groups:[...groups.values()].sort((a,b)=>rank[a.group]-rank[b.group]||b.count-a.count)},diagnosticCache};
  state.coverageModelCache={scan,session,checkpoint,findings:summary,lang:state.lang,model};return model;
}
function coverageRowsForView(scan=currentScan()){return coverageModel(scan).rows;}
function coverageDiagnosis(row){return diagnoseCoverage(row,{lang:state.lang,kind:row.kind||'page'});}
function coverageGroupLabel(group){return t({pending:'coveragePending',review:'coverageNeedsReview',outside:'coverageOutside',unknown:'coverageUnknown'}[group]||'pageStateAudited');}
function coverageActions(row,diagnosis,{summary=false}={}){
  const scan=currentScan(),progress=progressOf(scan),checkpoint=currentCoverageCheckpoint(scan),actions=[];
  if(diagnosis.action==='restore'&&progress?.sessionId&&state.mode!=='static')actions.push(`<button type="button" class="button primary small" data-session-full="${escapeHtml(progress.sessionId)}" ${state.running?'disabled':''}>${escapeHtml(t('inspectionResumeFull'))}</button>`);
  if(diagnosis.action==='resume'&&progress&&canResumeSaved(checkpoint||sessionFor(scan)||progress))actions.push(`<button type="button" class="button primary small" data-session-resume="${escapeHtml(progress.sessionId)}" ${state.running?'disabled':''}>${escapeHtml(t('resumeSession'))}</button>`);
  if(diagnosis.action==='settings'||diagnosis.action==='resume'&&!actions.length)actions.push(`<button type="button" class="button secondary small" data-coverage-settings>${escapeHtml(t('coverageSettings'))}</button>`);
  if(!summary&&row.kind==='sitemap'&&['retry','site','investigate'].includes(diagnosis.action))actions.push(`<button type="button" class="button secondary small" data-coverage-settings>${escapeHtml(t('coverageSettings'))}</button>`);
  if(!summary&&(row.kind||'page')==='page'&&['retry','site','investigate'].includes(diagnosis.action)&&safeUrl(row.url))actions.push(`<button type="button" class="button secondary small" data-coverage-recheck="${escapeHtml(row.url)}" ${state.running?'disabled':''}>${escapeHtml(t('coverageRecheck'))}</button>`);
  return actions.length?`<div class="coverage-row-actions">${actions.join('')}</div>`:'';
}
function coverageNavigationCount(){
  if(!sessionView())return coverageModel().rows.length;
  const scan=currentScan(),progress=progressOf(scan),session=sessionFor(scan),counts=(session?.latestBatch>=progress?.batch?session:progress)?.counts||{};
  return (counts.pending||0)+(counts.processedOther||0)+(counts.checkedResources||0)+(counts.omitted||0);
}
function renderSessionCoverageSummary(){
  const scan=currentScan(),progress=progressOf(scan),session=sessionFor(scan),summary=session?.latestBatch>=progress?.batch?session:progress,counts=summary?.counts||{};
  const held=holdProgressCounts(summary).heldPageCount||0,pending=Math.max(0,(counts.pending||0)-held),other=(counts.processedOther||0)+(counts.checkedResources||0)+(counts.omitted||0),total=pending+held+other;
  return `<section class="coverage-diagnostics" aria-labelledby="coverage-diagnostics-title"><div class="site-coverage-heading"><div><h2 id="coverage-diagnostics-title">${escapeHtml(t('coverageTitle'))}</h2><p>${escapeHtml(t('coverageSummaryHint'))}</p></div><strong class="coverage-total">${escapeHtml(t('coverageCount',{n:number(total)}))}</strong></div><div class="coverage-kind-counts"><button type="button" data-coverage-filter="group:pending"><strong>${number(pending)}</strong><span>${escapeHtml(t('coveragePending'))}</span></button>${held?`<button type="button" data-coverage-filter="reason:url-growth-held"><strong>${number(held)}</strong><span>${escapeHtml(t('cumulativeHeldPages'))}</span></button>`:''}${other?`<button type="button" data-open-coverage><strong>${number(other)}</strong><span>${escapeHtml(t('coverageOtherResults'))}</span></button>`:''}</div><div class="coverage-row-actions"><button type="button" class="button secondary" data-open-coverage>${escapeHtml(t('coverageOpen'))}</button></div><p class="site-coverage-note">${escapeHtml(t('coverageResumeHint'))}</p></section>`;
}
function renderCoverageOverview(){
  if(sessionView())return renderSessionCoverageSummary();
  const model=coverageModel(),{counts,groups}=model.summary;
  if(!model.rows.length&&!model.auxiliary.length&&!model.incomplete)return '';
  const cards=['pending','review','outside','unknown'].filter(group=>counts[group]);
  return `<section class="coverage-diagnostics" aria-labelledby="coverage-diagnostics-title"><div class="site-coverage-heading"><div><h2 id="coverage-diagnostics-title">${escapeHtml(t('coverageTitle'))}</h2><p>${escapeHtml(t('coverageIntro'))}</p></div><strong class="coverage-total">${escapeHtml(t(model.incomplete?'coverageMissingCount':'coverageCount',{n:number(model.summary.total)}))}</strong></div>${model.incomplete?`<p class="coverage-missing" role="status">${escapeHtml(t('coverageMissing'))}</p>`:''}<div class="coverage-kind-counts">${cards.map(group=>`<button type="button" data-coverage-filter="group:${group}"><strong>${number(counts[group])}</strong><span>${escapeHtml(coverageGroupLabel(group))}</span></button>`).join('')}</div><div class="coverage-reason-summary">${groups.slice(0,6).map(group=>`<article><button type="button" class="text-button" data-coverage-filter="reason:${escapeHtml(group.id)}"><strong>${escapeHtml(group.title)}</strong><span>${escapeHtml(t('coverageCount',{n:number(group.count)}))}</span></button><p>${escapeHtml(group.nextStep)}</p>${coverageActions({},group,{summary:true})}</article>`).join('')}</div><div class="coverage-row-actions"><button type="button" class="button secondary" data-open-coverage>${escapeHtml(t('coverageOpen'))}</button>${model.auxiliary.length?`<button type="button" class="button secondary" data-coverage-filter="auxiliary">${escapeHtml(t('coverageAuxiliaryOpen'))} (${number(model.auxiliary.length)})</button>`:''}</div><p class="site-coverage-note">${escapeHtml(t('coverageResumeHint'))}</p></section>`;
}
function coverageFilterMatches(row){const filter=state.coverageFilter||'all';return filter==='all'||filter===`group:${row.group}`||filter===`reason:${row.diagnosisId}`;}
function renderCoverageFilters(model){
  return `<div class="category-filters coverage-reason-filters" role="group" aria-label="${escapeHtml(t('coverageReason'))}"><button type="button" class="category-filter ${state.coverageFilter==='all'?'active':''}" data-coverage-filter="all" aria-pressed="${state.coverageFilter==='all'}">${escapeHtml(t('coverageFilterAll'))}<span>${number(model.rows.length)}</span></button>${model.summary.groups.map(group=>`<button type="button" class="category-filter ${state.coverageFilter===`reason:${group.id}`?'active':''}" data-coverage-filter="reason:${escapeHtml(group.id)}" aria-pressed="${state.coverageFilter===`reason:${group.id}`}">${escapeHtml(group.title)}<span>${number(group.count)}</span></button>`).join('')}${model.auxiliary.length?`<button type="button" class="category-filter ${state.coverageFilter==='auxiliary'?'active':''}" data-coverage-filter="auxiliary" aria-pressed="${state.coverageFilter==='auxiliary'}">${escapeHtml(t('coverageAuxiliary'))}<span>${number(model.auxiliary.length)}</span></button>`:''}</div>`;
}
function coverageTableHtml(rows,{actions=true}={}){
  return `<table class="inventory-table coverage-diagnosis-table"><thead><tr><th>URL</th><th>${escapeHtml(t('coverageReason'))}</th><th>${escapeHtml(t('coverageNext'))}</th><th>${escapeHtml(t('coverageEvidence'))}</th></tr></thead><tbody>${rows.map(row=>{
    const diagnosis=coverageDiagnosis(row),source=row.sourceUrl||row.parentUrl;
    return `<tr><td data-label="URL">${urlLink(row.url,row.url,'inventory-url')}<span class="pill ${diagnosis.group==='review'||diagnosis.group==='unknown'?'warning':'neutral'}">${escapeHtml(diagnosis.groupLabel)}</span>${row.kind==='sitemap'?`<span class="inventory-note">${escapeHtml(t('sitemapSource'))}</span>`:''}${source?`<span class="inventory-note">${escapeHtml(t('sourcePage'))}: ${urlLink(source,source)}</span>`:''}</td><td data-label="${escapeHtml(t('coverageReason'))}"><strong>${escapeHtml(diagnosis.title)}</strong><p>${escapeHtml(diagnosis.reason)}</p></td><td data-label="${escapeHtml(t('coverageNext'))}"><p>${escapeHtml(diagnosis.nextStep)}</p><span class="coverage-owner">${escapeHtml(diagnosis.ownerLabel)}</span>${actions?coverageActions(row,diagnosis):''}</td><td data-label="${escapeHtml(t('coverageEvidence'))}"><span>${escapeHtml(diagnosis.evidenceText||t('coverageNoRaw'))}</span>${row.reason?`<code>${escapeHtml(row.reason)}</code>`:''}${row.finalUrl&&row.finalUrl!==row.url?`<span class="inventory-note">${escapeHtml(t('finalUrl'))}: ${urlLink(row.finalUrl,row.finalUrl)}</span>`:''}${actions?`<button type="button" class="text-button" data-crawl-details="${escapeHtml(row.url)}">${escapeHtml(t('crawlSelect'))}</button><button type="button" class="text-button" data-coverage-copy="${escapeHtml(row.url)}" data-coverage-kind="${escapeHtml(row.kind||'page')}">${escapeHtml(t('coverageCopy'))}</button>`:''}</td></tr>`;
  }).join('')}</tbody></table>`;
}
function renderCoverageDiagnostics(){
  const model=coverageModel(),query=state.query.trim().toLowerCase(),auxiliary=state.coverageFilter==='auxiliary',inventory=auxiliary?model.auxiliary:model.rows;
  const rows=inventory.filter(row=>{
    if(!auxiliary&&!coverageFilterMatches(row))return false;
    if(!query)return true;
    const key=diagnosticSignature(row);let diagnosis=model.diagnosticCache.get(key);
    if(!diagnosis){diagnosis=coverageDiagnosis(row);model.diagnosticCache.set(key,diagnosis);}
    return [row.url,row.reason,row.finalUrl,row.status,row.contentType,row.sourceUrl,row.parentUrl,diagnosis.title,diagnosis.nextStep].join(' ').toLowerCase().includes(query);
  });
  const pageSet=paginated(rows);
  $('#workbench-results').innerHTML=`<p class="page-inventory-hint">${escapeHtml(t(auxiliary?'coverageAuxiliaryHint':model.scope==='session'?'coverageScopeSession':'coverageScopeBatch'))}</p>${model.incomplete?`<p class="coverage-missing" role="status">${escapeHtml(t('coverageMissing'))}</p>`:''}${auxiliary&&model.exclusionsOmitted?`<p class="coverage-missing">${escapeHtml(t('coverageAuxiliaryLimited'))}</p>`:''}${renderCoverageFilters(model)}<div class="inventory-wrap">${rows.length?coverageTableHtml(pageSet.rows):`<div class="empty-state"><h3>${escapeHtml(t(query?'coverageSearchEmpty':'coverageNone'))}</h3></div>`}</div>${renderPagination(pageSet,inventory.length)}${auxiliary?'':`<p class="site-coverage-note">${escapeHtml(t('coverageRecheckHint'))}</p>`}`;
}
async function openCoverage({filter='all'}={}){
  const generation=state.findingsGeneration,scan=currentScan(),id=progressOf(scan)?.sessionId;
  if(sessionView()&&id&&!currentCoverageCheckpoint(scan)){try{const checkpoint=await latestCheckpoint(id,scan.continuation);if(generation!==state.findingsGeneration)return;state.coverageCheckpoint=checkpoint;state.coverageModelCache=null;}catch(error){if(error.code==='PAGEGATE_SESSION_DELETED'||error.code==='PAGEGATE_HISTORY_DELETING'){notify(error.message,true);return;}}}
  if(generation!==state.findingsGeneration||scan!==currentScan())return;
  state.coverageFilter=filter;state.explorer='coverage';state.query='';state.tablePage=1;renderWorkbench();$('#report-workbench')?.scrollIntoView({behavior:'smooth',block:'start'});
}
function prepareCoverageSettings(){if(state.running){setView('scan');return;}restoreScanForm(sessionFor(currentScan())?.config||currentScan().config||{startUrl:currentScan().startUrl});$('#auto-continue').checked=true;updateScanBudget();setView('scan');notify(t('coverageSettingsHint'));}
async function recheckCoverageUrl(url){
  if(state.running){notify(t('scanInProgress'),true);return;}
  if(state.mode==='static'){await detectLocalMode();if(state.mode==='static'){renderConnectionNotice();notify(t('scanUnavailable'),true);return;}}
  const target=requireHttpUrl(url),parsed=new URL(target),scan=currentScan();
  const config={...(sessionFor(scan)?.config||scan.config||{}),startUrl:target,basePath:parsed.pathname.endsWith('/')?parsed.pathname:parsed.pathname.slice(0,parsed.pathname.lastIndexOf('/')+1),maxPages:1,maxChecks:100,discoverSitemaps:false,checkExternal:false,criticalLinks:[]};
  restoreScanForm(config);$('#auto-continue').checked=false;updateScanBudget();const payload=readScanConfig();payload.baseline=null;await beginScan(payload,false);
}
function coverageBrief(row){const diagnosis=coverageDiagnosis(row);return `${row.url}\n\n${diagnosis.title}\n${diagnosis.reason}\n\n${t('coverageNext')}: ${diagnosis.nextStep}\n${t('coverageOwner')}: ${diagnosis.ownerLabel}\n${t('coverageEvidence')}: ${diagnosis.evidenceText||t('coverageNoRaw')}\n${row.reason?`${t('coverageRawReason')}: ${row.reason}`:''}`;}
const COVERAGE_EXPORT_DETAIL_LIMIT=5000;
function coverageDiagnosticsMarkdown(){
  const model=coverageModel();let text=`## ${t('coverageTitle')}\n\n${t(model.scope==='session'?'coverageScopeSession':'coverageScopeBatch')}\n\n${t('coverageIntro')}\n\n`;
  for(const group of model.summary.groups)text+=`- ${markdownSafe(group.title)}: ${group.count} — ${markdownSafe(group.nextStep)}\n`;
  if(model.incomplete)text+=`\n${t('coverageMissing')}\n`;
  if(model.rows.length>COVERAGE_EXPORT_DETAIL_LIMIT)text+=`\n${t('coverageExportLimit',{n:COVERAGE_EXPORT_DETAIL_LIMIT,total:model.rows.length})}\n`;
  const detail=row=>{const diagnosis=coverageDiagnosis(row);return `\n### ${markdownSafe(row.url)}\n\n**${markdownSafe(diagnosis.title)}**\n\n${markdownSafe(diagnosis.reason)}\n\n- ${t('coverageNext')}: ${markdownSafe(diagnosis.nextStep)}\n- ${t('coverageOwner')}: ${markdownSafe(diagnosis.ownerLabel)}\n- ${t('coverageEvidence')}: ${markdownSafe(diagnosis.evidenceText||t('coverageNoRaw'))}\n`;};
  for(const row of model.rows.slice(0,COVERAGE_EXPORT_DETAIL_LIMIT))text+=detail(row);
  if(model.auxiliary.length){
    text+=`\n## ${t('coverageAuxiliary')}\n\n${t('coverageAuxiliaryHint')}\n`;
    if(model.exclusionsOmitted)text+=`\n${t('coverageAuxiliaryLimited')}\n`;
    if(model.auxiliary.length>COVERAGE_EXPORT_DETAIL_LIMIT)text+=`\n${t('coverageAuxiliaryExportLimit',{n:COVERAGE_EXPORT_DETAIL_LIMIT,total:model.auxiliary.length})}\n`;
    for(const row of model.auxiliary.slice(0,COVERAGE_EXPORT_DETAIL_LIMIT))text+=detail(row);
  }
  return text;
}
function coverageDiagnosticsHtml(){
  const model=coverageModel();return `<section><h2>${escapeHtml(t('coverageTitle'))}</h2><p>${escapeHtml(t(model.scope==='session'?'coverageScopeSession':'coverageScopeBatch'))}</p><p>${escapeHtml(t('coverageIntro'))}</p>${model.incomplete?`<p><b>${escapeHtml(t('coverageMissing'))}</b></p>`:''}<ul>${model.summary.groups.map(group=>`<li><b>${escapeHtml(group.title)}: ${number(group.count)}</b> — ${escapeHtml(group.nextStep)}</li>`).join('')}</ul>${model.rows.length>COVERAGE_EXPORT_DETAIL_LIMIT?`<p><b>${escapeHtml(t('coverageExportLimit',{n:number(COVERAGE_EXPORT_DETAIL_LIMIT),total:number(model.rows.length)}))}</b></p>`:''}${coverageTableHtml(model.rows.slice(0,COVERAGE_EXPORT_DETAIL_LIMIT),{actions:false})}${model.auxiliary.length?`<h3>${escapeHtml(t('coverageAuxiliary'))}</h3><p>${escapeHtml(t('coverageAuxiliaryHint'))}</p>${model.exclusionsOmitted?`<p>${escapeHtml(t('coverageAuxiliaryLimited'))}</p>`:''}${model.auxiliary.length>COVERAGE_EXPORT_DETAIL_LIMIT?`<p><b>${escapeHtml(t('coverageAuxiliaryExportLimit',{n:number(COVERAGE_EXPORT_DETAIL_LIMIT),total:number(model.auxiliary.length)}))}</b></p>`:''}${coverageTableHtml(model.auxiliary.slice(0,COVERAGE_EXPORT_DETAIL_LIMIT),{actions:false})}`:''}</section>`;
}
function discoveryReason(row){
  if(row.state==='audited')return t('auditCompleteNote');
  const reason=String(row.reason||'');
  if(reason==='url-growth-held')return t('urlGrowthHeldState');
  if(reason==='checkpoint-save')return state.lang==='ja'?'検査待ちの分類を保存して継続':'Saving pending-URL classification before continuing';
  if(reason==='inspection-not-selected')return t('inspectionOmittedState');
  if(reason.startsWith('robots-unavailable'))return t('reasonRobotsUnavailable');
  if(reason.startsWith('robots-'))return t('reasonRobots');
  const labels={'page-limit':'reasonPageLimit','check-limit':'reasonCheckLimit',cancelled:'reasonCancelled','not-html':'reasonNotHtml','non-html':'reasonNotHtml','html-unavailable':'reasonUnavailable','not-visited':'reasonNotVisited','redirect-outside-scope':'reasonRedirectOutside','outside-origin':'reasonOutsideOrigin','outside-path':'reasonOutsidePath','invalid-url':'reasonInvalidUrl','body-limit':'reasonTruncated',truncated:'reasonTruncated','outside-scope':'reasonOutsideScope'};
  if(Object.hasOwn(labels,reason))return t(labels[reason]);
  return reason||t(row.state==='not-html'?'reasonNotHtml':'reasonUnavailable');
}
function discoveryStatusLabel(discovery){return t(discovery.status==='cancelled'?'discoveryCancelled':discovery.status==='complete'?'knownPagesProcessed':'discoveryLimited');}
function renderSiteCoverage(scan){
  const discovery=discoveryOf(scan);
  if(!discovery)return `<section class="site-coverage legacy-coverage"><h2>${icon('info')}${escapeHtml(t('discoveryUnknown'))}</h2><p>${escapeHtml(t('discoveryUnknownHint'))}</p></section>`;
  const counts=discoveryCounts(scan),tone=discovery.status==='complete'?'neutral':'warning';
  return `<section class="site-coverage" aria-labelledby="site-coverage-title"><div class="site-coverage-heading"><div><h2 id="site-coverage-title">${icon('layers')}${escapeHtml(t(discovery?.inventoryScope==='batch'?'batchCoverageTitle':'siteCoverageTitle'))}</h2><p>${escapeHtml(t(discovery?.inventoryScope==='batch'?'batchInventoryHint':'siteCoverageSubtitle'))}</p></div><span class="pill ${tone}">${escapeHtml(discoveryStatusLabel(discovery))}</span></div><div class="crawl-scope"><span>${escapeHtml(t('siteScope'))}</span><code>${escapeHtml(crawlScopeLabel(scan))}</code>${scan.config?.basePath==='/'?`<small>${escapeHtml(t('wholeOrigin'))}</small>`:''}</div><div class="site-coverage-counts"><div><strong>${number(counts.found)}</strong><h3>${escapeHtml(t('discoveredPages'))}</h3><p>${escapeHtml(t('coverageDiscoveredHint'))}</p></div><div class="audited"><strong>${number(counts.audited)}</strong><h3>${escapeHtml(t('auditedPages'))}</h3><p>${escapeHtml(t('coverageAuditedHint'))}</p></div><div class="${counts.remaining?'pending':''}"><strong>${number(counts.remaining)}</strong><h3>${escapeHtml(t('remainingPages'))}</h3><p>${escapeHtml(t('remainingBreakdown',{unvisited:number(counts.unvisited),unavailable:number(counts.unavailable),other:number(counts.other)}))}</p></div></div>${counts.omitted?`<p class="site-coverage-note">${escapeHtml(t('inspectionOmitted'))}: ${number(counts.omitted)}</p>`:''}<div class="site-coverage-footer"><div><span>${escapeHtml(t(discovery.method==='links+sitemaps'?'discoveryMethodBoth':'discoveryMethodLinks'))}</span><span>${escapeHtml(t('sitemapsRead'))}: <b>${number(counts.sitemaps)}</b></span>${discoveryExclusions(scan).length?`<button type="button" class="text-button" data-open-coverage>${escapeHtml(t('excludedUrls'))}: ${number(discoveryExclusions(scan).length)}</button>`:''}</div><div class="site-coverage-actions"><button type="button" class="button secondary small" ${counts.remaining?'data-open-coverage':'data-show-discovery="all"'}>${escapeHtml(t(counts.remaining?'coverageOpen':'showDiscoveredPages'))}${icon('arrow')}</button><button type="button" class="icon-button" data-copy-coverage title="${escapeHtml(t('copyCoverage'))}" aria-label="${escapeHtml(t('copyCoverage'))}">${icon('copy')}</button></div></div><p class="site-coverage-note">${escapeHtml(t('coverageNoGuarantee'))}</p></section>`;
}
function renderDiscoveryFilters(scan){
  if(state.explorer!=='pages'||!discoveryOf(scan))return '';
  const counts=discoveryCounts(scan),filters=[['all','pageFilterAll',counts.found],['audited','pageFilterAudited',counts.audited],['unvisited','pageFilterUnvisited',counts.unvisited],['unavailable','pageFilterUnavailable',counts.unavailable],['not-html','pageFilterNotHtml',counts.other]];
  if(counts.omitted)filters.push(['not-selected','inspectionOmitted',counts.omitted]);
  if(state.pageFilter==='pending')filters.splice(2,0,['pending','pageFilterPending',counts.remaining]);
  return `<div class="category-filters page-state-filters" role="group" aria-label="${escapeHtml(t('pageAuditStatus'))}">${filters.map(([value,label,count])=>`<button type="button" class="category-filter ${state.pageFilter===value?'active':''}" data-page-filter="${value}" aria-pressed="${state.pageFilter===value}">${escapeHtml(t(label))}<span>${number(count)}</span></button>`).join('')}</div>`;
}
function renderDiscoveredPages(){
  const scan=currentScan(),all=discoveryRows(scan),query=state.query.trim().toLowerCase(),pages=new Map(scan.pages.flatMap(page=>[[stripHash(page.url),page],...(page.finalUrl?[[stripHash(page.finalUrl),page]]:[])])),checks=new Map(scan.checks.map(check=>[stripHash(check.requestedUrl),check]));
  const rows=all.filter(row=>(state.pageFilter==='all'||state.pageFilter==='pending'&&row.state!=='audited'&&row.state!=='not-selected'||state.pageFilter===row.state)&&(!query||[row.url,row.reason,discoveryStateLabel(row.state),...asArray(row.sources).map(discoverySourceLabel),pages.get(stripHash(row.url))?.title].join(' ').toLowerCase().includes(query)));
  const pageSet=paginated(rows);
  const table=`<thead><tr><th>${escapeHtml(t('pageTitle'))}</th><th>${escapeHtml(t('pageDiscoverySource'))}</th><th>${escapeHtml(t('pageAuditStatus'))}</th><th>${escapeHtml(t('coverageInventoryAction'))}</th></tr></thead><tbody>${pageSet.rows.map(row=>{
    const page=pages.get(stripHash(row.url)),check=checks.get(stripHash(row.url)),diagnosis=diagnoseCoverage(row,{check,page,lang:state.lang}),tone=row.state==='audited'?'success':row.state==='unavailable'?'warning':'neutral';
    return `<tr><td>${page?.title?`<span class="inventory-title">${escapeHtml(page.title)}</span>`:''}${urlLink(row.url,row.url,'inventory-url')}${(row.finalUrl||page?.finalUrl)&&(row.finalUrl||page?.finalUrl)!==row.url?`<span class="inventory-note">→ ${escapeHtml(row.finalUrl||page?.finalUrl)}</span>`:''}</td><td><div class="discovery-source-list">${asArray(row.sources).map(source=>`<span>${escapeHtml(discoverySourceLabel(source))}</span>`).join('')}</div></td><td><span class="pill ${tone}">${escapeHtml(discoveryStateLabel(row.state))}</span></td><td><strong class="discovery-reason">${escapeHtml(diagnosis.title)}</strong><p class="discovery-next-step">${escapeHtml(diagnosis.nextStep)}</p>${check?.status?`<span class="inventory-note">HTTP ${escapeHtml(check.status)}</span>`:''}${row.state==='audited'?'':coverageActions({...row,kind:'page'},diagnosis)}<button type="button" class="text-button" data-crawl-details="${escapeHtml(row.url)}">${escapeHtml(t('crawlSelect'))}</button></td></tr>`;
  }).join('')}</tbody>`;
  $('#workbench-results').innerHTML=`<p class="page-inventory-hint">${escapeHtml(t(discoveryOf(scan)?.inventoryScope==='batch'?'batchInventoryHint':'pageInventoryHint'))}</p><div class="inventory-wrap">${rows.length?`<table class="inventory-table discovered-pages-table">${table}</table>`:`<div class="empty-state"><div class="empty-icon">${icon('search')}</div><h3>${escapeHtml(t('noPages'))}</h3><p>${escapeHtml(t('emptySearch'))}</p></div>`}</div>${renderPagination(pageSet,all.length)}`;
}
function renderSitemapDiscovery(scan){
  const discovery=discoveryOf(scan);if(!discovery)return '';
  const excluded=discoveryExclusions(scan);
  const records=asArray(discovery.sitemaps).filter(item=>item&&typeof item.url==='string');
  const label=state=>t({read:'sitemapRead',missing:'sitemapMissing',invalid:'sitemapInvalid',blocked:'sitemapBlocked',unverified:'sitemapUnverified',skipped:'sitemapSkipped'}[state]||'unverified');
  return `<div class="sitemap-discovery"><h4>${escapeHtml(t('sitemapDetails'))}</h4>${records.length?`<ul class="sitemap-records">${records.map(item=>`<li><div>${urlLink(item.url,item.url)}<span class="pill ${item.state==='read'?'success':['invalid','blocked','unverified'].includes(item.state)?'warning':'neutral'}">${escapeHtml(label(item.state))}</span></div><p>${escapeHtml(t({robots:'sitemapSourceRobots',default:'sitemapSourceDefault',index:'sitemapSourceIndex'}[item.source]||'sitemapSource'))}${item.state==='read'?` · ${escapeHtml(t('sitemapUrlCount',pluralValues(item.urlsFound||0)))}`:''}${item.status?` · HTTP ${escapeHtml(item.status)}`:''}${item.reason?` · ${escapeHtml(item.reason)}`:''}</p></li>`).join('')}</ul>`:`<p>${escapeHtml(t(scan.config?.discoverSitemaps===false?'disabled':'sitemapMissing'))}</p>`}${excluded.length?`<div class="excluded-discovery"><h4>${escapeHtml(t('excludedUrls'))} (${number(excluded.length)})</h4><p>${escapeHtml(t('excludedUrlsHint'))}</p>${excluded.length>100?`<p>${escapeHtml(t('tableRange',{start:number(1),end:number(100),matched:number(excluded.length)}))} · ${escapeHtml(t('tableExportAll'))}</p>`:''}<ul>${excluded.slice(0,100).map(item=>`<li>${urlLink(item.url,item.url)}<span>${escapeHtml(discoveryReason(item))}</span>${item.sourceUrl?`<span>${escapeHtml(t('sitemapSource'))}: ${urlLink(item.sourceUrl,item.sourceUrl)}</span>`:''}</li>`).join('')}</ul></div>`:''}${asArray(discovery.notes).length?`<ul class="discovery-notes">${discovery.notes.map(note=>`<li>${escapeHtml(note)}</li>`).join('')}</ul>`:''}</div>`;
}

function renderReport(){
  searchEvidence?.render();
  if(state.explorer==='improvements'&&state.improvements){renderImprovementsFrame();return;}
  state.reportNeedsRender=false;
  if(!state.report){renderEmptyReport();return;}
  const scan=currentScan(),base=baselineOf(state.report),v=verdict(),cov=scan.coverage;
  const label=$('#report-label');label.hidden=false;
  label.innerHTML=state.isDemo?`<span class="demo-tag">${escapeHtml(t('demoTag'))}</span>${icon('info')}<span><strong>${escapeHtml(t('demoLabel'))}</strong> ${escapeHtml(t('demoExtra'))}</span><button type="button" data-reload-example>${escapeHtml(t('reloadExample'))}</button>`:`${icon('file')}<span>${escapeHtml(state.exportJobId||state.job?.report===state.report?t('localReport'):t('loadedFile'))}${state.label?`: <strong>${escapeHtml(state.label)}</strong>`:''} · ${escapeHtml(t('reportReadOnly'))}</span>`;
  $('#report-content').innerHTML=`
    ${renderCrawlIntegrity(scan)}
    ${renderInspectionSummary(scan)}
    ${renderContinuation(scan)}
    ${renderGrowthSummary(scan)}
    ${renderSessionWindow()}
    ${renderLegacyNotice(scan)}
    ${sessionView()?'':renderSiteCoverage(scan)}
    ${renderCoverageOverview()}
    <section class="report-summary" aria-label="${escapeHtml(t('reportTitle'))}">
      <div class="verdict-main ${v.tone}"><div class="verdict-icon">${icon(v.icon)}</div><div><div class="verdict-eyebrow">${escapeHtml(v.eyebrow)}</div><h2>${escapeHtml(v.title)}</h2><p>${escapeHtml(v.description)}</p></div></div>
      <div class="summary-metrics">${sessionView()?metric((sessionFor(scan)?.counts||progressOf(scan)?.counts)?.audited||0,'cumulativeAudited','file')+metric(sessionFindingStats().errors,'sessionAllErrors','alert')+metric(sessionFindingStats().improvements,'sessionAllMetric','search')+(state.sessionFindings.windowed?metric(sessionFindingStats().saved,'savedBatchMetric','clock'):metric(sessionFindingStats().unverified,'sessionAllUnverified','clock')):metric(cov.pagesFetched,progressOf(scan)?'batchPages':'pagesChecked','file')+metric(scan.findings.filter(f=>f.severity==='error').length,progressOf(scan)?'batchErrors':'confirmedErrors','alert')+metric(scan.findings.filter(isImprovement).length,progressOf(scan)?'batchImprovements':'improvements','search')+metric(cov.unverified,progressOf(scan)?'batchUnverified':'unverifiedResponses','clock')}</div>
      <div class="report-context">${base?`<div class="context-site"><span class="context-label">${escapeHtml(t('baseline'))}</span>${urlLink(base.startUrl,displaySite(base.startUrl),'context-url')}</div>${icon('arrow').replace('class="icon"','class="icon context-arrow"')}`:''}<div class="context-site"><span class="context-label">${escapeHtml(t('current'))}</span>${urlLink(scan.startUrl,displaySite(scan.startUrl),'context-url')}</div><span class="context-time">${icon('clock')}${escapeHtml(t('checked'))} ${escapeHtml(dateLabel(scan.finishedAt||scan.startedAt))}</span></div>
    </section>
    ${hasIncompleteCoverage()?`<div class="coverage-banner">${icon('info')}<span><strong>${escapeHtml(t(inspectionFor(scan)?'inspectionPartialTitle':'coverageIncomplete'))}</strong> ${escapeHtml(t(inspectionFor(scan)?'inspectionPartialText':'coverageIncompleteText'))}</span><button type="button" data-open-coverage>${escapeHtml(t('coverageReview'))}</button></div>`:''}
    ${sessionView()?'':`<div class="seo-scope-bar">${icon('search')}<div><strong>${escapeHtml(scan.seoAudit?.version?t('seoScope',pluralValues(asArray(scan.seoAudit.pagesEvaluated).length)):t('seoNotChecked'))}</strong>${scan.seoAudit?.version?`<span>${escapeHtml(t('seoScopeHint'))}</span>`:''}</div>${scan.seoAudit?.version?`<button type="button" class="text-button" data-explorer="seoPages">${escapeHtml(t('seoPages'))}${icon('arrow')}</button>`:''}</div>`}
    <section class="report-workbench" id="report-workbench" aria-label="${escapeHtml(t('issues'))}"></section>
    ${sessionView()?'':renderCoverage(scan,base)}`;
  renderWorkbench();renderAiExportStatus();
}
function metric(value,label,iconName){if(['sessionAllMetric','batchImprovements','improvements'].includes(label))return improvementMetric(value,label,progressOf(currentScan())?.sessionId||'');return `<div class="metric">${icon(iconName)}<div class="metric-number">${number(value)}</div><div class="metric-label">${escapeHtml(t(label))}</div></div>`;}
function renderEmptyReport(message=''){
  searchEvidence?.render();
  $('#report-label').hidden=true;
  $('#report-content').innerHTML=`<div class="report-workbench"><div class="empty-state full"><div class="empty-icon">${icon('file')}</div><h3>${escapeHtml(t('noReport'))}</h3><p>${escapeHtml(message||t('noReportHint'))}</p><div class="start-actions"><button type="button" class="button primary" data-import>${escapeHtml(t('openReport'))}</button><button type="button" class="button secondary" data-reload-example>${escapeHtml(t('loadExample'))}</button></div></div></div>`;
}
// The improvement list queries saved reports independently from the ten-batch
// evidence window and never rebuilds the crawl's URL checkpoint.
const IMPROVEMENT_PAGE_SIZE = 50;
const improvementGuidance = {
  'seo-title-missing':['ページのタイトルが設定されていません。','検索結果やブラウザーのタブで、何のページか伝わりにくくなります。'],
  'seo-title-multiple':['1つのページに複数のタイトルが設定されています。','テーマとSEO設定などが重なって出力していないか確認が必要です。'],
  'seo-title-duplicate':['複数のページに同じタイトルが付いています。','別の内容のページか、同じ一覧の続きかを確認する候補です。一覧のページ送りでは、タイトルが同じでも構いません。'],
  'seo-description-missing':['ページの説明文が設定されていません。','検索結果に伝えたい要約を指定する余地があります。説明文がなくても検索エンジンが本文から要約する場合があります。'],
  'seo-description-multiple':['1つのページに複数の説明文が設定されています。','どの説明文を使う意図なのか、出力元の重複を確認してください。'],
  'seo-description-duplicate':['複数のページで同じ説明文が使われています。','別の内容のページか、同じ一覧の続きかを確認する候補です。一覧のページ送りでは、説明文が同じでも構いません。'],
  'seo-canonical-missing':['検索エンジンへ伝える代表URLの指定がありません。','似た内容のURLが複数ある場合に、どれを代表にするか確認するための候補です。指定がないだけで不具合とは限りません。'],
  'seo-canonical-invalid':['代表URLの指定を正しいURLとして読めませんでした。','意図した代表ページを検索エンジンへ伝えられない可能性があります。'],
  'seo-canonical-conflict':['代表URLの指定が複数あり、行き先が食い違っています。','テーマ・SEO設定・HTTPヘッダーのうち、どこから異なる指定が出ているか確認が必要です。'],
  'seo-canonical-outside-head':['代表URLの指定が、HTMLの所定の場所にありません。','ページの基本情報を置くhead内に出力されているか確認してください。'],
  'seo-canonical-relative':['代表URLが、ドメインを省略した書き方になっています。','意図した行き先を明確にするため、完全なURLにそろえる候補です。相対URLだけで不正とは限りません。'],
  'seo-canonical-fragment':['代表URLに、ページ内の位置を示す「#」が含まれています。','代表にしたいページそのもののURLになっているか確認してください。'],
  'seo-canonical-attributes':['代表URLの指定に、別言語版などの指定が混ざっています。','代表ページの指定と、別バージョンの案内を分ける必要があるか確認してください。'],
  'seo-noindex':['検索結果に出さない設定になっています。','公開して検索から見つけてほしいページなら見直しが必要です。検索に出さない意図なら、そのままで構いません。'],
  'seo-h1-missing':['ページの主見出しをHTMLから確認できませんでした。','訪問者や読み上げ機能に、ページの主題が伝わる見出しになっているか確認してください。'],
  'seo-image-alt-missing':['画像の内容を伝える説明が不足しています。','画像を見られない人に情報が伝わるよう、意味のある画像に説明を付ける候補です。装飾画像には空のaltを使えます。'],
  'seo-lang-missing':['ページの言語が指定されていません。','読み上げ機能が適切な言語・発音を選べるようにするための確認です。'],
  'seo-viewport-missing':['スマートフォン向けの画面幅の設定がありません。','スマートフォンで読みやすい幅に表示されるか確認してください。実際の画面崩れを測定した結果ではありません。'],
  'seo-viewport-zoom':['画面を拡大しにくくする設定があります。','文字を大きくして読みたい人が、拡大できるようにする候補です。'],
  'seo-structured-data-invalid':['検索エンジン向けの補足データに、書式の誤りがあります。','JSON-LDとして読み取れないため、内容を確認する前に書式の修正が必要です。'],
};
function describeImprovement(entry){
  const f=entry.finding,guide=state.lang==='ja'?improvementGuidance[f.rule]:null;
  return {problem:guide?.[0]||findingTitle(f),why:guide?.[1]||findingDetail(entry),action:findingFix(f)};
}
function cancelImprovements({clear=false}={}){
  state.improvementsGeneration=(state.improvementsGeneration||0)+1;
  state.improvementsController?.abort();state.improvementsController=null;
  clearTimeout(state.improvementsSearchTimer);
  if(clear)state.improvements=null;
}
function improvementTotal(scan=currentScan()){
  const session=sessionFor(scan);
  return session?savedSessionFindings(session).improvements:asArray(scan?.findings).filter(isImprovement).length;
}
function improvementMetric(value,label,sessionId=''){
  return `<button type="button" class="metric metric-action" data-open-improvements="${escapeHtml(sessionId)}" aria-label="${escapeHtml(t('openImprovementCount',{n:number(value)}))}">${icon('search')}<span><span class="metric-number">${number(value)}</span><span class="metric-label">${escapeHtml(t(label))}</span><span class="metric-action-label">${escapeHtml(t('viewImprovements'))}</span></span></button>`;
}
function improvementTabs(){
  const count=state.improvements?.metadata?savedSessionFindings(state.improvements.metadata).improvements:improvementTotal();
  const tabs=[['improvements',t('improvementTab'),count],['issues',t('issues'),null],['crawlDetails',t('crawlDetails'),null]];
  return `<div class="section-tabs" role="tablist" aria-label="${escapeHtml(t('reportNav'))}">${tabs.map(([name,label,count])=>`<button type="button" role="tab" aria-selected="${name==='improvements'}" class="section-tab ${name==='improvements'?'active':''}" data-explorer="${name}"><span>${escapeHtml(label)}</span>${count==null?'':`<span class="count">${number(count)}</span>`}</button>`).join('')}</div>`;
}
function renderImprovementsFrame(){
  const view=state.improvements;if(!view)return;
  const total=view.metadata?savedSessionFindings(view.metadata).improvements:improvementTotal();
  const batches=asArray(view.metadata?.batches).length;
  $('#report-label').hidden=false;
  $('#report-label').innerHTML=`${icon('file')}<span>${escapeHtml(t('improvementSavedScope'))}${view.metadata?.startUrl?` · ${escapeHtml(displaySite(view.metadata.startUrl))}`:''}</span>`;
  $('#report-content').innerHTML=`${renderCrawlIntegrity(progressOf(currentScan())?.sessionId===view.sessionId||!view.sessionId?currentScan():{},view.metadata)}${renderInspectionSummary(progressOf(currentScan())?.sessionId===view.sessionId||!view.sessionId?currentScan():{},view.metadata)}<section class="improvement-intro"><div><div class="eyebrow">${escapeHtml(t('improvementTab'))}</div><h2>${escapeHtml(t('improvementHeading'))}</h2><p>${escapeHtml(t('improvementExplanation'))}</p></div><div class="improvement-total"><strong>${number(total)}</strong><span>${escapeHtml(t('improvementTotalLabel'))}</span><small>${escapeHtml(view.sessionId&&!view.metadata?.singleReport?t('improvementAllBatches',{n:number(batches)}):t('improvementSingleReport'))}</small>${view.sessionId&&!view.metadata?.singleReport?`<button type="button" class="text-button" data-open-improvements="${escapeHtml(view.sessionId)}">${escapeHtml(t('refreshImprovements'))}</button>`:''}</div></section><section class="improvement-export"><div><h3>${escapeHtml(t('aiExportTitle'))}</h3><p>${escapeHtml(t('aiExportHint'))}</p></div><button type="button" class="button primary" data-export-ai>${icon('download')}${escapeHtml(t('aiExportButton'))}</button></section><section class="report-workbench" id="report-workbench" aria-label="${escapeHtml(t('improvementTab'))}"></section>`;
  renderImprovementsWorkbench();renderAiExportStatus();
}
function renderImprovementsWorkbench(){
  const view=state.improvements;if(!view)return;
  const categories=['all','seo','accessibility','usability'];
  $('#report-workbench').innerHTML=`<div class="workbench-header">${improvementTabs()}</div><div class="workbench-tools"><p class="improvement-search-hint">${escapeHtml(t('improvementSearchScope'))}</p><label class="search-field">${icon('search')}<input id="report-search" type="search" value="${escapeHtml(state.query)}" placeholder="${escapeHtml(t('improvementSearch'))}" aria-label="${escapeHtml(t('improvementSearch'))}"></label></div><div class="category-filters" role="group" aria-label="${escapeHtml(t('categoryLabel'))}">${categories.map(category=>`<button type="button" class="category-filter ${view.category===category?'active':''}" data-improvement-category="${category}" aria-pressed="${view.category===category}">${escapeHtml(t(categoryKey(category)))}</button>`).join('')}</div><div id="improvement-search-status" role="status" aria-live="polite"></div><div id="workbench-results"></div>`;
  renderImprovementResults();
}
async function completeImprovementMetadata(session,signal){
  const options={...state.storageOptions,signal};
  const metadata=await completeSessionMetadata(session,options);
  if(!metadata)return null;
  const batches=asArray(metadata.batches).filter(item=>Number.isSafeInteger(item.batch)&&item.batch>0&&item.batch<=metadata.latestBatch);
  const expected=sessionBatchCount(metadata),total=metadata.findingTotals?.improvements;
  const known=batches.every(item=>Number.isSafeInteger(item.improvements)&&item.improvements>=0);
  const mismatch=known&&Number.isSafeInteger(total)&&batches.reduce((n,item)=>n+item.improvements,0)!==total;
  if(batches.length===expected&&!mismatch)return {...metadata,batches};
  // Repair a missing small index entry from report keys, without loading reports
  // or the crawl checkpoint. The persisted data is not rewritten by this view.
  const db=await openHistoryDb(),keys=await storageTransaction(db,'crawlBatches','readonly',(tx,{guard})=>{
    const items=[],request=tx.objectStore('crawlBatches').openKeyCursor(IDBKeyRange.bound([metadata.id,0],[metadata.id,Number.MAX_SAFE_INTEGER]));
    request.onsuccess=guard(()=>{const cursor=request.result;if(!cursor)return;const key=cursor.primaryKey;if(Array.isArray(key)&&Number.isSafeInteger(key[1])&&key[1]>0&&key[1]<=metadata.latestBatch)items.push(key[1]);cursor.continue();});return items;
  },options);
  const byBatch=new Map(batches.map(item=>[item.batch,item]));
  for(const batch of keys)if(!byBatch.has(batch))byBatch.set(batch,{batch});
  const recovered=[...byBatch.values()].sort((a,b)=>a.batch-b.batch).map(item=>{
    if(!mismatch)return item;
    const copy={...item};delete copy.improvements;delete copy.findings;return copy;
  });
  return {...metadata,batches:recovered,indexIncomplete:recovered.length!==expected};
}
function singleImprovementMetadata(scan){
  const progress=progressOf(scan);
  return {id:progress?.sessionId||null,startUrl:scan.startUrl,latestBatch:progress?.batch||1,batches:[{batch:progress?.batch||1,improvements:asArray(scan.findings).filter(isImprovement).length,findings:asArray(scan.findings).length}],singleReport:scan};
}
async function openImprovements(sessionId=null){
  const id=sessionId||progressOf(currentScan())?.sessionId||null;
  cancelImprovements({clear:true});
  const generation=state.improvementsGeneration,controller=new AbortController();state.improvementsController=controller;
  state.query='';state.selectedKey=null;state.explorer='improvements';state.reportNeedsRender=false;
  state.improvements={sessionId:id,metadata:null,entries:[],offset:0,query:'',category:'all',ignoreMetadataCounts:false,loading:true,error:null,result:null,queryCache:createSessionFindingsCache()};
  setView('report');renderImprovementsFrame();
  const task=(async()=>{
    try{
      let metadata;
      if(id){
        assertSessionReadable(null,id);const db=await openHistoryDb();
        const saved=await readCrawlRecord(db,'crawlSessions',id,{...state.storageOptions,signal:controller.signal});
        metadata=await completeImprovementMetadata(saved||state.sessions.find(item=>item.id===id),controller.signal);
        if(!metadata){const scan=currentScan();if(progressOf(scan)?.sessionId!==id)throw new Error(t('resumeUnavailable'));metadata=singleImprovementMetadata(scan);}
        if(progressOf(currentScan())?.sessionId!==id||progressOf(currentScan())?.batch!==metadata.latestBatch){
          let representative=null;
          for(const item of [...asArray(metadata.batches)].sort((a,b)=>b.batch-a.batch)){
            const savedBatch=await readCrawlRecord(db,'crawlBatches',[id,item.batch],{...state.storageOptions,signal:controller.signal});
            if(generation!==state.improvementsGeneration||controller.signal.aborted)return;
            if(savedBatch?.report&&validateReport(savedBatch.report)){representative=savedBatch.report;break;}
          }
          if(representative)setReport(representative,{label:t('improvementSavedScope'),render:false,preserveImprovements:true});
          else {state.report=null;state.exportJobId=null;state.isDemo=false;}
        }
      }else{
        const scan=currentScan();if(!scan)throw new Error(t('noReport'));
        metadata=singleImprovementMetadata(scan);
      }
      if(generation!==state.improvementsGeneration||controller.signal.aborted)return;
      state.improvements.metadata={...metadata,batches:asArray(metadata.batches).filter(item=>item.batch<=metadata.latestBatch).map(item=>({...item}))};
      state.reportNeedsRender=false;renderImprovementsFrame();
      return await renderImprovements();
    }catch(error){
      if(generation!==state.improvementsGeneration||controller.signal.aborted)return;
      state.improvements.loading=false;state.improvements.error=error.message||t('loadFailed');renderImprovementResults();
    }
  })();
  state.improvementsRequest=task;return task;
}
function improvementReader(view,signal){
  return async batch=>{
    if(signal.aborted)throw Object.assign(new Error('Cancelled'),{name:'AbortError'});
    if(view.metadata.singleReport)return {sessionId:view.sessionId||'report',batch,report:view.metadata.singleReport};
    const db=await openHistoryDb();
    return readCrawlRecord(db,'crawlBatches',[view.sessionId,batch],{...state.storageOptions,signal});
  };
}
async function renderImprovements(){
  const view=state.improvements;if(!view?.metadata)return;
  cancelImprovements();
  const generation=state.improvementsGeneration,controller=new AbortController();state.improvementsController=controller;
  view.query=state.query;view.loading=true;view.error=null;view.entries=[];state.selectedKey=null;renderImprovementResults();
  const query=state.query.trim().toLowerCase();
  const task=(async()=>{
    try{
      const result=await querySessionFindings({batches:view.metadata.batches,readBatch:improvementReader(view,controller.signal),offset:view.offset,limit:IMPROVEMENT_PAGE_SIZE,query,category:view.category,ignoreMetadataCounts:!!view.ignoreMetadataCounts,signal:controller.signal,cache:view.queryCache,matchKey:state.lang,
        matches:(finding,scan)=>{
          if(!query)return true;const entry={finding,scan},copy=describeImprovement(entry);
          return [findingTitle(finding),findingDetail(entry),findingFix(finding),copy.problem,copy.why,copy.action,finding.rule,finding.targetUrl,finding.sourceUrl,...asArray(finding.relatedPages),...evidenceFor(entry).map(ref=>`${ref.sourceUrl} ${ref.text} ${ref.snippet}`)].join(' ').toLowerCase().includes(query);
        },onProgress:progress=>{
          if(generation!==state.improvementsGeneration||state.explorer!=='improvements')return;
          $('#improvement-search-status').textContent=t('improvementSearching',{done:number(progress.scannedBatches??0),total:number(view.metadata.batches.length)});
        }});
      if(generation!==state.improvementsGeneration||controller.signal.aborted||state.explorer!=='improvements')return;
      view.ignoreMetadataCounts ||= result.metadataCountsReliable===false;view.result=result;view.entries=result.entries.map(entry=>({...entry,group:'all',key:`improvement:${view.sessionId||'report'}:${entry.batch}:${entry.index}`}));
      state.selectedKey=view.entries[0]?.key||null;view.loading=false;renderImprovementResults();
    }catch(error){
      if(generation!==state.improvementsGeneration||controller.signal.aborted)return;
      view.loading=false;view.error=error.message||t('loadFailed');renderImprovementResults();
    }
  })();state.improvementsRequest=task;return task;
}
function renderImprovementResults(){
  const view=state.improvements;if(!view)return;
  const target=$('#workbench-results');
  if(view.loading){target.innerHTML=`<div class="improvement-loading" role="status"><span class="spinner"></span><p>${escapeHtml(t('improvementLoading'))}</p><button type="button" class="button secondary small" data-improvement-cancel>${escapeHtml(t('improvementCancel'))}</button></div>`;return;}
  $('#improvement-search-status').textContent='';
  if(view.error){target.innerHTML=`<div class="empty-state full" role="alert"><h3>${escapeHtml(t('improvementReadFailed'))}</h3><p>${escapeHtml(view.error)}</p><button type="button" class="button primary" data-improvement-retry>${escapeHtml(t('retryImprovements'))}</button></div>`;return;}
  const result=view.result;if(!result)return;
  const missing=asArray(result.missingBatches),warning=missing.length?`<p class="improvement-warning" role="status">${escapeHtml(t('improvementMissing',{n:number(missing.length),batches:missing.slice(0,10).join(', ')}))}</p>`:'';
  const selected=view.entries.find(entry=>entry.key===state.selectedKey)||view.entries[0];
  const from=view.entries.length?view.offset+1:0,to=view.offset+view.entries.length;
  const range=result.totalExact?t('improvementRange',{from:number(from),to:number(to),total:number(result.total)}):t('improvementFilteredRange',{from:number(from),to:number(to)});
  const pages=`<div class="improvement-pagination"><p>${escapeHtml(range)}${!result.totalExact&&result.hasMore?` · ${escapeHtml(t('improvementMoreMatches'))}`:''}</p><div><button type="button" class="button secondary small" data-improvement-previous ${view.offset===0?'disabled':''}>${escapeHtml(t('improvementPrevious'))}</button><button type="button" class="button secondary small" data-improvement-next ${!result.hasMore?'disabled':''}>${escapeHtml(t('improvementNext'))}</button></div></div>`;
  target.innerHTML=(view.metadata?.indexIncomplete?`<p class="improvement-warning" role="alert">${escapeHtml(t('improvementIndexIncomplete'))}</p>`:'')+warning+pages+(view.entries.length?`<div class="workbench-body improvement-body"><div class="issue-list" aria-label="${escapeHtml(t('improvementTab'))}">${view.entries.map(entry=>{
    const f=entry.finding,copy=describeImprovement(entry);
    return `<button type="button" class="issue-row improvement-row ${entry.key===state.selectedKey?'selected':''}" data-issue-key="${escapeHtml(entry.key)}" aria-pressed="${entry.key===state.selectedKey}"><span class="issue-status ${escapeHtml(f.severity)}">${icon('search')}</span><span class="issue-row-main"><h3>${escapeHtml(copy.problem)}</h3>${copy.problem!==findingTitle(f)?`<span class="improvement-rule">${escapeHtml(findingTitle(f))}</span>`:''}<span class="target-path">${escapeHtml(displayPath(f.targetUrl))}</span><span class="issue-row-meta"><span class="priority-label ${findingPriority(f)}">${escapeHtml(priorityLabel(f))}</span><span>${escapeHtml(t(categoryKey(findingCategory(f))))}</span><span>${escapeHtml(t('batchLabel',{n:number(entry.batch)}))}</span></span></span></button>`;
  }).join('')}</div><article class="issue-detail improvement-detail" id="issue-detail">${renderImprovementDetail(selected)}</article></div>`:`<div class="empty-state full"><h3>${escapeHtml(t(missing.length?'improvementUnavailable':view.query||view.category!=='all'?'improvementNoMatch':'improvementNone'))}</h3><p>${escapeHtml(t(view.query||view.category!=='all'?'improvementChangeFilters':'improvementNoneHint'))}</p></div>`)+pages;
}
function renderImprovementDetail(entry){
  if(!entry)return '';
  const copy=describeImprovement(entry),f=entry.finding;
  return `<div class="improvement-readable"><span class="pill neutral">${escapeHtml(priorityLabel(f))}</span><h2>${escapeHtml(copy.problem)}</h2><dl><div><dt>${escapeHtml(t('improvementWhy'))}</dt><dd>${escapeHtml(copy.why)}</dd></div><div><dt>${escapeHtml(t('improvementWhere'))}</dt><dd>${urlLink(f.targetUrl,f.targetUrl)}${f.sourceUrl&&f.sourceUrl!==f.targetUrl?`<p>${urlLink(f.sourceUrl,f.sourceUrl)}</p>`:''}<small>${escapeHtml(t('sessionEvidenceBatch',{n:number(entry.batch)}))}</small></dd></div><div><dt>${escapeHtml(t('improvementAction'))}</dt><dd>${escapeHtml(copy.action)}</dd></div></dl><button type="button" class="button primary" data-copy-brief="${escapeHtml(entry.key)}">${icon('copy')}${escapeHtml(t('copyFix'))}</button></div><details class="improvement-evidence"><summary>${escapeHtml(t('improvementEvidence'))}</summary>${renderIssueDetail(entry).replace('data-crawl-details=',`data-improvement-crawl="${escapeHtml(entry.key)}" data-crawl-details=`)}</details>`;
}
// Export takes its own fresh snapshot. The reader's snapshot intentionally
// stays fixed while the user searches or pages through earlier findings.
async function aiExportContext({sessionId,report,pendingReport},signal){
  const options={...state.storageOptions,signal},memory=new Map();
  let metadata,db;
  if(sessionId){
    assertSessionReadable(null,sessionId);db=await openHistoryDb();
    metadata=await completeImprovementMetadata(await readCrawlRecord(db,'crawlSessions',sessionId,options),signal);
  }
  const candidates=new Map();
  for(const original of [pendingReport,report]){
    const scan=scanOf(original),progress=progressOf(scan);
    if(!scan||(progress?.sessionId||null)!==sessionId)continue;
    const batch=progress?.batch||1;
    if(!candidates.has(batch))candidates.set(batch,{original,scan,pending:original===pendingReport});
  }
  if(!metadata){
    const candidate=[...candidates.values()][0];
    if(!candidate)throw new Error(t('resumeUnavailable'));
    // A disappeared saved index cannot be represented as an all-results file
    // merely because a single report happens to remain open in memory.
    if(sessionId&&state.sessions.some(item=>item.id===sessionId))throw new Error(t('improvementIndexIncomplete'));
    metadata=singleImprovementMetadata(candidate.scan);
    metadata={...metadata,batches:[],findingTotals:{improvements:0}};
  }
  if(metadata.indexIncomplete)throw new Error(t('improvementIndexIncomplete'));
  const byBatch=new Map(asArray(metadata.batches).map(item=>[item.batch,{...item,source:'saved'}]));
  let improvements=metadata.findingTotals?.improvements;
  if(!Number.isSafeInteger(improvements)||improvements<0)improvements=undefined;
  for(const [batch,candidate] of candidates){
    const previous=byBatch.get(batch);
    if(stripHash(candidate.scan.startUrl)!==stripHash(metadata.startUrl))continue;
    if(previous){
      const commitId=batchCommitIds.get(candidate.original);
      // The same number may belong to another tab's different result. Do not
      // silently replace its saved evidence or discard an unsaved conflicting run.
      const conflict=candidate.pending?(!commitId||previous.commitId!==commitId):commitId&&previous.commitId&&previous.commitId!==commitId;
      if(conflict)throw Object.assign(new Error(t('aiExportConflict')),{code:'PAGEGATE_EXPORT_CONFLICT'});
      const saved=await readCrawlRecord(db,'crawlBatches',[sessionId,batch],options);
      if(saved?.report)continue;
    }
    const findings=asArray(candidate.scan.findings),count=findings.filter(isImprovement).length;
    memory.set(batch,{sessionId:sessionId||'report',batch,report:candidate.original});
    byBatch.set(batch,{batch,source:'memory',findings:findings.length,improvements:count});
    if(improvements!==undefined){
      if(previous&&!Number.isSafeInteger(previous.improvements))improvements=undefined;
      else improvements+=count-(previous?.improvements||0);
    }
  }
  const batches=[...byBatch.values()].sort((a,b)=>a.batch-b.batch);
  if(!batches.length)throw new Error(t('resumeUnavailable'));
  return {sessionId:sessionId||'report',startUrl:metadata.startUrl,batches,expectedTotals:{improvements},readBatch:async batch=>{
    if(signal.aborted)throw Object.assign(new Error('Cancelled'),{name:'AbortError'});
    if(memory.has(batch))return memory.get(batch);
    return readCrawlRecord(db,'crawlBatches',[sessionId,batch],options);
  }};
}
function aiExportMessage(summary){
  const message=t((summary.exportComplete??summary.complete)?'aiExportDone':'aiExportIncomplete',{n:number(summary.findings),batches:number(summary.scannedBatches),improvements:number(summary.byType?.improvement||0)});
  const context=summary.inspection?.latestContext,loss=legacyUrlLossStatus(context)==='present'||asArray(context?.progress?.discoveryIssues).includes(LEGACY_URL_LIMIT_WARNING)||!!context?.crawlRecovery;
  const inspection=loss?t('aiCrawlLoss'):context?.inspection?t('inspectionLegacyWarning')+' '+t('inspectionPartialText'):summary.crawlComplete===false?t('aiCrawlIncomplete'):summary.crawlComplete===null?t('aiCrawlUnknown'):'';
  return message+(summary.unsavedBatches?.length?' '+t('aiExportMemory',{n:number(summary.unsavedBatches.length)}):'')+(inspection?' '+inspection:'');
}
function renderAiExportStatus(){
  const task=state.aiExport,target=$('#ai-export-status');if(!target)return;
  target.hidden=!task;if(!task){target.innerHTML='';return;}
  const scope=task.startUrl?`<p class="tiny-label">${escapeHtml(t('aiExportScope',{url:displaySite(task.startUrl),batch:number(task.lastBatch)}))}</p>`:'';
  target.innerHTML=scope+(task.running?`<p>${escapeHtml(task.preparing?t('aiExportPreparing'):t('aiExportProgress',{done:number(task.progress?.scannedBatches||0),total:number(task.totalBatches||0),findings:number(task.progress?.findings??task.progress?.findingCount??0)}))}</p><button type="button" class="button secondary small" data-cancel-ai>${escapeHtml(t('aiExportCancel'))}</button>`:task.error?`<p role="alert">${escapeHtml(task.error)}</p>`:task.summary?`<p>${escapeHtml(aiExportMessage(task.summary))}</p>`:'');
}
async function exportAiResults(){
  $('#export-menu').open=false;
  if(state.aiExport?.running)return;
  // Capture the explicit history selection before any await, including while
  // that view is loading and state.report still belongs to the previous crawl.
  const target={sessionId:state.explorer==='improvements'&&state.improvements?state.improvements.sessionId:progressOf(currentScan())?.sessionId||null,report:state.report,pendingReport:state.pendingSave?.report};
  const controller=new AbortController();const task={running:true,preparing:true,sessionId:target.sessionId,legacyId:state.openedLegacyId,controller,totalBatches:0,progress:null,error:null,summary:null};state.aiExport=task;renderAiExportStatus();
  try{
    const context=await aiExportContext(target,controller.signal);
    task.preparing=false;task.totalBatches=context.batches.length;task.startUrl=context.startUrl;task.lastBatch=context.batches.at(-1).batch;renderAiExportStatus();
    const result=await exportAiFindings({...context,signal:controller.signal,kind:'all',describeFinding:(finding,{scan,batch,index})=>describeImprovement({finding,scan,batch,index}),onProgress:progress=>{task.progress=progress;renderAiExportStatus();}});
    if(controller.signal.aborted)return;
    saveBlob(result.blob,result.filename);task.summary=result.summary;notify(aiExportMessage(result.summary),!(result.summary.exportComplete??result.summary.complete));
  }catch(error){task.error=error.name==='AbortError'?t('aiExportCancelled'):error.code==='PAGEGATE_EXPORT_EMPTY'?t('aiExportEmpty'):error.code==='PAGEGATE_EXPORT_TOO_LARGE'?t('aiExportTooLarge'):error.code==='PAGEGATE_EXPORT_COMPRESSION_UNAVAILABLE'?t('aiExportUnsupported'):error.message||t('downloadError');}
  finally{task.running=false;renderAiExportStatus();}
}

function renderWorkbench(){
  if(state.explorer==='improvements'){renderImprovementsWorkbench();return;}
  if(!state.report)return;
  const scan=currentScan(),labels=[['improvements','search',improvementTotal()],['issues','alert',sessionView()?sessionFindingStats().findings:scan.findings.length],['coverage','info',coverageNavigationCount()],['crawlDetails','layers',null],...(sessionView()?[]:[['seoPages','search',asArray(scan.seoAudit?.pagesEvaluated).length],['pages','file',discoveryOf(scan)?discoveryRows(scan).length:scan.pages.length],['links','link',scan.checks.length]])];
  const searchKey=state.explorer==='crawlDetails'?'crawlSearch':state.explorer==='coverage'?'coverageSearch':state.explorer==='issues'?'searchIssues':state.explorer==='seoPages'?'searchSeo':state.explorer==='pages'?'searchPages':'searchLinks';
  const entries=state.explorer==='issues'?entriesForFilter():[],categoryCounts=new Map();for(const {finding} of entries){const key=findingCategory(finding);categoryCounts.set(key,(categoryCounts.get(key)||0)+1);}
  const categories=['all','seo','accessibility','usability','links','unknown'].filter(category=>category==='all'||categoryCounts.has(category)||state.category===category);
  $('#report-workbench').innerHTML=`<div class="workbench-header"><div class="section-tabs" role="tablist" aria-label="${escapeHtml(t('reportNav'))}">${labels.map(([name,iconName,count])=>`<button type="button" role="tab" aria-selected="${state.explorer===name}" class="section-tab ${state.explorer===name?'active':''}" data-explorer="${name}">${icon(iconName)}<span>${escapeHtml(t(name))}</span>${count==null?'':`<span class="count">${number(count)}</span>`}</button>`).join('')}</div></div><div class="workbench-tools">${state.explorer==='issues'?`<div class="filter-tabs" role="tablist" aria-label="${escapeHtml(t('issues'))}">${uiGroups().map(group=>`<button type="button" role="tab" aria-selected="${state.filter===group.group}" class="filter-tab ${state.filter===group.group?'active':''}" data-filter="${group.group}"><span>${escapeHtml(t(group.group==='all'?'allIssues':group.group==='current'?'currentAll':group.group))}</span><span class="filter-count">${number(group.findings.length)}</span></button>`).join('')}</div>`:`<span class="tiny-label">${escapeHtml(t(state.explorer==='seoPages'?'technicalScope':'allCount',{n:number(state.explorer==='crawlDetails'?(state.crawlFocusedRow?1:crawlViewModel().rows.length):state.explorer==='coverage'?(state.coverageFilter==='auxiliary'?coverageModel().auxiliary.length:coverageModel().rows.length):state.explorer==='pages'?(discoveryOf(scan)?discoveryRows(scan).length:scan.pages.length):state.explorer==='remaining'?state.pendingCheckpoint.pending.length:scan.checks.length)}))}</span>`}<label class="search-field" ${state.explorer==='crawlDetails'&&state.crawlFocusedRow?'hidden':''}>${icon('search')}<input id="report-search" type="search" value="${escapeHtml(state.query)}" placeholder="${escapeHtml(t(searchKey))}" aria-label="${escapeHtml(t(searchKey))}"></label></div>${state.explorer==='issues'?`<div class="category-filters" role="group" aria-label="${escapeHtml(t('categoryLabel'))}">${categories.map(category=>`<button type="button" class="category-filter ${state.category===category?'active':''}" data-category="${category}" aria-pressed="${state.category===category}">${escapeHtml(t(categoryKey(category)))}<span>${number(category==='all'?entries.length:categoryCounts.get(category)||0)}</span></button>`).join('')}</div>`:''}${renderDiscoveryFilters(scan)}<div id="workbench-results"></div>`;
  renderResults();
}

function renderResults(){
  if(state.explorer==='improvements'){renderImprovementResults();return;}
  if(state.explorer==='crawlDetails'){renderCrawlDetails();return;}
  if(state.explorer==='coverage'){renderCoverageDiagnostics();return;}
  if(state.explorer==='remaining'){renderGlobalPending();return;}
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
  return `<button type="button" class="issue-row ${entry.key===state.selectedKey?'selected':''}" data-issue-key="${entry.key}" aria-pressed="${entry.key===state.selectedKey}"><span class="issue-status ${tone}">${icon(entry.group==='resolved'?'check':entry.group==='notRechecked'?'clock':f.severity==='error'?'alert':isImprovement(f)?'search':'info')}</span><span class="issue-row-main"><span class="issue-row-head"><h3>${escapeHtml(findingTitle(f))}</h3>${icon('chevron').replace('class="icon"','class="icon row-chevron"')}</span><span class="target-path" title="${escapeHtml(f.targetUrl)}">${escapeHtml(displayPath(f.targetUrl))}</span><span class="issue-row-meta"><span class="priority-label ${findingPriority(f)}">${escapeHtml(historical?t(entry.group):priorityLabel(f))}</span><span>${icon('file')}${escapeHtml(t('pageCount',pluralValues(Math.max(sourceCount,Number(f.relatedPageCount)||0))))}</span><span class="category-label">${escapeHtml(t(categoryKey(findingCategory(f))))}</span>${entry.batch?`<span>${escapeHtml(t('batchLabel',{n:number(entry.batch)}))}</span>`:''}</span></span></button>`;
}

function renderIssueDetail(entry){
  if(!entry)return '';
  const f=entry.finding,check=checkFor(entry),refs=evidenceFor(entry),historical=['resolved','notRechecked'].includes(entry.group),sourceCount=new Set([...refs.map(ref=>ref.sourceUrl),...asArray(f.relatedPages)].filter(Boolean)).size;
  return `<div class="detail-topline"><span class="pill ${entry.group==='resolved'?'success':entry.group==='notRechecked'?'neutral':f.severity==='error'?'error':f.severity==='warning'?'warning':'neutral'}">${icon(entry.group==='resolved'?'check':historical?'clock':f.severity==='error'?'alert':'info')}${escapeHtml(historical?t(entry.group):isImprovement(f)?priorityLabel(f):severityLabel(f.severity))}</span><span class="pill neutral">${escapeHtml(t(categoryKey(findingCategory(f))))}</span><span class="detail-id">${String(entry.index+1).padStart(2,'0')}</span></div>
    ${entry.batch?`<p class="page-inventory-hint">${escapeHtml(t('sessionEvidenceBatch',{n:number(entry.batch)}))}</p>`:''}<h2>${escapeHtml(findingTitle(f))}</h2><p class="issue-description">${escapeHtml(findingDetail(entry))}</p>${originalDetail(entry)}
    ${historical?`<p class="historical-note">${escapeHtml(t(entry.group==='resolved'?'resolvedHint':'notRecheckedHint'))} ${escapeHtml(t('historicalEvidence'))}</p>`:''}
    <div class="fix-card">${icon('arrow')}<div><h3>${escapeHtml(t('suggestedFix'))}</h3><p>${escapeHtml(findingFix(f))}</p>${guidanceLink(f)}</div></div>
    <div class="target-box"><div class="tiny-label">${escapeHtml(findingTargetLabel(f))}</div><div class="target-url-line">${urlLink(f.targetUrl,f.targetUrl)}<button type="button" class="icon-button" data-copy-url="${escapeHtml(f.targetUrl)}" title="${escapeHtml(t('copyUrl'))}">${icon('copy')}</button></div><div class="target-meta"><span>${check?.status?`HTTP ${escapeHtml(check.status)}`:escapeHtml(t('statusUnknown'))}</span>${check?.contentType?`<span>${escapeHtml(check.contentType)}</span>`:''}${check?.reason?`<span>${escapeHtml(check.reason)}</span>`:''}<span>${escapeHtml(f.rule)}</span></div>${check?.finalUrl&&stripHash(check.finalUrl)!==stripHash(f.targetUrl)?`<p class="inventory-note">${escapeHtml(t('finalUrl'))}: ${urlLink(check.finalUrl,check.finalUrl)}</p>`:''}${renderRedirects(check)}</div>
    ${asArray(f.relatedPages).length>1?`<details class="related-pages"><summary>${escapeHtml(t('relatedPages'))} (${number(f.relatedPageCount||f.relatedPages.length)})</summary>${(f.relatedPageCount||f.relatedPages.length)>Math.min(100,f.relatedPages.length)?`<p>${escapeHtml(t('relatedPagesExcerpt',{shown:number(Math.min(100,f.relatedPages.length)),total:number(f.relatedPageCount||f.relatedPages.length)}))}</p>`:''}<ul>${f.relatedPages.slice(0,100).map(url=>`<li>${urlLink(url,url)}</li>`).join('')}</ul></details>`:''}
    <section class="evidence-section"><div class="evidence-heading"><h3>${icon('file')}${escapeHtml(t('sourceEvidence'))}${sourceCount?`<span class="pill neutral">${escapeHtml(t('pageCount',pluralValues(Math.max(sourceCount,Number(f.relatedPageCount)||0))))}</span>`:''}</h3><span>${escapeHtml(t('servedHtml'))}</span></div>${refs.length?`${refs.slice(0,100).map((ref,i)=>renderEvidence(ref,i)).join('')}${refs.length>100?`<p class="page-inventory-hint">${escapeHtml(t('evidenceExcerpt',{shown:number(100),total:number(refs.length)}))}</p>`:''}`:`<div class="no-evidence">${escapeHtml(t('noEvidence'))}${f.sourceUrl?`<p style="margin-top:7px">${urlLink(f.sourceUrl,f.sourceUrl)}</p>`:''}</div>`}</section>
    <div class="detail-actions"><button type="button" class="button secondary" data-crawl-details="${escapeHtml(f.targetUrl)}">${escapeHtml(t('crawlSelect'))}</button><button type="button" class="button primary" data-copy-brief="${entry.key}">${icon('copy')}${escapeHtml(t('copyFix'))}</button><small>${escapeHtml(t('copyFixHint'))}</small></div>`;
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
    return `<details class="seo-page-card" ${index===0?'open':''}><summary>${icon('chevron')}<span class="seo-page-heading"><strong>${escapeHtml(page.title||displayPath(page.url))}</strong><span>${escapeHtml(displaySite(page.finalUrl||page.url))}</span></span><span class="pill ${!complete?'neutral':findings.length?'warning':'neutral'}">${escapeHtml(!complete?t('seoNotRead'):t('seoFindingCount',pluralValues(findings.length)))}</span></summary><div class="seo-page-body"><p class="seo-page-url">${urlLink(page.finalUrl||page.url,page.finalUrl||page.url)}</p><button class="button secondary small" type="button" data-crawl-details="${escapeHtml(page.url)}">${escapeHtml(t('crawlSelect'))}</button>${complete?`<dl class="seo-facts">${fact('seoTitle',values(seo.titleElements))}${fact('seoDescription',values(seo.descriptions))}${fact('seoRobots',robotValue)}${fact('seoCanonical',canonical)}${fact('seoHeading',values(h1))}</dl>${findings.length?`<button class="button secondary" type="button" data-seo-issues="${escapeHtml(page.finalUrl||page.url)}">${escapeHtml(t('seoViewFindings'))}${icon('arrow')}</button>`:`<p class="seo-note">${escapeHtml(t('seoNoFindings'))}</p>`}`:`<p class="seo-note">${escapeHtml(t('seoUnknownPage'))}</p>`}</div></details>`;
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

async function exportCheckpoint(sessionId){
  const scan=currentScan(),fallback=scan?.continuation?.sessionId===sessionId?scan.continuation:state.importedCheckpoint?.checkpoint;
  const checkpoint=await latestCheckpoint(sessionId,fallback),metadata=state.sessions.find(item=>item.id===sessionId);
  const current={...(metadata?.config||scan?.config||state.importedCheckpoint?.current||{}),startUrl:checkpoint.startUrl,basePath:checkpoint.basePath};
  saveBlob(new Blob([JSON.stringify({schemaVersion:1,kind:'crawl-checkpoint',checkpoint,current},null,2)],{type:'application/json'}),`pagegate-resume-batch-${checkpoint.batch}.json`);notify(t('downloaded'));
}
async function tryImportCheckpoint(text,{startedAt=Date.now()}={}){
  let value;try{value=JSON.parse(text);}catch{return false;}
  let checkpoint=value?.kind==='crawl-checkpoint'?value.checkpoint:validCheckpoint(value)?value:null;
  if(!checkpoint)return false;if(!validCheckpoint(checkpoint))throw new Error(t('invalidReport'));
  let saved;try{saved=await databaseGet('crawlSessions',checkpoint.sessionId);}catch{}
  if(saved?.deleted){
    // A file deliberately opened after deletion restores a separate identity.
    // Deletion that won the race against this import must remain authoritative.
    if(Date.parse(saved.deletedAt)>=startedAt)throw historyError('PAGEGATE_SESSION_DELETED','sessionDeleted');
    checkpoint={...checkpoint,sessionId:globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`};
  }
  assertSessionReadable(null,checkpoint.sessionId);
  state.importedCheckpoint={checkpoint,current:{...(value.current||{}),inspectionMode:value.current?.inspectionMode??(checkpoint.inspectionPolicy?'diagnostic':'full'),startUrl:checkpoint.startUrl,basePath:checkpoint.basePath}};
  restoreScanForm(state.importedCheckpoint.current);$('#auto-continue').checked=true;updateScanBudget();
  const panel=$('#checkpoint-import-panel');panel.hidden=false;
  panel.innerHTML=`<h2>${escapeHtml(t('checkpointLoaded'))}</h2><p>${escapeHtml(t('sessionThroughBatch',{n:number(checkpoint.batch)}))} · ${escapeHtml(t('cumulativeAudited'))}: ${number(checkpoint.counts?.audited||0)} · ${escapeHtml(pendingCountsText(checkpoint))}</p><p>${escapeHtml(t('urlCountHint'))}</p>${checkpoint.inspection?`<p>${escapeHtml(t(checkpoint.inspection.omitted||checkpoint.inspection.linkChecks?'inspectionLegacyWarning':'inspectionLegacyRecord'))}</p><p>${escapeHtml(t('inspectionOmitted'))}: ${number(checkpoint.inspection.omitted)}</p><p>${escapeHtml(t('inspectionCaution'))}</p>`:''}<p>${escapeHtml(t('checkpointOnly'))}</p>${renderUrlGrowth(checkpoint,{lang:state.lang,sessionId:checkpoint.sessionId})}${inspectionResumeButton({...checkpoint,config:state.importedCheckpoint.current})}${canResumeSaved(checkpoint)&&!usesRetiredInspection(checkpoint)?`<button class="button primary" type="button" data-session-resume="${escapeHtml(checkpoint.sessionId)}">${escapeHtml(t('resumeSession'))}</button>`:''}`;
  closeImport();setView('scan');notify(t('checkpointLoaded'));return true;
}
function openImport(){showInlineError('#import-error','');$('#report-paste').value='';$('#report-file').value='';$('#import-dialog').showModal();}
function closeImport(){$('#import-dialog').close();}
// A newer portable copy may add diagnostic observations to an older compact batch.
// Existing findings and their source evidence remain authoritative.
function mergeCoverageDiagnostics(existing,incoming){
  if(!incoming||!diagnosticSnapshotValid(incoming))return existing;
  if(!existing||!diagnosticSnapshotValid(existing))return incoming;
  let changed=false;
  const mergeRows=(saved,added)=>{
    const rows=new Map(saved.map(row=>[`${row.kind}:${row.url}`,row]));
    for(const candidate of added){
      const key=`${candidate.kind}:${candidate.url}`,old=rows.get(key);
      if(!old){rows.set(key,candidate);changed=true;continue;}
      let merged=old;
      for(const [name,value] of Object.entries(candidate)){
        if(value==null||value==='')continue;
        if(old[name]==null||old[name]===''){if(merged===old)merged={...old};merged[name]=value;changed=true;}
      }
      rows.set(key,merged);
    }
    return [...rows.values()];
  };
  const rows=mergeRows(existing.rows,incoming.rows),auxiliary=mergeRows(existing.auxiliary,incoming.auxiliary),exclusionsOmitted=Math.max(existing.exclusionsOmitted||0,incoming.exclusionsOmitted||0);
  return changed||exclusionsOmitted!==(existing.exclusionsOmitted||0)?{version:1,rows,auxiliary,exclusionsOmitted}:existing;
}
async function importReport(report,{label='',startedAt=Date.now()}={}){
  if(state.running)throw new Error(t('sessionOpenDuringScan'));
  await persistPendingSave();
  if(!validateReport(report))throw new Error(t('invalidReport'));
  const scan=scanOf(report),bundle=report.savedCrawl;
  if(!bundle){
    if(validCheckpoint(scan?.continuation)&&report.kind==='scan'){
      // An explicit file import restores evidence through the import merge
      // path. It is not an acknowledgement of a live runner's pending commit.
      return importReport({...report,savedCrawl:{version:1,sessionId:scan.continuation.sessionId,latestBatch:scan.continuation.batch,checkpoint:scan.continuation,config:scan.config,autoContinue:true,batches:[]}},{label,startedAt});
    }
    else setReport(report,{label});
    return;
  }
  const existing=await databaseGet('crawlSessions',bundle.sessionId);
  if(existing?.deleted){
    if(Date.parse(existing.deletedAt)>=startedAt)throw historyError('PAGEGATE_SESSION_DELETED','sessionDeleted');
    const id=globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await importReport(rekeySavedCrawl(report,id),{label,startedAt});notify(t('deletedBackupRestored'));return;
  }
  assertSessionReadable(existing,bundle.sessionId);
  const candidates=new Map(bundle.batches.map(item=>[item.batch,item.report])),selected=progressOf(scan);
  if(selected&&!scan.evidenceOnly){const clean={...scan};if(scan.continuation)clean.crawlProgress=progressSummary(scan.continuation);delete clean.savedCrawl;delete clean.continuation;delete clean.continuationDelta;candidates.set(selected.batch,clean);}
  const db=await openHistoryDb(),savedCheckpoint=await readJournalCheckpoint(db,bundle.sessionId,state.storageOptions),savedSession=await completeSessionMetadata(await databaseGet('crawlSessions',bundle.sessionId));
  const importedCheckpoint=validCheckpoint(bundle.checkpoint)&&(!savedCheckpoint||bundle.checkpoint.batch>savedCheckpoint.batch)?bundle.checkpoint:savedCheckpoint;
  const staged=importedCheckpoint?await stageCheckpointWrite(db,{checkpoint:importedCheckpoint},{...state.storageOptions,keyRange:IDBKeyRange}):null;
  try{await storageTransaction(db,['crawlSessions','crawlBatches','crawlBatchMetadata',...CHECKPOINT_JOURNAL_STORES],'readwrite',(tx,controls)=>{
    const {guard}=controls,sessions=tx.objectStore('crawlSessions'),batches=tx.objectStore('crawlBatches'),batchMetadata=tx.objectStore('crawlBatchMetadata'),request=sessions.get(bundle.sessionId);
    request.onsuccess=guard(()=>{
      const previous=request.result;assertSessionReadable(previous,bundle.sessionId);
      if(previous?.updatedAt!==savedSession?.updatedAt||previous?.latestBatch!==savedSession?.latestBatch)throw new Error('The saved crawl changed while importing. Open the file again.');
      const metadata=new Map(asArray(savedSession?.batches||previous?.batches).map(item=>[item.batch,item]));let waiting=candidates.size+1;
      const finish=()=>{
        if(--waiting)return;
        const checkpoint=importedCheckpoint;
        const latestBatch=Math.max(bundle.latestBatch,previous?.latestBatch||0),latest=candidates.get(latestBatch),progress=checkpoint||progressOf(latest)||progressOf(scan),updatedAt=new Date().toISOString();
        // A legacy journal can reconstruct empty resource arrays. Preserve the
        // same batch's recorded breakdown instead of treating that as evidence of zero files.
        const resourceProgress=progressOf(latest)||(previous?.latestBatch===latestBatch?previous:progress);
        const latestMeta=metadata.get(latestBatch),latestStop=Object.hasOwn(latestMeta||{},'stopReason')?latestMeta.stopReason:previous?.latestBatch===latestBatch&&!latest?previous.stopReason:null;
        const stopReason=['url-growth-review','url-growth-held'].includes(latestStop)?latestStop:null;
        const result={...previous,id:bundle.sessionId,startUrl:progress.startUrl||scan.startUrl,createdAt:previous?.createdAt||scan.startedAt||updatedAt,updatedAt,latestBatch,stopReason,batches:[...metadata.values()].sort((a,b)=>a.batch-b.batch),counts:{...(progress.counts||previous?.counts||{})},...resourceProgressCounts(resourceProgress),...holdProgressCounts(progress),unavailable:unavailablePageCount(progress)??0,nonHtml:progress.nonHtml??progress.processedOther?.filter(item=>item.state==='not-html').length??0,pendingSitemapCount:progress.pendingSitemaps?.length??progress.pendingSitemapCount??0,canContinue:progress.canContinue??hasRemaining(progress),discoveryComplete:progress.discoveryComplete,discoveryIssues:asArray(progress.discoveryIssues||previous?.discoveryIssues),inspection:progress.inspection,inspectionPolicy:progress.inspectionPolicy,...(progress.crawlRecovery||previous?.crawlRecovery?{crawlRecovery:progress.crawlRecovery||previous.crawlRecovery}:{}),config:{...(previous?.config||bundle.config||scan.config),inspectionMode:progress.inspectionPolicy?'diagnostic':'full'},autoContinue:bundle.autoContinue!==false};
        for(const item of metadata.values())batchMetadata.put({sessionId:bundle.sessionId,...item});
        sessions.put(compactSessionMetadata(result));if(checkpoint)prepareCheckpointWrite(tx,controls,{checkpoint,staged});
      };
      for(const [batch,candidate] of candidates){
        const get=batches.get([bundle.sessionId,batch]);
        get.onsuccess=guard(()=>{
          const record=get.result,existing=scanOf(record?.report);let kept=existing||candidate,write=!existing;
          if(existing?.evidenceOnly&&!candidate.evidenceOnly){kept=candidate;write=true;}
          else if(existing?.evidenceOnly&&candidate.evidenceOnly){
            const diagnostics=mergeCoverageDiagnostics(existing.coverageDiagnostics,candidate.coverageDiagnostics);
            const crawlDiagnostics=mergeCrawlDiagnostics(existing.crawlDiagnostics,candidate.crawlDiagnostics);
            if(diagnostics!==existing.coverageDiagnostics||crawlDiagnostics!==existing.crawlDiagnostics){kept={...existing,coverageDiagnostics:diagnostics,...(crawlDiagnostics?{crawlDiagnostics}:{})};write=true;}
          }
          if(write){const saved={...kept};if(kept.continuation)saved.crawlProgress=progressSummary(kept.continuation);delete saved.continuation;delete saved.continuationDelta;delete saved.savedCrawl;batches.put({...record,sessionId:bundle.sessionId,batch,createdAt:record?.createdAt||kept.finishedAt||new Date().toISOString(),report:saved});}
          // Re-importing unchanged evidence must retain its committed identity.
          // A newly supplied replacement does not inherit that identity.
          metadata.set(batch,{...(kept===existing?metadata.get(batch):{}),batch,stopReason:crawlStopReason(kept),finishedAt:kept.finishedAt,pages:kept.coverage.pagesFetched,audited:kept.seoAudit?.pagesEvaluated?.length||0,errors:kept.findings.filter(f=>f.severity==='error').length,improvements:kept.findings.filter(isImprovement).length,findings:kept.findings.length,unverified:kept.coverage.unverified,checks:kept.coverage.checksPerformed});finish();
        });
      }
      finish();
    });
  },state.storageOptions);}finally{await discardStagedCheckpointWrite(db,staged,{...state.storageOptions,keyRange:IDBKeyRange}).catch(()=>{});}
  state.sessionFindings=null;await loadHistory();await openSession(bundle.sessionId);
}
async function portableJsonBlob({currentOnly=false,report=state.report}={}){
  const original=report,selected=scanOf(original),progress=progressOf(selected),parts=[];let bytes=0;
  const append=value=>{const part=value instanceof Blob?value:new Blob([value]);if(bytes+part.size>MAX_IMPORT_BYTES)throw new Error(t('exportTooLarge'));parts.push(part);bytes+=part.size;};
  if(!progress||original.kind!=='scan'){append(JSON.stringify(original));return new Blob(parts,{type:'application/json'});}
  // A recovery download needs only this in-memory report and its checkpoint.
  // It must still work when the history database itself cannot be opened.
  let session=sessionFor(selected),checkpoint;
  if(!currentOnly)session=await completeSessionMetadata(session);
  try{checkpoint=await latestCheckpoint(progress.sessionId,selected.continuation);}catch(error){if(error.code==='PAGEGATE_SESSION_DELETED'||error.code==='PAGEGATE_HISTORY_DELETING')throw error;}
  if(!session){session={id:progress.sessionId,latestBatch:checkpoint?.batch||progress.batch,batches:[{batch:progress.batch}],config:selected.config,autoContinue:true};}
  const clean={...original,crawlProgress:selected.continuation?progressSummary(selected.continuation):selected.crawlProgress};delete clean.continuation;delete clean.continuationDelta;delete clean.savedCrawl;
  // Build bounded Blob parts, not a giant object graph followed by a giant
  // JSON string. Detect the import limit before reading the next batch.
  append(JSON.stringify(clean).slice(0,-1));append(',"savedCrawl":');
  const bundle={version:1,sessionId:session.id,latestBatch:Math.max(session.latestBatch,checkpoint?.batch||0),checkpoint:checkpoint||null,config:session.config||selected.config,autoContinue:session.autoContinue!==false};
  append(JSON.stringify(bundle).slice(0,-1));append(',"batches":[');
  const batches=currentOnly?[progress.batch]:[...new Set([...session.batches.map(item=>item.batch),progress.batch])].sort((a,b)=>a-b);
  let written=0;
  for(const batch of batches){
    const candidate=batch===progress.batch?original:(await databaseGet('crawlBatches',[session.id,batch]))?.report,scan=scanOf(candidate);
    if(scan&&validateScan(scan)&&progressOf(scan)?.sessionId===session.id&&progressOf(scan)?.batch===batch){
      const snapshot=findingSnapshot(scan);if(written++)append(',');append(JSON.stringify({batch,report:snapshot}));
    }
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  append(']}}');return new Blob(parts,{type:'application/json'});
}
async function portableReport(){
  return JSON.parse(await (await portableJsonBlob()).text());
}
async function exportCurrentBatch(){
  const report=state.pendingSave?.report||state.report;if(!report)return;
  try{const blob=await portableJsonBlob({currentOnly:true,report});saveBlob(blob,`pagegate-batch-${progressOf(scanOf(report))?.batch||1}.json`);notify(t('downloaded'));}
  catch(error){notify(error.message||t('downloadError'),true);}
}
async function importFile(file){
  const startedAt=Date.now();
  if(state.running){notify(t('sessionOpenDuringScan'));return;}
  if(!file)return;
  try{if(file.size>MAX_IMPORT_BYTES)throw new Error(t('tooLarge'));await persistPendingSave();const text=await file.text();if(await tryImportCheckpoint(text,{startedAt}))return;const report=parseReport(text);await importReport(report,{label:file.name,startedAt});closeImport();setView('report');notify(t('reportLoaded'));}catch(error){showInlineError('#import-error',error.message||t('loadFailed'));}
}
async function importPasted(){
  const startedAt=Date.now();
  if(state.running){notify(t('sessionOpenDuringScan'));return;}
  try{const text=$('#report-paste').value.trim();if(!text)throw new Error(t('pasteEmpty'));if(new Blob([text]).size>MAX_IMPORT_BYTES)throw new Error(t('tooLarge'));if(await tryImportCheckpoint(text,{startedAt}))return;await importReport(parseReport(text),{startedAt});closeImport();setView('report');notify(t('reportLoaded'));}catch(error){showInlineError('#import-error',error.message||t('loadFailed'));}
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
  const config={startUrl,inspectionMode:'full',maxPages:Number($('#max-pages').value),maxChecks:Number($('#max-checks').value),concurrency:4,timeoutMs:8000,checkExternal:$('#check-external').checked,allowPrivate:$('#allow-private').checked,respectRobots:$('#respect-robots').checked,discoverSitemaps:$('#discover-sitemaps').checked};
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
function checkpointSignature(checkpoint){
  if(!checkpoint?.counts)return '';
  // Completed identities and reviewed sitemaps only grow within a crawl. The
  // sizes detect progress without copying/sorting half a million URL strings.
  return JSON.stringify([checkpoint.counts.audited,checkpoint.counts.processedOther,checkpoint.counts.pending,checkpoint.counts.checkedResources||0,checkpoint.counts.omitted||0,checkpoint.heldPageCount??checkpoint.heldPageUrls?.length??0,checkpoint.inspection?.groupCount||0,checkpoint.inspection?.planComplete??null,Array.isArray(checkpoint.pendingSitemaps)?[...checkpoint.pendingSitemaps].sort():checkpoint.pendingSitemapCount,checkpoint.reviewedSitemaps?.length??checkpoint.reviewedSitemapCount,checkpoint.discoveryComplete]);
}
function deltaAdvanced(delta){return !!delta&&Object.entries(delta).some(([key,value])=>/(?:Added|Removed)$/.test(key)&&Array.isArray(value)&&value.length>0);}
function setScanControls(running){
  $('#start-button').disabled=running;
  $$('#scan-form input,#scan-form textarea,#scan-form select').forEach(input=>{input.disabled=running;});
  if(!running)updateBaselineControl();
}
async function startScan(event){
  event?.preventDefault();if(state.mode==='static'){notify(t('scanUnavailable'),true);return;}if(state.running){notify(t('scanInProgress'),true);return;}
  showInlineError('#scan-error','');
  try{
    const payload=readScanConfig(),automatic=$('#auto-continue').checked;
    if(automatic&&payload.baseline)throw new Error(t('sessionNoBaseline'));
    await beginScan(payload,automatic);
  }catch(error){showInlineError('#scan-error',error.message||t('runFailed'));}
}
async function executeBatch(payload){
  state.jobId=null;state.job={state:'running',phase:'starting',progress:{}};renderProgress();
  if(state.mode==='hosted'){
    const controller=new AbortController();state.hostedController=controller;if(state.stopRequested)controller.abort();
    try{
      const runner=await(hostedRunnerPromise??=import('./runner.js'));
      if(!payload.baseline&&!state.crawlRuntime){
        state.crawlRuntime=await runner.createHostedCrawlSession(payload.current,payload.continuation,{signal:controller.signal,onProgress:progress=>{
          state.job={state:'running',phase:'resuming',progress:{...progress,url:t('resumeUrlProgress',{n:number(progress.processed||0),total:number(progress.total||0)})}};scheduleProgressRender();
        }});
        const session=state.crawlRuntime;state.runtimeExport=()=>runner.exportHostedCrawlCheckpoint(session);
        // The live session owns the normalized frontier. Its input is needed
        // only until the first atomic save establishes/matches the journal.
        payload.continuation=null;
      }
      // Normal resume writes only its changes. The crawler itself requests a
      // full snapshot when normalization actually changes an imported ledger.
      const checkpointMode=state.crawlRuntime?!state.runtimeProgress&&state.runtimeRecoveryBase?'full':'delta':undefined;
      const report=await runner.runHostedCheck(state.crawlRuntime?{...payload,continuation:null}:payload,{signal:controller.signal,session:state.crawlRuntime||undefined,checkpointMode,onProgress:progress=>{state.job={state:'running',phase:progress.phase,progress};scheduleProgressRender();}});
      const progress=progressOf(scanOf(report));state.runtimeProgress=progress?progressSummary(progress):null;return {report,cancelled:controller.signal.aborted,jobId:null};
    }finally{state.hostedController=null;}
  }
  const job=await apiRequest('jobs',{method:'POST',headers:{'Content-Type':'application/json','X-PageGate-Token':state.token},body:JSON.stringify(payload.baseline?payload:{...payload,checkpointMode:!state.runtimeProgress&&state.runtimeRecoveryBase?'full':'delta'})});
  if(!job.id)throw new Error(t('requestFailed',{status:'invalid job'}));state.jobId=job.id;
  if(state.stopRequested)await apiRequest(`jobs/${encodeURIComponent(job.id)}/cancel`,{method:'POST',headers:{'Content-Type':'application/json','X-PageGate-Token':state.token},body:'{}'});
  let failures=0;
  while(state.running){
    try{
      const result=await apiRequest(`jobs/${encodeURIComponent(job.id)}`);failures=0;state.job=result;renderProgress();
      if(['done','cancelled','error'].includes(result.state)){
        if(!result.report){
          if(result.state==='cancelled')throw resumeAbortError();
          throw Object.assign(new Error(result.error||t('runFailed')),{code:'PAGEGATE_JOB_TERMINAL'});
        }
        if(result.crawlSession){const progress=progressOf(scanOf(result.report));state.runtimeProgress=progress?progressSummary(progress):null;state.runtimeExport=async()=>scanOf(await apiRequest(`jobs/${encodeURIComponent(job.id)}/export?format=json`))?.continuation;}
        return {report:result.report,cancelled:result.state==='cancelled',jobId:job.id,error:result.error,crawlSession:result.crawlSession};
      }
    }catch(error){if(error.name==='AbortError'||error.code==='PAGEGATE_JOB_TERMINAL'||++failures>=3)throw error;}
    await new Promise(resolve=>setTimeout(resolve,800));
  }
  throw new Error(t('runFailed'));
}
async function beginScan(initialPayload,automatic,{preparation=null}={}){
  const ownsPreparation=()=>preparation&&state.resumePreparation===preparation;
  if(state.running&&!ownsPreparation()){notify(t('scanInProgress'),true);return;}
  const checkPreparation=()=>{if(preparation?.controller.signal.aborted)throw resumeAbortError();};
  checkPreparation();
  initialPayload={...initialPayload,current:{...initialPayload.current,inspectionMode:'full'}};
  if(state.pendingSave)await persistPendingSave();
  if(initialPayload.continuation)await availableSession(initialPayload.continuation.sessionId);
  checkPreparation();
  if(state.running&&!ownsPreparation()){notify(t('scanInProgress'),true);return;}
  if(ownsPreparation())state.resumePreparation=null;
  state.running=true;state.cancelling=false;state.stopRequested=false;state.autoRun=!!automatic;state.persistenceError=false;state.pauseReason='';state.pauseSessionId=initialPayload.continuation?.sessionId||null;state.pauseBatch=initialPayload.continuation?.batch??null;state.activeConfig={...initialPayload.current};state.checkpoint=initialPayload.continuation||null;state.lastSavedCheckpoint=initialPayload.continuation||null;
  state.crawlRuntime=null;state.runtimeExport=null;state.runtimeProgress=null;state.runtimeBaseCheckpoint=initialPayload.continuation||null;
  state.runtimeRecoveryBase=null;state.crawlRecoveryController=null;
  state.findingsGeneration++;state.sessionFindings=null;state.coverageCheckpoint=null;state.coverageModelCache=null;state.crawlModelCache=null;state.pendingCheckpoint=null;
  $('#current-url').value=initialPayload.current.startUrl;$('#checkpoint-import-panel').hidden=true;setScanControls(true);renderHistory();setView('scan');
  let payload=initialPayload,lastSignature=checkpointSignature(payload.continuation),finished=false;
  initialPayload=null;
  try{
    if(needsLegacyRecovery(payload.continuation)){
      const id=payload.continuation.sessionId,before=await availableSession(id),controller=new AbortController();state.crawlRecoveryController=controller;
      if(before?.latestBatch>payload.continuation.batch)throw Object.assign(new Error(t('crawlRecoveryChanged')),{code:'PAGEGATE_CRAWL_CONFLICT'});
      state.job={state:'running',phase:'recovering',progress:{}};renderProgress();
      if(state.stopRequested)controller.abort();
      const db=await openHistoryDb(),recovered=await recoverLegacyStoredCrawl(db,payload.continuation,{...state.storageOptions,keyRange:IDBKeyRange,signal:controller.signal,previousRecovery:before?.crawlRecovery,onProgress:progress=>{
        state.job={state:'running',phase:'recovering',progress:{url:t('crawlRecoveryProgress',{n:number(progress.readReports),batch:number(progress.batch)})}};scheduleProgressRender();
      }});
      const after=await availableSession(id);
      if(!!before!==!!after||before?.latestBatch!==after?.latestBatch||before?.updatedAt!==after?.updatedAt||before?.lastCommitId!==after?.lastCommitId)throw Object.assign(new Error(t('crawlRecoveryChanged')),{code:'PAGEGATE_CRAWL_CONFLICT'});
      if(controller.signal.aborted)throw Object.assign(new Error(t('crawlRecoveryCancelled')),{name:'AbortError'});
      state.crawlRecoveryController=null;
      payload={...payload,continuation:recovered.checkpoint};state.checkpoint=recovered.checkpoint;state.runtimeBaseCheckpoint=recovered.checkpoint;
      if(recovered.required)state.runtimeRecoveryBase={exists:!!before,latestBatch:before?.latestBatch,updatedAt:before?.updatedAt,lastCommitId:before?.lastCommitId};
      lastSignature=checkpointSignature(recovered.checkpoint);
    }
    if(payload.continuation?.inspectionPolicy?.mode==='diagnostic'){
      const id=payload.continuation.sessionId,before=await availableSession(id),controller=new AbortController();state.crawlRecoveryController=controller;
      if(before?.latestBatch>payload.continuation.batch)throw Object.assign(new Error(t('crawlRecoveryChanged')),{code:'PAGEGATE_CRAWL_CONFLICT'});
      state.job={state:'running',phase:'restoring-inspection',progress:{}};renderProgress();
      if(state.stopRequested)controller.abort();
      const db=await openHistoryDb(),recovered=await recoverRetiredInspection(db,payload.continuation,{...state.storageOptions,keyRange:IDBKeyRange,signal:controller.signal,onProgress:progress=>{
        state.job={state:'running',phase:'restoring-inspection',progress:{url:t('inspectionRestoreProgress',{n:number(progress.readReports),batch:number(progress.batch)})}};scheduleProgressRender();
      }});
      const after=await availableSession(id);
      if(!!before!==!!after||before?.latestBatch!==after?.latestBatch||before?.updatedAt!==after?.updatedAt||before?.lastCommitId!==after?.lastCommitId)throw Object.assign(new Error(t('crawlRecoveryChanged')),{code:'PAGEGATE_CRAWL_CONFLICT'});
      if(controller.signal.aborted)throw Object.assign(new Error(t('inspectionRestoreCancelled')),{name:'AbortError'});
      state.crawlRecoveryController=null;
      payload={...payload,continuation:recovered.checkpoint};state.checkpoint=recovered.checkpoint;state.runtimeBaseCheckpoint=recovered.checkpoint;
      if(recovered.required)state.runtimeRecoveryBase={exists:!!before,latestBatch:before?.latestBatch,updatedAt:before?.updatedAt,lastCommitId:before?.lastCommitId};
      lastSignature=checkpointSignature(recovered.checkpoint);
    }
    while(true){
      const result=await executeBatch(payload),report=result.report,scan=scanOf(report);
      if(!validateReport(report))throw new Error(t('invalidReport'));
      state.pauseSessionId=progressOf(scan)?.sessionId||null;state.pauseBatch=progressOf(scan)?.batch??null;state.job={...state.job,state:'saving',report};state.checkpoint=progressOf(scan)||state.checkpoint;setReport(report,{jobId:result.jobId,render:false});renderProgress();
      await new Promise(resolve=>setTimeout(resolve,0));
      try{
        if(hasBatchCheckpoint(scan)){
          state.pendingSave={report,config:payload.current,automatic,baseCheckpoint:state.runtimeBaseCheckpoint,recoveryBase:state.runtimeRecoveryBase};
          await persistPendingSave();
        }
        else await rememberScan(report);
      }catch(error){state.persistenceError=true;state.pauseReason=storageFailureMessage(error);break;}
      renderHistory();
      const checkpoint=progressOf(scan),signature=checkpointSignature(checkpoint);
      if(result.cancelled||state.stopRequested){state.pauseReason=t('sessionPause');break;}
      if(result.error){state.pauseReason=result.error;break;}
      if(!automatic||!hasBatchCheckpoint(scan)||!checkpoint.canContinue){
        finished=scan.coverage?.complete===true&&(!checkpoint||checkpoint.discoveryComplete===true)&&!((unavailablePageCount(sessionFor(scan))??unavailablePageCount(checkpoint)??0)>0);
        if(!finished)state.pauseReason=t(legacyUrlLossStatus(scan)==='present'||checkpoint?.crawlRecovery?'crawlLossStop':checkpoint?.canContinue?'sessionPause':(holdProgressCounts(checkpoint).heldPageCount||0)>0?'urlGrowthHeldEnd':'crawlIncompleteStop');
        break;
      }
      if(signature===lastSignature&&!deltaAdvanced(scan.continuationDelta)){state.pauseReason=t('sessionNoProgress');break;}
      lastSignature=signature;payload={current:{...payload.current,startUrl:checkpoint.startUrl,basePath:checkpoint.basePath},baseline:null,...(scan.continuationDelta||result.crawlSession?{checkpointMode:'delta',crawlSession:result.crawlSession}:{continuation:scan.continuation})};
      state.jobId=null;state.job={state:'running',phase:'starting',progress:{}};renderProgress();
      // Yield after committing the batch so Stop can be handled before the next request.
      await new Promise(resolve=>setTimeout(resolve,0));if(state.stopRequested){state.pauseReason=t('sessionPause');break;}
    }
    state.job={...state.job,state:state.stopRequested?'cancelled':finished?'done':'paused'};
    if(state.report){
      const id=progressOf(currentScan())?.sessionId;
      try{if(id&&!state.persistenceError)await openSession(id,{latest:state.report});else{renderReport();setView('report');}}
      catch(error){showInlineError('#scan-error',error.message||t('loadFailed'));}
    }
    notify(state.persistenceError?t('storageStop'):state.pauseReason||t('scanDone'),state.persistenceError||!finished&&!state.stopRequested);
  }catch(error){
    const cancelled=error.name==='AbortError'&&(state.stopRequested||state.job?.state==='cancelled');
    state.pauseReason=cancelled?t(state.job?.phase==='restoring-inspection'?'inspectionRestoreCancelled':state.job?.phase==='recovering'?'crawlRecoveryCancelled':'resumeCancelled'):error.code==='PAGEGATE_CRAWL_CONFLICT'?t('crawlRecoveryChanged'):error.message||t('runFailed');state.job={...state.job,state:cancelled?'cancelled':'error',error:cancelled?undefined:state.pauseReason};
    if(cancelled)notify(state.pauseReason);else showInlineError('#scan-error',state.pauseReason);
  }
  finally{
    state.running=false;state.cancelling=false;state.hostedController=null;state.crawlRecoveryController=null;setScanControls(false);
    // Display errors must not strand the controls or imply an atomic save failed.
    for(const render of [renderHistory,renderProgress,...(state.report?[renderReport]:[])])try{render();}catch(error){showInlineError('#scan-error',error.message||t('loadFailed'));}
  }
}
async function retryCurrentSave(){
  if(state.running)return;
  const pending=state.pendingSave,report=pending?.report||state.report,scan=scanOf(report);if(!hasBatchCheckpoint(scan))return;
  state.running=true;state.cancelling=false;state.stopRequested=false;state.job={state:'saving',report,progress:{}};setScanControls(true);renderProgress();
  try{if(pending)await persistPendingSave();else await saveCrawlBatch(report,state.activeConfig||scan.config||{},state.autoRun);state.persistenceError=false;state.pauseReason=t('storageRetryDone');notify(state.pauseReason);}
  catch(error){state.persistenceError=true;state.pauseReason=storageFailureMessage(error);notify(state.pauseReason,true);}
  finally{state.running=false;state.cancelling=false;state.job={...state.job,state:'paused'};setScanControls(false);renderHistory();renderProgress();renderReport();}
}
async function latestCheckpoint(sessionId,fallback=null,options={}){
  const storageOptions={...state.storageOptions,...options};
  const checkCancelled=()=>{if(options.signal?.aborted)throw resumeAbortError();};
  checkCancelled();
  assertSessionReadable(null,sessionId);
  let saved;
  try{
    const db=await openHistoryDb();assertSessionReadable(await readCrawlRecord(db,'crawlSessions',sessionId,storageOptions),sessionId);
    const head=await readCheckpointHead(db,sessionId,storageOptions);
    // During a live run the full identity set already exists in the crawler.
    // Materialize it only here, when results/resume/export explicitly need it.
    if(state.runtimeProgress?.sessionId===sessionId&&state.runtimeExport&&state.runtimeProgress.batch>=(head?.batch||0)&&state.runtimeProgress.batch>=(fallback?.batch||0)&&(!options.preferSaved||state.runtimeProgress.batch>(head?.batch||0))){
      try{const current=await state.runtimeExport();checkCancelled();assertSessionReadable(null,sessionId);if(validCheckpoint(current))return {...current,canContinue:(holdProgressCounts(current).heldPageCount||0)>0?current.canContinue:hasRemaining(current)};}catch(error){if(error.name==='AbortError'||error.code==='PAGEGATE_SESSION_DELETED'||error.code==='PAGEGATE_HISTORY_DELETING')throw error;}
    }
    saved=await readJournalCheckpoint(db,sessionId,storageOptions);
  }catch(error){
    if(error.name==='AbortError'||error.code==='PAGEGATE_SESSION_DELETED'||error.code==='PAGEGATE_HISTORY_DELETING')throw error;
    checkCancelled();
    if(state.runtimeProgress?.sessionId===sessionId&&state.runtimeExport){try{const current=await state.runtimeExport();if(validCheckpoint(current))fallback=current;}catch{}}
    if(!validCheckpoint(fallback))throw new Error(t('resumeUnavailable'));
  }
  checkCancelled();
  assertSessionReadable(null,sessionId);
  const chosen=validCheckpoint(fallback)&&fallback.sessionId===sessionId&&(!validCheckpoint(saved)||fallback.batch>saved.batch)?fallback:saved;
  if(!validCheckpoint(chosen))throw new Error(t('resumeUnavailable'));
  return {...chosen,canContinue:(holdProgressCounts(chosen).heldPageCount||0)>0?chosen.canContinue:hasRemaining(chosen)};
}
function restoreScanForm(config){
  $('#current-url').value=config.startUrl;$('#base-path').value=config.basePath||'/';$('#baseline-url').value='';$('#use-loaded-baseline').checked=false;$('#use-previous-baseline').checked=false;
  for(const [key,id,fallback] of [['maxPages','max-pages',250],['maxChecks','max-checks',2500]])$('#'+id).value=String(Math.min(Number(config[key])||fallback,Number($('#'+id).max)));
  $('#check-external').checked=!!config.checkExternal;$('#allow-private').checked=state.mode==='local'&&!!config.allowPrivate;$('#respect-robots').checked=config.respectRobots!==false;$('#discover-sitemaps').checked=config.discoverSitemaps!==false;$('#critical-links').value=Array.isArray(config.criticalLinks)?JSON.stringify(config.criticalLinks):'';
  state.forcedBaseline=null;selectScanPreset('custom');updateBaselineControl();
}
function resumeAbortError(){return Object.assign(new Error(t('resumeCancelled')),{name:'AbortError'});}
async function resumeSession(sessionId,{releaseUrlGrowthHolds=false}={}){
  if(state.running||state.resumePreparation){notify(t('scanInProgress'),true);return;}
  // Claim the operation before its first await. Restoring a large journal is
  // part of the run: another click cannot launch a second copy of the queue.
  const preparation={sessionId,controller:new AbortController()};state.resumePreparation=preparation;
  const signal=preparation.controller.signal,checkCancelled=()=>{if(signal.aborted)throw resumeAbortError();};
  const options={...state.storageOptions,signal};
  state.running=true;state.cancelling=false;state.stopRequested=false;state.pauseReason='';state.pauseSessionId=sessionId;state.pauseBatch=null;state.checkpoint=null;
  state.findingsGeneration++;cancelImprovements();
  state.coverageCheckpoint=null;state.coverageModelCache=null;state.crawlModelCache=null;state.pendingCheckpoint=null;state.crawlFocusedRow=null;
  if(state.report){reportGroupCache.delete(state.report);comparisonGroupCache.delete(state.report);}
  state.jobId=null;state.job={state:'running',phase:'resuming',progress:{}};
  setScanControls(true);renderHistory();setView('scan');renderProgress();
  try{
    await new Promise(resolve=>setTimeout(resolve,0));checkCancelled();
    // A result already fetched must be committed before any queue is resumed.
    // Stop waits for that atomic save, then cancels the preparation.
    if(state.pendingSave){state.job={...state.job,state:'saving',report:state.pendingSave.report};renderProgress();await persistPendingSave();checkCancelled();state.job={state:'running',phase:'resuming',progress:{}};renderProgress();}
    let current=currentScan(),currentProgress=progressOf(current),fallback=current?.continuation?.sessionId===sessionId?current.continuation:state.importedCheckpoint?.checkpoint?.sessionId===sessionId?state.importedCheckpoint.checkpoint:null;
    let metadata;try{metadata=await availableSession(sessionId,options);}catch(error){if(error.name==='AbortError'||error.code==='PAGEGATE_SESSION_DELETED'||error.code==='PAGEGATE_HISTORY_DELETING')throw error;}
    if(metadata?.id===sessionId&&state.runtimeProgress?.sessionId===sessionId&&metadata.latestBatch>=state.runtimeProgress.batch){
      // The atomic session record proves this live frontier was committed.
      // Release it before rebuilding the saved queue, avoiding two live Sets.
      state.crawlRuntime=null;state.runtimeExport=null;state.runtimeProgress=null;state.runtimeBaseCheckpoint=null;
    }
    let checkpoint=await latestCheckpoint(sessionId,fallback,{...options,preferSaved:true,onProgress:progress=>{
      const url=Number.isInteger(progress.processed)&&Number.isInteger(progress.total)?t('resumeUrlProgress',{n:number(progress.processed),total:number(progress.total)}):Number.isInteger(progress.chunks)&&progress.totalChunks>0?t('resumeReadingProgress',{percent:number(Math.floor(100*progress.chunks/progress.totalChunks))}):Number.isInteger(progress.batch)&&Number.isInteger(progress.latestBatch)?t('resumeJournalProgress',{n:number(progress.batch),total:number(progress.latestBatch)}):t('resumePreparing');
      state.job={state:'running',phase:'resuming',progress:{...progress,url}};scheduleProgressRender();
    }});checkCancelled();
    if(!canResumeSaved(checkpoint)&&!(releaseUrlGrowthHolds&&(holdProgressCounts(checkpoint).heldPageCount||0)>0)&&!(usesRetiredInspection(checkpoint)&&(checkpoint.omitted?.length||checkpoint.linkOnlyChecked?.length||checkpoint.checkedResources?.length))){notify(t(checkpoint.discoveryComplete?'scanDone':legacyUrlLossStatus(checkpoint)==='present'||checkpoint.crawlRecovery?'crawlLossStop':'resumeNothingRemaining'),!checkpoint.discoveryComplete);return;}
    if(state.mode==='static'){
      state.resumeConnectionSession=sessionId;
      await detectLocalMode();checkCancelled();
      if(state.mode==='static'){renderConnectionNotice();notify(t(state.connectionState==='viewer'?'resumeViewerHint':'connectionRetryHint'),true);return;}
    }
    state.resumeConnectionSession=null;renderConnectionNotice();
    const config={...(metadata?.config||(currentProgress?.sessionId===sessionId?current.config:state.importedCheckpoint?.checkpoint?.sessionId===sessionId?state.importedCheckpoint.current:{})),startUrl:checkpoint.startUrl,basePath:checkpoint.basePath,inspectionMode:'full'};restoreScanForm(config);
    const automatic=releaseUrlGrowthHolds?false:metadata?.autoContinue??true;$('#auto-continue').checked=automatic;updateScanBudget();
    let payload=readScanConfig();payload.baseline=null;payload.continuation=checkpoint;if(releaseUrlGrowthHolds)payload.current.releaseUrlGrowthHolds=true;
    // An imported full report is saved first, before consuming its queue.
    if(hasBatchCheckpoint(current)&&currentProgress?.sessionId===sessionId&&(!metadata||currentProgress.batch>metadata.latestBatch)){
      state.job={...state.job,state:'saving',report:state.report};renderProgress();
      await saveCrawlBatch(state.report,current.config||metadata?.config||{...payload.current,inspectionMode:checkpoint.inspectionPolicy?'diagnostic':'full'},automatic);checkCancelled();
    }
    current=null;currentProgress=null;fallback=null;checkpoint=null;
    const running=beginScan(payload,automatic,{preparation});payload=null;await running;
  }catch(error){
    if(error.name==='AbortError'&&signal.aborted){state.pauseReason=t('resumeCancelled');notify(state.pauseReason);return;}
    if(state.resumePreparation===preparation)state.job={state:'error',error:error.message||t('resumeUnavailable'),phase:'resuming',progress:{}};
    throw error;
  }finally{
    if(state.resumePreparation===preparation){
      state.resumePreparation=null;state.running=false;state.cancelling=false;
      if(state.job?.state!=='error')state.job={...state.job,state:signal.aborted?'cancelled':'paused'};
      setScanControls(false);renderHistory();renderProgress();
    }
  }
}
async function cancelScan(){
  if(!state.running||state.cancelling)return;
  state.stopRequested=true;state.cancelling=true;renderProgress();
  if(state.resumePreparation){state.resumePreparation.controller.abort();return;}
  if(state.crawlRecoveryController){state.crawlRecoveryController.abort();return;}
  if(state.job?.state==='saving')return;
  if(state.mode==='hosted'){state.hostedController?.abort();return;}
  if(!state.jobId)return;
  try{await apiRequest(`jobs/${encodeURIComponent(state.jobId)}/cancel`,{method:'POST',headers:{'Content-Type':'application/json','X-PageGate-Token':state.token},body:'{}'});}catch(error){state.cancelling=false;notify(error.message||t('cancelFailed'),true);renderProgress();}
}
let progressRenderTimer=null,progressRenderedAt=0,progressPanelKey=null;
function scheduleProgressRender(){
  if(progressRenderTimer!==null)return;
  const delay=Math.max(0,PROGRESS_RENDER_INTERVAL_MS-(Date.now()-progressRenderedAt));
  if(!delay){renderProgress();return;}
  progressRenderTimer=setTimeout(()=>{progressRenderTimer=null;renderProgress();},delay);
}
function renderProgress(){
  // State transitions (save, stop, error) call this directly and are immediate.
  // Frequent request notifications share one trailing update with the latest
  // counts; they never replace the Stop button while it is being pressed.
  if(progressRenderTimer!==null){clearTimeout(progressRenderTimer);progressRenderTimer=null;}
  progressRenderedAt=Date.now();
  $('#scan-form').setAttribute('aria-busy',String(state.running));
  const panel=$('#progress-panel');if(!state.job||!state.running&&['done','cancelled','paused'].includes(state.job.state)){panel.hidden=true;return;}panel.hidden=false;
  const job=state.job,p=job.progress||{},phase=job.phase||p.phase,stage=p.stage||(!['baseline','current'].includes(p.phase)?p.phase:'');
  const resuming=phase==='resuming'||stage==='resuming',inspection=p.inspection||state.checkpoint?.inspection;
  const progressUrl=p.url||(resuming&&Number.isInteger(p.processed)&&Number.isInteger(p.total)?t('resumeUrlProgress',{n:number(p.processed),total:number(p.total)}):'')||scanOf(job.report)?.startUrl||(state.running?t('waitingPage'):'');
  const title=job.state==='saving'?t('batchSaving'):job.state==='done'?t('scanDone'):job.state==='cancelled'?t('scanCancelled'):job.state==='error'?t('scanFailed'):job.state==='paused'?t('coverageIncomplete'):resuming?t('resumePreparing'):phase==='restoring-inspection'?t('inspectionRestoreWorking'):phase==='recovering'?t('crawlRecoveryWorking'):phase==='baseline'?t('scanBaseline'):phase==='starting'?t('scanStarting'):stage==='classifying'?t('classificationWorking'):stage==='discovering'?t('discoveryWorking'):t('scanCurrent');
  const count=value=>Number.isInteger(value)&&value>=0?number(value):'—';
  const key=JSON.stringify([state.lang,state.running,state.cancelling,state.stopRequested,job.state,title,stage==='discovering',!!job.report,!!state.checkpoint,!!inspection,job.error]);
  if(progressPanelKey!==key){
    progressPanelKey=key;
    panel.innerHTML=`<div class="progress-heading">${state.running?'<span class="spinner"></span>':`<span class="pill ${job.state==='error'?'error':['cancelled','paused'].includes(job.state)?'warning':'success'}">${icon(job.state==='error'?'alert':['cancelled','paused'].includes(job.state)?'clock':'check')}</span>`}<div><h2>${escapeHtml(title)}</h2><p>${escapeHtml(resuming&&job.state==='running'?t('resumePreparingHint'):phase==='restoring-inspection'&&job.state==='running'?t('inspectionRestoreHint'):phase==='recovering'&&job.state==='running'?t('crawlRecoveryHint'):job.state==='saving'?t(state.stopRequested?'stoppingSaveHint':'savingHint'):job.state==='cancelled'?t('cancelledHint'):job.state==='done'?t('scanDone'):stage==='classifying'?t('classificationHint'):t('progressScopeHint'))}</p></div>${state.running?`<button class="button danger small" type="button" data-cancel ${state.cancelling?'disabled':''}>${icon('stop')}${escapeHtml(t(state.cancelling?'cancelling':'cancelCheck'))}</button>`:job.report?`<button class="button secondary small" type="button" data-view="report">${escapeHtml(t('viewResults'))}</button>`:''}</div><div class="progress-stats discovery-progress-stats" ${resuming?'hidden':''}><div><strong id="progress-discovered">${count(p.discoveredPages)}</strong><span>${escapeHtml(t('progressDiscovered'))}</span></div><div><strong id="progress-audited">${count(p.auditedPages)}</strong><span>${escapeHtml(t('progressAudited'))}</span></div><div><strong id="progress-requests">${count(p.checksPerformed)}</strong><span>${escapeHtml(t('progressRequests'))}</span></div></div>${state.running&&!resuming?`<div class="discovery-progress-stage"><span>${icon(stage==='discovering'?'search':'file')}${escapeHtml(t(stage==='discovering'?'discoveryStage':'auditStage'))}</span><span>${escapeHtml(t('progressSitemaps'))}: <b id="progress-sitemaps">${count(p.sitemapsRead)}</b></span></div>`:''}<div class="progress-url" id="progress-url"></div>${job.error?`<p class="progress-note">${escapeHtml(job.error)}</p>`:''}${state.running&&state.checkpoint?'<p class="progress-note" id="progress-cumulative"></p>':''}${inspection?'<p class="progress-note" id="progress-inspection"></p>':''}<div id="progress-growth"></div>${state.running?'<div class="progress-indicator"></div>':''}`;
  }
  const text=(id,value)=>{const node=$(id);if(node&&node.textContent!==value)node.textContent=value;};
  text('#progress-discovered',count(p.discoveredPages));text('#progress-audited',count(p.auditedPages));text('#progress-requests',count(p.checksPerformed));text('#progress-sitemaps',count(p.sitemapsRead));
  text('#progress-url',progressUrl);$('#progress-url').hidden=!progressUrl;
  const growthProgress=p.urlGrowth?{...p,counts:{pending:p.pendingPages},canContinue:p.runnablePendingCount>0||p.pendingSitemaps>0}:state.checkpoint;
  const growthNode=$('#progress-growth');if(growthNode){const growthHtml=renderUrlGrowth(growthProgress,{lang:state.lang,running:state.running,actions:false});if(growthNode.innerHTML!==growthHtml)growthNode.innerHTML=growthHtml;}
  if(inspection)text('#progress-inspection',t('inspectionProgress',{pending:number(inspection.activePending),omitted:number(inspection.omitted),links:number(inspection.linkChecks)}));
  if(state.running&&state.checkpoint){
    const live=Number.isSafeInteger(p.pendingPages)?{counts:{pending:p.pendingPages},...resourceProgressCounts(p),...holdProgressCounts(p)}:state.checkpoint;
    text('#progress-cumulative',t('sessionProgressSaving',{n:number((state.checkpoint.batch||0)+(job.state==='saving'?0:1)),audited:number(p.cumulativeAuditedPages??state.checkpoint.counts?.audited??0),remaining:pendingCountsText(live)}));
  }
}

function markdownSafe(value){return String(value??'').replace(/([\\`*_{}\[\]<>])/g,'\\$1').replace(/\r?\n/g,' ');}
function codeFence(source){const runs=String(source??'').match(/`+/g)||[];const fence='`'.repeat(Math.max(3,...runs.map(run=>run.length+1)));return `${fence}html\n${source}\n${fence}`;}

function coverageMarkdown(scan,{inventory='none'}={}){
  const discovery=discoveryOf(scan);
  let text=urlGrowthMarkdown(growthProgress(scan),{lang:state.lang})+`## ${t(discovery?.inventoryScope==='batch'?'batchCoverageTitle':'siteCoverageTitle')}\n\n${t('siteScope')}: ${markdownSafe(crawlScopeLabel(scan))}\n\n`;
  const progress=progressOf(scan);if(progress)text+=`${t('sessionThroughBatch',{n:progress.batch})}\n\n${urlCountsMarkdown(progress)}${savedPauseMessage(scan,null)?`\n\n${savedPauseMessage(scan,null)}`:''}\n\n${t(progress.inspection?'inspectionPartialText':progress.discoveryComplete?'discoveryFinished':'discoveryPending')}\n\n${t('batchCurrentOnly')}\n\n`;
  if(!discovery)return text+`${t('discoveryUnknownHint')}\n`;
  const counts=discoveryCounts(scan);
  text+=`${discoveryStatusLabel(discovery)}\n\n- ${t('discoveredPages')}: ${counts.found}\n- ${t('auditedPages')}: ${counts.audited}\n- ${t('remainingPages')}: ${counts.remaining}\n${counts.omitted?`- ${t('inspectionOmitted')}: ${counts.omitted}\n`:''}- ${t('remainingBreakdown',{unvisited:counts.unvisited,unavailable:counts.unavailable,other:counts.other})}\n- ${t('sitemapsRead')}: ${counts.sitemaps}\n- ${t('excludedUrls')}: ${discoveryExclusions(scan).length}\n\n${t('coverageNoGuarantee')}\n`;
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
  if(!discovery)return `<section><h2>${escapeHtml(t(discovery?.inventoryScope==='batch'?'batchCoverageTitle':'siteCoverageTitle'))}</h2><p>${escapeHtml(t('discoveryUnknownHint'))}</p></section>`;
  const counts=discoveryCounts(scan),progress=progressOf(scan),cumulative=progress?`<p>${escapeHtml(t('sessionThroughBatch',{n:progress.batch}))}</p><p>${escapeHtml(urlCountsText(progress))}</p>${savedPauseMessage(scan,null)?`<p>${escapeHtml(savedPauseMessage(scan,null))}</p>`:''}<p>${escapeHtml(t('urlCountHint'))}</p><p>${escapeHtml(t(progress.inspection?'inspectionPartialText':progress.discoveryComplete?'discoveryFinished':'discoveryPending'))}</p><p>${escapeHtml(t('batchCurrentOnly'))}</p>`:'';
  return `<section><h2>${escapeHtml(t(discovery?.inventoryScope==='batch'?'batchCoverageTitle':'siteCoverageTitle'))}</h2>${cumulative}<p>${escapeHtml(discoveryStatusLabel(discovery))}</p><dl><dt>${escapeHtml(t('siteScope'))}</dt><dd>${escapeHtml(crawlScopeLabel(scan))}</dd><dt>${escapeHtml(t('discoveredPages'))}</dt><dd>${number(counts.found)}</dd><dt>${escapeHtml(t('auditedPages'))}</dt><dd>${number(counts.audited)}</dd><dt>${escapeHtml(t('remainingPages'))}</dt><dd>${number(counts.remaining)} (${escapeHtml(t('remainingBreakdown',{unvisited:counts.unvisited,unavailable:counts.unavailable,other:counts.other}))})</dd>${counts.omitted?`<dt>${escapeHtml(t('inspectionOmitted'))}</dt><dd>${number(counts.omitted)}</dd>`:''}<dt>${escapeHtml(t('sitemapsRead'))}</dt><dd>${number(counts.sitemaps)}</dd></dl><p>${escapeHtml(t('coverageNoGuarantee'))}</p><h3>${escapeHtml(t('showDiscoveredPages'))}</h3><table><thead><tr><th>URL</th><th>${escapeHtml(t('pageAuditStatus'))}</th><th>${escapeHtml(t('pageAuditReason'))}</th><th>${escapeHtml(t('pageDiscoverySource'))}</th></tr></thead><tbody>${discoveryRows(scan).map(row=>`<tr><td>${urlLink(row.url,row.url)}</td><td>${escapeHtml(discoveryStateLabel(row.state))}</td><td>${escapeHtml(discoveryReason(row))}</td><td>${asArray(row.sources).map(source=>escapeHtml(discoverySourceLabel(source))).join(' / ')}</td></tr>`).join('')}</tbody></table>${renderSitemapDiscovery(scan)}</section>`;
}

function fixBrief(entry,{includeCoverage=true}={}){
  const f=entry.finding,check=checkFor(entry),refs=evidenceFor(entry);let text=`## ${markdownSafe(findingTitle(f))}\n\n${markdownSafe(findingDetail(entry))}\n\n- ${t('briefRule')}: ${markdownSafe(f.rule)}\n- ${t('briefSeverity')}: ${severityLabel(f.severity)}\n- ${findingTargetLabel(f)}: ${markdownSafe(f.targetUrl)}\n- HTTP: ${check?.status??t('statusUnknown')}\n`;
  if(entry.batch)text+=`- ${t('sessionEvidenceBatch',{n:entry.batch})}\n`;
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
  text+=inspectionMarkdown(scan);
  const integrity=crawlIntegrity(scan,sessionFor(scan),{lang:state.lang});
  if(integrity)text+=`\n## ${markdownSafe(integrity.title)}\n\n${[integrity.message,integrity.recoveryMessage,integrity.gapMessage,integrity.waitingMessage].filter(Boolean).map(markdownSafe).join('\n\n')}\n\n${integrity.issues.map(issue=>`- ${markdownSafe(issue)}`).join('\n')}\n`;
  if(sessionView()&&sessionWindowNote())text+=`\n**${sessionWindowNote()}**\n\n${t('sessionWindowHint')}\n`;
  if(baselineOf(state.report))text+=`${t('baseline')}: ${markdownSafe(baselineOf(state.report).startUrl)}\n`;
  text+=`${t('briefGenerated')}: ${markdownSafe(scan.finishedAt||scan.startedAt)}\n\n## ${t('briefCoverage')}\n\n${hasIncompleteCoverage()?t('briefIncomplete'):t('briefComplete')}\n\n- ${t(sessionView()?'cumulativeAudited':'pagesChecked')}: ${sessionView()?(sessionFor(scan)?.counts||progressOf(scan)?.counts)?.audited||0:scan.coverage.pagesFetched}\n- ${t('destinations')}: ${sessionView()?[...state.sessionFindings.batches.values()].reduce((sum,item)=>sum+item.coverage.checksPerformed,0):scan.coverage.checksPerformed}\n- ${t('unverified')}: ${sessionView()?sessionFindingStats().unverified:scan.coverage.unverified}\n\n${t('coverageDisclaimer')}\n`;
  if(state.isDemo)text+=`\n> ${t('demoLabel')} ${t('demoExtra')}\n`;
  if(sessionView())text+=`\n${sessionCoverageMarkdown()}\n`;
  text+=`\n${coverageDiagnosticsMarkdown()}\n${crawlDetailsMarkdown()}\n`;
  for(const [label,report] of sessionView()?[]:[[t('currentCoverage'),scan],[t('baselineCoverage'),baselineOf(state.report)]]){
    if(!report)continue;const coverage=report.coverage;
    text+=`\n### ${label}: ${t(coverage.complete?'coverageFinished':'coverageNotFinished')}\n\n${markdownSafe(report.startUrl)}\n\n- ${t('pagesChecked')}: ${coverage.pagesFetched}\n- ${t('destinations')}: ${coverage.checksPerformed}\n- ${t('unverified')}: ${coverage.unverified}\n`;
    if(coverage.cancelled)text+=`- ${t('cancelled')}\n`;if(coverage.pageLimitReached)text+=`- ${t('pageLimitHit')}\n`;if(coverage.checkLimitReached)text+=`- ${t('checkLimitHit')}\n`;
    for(const note of asArray(coverage.notes))text+=`- ${markdownSafe(note)}\n`;
  }
  if(!sessionView())text+=`\n${coverageMarkdown(scan,{inventory:'all'})}\n`;
  for(const group of reportGroups()){text+=`\n# ${t(group.group==='all'?'allIssues':group.group)} (${group.findings.length})\n\n`;if(!group.findings.length)text+=`${t('noFindings')}\n`;for(let index=0;index<group.findings.length;index++)text+=fixBrief({finding:group.findings[index],...(group.entries?.[index]||{finding:group.findings[index],scan:group.scan,group:group.group,index})},{includeCoverage:false})+'\n';}
  return text;
}
function sessionCoverageMarkdown(){
  const stats=sessionFindingStats(),scan=currentScan(),progress=sessionFor(scan)||progressOf(scan)||{};
  return `## ${t('sessionTotalCoverage')}\n\n${t('sessionAllHint')}\n\n${urlCountsMarkdown(progress)}${savedPauseMessage(scan)?`\n\n${savedPauseMessage(scan)}`:''}\n\n- ${t('sessionAllErrors')}: ${stats.errors}\n- ${t('sessionAllMetric')}: ${stats.improvements}\n\n${t('sessionAllLoaded',{saved:stats.saved,total:stats.total})}\n\n${stats.missing?t('sessionMissingEvidence',{missing:stats.missing}):''}\n\n${t('batchCurrentOnly')}\n`;
}
function sessionCoverageHtml(){
  const stats=sessionFindingStats(),scan=currentScan(),progress=sessionFor(scan)||progressOf(scan)||{};
  return `<section><h2>${escapeHtml(t('sessionTotalCoverage'))}</h2><p>${escapeHtml(t('sessionAllHint'))}</p>${savedPauseMessage(scan)?`<p>${escapeHtml(savedPauseMessage(scan))}</p>`:''}${sessionWindowNote()?`<p><b>${escapeHtml(sessionWindowNote())}</b></p><p>${escapeHtml(t('sessionWindowHint'))}</p>`:''}<dl>${urlCountEntries(progress,{totals:true}).map(([label,value])=>`<dt>${escapeHtml(t(label))}</dt><dd>${escapeHtml(urlCountValue(value))}</dd>`).join('')}<dt>${escapeHtml(t('sessionAllErrors'))}</dt><dd>${number(stats.errors)}</dd><dt>${escapeHtml(t('sessionAllMetric'))}</dt><dd>${number(stats.improvements)}</dd></dl><p>${escapeHtml(t('urlCountHint'))}</p><p>${escapeHtml(t('sessionAllLoaded',{saved:number(stats.saved),total:number(stats.total)}))}</p>${stats.missing?`<p><b>${escapeHtml(t('sessionMissingEvidence',{missing:number(stats.missing)}))}</b></p>`:''}<p>${escapeHtml(t('batchCurrentOnly'))}</p></section>`;
}
function makeHtml(){
  const scan=currentScan(),v=verdict();const groups=reportGroups().map(group=>`<section><h2>${escapeHtml(t(group.group==='all'?'allIssues':group.group))} <small>${number(group.findings.length)}</small></h2>${group.findings.length?group.findings.map((f,index)=>{const entry=group.entries?.[index]||{finding:f,scan:group.scan,group:group.group,index},check=checkFor(entry);return `<article><span class="badge">${escapeHtml(isImprovement(f)?priorityLabel(f):severityLabel(f.severity))} · ${escapeHtml(f.rule)}${entry.batch?' · '+escapeHtml(t('sessionEvidenceBatch',{n:number(entry.batch)})):''}</span><h3>${escapeHtml(findingTitle(f))}</h3><p>${escapeHtml(findingDetail(entry))}</p>${originalDetail(entry)}<dl><dt>${escapeHtml(findingTargetLabel(f))}</dt><dd>${urlLink(f.targetUrl,f.targetUrl)}</dd><dt>HTTP</dt><dd>${escapeHtml(check?.status??t('statusUnknown'))}</dd></dl>${check?.reason?`<p>${escapeHtml(t('responseReason'))}: ${escapeHtml(check.reason)}</p>`:''}${renderRedirects(check)}<div class="fix"><b>${escapeHtml(t('suggestedFix'))}</b><p>${escapeHtml(findingFix(f))}</p>${guidanceLink(f)}</div>${['resolved','notRechecked'].includes(group.group)?`<p>${escapeHtml(t('historicalEvidence'))}</p>`:''}${evidenceFor(entry).map(ref=>`<h4>${escapeHtml(t('sourceEvidence'))}</h4><p>${urlLink(ref.sourceUrl,ref.sourceUrl)} · ${escapeHtml(Number.isFinite(ref.line)&&ref.line>0?t('line',{n:ref.line}):t('noSourceLine'))}</p><pre><code>${escapeHtml(ref.snippet)}</code></pre>`).join('')}</article>`;}).join(''):`<p>${escapeHtml(t('noFindings'))}</p>`}</section>`).join('');
  const coverageBlocks=[[t('currentCoverage'),scan],[t('baselineCoverage'),baselineOf(state.report)]].filter(([,report])=>report).map(([label,report])=>`<section><h2>${escapeHtml(label)} <small>${escapeHtml(t(report.coverage.complete?'coverageFinished':'coverageNotFinished'))}</small></h2><p>${escapeHtml(report.startUrl)}</p><p>${escapeHtml(t('pagesChecked'))}: ${number(report.coverage.pagesFetched)} · ${escapeHtml(t('destinations'))}: ${number(report.coverage.checksPerformed)} · ${escapeHtml(t('unverified'))}: ${number(report.coverage.unverified)}</p><ul>${report.coverage.cancelled?`<li>${escapeHtml(t('cancelled'))}</li>`:''}${report.coverage.pageLimitReached?`<li>${escapeHtml(t('pageLimitHit'))}</li>`:''}${report.coverage.checkLimitReached?`<li>${escapeHtml(t('checkLimitHit'))}</li>`:''}${asArray(report.coverage.notes).map(note=>`<li>${escapeHtml(note)}</li>`).join('')}</ul></section>`).join('');
  return `<!doctype html><html lang="${state.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><title>${escapeHtml(t('htmlExportTitle'))}</title><style>body{font:16px/1.65 system-ui,sans-serif;color:#1d2943;background:#f4f5f9;margin:0}main{max-width:1000px;margin:auto;padding:36px 24px}header,section{background:white;border:1px solid #e0e4ed;border-radius:12px;padding:26px;margin-bottom:20px}header{border-top:5px solid #5658df}h1{font-size:30px;letter-spacing:-1px;margin:0 0 12px}h2{font-size:22px;margin:0 0 15px}h3{font-size:18px;margin:9px 0}h4{font-size:12px;margin:19px 0 6px}p{margin:8px 0;color:#6c7890}a{color:#5257c8;overflow-wrap:anywhere}article{padding:20px 0;border-top:1px solid #e9ecf3}article:first-of-type{border-top:0}pre{background:#1c253b;color:#d3daf5;padding:16px;border-radius:7px;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.7 monospace}dl{display:grid;grid-template-columns:120px 1fr;gap:8px}dt{color:#8a94a7;font-size:12px}dd{margin:0;overflow-wrap:anywhere}small{font-size:12px;color:#939caf}table{width:100%;border-collapse:collapse;font-size:12px}td,th{text-align:left;padding:10px 7px;border-bottom:1px solid #e9ecf3;overflow-wrap:anywhere}th{font-size:12px;color:#8994a8}.badge{background:#eef0fb;padding:4px 7px;border-radius:4px;color:#6a7196;font-size:12px}.fix{background:#f0f1fc;border-radius:7px;padding:13px 15px;margin:14px 0}.fix b{font-size:12px}.fixture{background:#fff4dd;padding:9px 12px;border-radius:6px}.muted{color:#8791a4}details{margin-top:10px}.redirect-chain{padding-left:15px}.redirect-chain code{font-size:12px;overflow-wrap:anywhere}.redirect-chain b{margin-right:8px}.crawl-settings-grid{display:block}.crawl-setting{display:grid;grid-template-columns:190px 1fr;border-top:1px solid #e0e4ed;padding:12px 0;gap:12px}.crawl-setting dt{font-size:14px;color:#46536b}.crawl-setting dd small{display:block}.crawl-setting-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:14px 0}.crawl-setting-cards>div{padding:10px;background:#f4f6fb;border-radius:6px;overflow-wrap:anywhere}.crawl-setting-cards span{display:block;font-size:14px}.crawl-gates{list-style:none;margin:0;padding:0}.crawl-gate{border:1px solid #e0e4ed;border-left:3px solid #9ba7bf;border-radius:8px;padding:16px;margin:14px 0}.crawl-gate.pass{border-left-color:#47977c}.crawl-gate.blocked{border-left-color:#bb6b39}.crawl-gate h4{font-size:16px;margin:0 0 8px}.crawl-gate-head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px}.crawl-basis{display:block;margin:8px 0}.crawl-evidence-list{overflow-wrap:anywhere;padding-left:20px}.crawl-sources small{display:block}.crawl-policy-documents h4{font-size:15px}.crawl-guides{font-size:14px}.crawl-unknown-note{background:#f4f6fb;padding:12px;border-radius:6px}.crawl-url-detail{break-inside:auto}@media(max-width:600px){main{padding:15px}header,section{padding:18px}dl{grid-template-columns:1fr;gap:3px}h1{font-size:25px}.crawl-setting{grid-template-columns:1fr}.crawl-setting-cards{grid-template-columns:1fr}}@media print{body{background:white}header,section{border:0;padding:10px 0}article{break-inside:avoid}a{color:inherit}}</style></head><body><main><header><span class="badge">PAGEGATE · ${escapeHtml(t('brandSub'))}</span><h1>${escapeHtml(v.title)}</h1><p>${escapeHtml(v.description)}</p>${state.isDemo?`<p class="fixture">${escapeHtml(t('demoLabel'))} ${escapeHtml(t('demoExtra'))}</p>`:''}<dl>${baselineOf(state.report)?`<dt>${escapeHtml(t('baseline'))}</dt><dd>${urlLink(baselineOf(state.report).startUrl,baselineOf(state.report).startUrl)}</dd>`:''}<dt>${escapeHtml(t('current'))}</dt><dd>${urlLink(scan.startUrl,scan.startUrl)}</dd><dt>${escapeHtml(t('briefGenerated'))}</dt><dd>${escapeHtml(scan.finishedAt||scan.startedAt)}</dd><dt>${escapeHtml(t(sessionView()?'cumulativeAudited':'pagesChecked'))}</dt><dd>${number(sessionView()?(sessionFor(scan)?.counts||progressOf(scan)?.counts)?.audited||0:scan.coverage.pagesFetched)}</dd><dt>${escapeHtml(t('destinations'))}</dt><dd>${number(sessionView()?[...state.sessionFindings.batches.values()].reduce((sum,item)=>sum+item.coverage.checksPerformed,0):scan.coverage.checksPerformed)}</dd></dl><p><b>${escapeHtml(hasIncompleteCoverage()?t('briefIncomplete'):t('briefComplete'))}</b></p><p class="muted">${escapeHtml(t('coverageDisclaimer'))}</p></header>${renderGrowthSummary(scan,{actions:false})}${renderCrawlIntegrity(scan,undefined,{actions:false})}${renderInspectionSummary(scan,undefined,{actions:false})}${sessionView()?sessionCoverageHtml():coverageExportHtml(scan)+coverageBlocks}${coverageDiagnosticsHtml()}${crawlDetailsHtml()}${groups}${sessionView()?'':`<section><h2>${escapeHtml(t('pages'))}</h2><table><thead><tr><th>${escapeHtml(t('pageTitle'))}</th><th>HTTP</th><th>${escapeHtml(t('parseState'))}</th></tr></thead><tbody>${scan.pages.map(p=>`<tr><td>${escapeHtml(p.title||'')}<br>${urlLink(p.url,p.url)}</td><td>${escapeHtml(p.status??'—')}</td><td>${escapeHtml(t(p.parseState))}</td></tr>`).join('')}</tbody></table></section><section><h2>${escapeHtml(t('links'))}</h2><table><thead><tr><th>${escapeHtml(t('destinationHeader'))}</th><th>HTTP</th><th>${escapeHtml(t('resultHeader'))}</th></tr></thead><tbody>${scan.checks.map(c=>`<tr><td>${urlLink(c.requestedUrl,c.requestedUrl)}${c.reason?`<br>${escapeHtml(c.reason)}`:''}</td><td>${escapeHtml(c.status??'—')}</td><td>${escapeHtml(t(c.outcome==='unverified'?'unverifiedResult':c.outcome))}</td></tr>`).join('')}</tbody></table></section>`}<p class="muted">PageGate ${escapeHtml(scan.toolVersion||'0.1.0')} · ${escapeHtml(t('reportReadOnly'))}</p></main></body></html>`;
}
function saveBlob(blob,name){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
async function exportReport(format){
  $('#export-menu').open=false;if(!state.report){notify(t('noExport'),true);return;}
  const extension=format==='markdown'?'md':format;
  try{
    if(format==='json')saveBlob(await portableJsonBlob(),`pagegate-report.${extension}`);
    else if(state.mode==='local'&&state.exportJobId&&!sessionView()){const response=await fetch(`./api/jobs/${encodeURIComponent(state.exportJobId)}/export?format=${encodeURIComponent(format)}&lang=${encodeURIComponent(state.lang)}`);if(!response.ok)throw new Error(t('downloadError'));saveBlob(await response.blob(),`pagegate-report.${extension}`);}
    else{if(sessionView()&&!currentCoverageCheckpoint()){const report=state.report,generation=state.findingsGeneration,checkpoint=await latestCheckpoint(progressOf(currentScan()).sessionId);if(report!==state.report||generation!==state.findingsGeneration)throw new Error(t('loadFailed'));state.coverageCheckpoint=checkpoint;state.coverageModelCache=null;state.crawlModelCache=null;}const value=format==='markdown'?makeMarkdown():makeHtml(),type=format==='markdown'?'text/markdown':'text/html';saveBlob(new Blob([value],{type:`${type};charset=utf-8`}),`pagegate-report.${extension}`);}
    notify(t('downloaded'));
  }catch(error){notify(error.message||t('downloadError'),true);}
}

document.addEventListener('click',async event=>{
  const button=event.target.closest('button,[data-view]');
  if(!button)return;
  if(button.hasAttribute('data-delete-session')||button.hasAttribute('data-delete-legacy')){try{await deleteHistoryEntries([{kind:button.hasAttribute('data-delete-session')?'session':'legacy',id:button.dataset.deleteSession||button.dataset.deleteLegacy}]);}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-delete-selected')){try{await deleteSelectedHistory();}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-select-visible')){selectVisibleHistory(true);return;}
  if(button.hasAttribute('data-clear-history-selection')){clearHistorySelection();return;}
  if(button.hasAttribute('data-history-more')){try{await showMoreHistory(button.dataset.historyMore);}catch(error){notify(error.message,true);}return;}
  if(state.running&&['data-session-all','data-session-window','data-session-jump','data-problem-session','data-session-open','data-session-view-batch','data-history-open','data-load-example','data-reload-example','data-import'].some(name=>button.hasAttribute(name))){notify(t('sessionOpenDuringScan'));return;}
  if(button.hasAttribute('data-open-improvements')){await openImprovements(button.dataset.openImprovements||null);return;}
  if(button.hasAttribute('data-export-ai')){await exportAiResults();return;}
  if(button.hasAttribute('data-cancel-ai')){state.aiExport?.controller.abort();return;}
  if(button.hasAttribute('data-improvement-cancel')){cancelImprovements();if(state.improvements){state.improvements.loading=false;state.improvements.error=t('improvementSearchCancelled');renderImprovementResults();}return;}
  if(button.hasAttribute('data-improvement-retry')){if(state.improvements?.metadata)await renderImprovements();else await openImprovements(state.improvements?.sessionId);return;}
  if(button.hasAttribute('data-improvement-next')){const v=state.improvements;if(v?.result?.hasMore){v.offset=v.result.nextOffset;await renderImprovements();}return;}
  if(button.hasAttribute('data-improvement-previous')){const v=state.improvements;if(v){v.offset=Math.max(0,v.offset-IMPROVEMENT_PAGE_SIZE);await renderImprovements();}return;}
  if(button.hasAttribute('data-improvement-category')){const v=state.improvements;if(v&&['all','seo','accessibility','usability'].includes(button.dataset.improvementCategory)){v.category=button.dataset.improvementCategory;v.offset=0;renderImprovementsWorkbench();await renderImprovements();}return;}
  if(button.hasAttribute('data-improvement-crawl')){if(state.running){notify(t('sessionOpenDuringScan'));return;}const entry=state.improvements?.entries.find(e=>e.key===button.dataset.improvementCrawl),id=state.improvements?.sessionId;if(entry){if(id)await openSavedBatch(id,entry.batch);await openCrawlDetails(entry.finding.targetUrl);}return;}
  if(button.hasAttribute('data-retry-connection')){await detectLocalMode();return;}
  if(button.hasAttribute('data-retry-save')){await retryCurrentSave();return;}
  if(button.hasAttribute('data-export-current')){await exportCurrentBatch();return;}
  if(button.hasAttribute('data-session-window')){try{await openSession(button.dataset.sessionWindow,{offset:Number(button.dataset.offset)});}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-session-jump')){try{const id=button.dataset.sessionJump,session=state.sessions.find(item=>item.id===id),batch=Number($('#session-window-batch').value),items=[...(session?.batches||[])].sort((a,b)=>a.batch-b.batch),index=items.findIndex(item=>item.batch===batch);if(index<0)throw new Error(t('sessionRangeUnavailable'));await openSession(id,{offset:Math.floor(index/SESSION_WINDOW_SIZE)*SESSION_WINDOW_SIZE});}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-view')){setView(button.dataset.view);return;}
  if(button.hasAttribute('data-problem-session')){try{await openSavedBatch(button.dataset.problemSession,document.getElementById(button.dataset.problemSelect).value);$('#report-workbench').scrollIntoView({behavior:'smooth',block:'start'});}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-session-all')){try{await openSession(button.dataset.sessionAll);}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-session-view-batch')){try{await openSavedBatch(button.dataset.sessionViewBatch,document.getElementById('report-batch-choice').value);}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-session-open')){try{const id=button.dataset.sessionOpen,batch=document.getElementById(`session-batch-${id}`).value;await openSavedBatch(id,batch);}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-session-full')){try{await resumeSession(button.dataset.sessionFull);}catch(error){notify(error.message||t('loadFailed'),true);}return;}
  if(button.hasAttribute('data-inspection-omitted')){try{const id=button.dataset.inspectionOmitted;state.coverageCheckpoint=await latestCheckpoint(id,currentScan()?.continuation);state.coverageModelCache=null;await openCoverage({filter:'reason:inspection-not-selected'});}catch(error){notify(error.message||t('resumeUnavailable'),true);}return;}
  if(button.hasAttribute('data-growth-release')){try{await resumeSession(button.dataset.growthRelease,{releaseUrlGrowthHolds:true});}catch(error){notify(error.message||t('resumeUnavailable'),true);}return;}
  if(button.hasAttribute('data-session-resume')){try{await resumeSession(button.dataset.sessionResume);}catch(error){notify(error.message||t('resumeUnavailable'),true);}return;}
  if(button.hasAttribute('data-session-pending')){try{const generation=state.findingsGeneration,id=button.dataset.sessionPending,current=currentScan(),checkpoint=await latestCheckpoint(id,current?.continuation?.sessionId===id?current.continuation:null);if(generation!==state.findingsGeneration)return;state.pendingCheckpoint=checkpoint;state.coverageCheckpoint=checkpoint;state.coverageModelCache=null;await openCoverage({filter:'group:pending'});}catch(error){notify(error.message||t('resumeUnavailable'),true);}return;}
  if(button.hasAttribute('data-checkpoint-export')){try{await exportCheckpoint(button.dataset.checkpointExport);}catch(error){notify(error.message||t('resumeUnavailable'),true);}return;}
  if(button.hasAttribute('data-history-open')){try{const report=await openLegacyReport(button.dataset.historyOpen);setReport(report,{label:t('historySaved')});setView('report');}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-history-whole')){try{await recheckScan(scanOf(await openLegacyReport(button.dataset.historyWhole)),{wholeSite:true});}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-history-recheck')){try{await recheckScan(scanOf(await openLegacyReport(button.dataset.historyRecheck)));}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-recheck-whole')){if(currentScan())await recheckScan(currentScan(),{wholeSite:true});return;}
  if(button.hasAttribute('data-recheck-current')){if(currentScan())await recheckScan(currentScan());return;}
  if(button.hasAttribute('data-load-example')){if(await loadExample())setView('report');return;}
  if(button.hasAttribute('data-import')){openImport();return;}
  if(button.hasAttribute('data-copy-command')){await copyText(START_COMMAND);return;}
  if(button.hasAttribute('data-export')){await exportReport(button.dataset.export);return;}
  if(button.hasAttribute('data-table-page')){state.tablePage=Number(button.dataset.tablePage);state.selectedKey=null;renderResults();$('#report-workbench').scrollIntoView({behavior:'smooth',block:'start'});return;}
  if(button.hasAttribute('data-show-discovery')){state.explorer='pages';state.pageFilter=button.dataset.showDiscovery;state.query='';state.tablePage=1;renderWorkbench();$('#report-workbench').scrollIntoView({behavior:'smooth',block:'start'});return;}
  if(button.hasAttribute('data-page-filter')){state.pageFilter=button.dataset.pageFilter;state.tablePage=1;renderWorkbench();return;}
  if(button.hasAttribute('data-copy-coverage')){if(currentScan())await copyText(coverageDiagnosticsMarkdown());return;}
  if(button.hasAttribute('data-filter')){state.filter=button.dataset.filter;state.selectedKey=null;state.tablePage=1;renderWorkbench();return;}
  if(button.hasAttribute('data-category')){state.category=button.dataset.category;state.selectedKey=null;state.tablePage=1;renderWorkbench();return;}
  if(button.hasAttribute('data-seo-issues')){state.explorer='issues';state.filter=state.report.kind==='comparison'?'current':'all';state.category='all';state.query=button.dataset.seoIssues;state.selectedKey=null;state.tablePage=1;renderWorkbench();$('#report-workbench').scrollIntoView({behavior:'smooth',block:'start'});return;}
  if(button.hasAttribute('data-explorer')){if(button.dataset.explorer==='improvements'){await openImprovements();return;}if(state.explorer==='improvements'){cancelImprovements();state.explorer=button.dataset.explorer;state.reportNeedsRender=false;renderReport();}if(button.dataset.explorer==='crawlDetails'){await openCrawlDetails();return;}if(button.dataset.explorer==='coverage'){await openCoverage();return;}state.explorer=button.dataset.explorer;state.query='';state.tablePage=1;renderWorkbench();return;}
  if(button.hasAttribute('data-issue-key')){state.selectedKey=button.dataset.issueKey;renderResults();return;}
  if(button.hasAttribute('data-copy-url')){await copyText(button.dataset.copyUrl);return;}
  if(button.hasAttribute('data-copy-brief')){const entry=(state.explorer==='improvements'?state.improvements?.entries||[]:entriesForFilter()).find(e=>e.key===button.dataset.copyBrief);if(entry)await copyText(fixBrief(entry));return;}
  if(button.hasAttribute('data-crawl-details')){await openCrawlDetails(button.dataset.crawlDetails);return;}
  if(button.hasAttribute('data-crawl-inventory')){await openCrawlDetails();return;}
  if(button.hasAttribute('data-crawl-filter')){if(['all','audited','unvisited','unavailable','outside','unknown'].includes(button.dataset.crawlFilter)){state.crawlFilter=button.dataset.crawlFilter;state.tablePage=1;renderResults();}return;}
  if(button.hasAttribute('data-crawl-url')){if(state.crawlFocusedRow)state.crawlFocusedRow=focusedCrawlRow(button.dataset.crawlUrl);state.crawlUrl=button.dataset.crawlUrl;renderResults();$('#crawl-url-detail')?.scrollIntoView({behavior:'smooth',block:'start'});return;}
  if(button.hasAttribute('data-crawl-copy')){const row=state.crawlFocusedRow?.url===button.dataset.crawlCopy?state.crawlFocusedRow:crawlViewModel().indexed.get(button.dataset.crawlCopy);if(row)await copyText(crawlUrlMarkdown(row));return;}
  if(button.hasAttribute('data-open-coverage')){await openCoverage();return;}
  if(button.hasAttribute('data-coverage-filter')){await openCoverage({filter:button.dataset.coverageFilter});return;}
  if(button.hasAttribute('data-coverage-settings')){prepareCoverageSettings();return;}
  if(button.hasAttribute('data-coverage-recheck')){try{await recheckCoverageUrl(button.dataset.coverageRecheck);}catch(error){notify(error.message,true);}return;}
  if(button.hasAttribute('data-coverage-copy')){const model=coverageModel(),row=[...model.rows,...model.auxiliary].find(item=>item.url===button.dataset.coverageCopy&&(item.kind||'page')===button.dataset.coverageKind);if(row)await copyText(coverageBrief(row));return;}
  if(button.hasAttribute('data-reload-example')){await loadExample();return;}
  if(button.hasAttribute('data-cancel')){await cancelScan();return;}
});
document.addEventListener('input',event=>{
  if(event.target.id==='report-search'){state.query=event.target.value;state.tablePage=1;if(state.explorer==='improvements'){cancelImprovements();state.improvements.offset=0;state.improvements.loading=true;renderImprovementResults();state.improvementsSearchTimer=setTimeout(()=>renderImprovements(),150);}else{clearTimeout(state.searchTimer);state.searchTimer=setTimeout(renderResults,150);}}
  if(event.target.id==='current-url'){state.forcedBaseline=null;if(state.inheritedBasePath&&$('#base-path').value===state.inheritedBasePath)$('#base-path').value='';state.inheritedBasePath=null;updatePreviousBaseline();updateScanBudget();}
  if(['max-pages','max-checks','base-path'].includes(event.target.id)){state.inheritedBasePath=null;selectScanPreset('custom');}
  if(event.target.id==='baseline-url'){if(event.target.value.trim())$('#auto-continue').checked=false;updatePreviousBaseline();updateScanBudget();}
});
document.addEventListener('change',event=>{
  if(event.target.hasAttribute?.('data-select-history')){toggleHistorySelection(event.target.dataset.selectHistory,event.target.dataset.historyId,event.target.checked);return;}
  if(event.target.name==='scan-preset')selectScanPreset(event.target.value);
  if(event.target.id==='discover-sitemaps')selectScanPreset('custom');
  if(event.target.id==='auto-continue'){if(event.target.checked){$('#baseline-url').value='';$('#use-loaded-baseline').checked=false;$('#use-previous-baseline').checked=false;updateBaselineControl();}updateScanBudget();}
  if(['use-loaded-baseline','use-previous-baseline'].includes(event.target.id)&&event.target.checked){$('#auto-continue').checked=false;updateScanBudget();}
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
  if(state.modeDetection)return state.modeDetection;
  state.connectionState='connecting';renderMode();
  state.modeDetection=(async()=>{
    let connected=false,viewer=false;
    // A slow or temporarily unavailable status response is not proof that a
    // hosted/local scanner is a read-only viewer. Keep an explicit retry path.
    for(let attempt=0;attempt<2;attempt++){
      const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),5000);
      try{
        const response=await fetch('./api/status',{signal:controller.signal,cache:'no-store'});
        if(response.ok&&response.headers.get('content-type')?.includes('application/json')){
          const result=await response.json();
          if(result.mode==='hosted'||result.mode==='local'&&typeof result.token==='string'){
            state.mode=result.mode;state.token=result.token||null;
            if(typeof result.version==='string'&&result.version)$('#version-label').textContent=result.version;
            for(const [key,id] of [['maxPages','max-pages'],['maxChecks','max-checks']]){const limit=result.limits?.[key];if(Number.isInteger(limit)&&limit>0){$(`#${id}`).max=String(limit);$(`#${id}`).value=String(Math.min(Number($(`#${id}`).value),limit));}}
            connected=true;break;
          }
        }else if([404,405].includes(response.status)||response.ok){viewer=true;break;}
      }catch{}finally{clearTimeout(timeout);}
    }
    if(connected){state.connectionState='connected';state.resumeConnectionSession=null;}
    else{state.mode='static';state.token=null;state.connectionState=viewer?'viewer':'unavailable';}
    renderMode();updateScanBudget();if(state.report)renderReport();return connected;
  })();
  try{return await state.modeDetection;}finally{state.modeDetection=null;}
}
searchEvidence = mountGscPanel($('#gsc-panel'), {t, getScan:currentScan, getLanguage:()=>state.lang});
translateStatic();setView(location.hash==='#report'?'report':'scan');renderEmptyReport();
await Promise.allSettled([detectLocalMode(),loadHistory()]);
if(location.hash==='#example'){await loadExample({showError:false});setView('report');}else await restoreSession();
