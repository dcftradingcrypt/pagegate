import { crawlUrlCounts } from './crawl-integrity.js';

const list = value => Array.isArray(value) ? value : [];
const escape = value => String(value ?? '').replace(/[&<>"']/gu, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const choose = (lang, en, ja) => lang === 'ja' ? ja : en;
const short = value => String(value).length > 160 ? `${String(value).slice(0, 157)}…` : String(value);
function link(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return escape(value);
    return `<a href="${escape(url.href)}" target="_blank" rel="noopener noreferrer" title="${escape(value)}">${escape(short(value))}</a>`;
  } catch { return escape(value); }
}

/** Causes group a reproduced mechanism, never merge inspected URL identities. */
export function urlGrowthView(progress, { lang = 'en', running = false } = {}) {
  const counts = crawlUrlCounts(progress);
  const causes = list(progress?.urlGrowth?.causes).filter(cause => cause?.status === 'reproduced');
  const held = counts.heldPageUrls ?? 0;
  const limitation = progress?.urlGrowth?.limitation ?? null;
  if (!held && !causes.length && !limitation) return null;
  const t = (en, ja) => choose(lang, en, ja);
  return {
    held, causes, counts, limitation,
    title: causes.length ? t('Links repeatedly carry the previous URL into the next URL', '移動履歴を重ねるリンクを再現しました') : t('Some URL-generation checks could not finish', 'リンク生成の再現確認が一部未完了です'),
    action: !held ? t('Saved link-generation evidence remains available. No URLs are currently held for this cause.', 'リンク生成について確認した記録を残しています。この原因で現在保留しているURLはありません。') : running || progress?.canContinue
      ? t('Further requests along the reproduced expansion are held. Other eligible URLs continue to be checked.', '再現できた経路の追加巡回を保留し、ほかのURLの検査を続けます。')
      : t('Automatic work ended with an uninspected area.', '自動検査を終了しました。未確認の範囲があります。'),
    known: causes.length ? t('The saved HTML links carry the current URL, including its existing history, into another URL. Following actual links reproduced the same growth mechanism.', '取得したHTMLのリンクが、すでに履歴を含む現在のURLを、次のURLへ埋め込んでいました。実際のリンクをたどって、この増え方が繰り返されることを確認しました。') : t('Not all observed history-copy links could be retained for cross-page reproduction. Ordinary HTML, SEO, and link checks continue.', 'ページをまたいだ再現確認に使うリンクの根拠を、一部保持できませんでした。通常のHTML・SEO・リンク検査は続けます。'),
    unknown: !held ? t('The recorded mechanism does not establish that every future URL is identical, infinite, or indexed by Google.', '記録した生成の仕組みだけで、その先のURLの内容がすべて同一であること、無限であること、Googleへの登録状況は分かりません。') : t('Held URLs are still uninspected. Their contents, links, HTTP responses, and any further URLs they may reveal are unknown. This does not prove infinite growth, duplicate content, or Google indexing.', '保留したURLの内容・リンク・HTTP応答と、その先にあるURL数は未確認です。無限に増えること、内容が同一であること、Googleの登録状況を断定した結果ではありません。'),
    limitationText: limitation ? t(`Some reproduction evidence could not be retained within the diagnostic working-memory allowance (${limitation.unretainedEdges?.toLocaleString('en-US') ?? 'unknown'} observed link occurrences). Those URLs were not removed or marked inspected; their ordinary checks continue. This limitation applies to reproducing URL generation.`, `リンク生成の再現確認用の根拠を保持できる量を超え、${limitation.unretainedEdges?.toLocaleString('ja-JP') ?? '件数不明'}件（延べ）のリンク観測について追加の根拠を保持できませんでした。そのURLを削除したり、確認済みにしたりはしていません。通常の検査は続け、生成の再現確認は一部未完了と記録します。`) : '',
    countText: t(`${held.toLocaleString('en-US')} observed URLs held · ${causes.length.toLocaleString('en-US')} reproduced causes`, `発見済みで保留したURL ${held.toLocaleString('ja-JP')}件 · 再現した原因 ${causes.length.toLocaleString('ja-JP')}件`),
  };
}

export function renderUrlGrowth(progress, { lang = 'en', running = false, sessionId = null, actions = true } = {}) {
  const view = urlGrowthView(progress, { lang, running });
  if (!view) return '';
  const t = (en, ja) => choose(lang, en, ja);
  return `<section class="url-growth-summary"><h2>${escape(view.title)}</h2><p class="url-growth-action"><strong>${escape(view.action)}</strong></p><p>${escape(view.countText)}</p><dl class="url-growth-facts"><dt>${t('Observed and reproduced', '観測・再現できたこと')}</dt><dd>${escape(view.known)}</dd><dt>${t('Still unknown', 'まだ分からないこと')}</dt><dd>${escape(view.unknown)}</dd></dl>${view.limitationText ? `<p class="url-growth-limitation" role="status">${escape(view.limitationText)}</p>` : ''}${view.causes.map((cause, index) => `<details class="url-growth-cause"><summary>${escape(t(`Cause ${index + 1}: `, `原因${index + 1}：`))}${escape(list(cause.paths).join(' / ') || cause.id)}</summary><p>${escape(t('Parameters: ', '関係するパラメーター：'))}${escape(list(cause.parameters).join(', '))}</p><p>${escape(t('These are saved observations. Opening a link makes a new request.', '以下は保存した観測結果です。リンクを開くと、そのURLへ新たにアクセスします。'))}</p><ol>${list(cause.evidence).map(edge => `<li><span>${t('HTML source', 'HTMLの取得元')}</span> ${link(edge.sourceUrl)}<br><span>${t('Served destination', 'そのHTMLのリンク先')}</span> ${link(edge.targetUrl)}${edge.rawHref ? `<details><summary>${t('Original href', 'HTMLに書かれたhref')}</summary><code>${escape(edge.rawHref)}</code></details>` : ''}</li>`).join('')}</ol><p>${escape(t('The final linked destination is not necessarily fetched. The evidence proves the served link and repeated generation, not all destination responses.', '最後のリンク先まで取得したとは限りません。この証拠で確認したのは、HTMLに出ていたリンクと生成の繰り返しです。'))}</p></details>`).join('')}${actions && sessionId && view.held ? `<div class="session-actions"><button class="button secondary small" type="button" data-growth-release="${escape(sessionId)}" ${running ? 'disabled' : ''}>${t('Inspect one batch of held URLs', '保留したURLを1回分だけ調べる')}</button><button class="button secondary small" type="button" data-session-pending="${escape(sessionId)}">${t('See uninspected URLs', '未検査のURLを見る')}</button></div><p class="site-coverage-note">${t('An extra batch uses the current limits. Remaining holds and their evidence stay saved.', '追加確認には現在の1回分の上限を使います。残りの保留と根拠は保存したままです。')}</p>` : ''}</section>`;
}

export function urlGrowthMarkdown(progress, { lang = 'en' } = {}) {
  const view = urlGrowthView(progress, { lang });
  if (!view) return '';
  const safe = value => String(value ?? '').replace(/([\\`*_{}\[\]<>])/gu, '\\$1').replace(/[\r\n]+/gu, ' ');
  return `\n## ${view.title}\n\n${view.action}\n\n${view.countText}\n\n${view.known}\n\n${view.unknown}\n\n${view.limitationText}\n\n${view.causes.map(cause => `### ${safe(list(cause.paths).join(' / ') || cause.id)}\n\n${list(cause.evidence).map(edge => `- ${safe(edge.sourceUrl)} → ${safe(edge.targetUrl)}${edge.rawHref ? `\n  href: ${safe(edge.rawHref)}` : ''}`).join('\n')}`).join('\n\n')}\n`;
}
