// Pure coverage explanations shared by the app and portable/CLI reports.
// A response code is evidence of what happened, not proof of its root cause.
const pick = (lang, en, ja) => lang === 'ja' ? ja : en;
const labels = {
  group: {
    pending: ['Waiting for inspection', '検査の続き待ち'],
    review: ['Check or action needed', '確認・対応が必要'],
    outside: ['Outside HTML inspection', 'HTML検査の対象外'],
    unknown: ['Reason needs investigation', '理由を要確認'],
    audited: ['HTML and SEO inspected', 'HTML・SEO確認済み'],
  },
  owner: {
    you: ['PageGate user', 'PageGateを使う人'],
    site: ['Website administrator', 'サイト管理者'],
    tool: ['PageGate operator', 'PageGate側'],
    none: ['No site change needed', 'サイトの修正は不要'],
    unknown: ['Review the recorded evidence', '記録を確認'],
  },
  action: {
    resume: ['Resume remaining inspection', '続きから再開'],
    restore: ['Restore omitted URLs and inspect', '省いたURLを戻して検査'],
    retry: ['Inspect this URL again', 'このURLを再検査'],
    settings: ['Review scan settings', '検査設定を確認'],
    site: ['Check the website setting', 'サイト側を確認'],
    none: ['No change required', '変更不要'],
    investigate: ['Review this URL and evidence', 'URLと記録を確認'],
  },
};

function result(id, group, owner, action, lang, title, reason, nextStep, evidence) {
  const terms = (type, value) => pick(lang, ...labels[type][value]);
  const parts = [];
  if (evidence.status != null) parts.push(`HTTP ${evidence.status}`);
  if (evidence.contentType) parts.push(`Content-Type: ${evidence.contentType}`);
  if (evidence.reason) parts.push(`${pick(lang, 'Recorded reason', '記録された理由')}: ${evidence.reason}`);
  if (evidence.finalUrl) parts.push(`${pick(lang, 'Final URL', '最終URL')}: ${evidence.finalUrl}`);
  return { id, group, groupLabel: terms('group', group), title: pick(lang, ...title), reason: pick(lang, ...reason), nextStep: pick(lang, ...nextStep), owner, ownerLabel: terms('owner', owner), action, actionLabel: terms('action', action), evidence, evidenceText: parts.join(' · ') || pick(lang, 'No HTTP response or detailed reason was recorded.', 'HTTP応答や詳しい理由が記録されていません。') };
}

/** Explain one discovered, pending, processed, excluded, or sitemap URL. */
export function diagnoseCoverage(row, { check = null, page = null, lang = 'en', kind = 'page' } = {}) {
  row ||= {};
  const linkOnly = row.reason === 'inspection-link-only' && row.state === 'checked-resource';
  const raw = String(linkOnly && check?.reason ? check.reason : row.reason ?? page?.reason ?? check?.reason ?? '');
  // Preserve older sitemap wrappers as evidence, but diagnose their inner reason.
  const sitemapPrefix = /^(?:sitemap-fetch-failed:\s*)+/i;
  const normalizedReason = raw.replace(sitemapPrefix, '');
  if (sitemapPrefix.test(raw)) kind = 'sitemap';
  const code = normalizedReason.toLowerCase();
  const recordedStatus = check?.status ?? row.status ?? page?.status;
  const fromReason = /^http-(\d{3})$/.exec(code);
  const status = Number.isInteger(recordedStatus) && recordedStatus > 0 ? recordedStatus : fromReason ? Number(fromReason[1]) : null;
  const contentType = check?.contentType ?? row.contentType ?? page?.contentType ?? null;
  const aliasUrl = /^audited as (https?:\/\/\S+)$/i.exec(normalizedReason)?.[1];
  const finalUrl = check?.finalUrl ?? row.finalUrl ?? page?.finalUrl ?? aliasUrl ?? null;
  const evidence = { reason: raw || null, status, contentType, finalUrl: finalUrl && finalUrl !== row.url ? finalUrl : null };
  const make = (id, group, owner, action, title, reason, nextStep) => result(id, group, owner, action, lang, title, reason, nextStep, evidence);
  const resume = ['Use Resume remaining pages. If this old report has no resume record, start a new inspection from this URL.', '「続きから再開」で残りを調べます。再開用の記録がない古い結果は、このURLから検査し直してください。'];

  if (code === 'url-growth-held') return make('url-growth-held', 'review', 'site', 'investigate', ['Further crawling held after URL growth was reproduced', 'URLが増える経路の追加巡回を保留しています'], ['An actual served-link chain reproduced recurring history-copy URL generation. This URL remains pending and has not received an individual HTML or SEO inspection.', '実際のHTMLリンクをたどって、移動履歴を重ねるURLの生成を再現しました。このURLは検査待ちに残り、個別のHTML・SEOは未検査です。'], ['Review the saved cause and link evidence. Other eligible URLs continue normally. Use the explicit one-batch held-URL check for additional inspection; normal resume keeps the hold.', '保存した原因とリンクの証拠を確認してください。ほかのURLは通常どおり検査します。追加確認には「保留したURLを1回分だけ調べる」を使います。通常の再開では保留を維持します。']);
  if (code === 'inspection-not-selected' || row.state === 'not-selected') return make('inspection-not-selected', 'review', 'tool', 'restore', ['The earlier version omitted this URL', '旧版で検査から省かれていました'], ['The earlier version selected representatives by URL format and did not fetch this URL individually. Its HTML, SEO and response remain uninspected.', '旧版がURLの形式を理由に、このURLの個別取得を省いていました。HTML・SEO・応答は未検査です。'], ['Restore the omitted URLs to the pending queue. Completed page inspections and saved findings are retained. A representative result cannot establish the content or response of this individual URL.', '「省いたURLを戻して検査」で、未検査のURLを検査待ちへ戻します。検査済みのページと保存した指摘は引き継ぎます。代表の結果だけでは、このURLの内容や応答は分かりません。']);
  if (linkOnly && code === 'inspection-link-only' && (status === null || status >= 200 && status < 300)) return make('inspection-link-only', 'review', 'tool', 'restore', ['The earlier version checked only the response', '旧版は通信だけを確認し、HTML・SEOを省いていました'], ['The earlier version checked this linked destination without reading its HTML or inspecting its SEO settings. Its saved response is not an HTML or SEO audit.', '旧版はリンク先の応答だけを確認し、HTMLの解析とSEOの検査を省いていました。保存した応答はHTML・SEOの検査結果ではありません。'], ['Restore this unfinished HTML inspection with the omitted URLs. Review the existing response and any link findings; HTTP success is not an SEO pass.', '「省いたURLを戻して検査」で、HTML・SEOの検査を続けます。保存済みのHTTP応答とリンクの指摘も確認してください。通信成功はSEOの合格を意味しません。']);
  if (row.state === 'audited') return make('audited', 'audited', 'none', 'none', ['HTML and SEO inspected', 'HTML・SEOを確認済み'], ['The returned HTML was read and its supported SEO settings were checked.', '取得したHTMLを読み、このツールが対応するSEOの設定を確認しました。'], ['Review any findings listed for this page. This status alone does not mean the page has no issues.', 'このページに付いた指摘を確認してください。「確認済み」だけで問題がないと判断する表示ではありません。']);
  if (row.state === 'checked-resource' && !linkOnly) return make('checked-resource', 'outside', 'unknown', 'investigate', ['Resource HTTP check completed', 'ファイルなどのURLの通信を確認済み'], ['This URL was checked as a resource. Its HTTP response was checked, but its HTML was not parsed and its SEO settings were not inspected. This role does not establish the response content type.', '画像やスクリプトなどのURLとして通信を確認しました。HTMLの解析やSEOの検査はしていません。この扱いだけでは、実際に返された内容の種類は分かりません。'], ['Review the recorded response and any link or asset findings. A resource can return HTML instead of the expected file; HTTP success alone does not establish that it works correctly.', '通信結果と、リンク・ファイルに付いた指摘を確認してください。本来のファイルの代わりにHTMLが返る場合もあり、HTTP成功だけでは正常に使えるとは判断できません。']);
  if (row.state === 'redirect-alias' || code === 'redirect-alias' || code.startsWith('audited as ')) return make('redirect-alias', 'outside', 'none', 'none', ['The redirected page was already inspected', '転送先のページは確認済み'], ['This URL leads to a final page already inspected in the saved crawl.', 'このURLの転送先は、保存済みの巡回ですでに検査しています。'], ['No second HTML inspection is needed. Review the final URL if the redirect destination is unexpected.', '同じページを重ねて検査する必要はありません。転送先が意図と違う場合だけ、最終URLを確認してください。']);

  // A missing fallback sitemap is optional; a missing explicitly declared one
  // needs a different remedy. Do not call every /sitemap.xml 404 a site defect.
  if (kind === 'sitemap' && row.source === 'default' && (row.state === 'missing' || code === 'not-sitemap' || status === 404 || status === 410)) return make('optional-sitemap-missing', 'outside', 'none', 'none', ['No sitemap at the default location', '標準の場所にサイトマップがありません'], ['The optional default sitemap location did not provide a sitemap. Other discovered links can still be inspected.', '標準のサイトマップURLではサイトマップを取得できませんでした。内部リンクから見つかるページの検査は続けられます。'], ['If a sitemap is published elsewhere, list its actual URL in robots.txt. A missing optional default alone does not require a page repair.', '別の場所でサイトマップを公開している場合は、robots.txtのSitemap行に正しいURLを記載します。標準の場所にないだけなら、ページの修正は不要です。']);

  if (code.startsWith('robots-unavailable')) {
    const detail = normalizedReason.includes(':') ? normalizedReason.slice(normalizedReason.indexOf(':') + 1) : '';
    return make(`robots-unavailable${detail ? `:${detail}` : ''}`, 'review', 'site', 'site', ['robots.txt could not be checked', 'robots.txtを確認できませんでした'], [
      `The robots.txt request did not finish successfully${detail ? ` (${detail})` : ''}, so this page was not fetched under the crawl policy.`,
      `robots.txtの取得を完了できなかったため、このページへのアクセスを保留しました${detail ? `（記録：${detail}）` : ''}。`,
    ], ['Ask the site administrator to check the robots.txt URL and its response. After it is reachable, inspect the affected URL again; preserve intentional crawl rules.', 'サイト管理者がrobots.txtのURLと応答を確認し、読める状態にしてから対象URLを再検査してください。意図した巡回ルールは維持します。']);
  }
  if (code === 'robots-disallowed') return make(code, 'review', 'site', 'site', ['The site disallows this crawl', 'サイトの巡回ルールで除外されました'], ['The applicable robots.txt rule disallowed PageGate from fetching this URL. Its HTML was not inspected.', 'robots.txtの該当ルールで、このURLへのPageGateのアクセスが許可されていません。HTMLは未検査です。'], ['Check whether excluding this URL is intentional. Leave deliberate exclusions unchanged; if it should be crawlable, ask the site administrator to correct the relevant rule and inspect it again.', 'このURLを除外する意図があるか確認します。意図した除外はそのままにし、巡回させたいページならサイト管理者が該当ルールを確認・修正して再検査してください。']);

  const pending = {
    'checkpoint-save': [['Saving pending-URL classification', '検査待ちの分類を保存して継続します'], ['This batch saves changes to a large existing queue. Every pending URL is retained for the next batch.', '大量の検査待ちURLの分類結果を、今回分として保存します。残りのURLはすべて次の回へ引き継ぎます。']],
    cancelled: [['Inspection was stopped', '途中で検査を止めました'], ['The crawl stopped before this URL was fully inspected.', '検査を止めた時点で、このURLの確認が終わっていませんでした。']],
    'page-limit': [['This batch reached its page limit', '今回のページ数の上限に達しました'], ['This URL was found, but the current batch had no remaining page slots.', 'URLは見つかっていますが、今回分のページ数の上限に達したため、HTMLをまだ読んでいません。']],
    'check-limit': [['This batch reached its request limit', '今回のURL確認の上限に達しました'], ['This URL could not be fully inspected within the batch request budget.', '今回分のURL確認の上限に達し、このURLの検査が終わっていません。']],
    'not-visited': [['This URL has not been inspected yet', 'このURLはまだ検査していません'], ['The URL is in the remaining queue. No completed HTML inspection is recorded for it.', '検査待ちの一覧に入っています。このURLのHTML検査は、まだ完了していません。']],
    'sitemap-document-limit': [['Sitemap discovery paused at its document limit', 'サイトマップの読取数の上限に達しました'], ['The current batch stopped reading sitemap documents at its configured limit.', '今回分で読み込めるサイトマップの数に達し、残りの読取を保留しました。']],
    'sitemap-url-limit': [['Sitemap discovery paused at its URL limit', 'サイトマップから見つけるURL数の上限に達しました'], ['The current batch reached its limit for newly discovered sitemap URLs.', '今回分で新しく見つけられるURLの数に達し、残りの発見処理を保留しました。']],
  };
  if (row.state === 'unvisited' && row.role === 'resource') {
    const stops = {
      cancelled: ['The inspection was stopped before this resource check finished. ', 'このURLの通信確認が終わる前に検査を中断しました。'],
      'check-limit': ['The batch reached its URL-check limit. ', '今回分のURL確認の上限に達しました。'],
      'page-limit': ['The batch stopped at its page limit, leaving this resource check queued. ', '今回分のページ数の上限で区切り、このURLの通信確認が残っています。'],
      'reference-limit': ['The batch reached its saved-evidence limit. ', '今回保存できる検査情報の上限に達しました。'],
      'report-size-limit': ['The batch reached its saved-evidence limit. ', '今回保存できる検査情報の上限に達しました。'],
    };
    const stop = Object.hasOwn(stops, code) ? stops[code] : ['', ''];
    return make(`pending-resource${code ? `:${code}` : ''}`, 'pending', 'you', 'resume', ['Resource URL awaiting an HTTP check', 'ファイルなどのURLの通信確認待ち'], [stop[0] + 'This URL is queued as a resource for an HTTP response check, not for HTML parsing or SEO inspection.', stop[1] + '画像やスクリプトなどのURLとして、通信結果を確認する予定です。HTMLの解析やSEOの検査を待っているURLではありません。'], ['Resume the saved crawl to check this resource response. Review any link or asset findings after the check completes.', '保存した続きから再開して、このURLの通信結果を確認します。完了したら、リンク・ファイルに付いた指摘を確認してください。']);
  }
  if (Object.hasOwn(pending, code)) return make(code, 'pending', 'you', 'resume', ...pending[code], resume);
  if (code === 'reference-limit' || code === 'report-size-limit') {
    if (row.state === 'unvisited' || row.state === 'skipped') return make(code, 'pending', 'you', 'resume', ['The batch reached its evidence limit', '今回保存できる検査情報の上限に達しました'], ['The batch paused to keep saved evidence within its size limit. This URL remains queued.', '保存する検査情報が今回分の上限に達したため区切りました。このURLは検査待ちに残っています。'], resume);
    return make(`${code}:single-page`, 'review', 'you', 'settings', ['This page exceeds the tool’s evidence limit', 'このページの情報量が検査上限を超えています'], ['A single page contains more link or HTML evidence than PageGate can retain safely. Repeating the same scan alone will not complete it.', '1ページだけで、PageGateが保存できるリンクやHTMLの情報量の上限を超えています。同じ条件の再実行だけでは完了しません。'], ['Inspect a narrower page or use a tool that supports its size. If the page is unusually large, the site administrator can review whether its link list or generated markup should be divided.', '対象を絞ったページを検査するか、その規模に対応した方法で確認してください。ページが過大なら、サイト管理者がリンク一覧や生成HTMLを分割できるか検討します。']);
  }

  if (status === 404 || status === 410) return make(`http-${status}`, 'review', 'site', 'site', [kind === 'sitemap' ? 'The declared sitemap was not found' : 'The URL returned a missing-page response', kind === 'sitemap' ? '指定されたサイトマップが見つかりません' : 'URLが「見つからない」と応答しました'], [`The server returned HTTP ${status}; no usable page was received from this URL.`, `サーバーがHTTP ${status}を返し、このURLのページを取得できませんでした。`], kind === 'sitemap' ? ['Correct the sitemap URL declared in robots.txt or its parent sitemap index, or restore that sitemap, then run discovery again.', 'robots.txtのSitemap行や親サイトマップに記載されたURLを直すか、サイトマップを復旧して再検査してください。'] : ['Open the URL and check its referring link or sitemap entry. Restore the intended page, correct the link, or remove an intentionally retired URL from the sitemap.', 'URLと、そのURLを書いたリンク元・サイトマップを確認してください。必要なページなら復旧し、URLの誤りならリンクを直し、廃止したページならサイトマップなどの記載を整理します。']);
  if (status != null && status >= 500) return make(`http-${status}`, 'review', 'site', 'site', ['The server returned an error', 'サーバーがエラーを返しました'], [`HTTP ${status} was recorded. The response alone does not identify which server component failed.`, `HTTP ${status}を記録しました。この応答だけでは、サーバーのどの部分が原因かまでは分かりません。`], ['Ask the site administrator to inspect application/server logs for this URL and time. After recovery, inspect the URL again.', 'サイト管理者が、このURLと検査時刻のアプリ・サーバーログを確認してください。復旧後に、このURLを再検査します。']);
  if (status === 401 || status === 403) return make(`http-${status}`, 'review', 'site', 'site', [status === 401 ? 'Authentication was required' : 'Access was refused', status === 401 ? '認証が必要な応答でした' : 'アクセスを拒否されました'], [`The server returned HTTP ${status}. This does not establish that the page is missing or identify the exact access rule.`, `サーバーがHTTP ${status}を返しました。ページが存在しないという判定ではなく、どのアクセス設定が原因かも、この応答だけでは確定できません。`], ['Open the URL in a normal browser. If it is intended to be public, ask the site administrator to review access logs and publication settings. Login-only content needs an authorized inspection method.', '通常のブラウザーでURLを開き、公開ページか確認します。公開する予定のページならサイト管理者がアクセスログと公開設定を確認してください。ログイン内のページは、許可された方法で別途検査します。']);
  if (status === 429) return make('http-429', 'review', 'you', 'retry', ['The server limited requests', 'アクセス回数を制限されました'], ['The server returned HTTP 429 and did not provide a usable response for this check.', 'サーバーがHTTP 429を返し、この検査で使える応答を取得できませんでした。'], ['Wait before retrying and reduce the inspection scope or request rate where available. Ask the site administrator about the allowed crawl rate; do not repeat requests immediately.', '少し時間を空けてから、検査対象や同時アクセス数を小さくして再検査してください。必要ならサイト管理者に許容する巡回頻度を確認します。すぐに連続して再実行しないでください。']);

  if (row.state === 'not-html' || code === 'not-html' || code === 'non-html') return make('non-html', 'outside', 'none', 'none', ['This is not an HTML page', 'HTMLページではありません'], [contentType ? `The response type was ${contentType}, so HTML/SEO checks do not apply.` : 'The response was not recognized as HTML, so it was not included in HTML/SEO checks.', contentType ? `応答の種類は${contentType}です。HTMLページではないため、HTML・SEOの検査対象から外しました。` : 'HTMLとして読める応答ではなかったため、HTML・SEOの検査対象から外しました。'], ['No page repair is needed for an intentional image, PDF, script, or download. If this should be a web page, check its URL and Content-Type with the site administrator.', '画像・PDF・スクリプトなどが意図どおりに返っているなら修正不要です。Webページのはずなら、URLとContent-Typeの設定をサイト管理者に確認してください。']);

  const known = {
    'no-response': ['review', 'you', 'retry', ['No usable response was recorded', '使える応答を記録できませんでした'], ['No usable response is stored for this request. The record does not identify why it failed.', 'このリクエストには使える応答が保存されていません。失敗した根本原因までは記録されていません。'], ['Check the URL in a normal browser and inspect it again later. If it repeats, preserve the report and ask the site or tool administrator to check the request logs.', '通常のブラウザーでURLを開き、時間を空けて再検査してください。繰り返す場合は記録を残し、サイトまたはツールの管理者に通信ログの確認を依頼します。']],
    'outside-path': ['outside', 'you', 'settings', ['Outside the selected folder', '指定したフォルダーの外です'], ['This URL is outside the configured crawl path, so it was excluded deliberately.', '指定した巡回フォルダーの外にあるため、今回の検査対象から外しました。'], ['If this page should be included, widen the crawl path or start a whole-site scan. Otherwise no website change is needed.', 'このページも調べたい場合は、巡回フォルダーを広げるか「サイト全体」で検査します。範囲外にする意図があるなら、サイトの修正は不要です。']],
    'outside-origin': ['outside', 'you', 'settings', ['A different website origin', '別のサイトのURLです'], ['The URL uses a different origin from the selected crawl. Subdomains also count as different origins.', '選んだ巡回先とは別のサイトのURLです。別のサブドメインも別サイトとして扱います。'], ['Inspect the other website separately if needed. If the URL is an accidental sitemap entry, ask the site administrator to correct that entry.', '必要なら、そのサイトを別の検査として調べてください。サイトマップへの誤記なら、サイト管理者が記載を修正します。']],
    'redirect-outside-scope': ['outside', 'you', 'settings', ['The redirect leaves the scan scope', '転送先が検査範囲の外です'], ['The URL redirected to a page outside the selected origin or folder, so its HTML was not inspected in this crawl.', '転送先が指定したサイトやフォルダーの外にあるため、この巡回では転送先のHTMLを検査していません。'], ['Review the final URL. If intentional, inspect that destination separately or choose an appropriate scope; if unintended, ask the site administrator to correct the redirect.', '最終URLを確認してください。意図した転送なら転送先を別途検査し、意図と違う場合はサイト管理者が転送設定を修正します。']],
    'sitemap-redirect-outside-origin': ['outside', 'site', 'site', ['The sitemap redirects to another website', 'サイトマップが別のサイトへ転送されます'], ['The sitemap request crossed the selected website origin, so PageGate did not follow it.', 'サイトマップの転送先が今回のサイトと異なるため、転送先を読み込んでいません。'], ['Ask the site administrator to check the declared sitemap URL and redirect destination. Inspect a deliberately separate website independently.', 'サイト管理者が、指定したサイトマップURLと転送先を確認してください。意図した別サイトなら、別の検査として調べます。']],
    'external-not-checked': ['outside', 'you', 'settings', ['External URL checks were not selected', '外部URLの検査を選んでいません'], ['This is an external destination and external checks were disabled for this scan.', '外部サイトのリンク先で、今回の設定では外部URLを検査していません。'], ['Enable external destination checks for a new inspection if you need this response checked. This setting does not crawl the external website.', '応答を確認したい場合は「外部サイトのリンク先も検査する」を選んで再検査します。外部サイト全体を巡回する設定ではありません。']],
    timeout: ['review', 'you', 'retry', ['The response timed out', '応答を待ちましたが時間切れになりました'], ['The response did not complete before the configured deadline. This does not prove the page is broken.', '設定した待ち時間内に応答が終わりませんでした。これだけでリンク切れとは判定できません。'], ['Open the URL, then retry after a short wait. If it repeatedly responds slowly, ask the site administrator to inspect the response time and server logs.', 'URLを開けるか確認し、時間を空けて再検査してください。繰り返し遅い場合は、サイト管理者に応答時間とサーバーログの確認を依頼します。']],
    'dns-error': ['review', 'site', 'site', ['The hostname could not be resolved', 'ドメインの接続先を調べられませんでした'], ['The DNS lookup failed, so no HTTP response was received. The exact DNS or network cause is not recorded.', 'DNSでドメインの接続先を取得できず、HTTP応答を受け取れていません。DNS設定と通信経路のどちらが原因かまでは記録されていません。'], ['Check the domain spelling and whether it opens in a normal browser. If it remains unreachable, ask the domain administrator to check DNS, then inspect it again.', 'ドメインの綴りと、通常のブラウザーで開けるかを確認してください。開けない状態が続く場合は、管理者がDNS設定を確認してから再検査します。']],
    'connection-error': ['review', 'you', 'retry', ['The connection failed', '通信を完了できませんでした'], ['The connection failed without a usable HTTP response. The saved record does not distinguish a network, TLS, or server failure.', '使えるHTTP応答を受け取る前に通信が失敗しました。この記録では、回線・TLS・サーバーのどれが原因かは特定できません。'], ['Check the URL in a normal browser and retry later. If it keeps failing, ask the site administrator to inspect its availability and certificate; keep certificate validation enabled.', '通常のブラウザーでURLを開き、時間を空けて再検査してください。繰り返す場合は、サイト管理者が稼働状況と証明書を確認します。']],
    'body-limit': ['review', 'you', 'settings', ['The HTML or sitemap was larger than the read limit', 'HTML・サイトマップの読取上限を超えました'], ['Only part of the response was retained, so a complete inspection was not possible.', '応答が大きく、一部までしか読み込めませんでした。全体を確認できた結果ではありません。'], ['Review the response size. Use a supported larger read limit or split an unusually large page/sitemap; simply resuming with the same limit will not finish this URL.', '応答サイズを確認し、対応する読取上限で検査するか、過大なページ・サイトマップの分割を検討してください。同じ上限のまま再開しても、このURLは完了しません。']],
    'html-unavailable': ['review', 'site', 'site', ['The HTML could not be inspected', 'HTMLを検査できませんでした'], ['The response could not be retained or parsed as a complete HTML page. Check the recorded status and response type.', '応答を完全なHTMLとして取得・解析できませんでした。記録されたHTTP応答と種類を確認してください。'], ['Open the URL and review the returned HTML with the site administrator. Confirm that it returns the intended document, then inspect the URL again.', 'URLを開き、サイト管理者と返されるHTMLを確認してください。意図したページが返ることを確認してから再検査します。']],
    'invalid-url': ['review', 'site', 'site', ['The recorded URL is not usable', 'URLの記載を使えませんでした'], ['The discovered value was not a supported, valid HTTP or HTTPS URL.', '記載された値が、対応する有効なHTTP・HTTPSのURLではありませんでした。'], ['Correct the URL at its referring link or sitemap entry. Sitemap loc entries need a complete absolute URL, including https://.', 'リンク元やサイトマップの該当箇所を修正してください。サイトマップのlocには、https://から始まる完全なURLを記載します。']],
    'blocked-private-address': ['outside', 'you', 'settings', ['A private network destination was blocked', 'プライベートネットワークのURLを除外しました'], ['This address is not an allowed public destination for the selected scan mode.', 'この検査方法で許可された公開URLではないため、アクセスしていません。'], ['For your own local or internal site, use the local PageGate app with the explicitly authorized private-network option. For a public site, ask its administrator to review the URL and DNS.', '自分のlocalhost・社内サイトなら、ローカル版で対象を確認して検査してください。公開サイトのはずなら、管理者にURLとDNSの確認を依頼します。']],
    'blocked-self-address': ['outside', 'you', 'settings', ['The scanner service itself is excluded', '検査サービス自身のURLを除外しました'], ['The hosted scanner does not fetch its own service address.', 'オンライン検査サービス自身のアドレスにはアクセスしない設定です。'], ['Check that you entered the website you intended to inspect. Use an authorized local inspection for a service that the hosted scanner cannot fetch.', '調べたいサイトのURLを入力しているか確認してください。オンライン版が取得できない対象は、許可されたローカル環境で確認します。']],
    'unsupported-port': ['outside', 'you', 'settings', ['The hosted scanner does not support this port', 'オンライン版ではこのポートを検査できません'], ['The target uses a port outside the hosted scanner’s supported web ports.', 'オンライン版が対応するWeb用ポート以外を使っているため、取得していません。'], ['Use the intended public website URL. For your own service on a different port, use an authorized local inspection.', '公開用の正しいURLを指定してください。自分の別ポートのサービスなら、許可されたローカル環境で検査します。']],
    'service-unavailable': ['review', 'tool', 'retry', ['The online inspection service did not respond', 'オンライン検査側の応答を取得できませんでした'], ['PageGate did not receive a usable service response. This is not an observed error response from the inspected website.', 'PageGateの検査サービスから使える応答を受け取れませんでした。調査先サイトがエラーを返したと確認した結果ではありません。'], ['Check the scanner connection and retry later, or use the local app. Keep this URL unverified until an actual website response is recorded.', '検査機能への接続を確認して時間を空けて再検査するか、ローカル版で確認してください。調査先の応答を取得するまで未確認として扱います。']],
    'internal-error': ['review', 'tool', 'investigate', ['PageGate could not finish processing this URL', 'PageGateの処理を完了できませんでした'], ['The scanner recorded an internal processing error. The website’s condition cannot be inferred from it.', '検査ツール内の処理エラーを記録しました。この情報からサイト側の状態を判断することはできません。'], ['Save the report and retry with the latest PageGate version. If it repeats, report the URL and recorded reason to the tool maintainer.', 'レポートを保存し、最新版で再検査してください。繰り返す場合は、対象URLと記録された理由をツールの管理者へ伝えてください。']],
    'unsupported-content-encoding': ['review', 'site', 'site', ['The response compression was not supported', '応答の圧縮形式を読み取れませんでした'], ['The server returned a Content-Encoding that this scanner could not decode.', 'この検査ツールが展開できないContent-Encodingの応答でした。'], ['Ask the site administrator to verify the Content-Encoding header and the actual response compression, then inspect the URL again with a compatible client.', 'サイト管理者がContent-Encodingヘッダーと実際の圧縮形式を確認し、対応する方法で再検査してください。']],
  };
  if (Object.hasOwn(known, code)) return make(code, ...known[code]);

  if (code.startsWith('redirect-')) {
    const redirect = {
      'redirect-loop': [['Redirects return to an earlier URL', '転送が同じURLに戻っています'], ['A repeated URL was encountered in the redirect chain.', '転送先をたどる途中で、すでに訪れたURLに戻りました。'], ['Correct the redirect loop and link directly to the intended final URL.', 'サイト管理者が転送の循環を直し、リンク元を意図した最終URLに向けてください。']],
      'redirect-limit': [['There were too many redirects', '転送回数が検査上限を超えました'], ['The redirect chain exceeded the configured limit. A loop has not necessarily been proven.', '転送回数が設定上限を超えました。これだけで転送の循環が確定したわけではありません。'], ['Review the recorded redirect chain. Shorten unnecessary redirects and point links at the final page; adjust a supported limit only after checking the chain.', '記録された転送経路を確認し、不要な転送を減らして最終ページへ直接リンクしてください。上限の調整は転送経路を確認した上で行います。']],
      'redirect-missing-location': [['The redirect had no destination', '転送先の指定がありません'], ['The server returned a redirect response without a usable Location header.', '転送の応答に、使えるLocationヘッダーがありませんでした。'], ['Ask the site administrator to set the correct Location header or return the intended page.', 'サイト管理者が正しいLocationヘッダーを設定するか、意図したページを返すよう修正してください。']],
      'redirect-invalid-location': [['The redirect destination was invalid', '転送先のURLが不正です'], ['The Location header did not identify a supported HTTP or HTTPS destination.', 'Locationヘッダーの転送先が、対応するHTTP・HTTPSのURLではありませんでした。'], ['Ask the site administrator to correct the redirect destination and inspect it again.', 'サイト管理者が転送先URLを修正し、もう一度検査してください。']],
    }[code];
    if (redirect) return make(code, 'review', 'site', 'site', ...redirect);
  }
  const sitemapFormats = {
    'invalid-sitemap-xml': [['The sitemap XML could not be parsed', 'サイトマップのXMLを読めませんでした'], ['The XML is malformed or uses syntax outside this parser’s supported format.', 'XMLの構造が不正か、このツールが対応していない書き方を含んでいます。'], ['Validate the sitemap XML and inspect its tags and entities. Regenerate a standard sitemap if needed, then run discovery again.', 'サイト管理者がXMLのタグや特殊文字の記載を検証してください。必要なら標準形式のサイトマップを再生成し、再検査します。']],
    'invalid-sitemap-encoding': [['The sitemap was not valid UTF-8', 'サイトマップをUTF-8として読めませんでした'], ['The sitemap bytes could not be decoded as UTF-8.', 'サイトマップのデータをUTF-8として読み取れませんでした。'], ['Publish the sitemap in valid UTF-8, then inspect its URL again.', 'サイト管理者がサイトマップを正しいUTF-8で出力し直し、そのURLを再検査してください。']],
    'invalid-sitemap-gzip': [['The compressed sitemap could not be expanded', '圧縮されたサイトマップを展開できませんでした'], ['The gzip sitemap could not be decoded. Its generation or delivery needs checking.', 'gzip形式のサイトマップを展開できませんでした。生成されたファイルと配信されたデータの確認が必要です。'], ['Download and validate the gzip file. Regenerate it or publish an uncompressed XML sitemap, then correct any Sitemap declaration and inspect again.', 'サイト管理者がgzipファイルをダウンロードして展開できるか確認してください。再生成するかXMLで公開し、Sitemap行も合わせて再検査します。']],
    'invalid-sitemap-entries': [['Some sitemap URL entries were invalid', 'サイトマップに使えないURLの記載があります'], ['Some loc entries were empty, malformed, or unsupported; valid entries may still have been read.', 'locの記載の一部が空・形式不正・未対応で、URLとして使えませんでした。有効な記載は読み込めている場合があります。'], ['Review excluded entries in this report and repair their loc values. Use complete HTTP or HTTPS URLs and remove empty entries, then regenerate the sitemap.', 'このレポートの除外された記載を確認し、locをhttp://またはhttps://から始まる完全なURLに直してください。空の記載を整理し、サイトマップを再生成します。']],
    'not-sitemap': [['This URL did not return a sitemap', 'このURLからサイトマップが返りませんでした'], ['The response was not a supported sitemap urlset or sitemapindex document.', '応答が、対応するサイトマップのurlset・sitemapindex形式ではありませんでした。'], ['Check the URL in robots.txt or the parent sitemap. Point it at the actual XML sitemap, or make this URL return the intended sitemap.', 'robots.txtや親サイトマップに記載されたURLを確認してください。実際のXMLサイトマップへ直すか、このURLから正しいサイトマップを返すよう修正します。']],
  };
  if (Object.hasOwn(sitemapFormats, code)) return make(code, 'review', 'site', 'site', ...sitemapFormats[code]);
  if (code.startsWith('invalid-sitemap') || code === 'not-sitemap') return make(code, 'review', 'site', 'site', ['The sitemap could not be read', 'サイトマップを読み取れませんでした'], ['The response did not form a supported complete sitemap. The recorded reason identifies a format, encoding, compression, or URL-entry problem.', '対応する完全なサイトマップとして読めませんでした。形式・文字コード・圧縮・URLの記載について、下の記録を確認してください。'], ['Ask the site administrator to open the sitemap and correct the recorded XML, encoding, gzip, or loc-entry issue. Regenerate it if needed and run discovery again.', 'サイト管理者がサイトマップを開き、記録されたXML・文字コード・gzip・locの記載の問題を修正してください。必要なら再生成して検査し直します。']);
  if (status != null && (status < 200 || status >= 300)) return make(`http-${status}`, 'review', 'site', 'site', [`The server returned HTTP ${status}`, `HTTP ${status}の応答でした`], ['This response did not allow a complete HTML inspection. The status code alone does not establish the underlying cause.', 'この応答ではHTMLの検査を完了できませんでした。ステータス番号だけで根本原因を確定することはできません。'], ['Open the URL, check the response with the site administrator, and inspect it again after the intended page is available.', 'URLを開き、サイト管理者と応答内容を確認してください。意図したページが返る状態になってから再検査します。']);
  if (row.state === 'unvisited' && !raw) return make('not-visited', 'pending', 'you', 'resume', ['This URL has not been inspected yet', 'このURLはまだ検査していません'], ['The saved queue contains this URL, but no specific stopping reason or completed HTML inspection was recorded.', '検査待ちのURLです。個別に止まった理由や、完了したHTML検査の記録はありません。'], resume);
  if (kind === 'sitemap' && row.state === 'read' && !raw) return make('sitemap-read', 'audited', 'none', 'none', ['The sitemap was read', 'サイトマップを読み取り済みです'], ['The sitemap was read to discover URLs. This does not mean its listed pages have been inspected.', 'ページを探すためにサイトマップを読みました。記載された各ページの検査完了を意味するものではありません。'], ['Review the listed pages and any remaining queue.', '記載されたページと、残りの検査待ちURLを確認してください。']);
  return make(`unknown:${raw || row.state || 'missing'}`, 'unknown', 'unknown', 'investigate', ['The saved record does not identify the reason', 'この記録では理由を特定できません'], ['The report has no recognized explanation for why this URL was not inspected. No specific website repair can be justified from this record.', 'このURLを検査できなかった理由を、この記録から説明できません。根拠がないまま、サイト側の修正箇所を決めることはできません。'], ['Keep the original reason shown below, open the URL, and inspect it again with the current PageGate version. If it repeats, provide the report to the maintainer.', '下の元の理由を残し、URLを開けるか確認して最新版で再検査してください。繰り返す場合は、レポートをツールの管理者へ渡してください。']);
}

const urlKey = value => String(value ?? '').split('#', 1)[0];
function lookup(items, key) {
  if (items instanceof Map) return items;
  return new Map((Array.isArray(items) ? items : []).map(item => [urlKey(item?.[key]), item]));
}

/** Groups are disjoint, reason-specific, and retain no duplicate URL bodies. */
export function summarizeCoverage(rows, { checks = [], pages = [], lang = 'en', kind = 'page' } = {}) {
  const checkMap = lookup(checks, 'requestedUrl'), pageMap = lookup(pages, 'url');
  const counts = { pending: 0, review: 0, outside: 0, unknown: 0, audited: 0 }, grouped = new Map();
  let total = 0;
  for (const row of rows || []) {
    const key = urlKey(row?.url), diagnosis = diagnoseCoverage(row, { check: checkMap.get(key), page: pageMap.get(key), lang, kind });
    total++; counts[diagnosis.group]++;
    if (!grouped.has(diagnosis.id)) grouped.set(diagnosis.id, { ...diagnosis, count: 0 });
    grouped.get(diagnosis.id).count++;
  }
  const order = ['pending', 'review', 'outside', 'unknown', 'audited'];
  const groups = [...grouped.values()].sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || b.count - a.count || a.id.localeCompare(b.id));
  return { total, notAudited: total - counts.audited, counts, groups };
}
