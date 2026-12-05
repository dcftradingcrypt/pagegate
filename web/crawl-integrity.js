import { LEGACY_URL_LIMIT_WARNING, legacyUrlLossStatus, validateCrawlRecovery } from './crawl-recovery.js';

const rows = value => Array.isArray(value) ? value : [];
const format = { en: new Intl.NumberFormat('en-US'), ja: new Intl.NumberFormat('ja-JP') };
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

/** Read compact URL totals without loading or copying the saved URL ledger. */
export function crawlUrlCounts(progress = {}) {
  const counts = progress?.counts || {};
  const pending = count(counts.pending) ?? (Array.isArray(progress?.pending) ? progress.pending.length : null);
  let pendingResources = count(progress?.pendingResourceCount) ?? (Array.isArray(progress?.pendingResources) ? progress.pendingResources.length : null);
  if (pending !== null && pendingResources > pending) pendingResources = null;
  const checkedResources = count(progress?.checkedResourceCount) ?? count(counts.checkedResources) ?? (Array.isArray(progress?.checkedResources) ? progress.checkedResources.length : null);
  let held = count(progress?.heldPageCount) ?? (Array.isArray(progress?.heldPageUrls) ? progress.heldPageUrls.length : 0);
  if (pending !== null && held > pending - (pendingResources ?? 0)) held = null;
  let runnable = count(progress?.runnablePendingCount) ?? (pending !== null && held !== null ? pending - held : null);
  if (pending !== null && held !== null && runnable !== null && runnable + held !== pending) runnable = null;
  return {
    auditedHtmlUrls: count(counts.audited), knownUrls: count(counts.known), pendingUrls: pending,
    pendingPageUrls: pending !== null && pendingResources !== null ? pending - pendingResources : null,
    pendingResourceUrls: pendingResources, checkedResourceUrls: checkedResources,
    heldPageUrls: held, runnablePendingUrls: runnable,
    runnablePageUrls: runnable !== null && pendingResources !== null && runnable >= pendingResources ? runnable - pendingResources : null,
  };
}

/** Missing legacy breakdowns stay absent instead of becoming invented zeros. */
export function resourceProgressCounts(progress) {
  const counts = crawlUrlCounts(progress);
  return { pendingResourceCount: counts.pendingResourceUrls ?? undefined, checkedResourceCount: counts.checkedResourceUrls ?? undefined };
}

/** Preserve new hold metadata without inventing it for pre-hold reports. */
export function holdProgressCounts(progress) {
  if (progress?.heldPageCount === undefined && !Array.isArray(progress?.heldPageUrls) && progress?.urlGrowth === undefined) return {};
  const counts = crawlUrlCounts(progress);
  return {
    heldPageCount: counts.heldPageUrls ?? undefined,
    runnablePendingCount: counts.runnablePendingUrls ?? undefined,
    ...(progress?.growthExemptPageCount !== undefined || Array.isArray(progress?.growthExemptPageUrls)
      ? { growthExemptPageCount: count(progress?.growthExemptPageCount) ?? progress.growthExemptPageUrls?.length } : {}),
    ...(progress?.urlGrowth !== undefined ? { urlGrowth: progress.urlGrowth } : {}),
  };
}

/** A saved runner pause belongs to one batch, not to every later result. */
export function crawlStopReason(scan) {
  const saved = scan?.batchSession;
  if (!['url-growth-review', 'url-growth-held'].includes(saved?.stopReason)) return null;
  const progress = scan?.crawlProgress || scan?.continuation;
  return saved.sessionId === progress?.sessionId && saved.batch === progress?.batch ? saved.stopReason : null;
}

/** Older full checkpoints store these terminal states without a small total. */
export function unavailablePageCount(progress) {
  if (Number.isSafeInteger(progress?.unavailable) && progress.unavailable >= 0) return progress.unavailable;
  if (!Array.isArray(progress?.processedOther)) return null;
  let count = 0;
  for (const item of progress.processedOther) if (item?.state === 'unavailable') count++;
  return count;
}

/** Describe missing discovery records without reconstructing the URL ledger. */
export function crawlIntegrity(scan = {}, session = null, { lang = 'en' } = {}) {
  const t = (en, ja) => lang === 'ja' ? ja : en;
  const number = value => format[lang === 'ja' ? 'ja' : 'en'].format(value || 0);
  const selectedId = session?.sessionId || session?.id, scannedId = (scan?.continuation || scan?.crawlProgress)?.sessionId;
  if (selectedId && (scannedId !== selectedId || session.startUrl && scan?.startUrl && session.startUrl !== scan.startUrl)) scan = {};
  const observed = scan?.continuation || scan?.crawlProgress;
  const latest = session && session.latestBatch >= (observed?.batch || 0) ? session : observed;
  const sessionId = latest?.sessionId || latest?.id || observed?.sessionId || null;
  const issues = new Set(rows(latest?.discoveryIssues));
  if (!Array.isArray(latest?.discoveryIssues) || latest === observed) for (const issue of rows(observed?.discoveryIssues)) issues.add(issue);
  // This historical loss marker is permanent, even when browsing an older
  // result beside newer totals whose original metadata omitted the issue list.
  if (legacyUrlLossStatus(scan) === 'present' || legacyUrlLossStatus(session) === 'present') issues.add(LEGACY_URL_LIMIT_WARNING);
  let recovery = latest?.crawlRecovery || observed?.crawlRecovery || scan?.crawlRecovery || null;
  if (recovery) {
    try { recovery = validateCrawlRecovery(recovery); if (sessionId && recovery.sessionId !== sessionId) recovery = null; }
    catch { recovery = null; }
  }
  const loss = issues.has(LEGACY_URL_LIMIT_WARNING) || !!recovery;
  const pending = latest?.counts?.pending || latest?.pending?.length || 0;
  const pendingSitemaps = latest?.pendingSitemapCount || latest?.pendingSitemaps?.length || 0;
  const unavailable = unavailablePageCount(latest) ?? unavailablePageCount(observed) ?? 0;
  const held = crawlUrlCounts(latest).heldPageUrls ?? 0;
  const noKnownWork = !pending && !pendingSitemaps && latest?.canContinue !== true;
  if (!loss && !issues.size && !unavailable && !held && !(latest?.discoveryComplete === false && noKnownWork)) return null;
  const counts = recovery?.counts;
  const gaps = counts ? counts.missingBatches + counts.compactBatches + counts.invalidBatches + counts.unknownWarningBatches : 0;
  return {
    sessionId, loss, recovery, issues: [...issues], unavailable, held, incomplete: true, recoverable: loss && !recovery,
    title: loss ? t('An older PageGate version failed to retain some discovered URLs', 'PageGateの旧版で、一部のURLが保存されていません')
      : held ? t('Some URLs remain uninspected', '追加巡回を保留したURLがあります') : t('This crawl is incomplete', 'この巡回は未完了です'),
    message: loss ? t('The old cumulative URL limit discarded some discovered destinations before they entered the pending queue. Their total is unknown. A remaining count of zero does not establish that all discovered URLs were inspected.', '旧版の累計URL数の上限により、発見したURLの一部が検査待ちに登録されませんでした。未登録分の件数は分かりません。残りが0件でも、発見したURLをすべて検査できたとは確認できません。')
      : held ? t(`${number(held)} discovered URLs remain pending because their history-copying route was reproduced. These URLs have not been inspected. Other runnable pages and files can still be checked; the number of further URLs behind the held route is unknown.`, `URLを増やす経路を実際のリンクで確認したため、発見済みの${number(held)}URLを未検査のまま保留しています。ほかのページやファイルは引き続き検査できます。保留した先にさらに何件あるかは分かりません。`)
      : unavailable ? t(`${number(unavailable)} URLs could not complete their HTML and SEO inspection. An empty pending queue does not make these URLs verified. Review their saved responses and reasons.`, `HTML・SEOの検査を完了できなかったURLが${number(unavailable)}件あります。検査待ちが0件でも、このURLは確認済みにはなりません。保存した応答と理由を確認してください。`)
      : t('There is unresolved discovery work or missing discovery evidence. The saved reasons remain part of this result; the crawl is not complete.', 'URLの発見処理に未解決の問題、または不足した記録があります。保存された理由を表示し、検査完了とは扱いません。'),
    recoveryMessage: recovery ? t(`Saved evidence restored ${number(counts.addedPages)} page candidates and ${number(counts.addedResources)} resource candidates, moved ${number(counts.promotedPages)} already recorded candidates into active inspection, and queued ${number(counts.requeuedSitemaps)} sitemaps for another read. Page links receive individual HTML and SEO inspection; file references receive response checks. This recovers recorded candidates; it does not prove that every previously omitted URL was recovered.`,
      `保存済みの根拠から、ページ${number(counts.addedPages)}件・ファイル${number(counts.addedResources)}件を検査待ちに戻し、記録済みの候補${number(counts.promotedPages)}件も検査待ちに移しました。ページのリンク先は個別にHTML・SEOを調べ、ファイルの参照先は応答を確認します。サイトマップ${number(counts.requeuedSitemaps)}件も読み直しの対象に戻しました。過去に未登録だったURLをすべて復元できたとは確認できません。`) : '',
    gapMessage: recovery && gaps ? t(`Recovery evidence: ${number(counts.missingBatches)} missing batches, ${number(counts.compactBatches)} finding-only batches, ${number(counts.invalidBatches)} invalid batches, and ${number(counts.unknownWarningBatches)} batches without reliable discovery status. Their original complete link lists could not be verified.`,
      `復旧に使う記録は、欠落${number(counts.missingBatches)}回・指摘だけの保存${number(counts.compactBatches)}回・読めない記録${number(counts.invalidBatches)}回・発見状態が不明${number(counts.unknownWarningBatches)}回です。この範囲では、当時の全リンクを確認できません。`) : '',
    waitingMessage: recovery && pendingSitemaps && (session?.config || scan?.config)?.discoverSitemaps === false
      ? t('Sitemap discovery is disabled in this crawl’s settings. Recovered sitemaps remain pending and have not been fetched.', 'この巡回ではサイトマップの取得が無効になっています。復旧したサイトマップは検査待ちに残り、取得していません。') : '',
    action: t('Recover recorded URLs and resume', '記録からURLを戻して再開'),
    rawLabel: t('Original recorded reasons', '記録された原因'),
  };
}
