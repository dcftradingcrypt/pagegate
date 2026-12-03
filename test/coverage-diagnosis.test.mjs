import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnoseCoverage, summarizeCoverage } from '../web/coverage-diagnosis.js';

const row = (reason, extra = {}) => ({ url: 'https://example.com/page', state: 'unavailable', reason, ...extra });
const ja = (reason, extra = {}, options = {}) => diagnoseCoverage(row(reason, extra), { lang: 'ja', ...options });

test('each mixed URL has one reason category, with counts covering the full synthetic inventory', () => {
  const rows = [
    ...Array.from({ length: 300 }, (_, i) => row('page-limit', { url: `https://example.com/queued/${i}`, state: 'unvisited' })),
    ...Array.from({ length: 80 }, (_, i) => row('non-html', { url: `https://example.com/files/${i}`, state: 'not-html', status: 200, contentType: 'application/pdf' })),
    ...Array.from({ length: 30 }, (_, i) => row('robots-disallowed', { url: `https://example.com/private/${i}` })),
    ...Array.from({ length: 20 }, (_, i) => row('http-403', { url: `https://example.com/refused/${i}` })),
    ...Array.from({ length: 8 }, (_, i) => row('http-404', { url: `https://example.com/missing/${i}` })),
    row('future-unrecognized-reason'),
  ];
  const summary = summarizeCoverage(rows, { lang: 'ja' });
  assert.equal(summary.total, 439);
  assert.equal(summary.notAudited, 439);
  assert.deepEqual(summary.counts, { pending: 300, review: 58, outside: 80, unknown: 1, audited: 0 });
  assert.equal(summary.groups.reduce((sum, group) => sum + group.count, 0), 439);
  assert.equal(summary.groups.find(group => group.id === 'http-403').count, 20);
  assert.equal(summary.groups.find(group => group.id === 'http-404').count, 8);
  assert.equal(new Set(summary.groups.map(group => group.id)).size, summary.groups.length);
});

test('pending work offers continuation without inventing a stopping reason or claiming HTTP means SEO completion', () => {
  const unknownStop = ja(null, { state: 'unvisited' });
  assert.equal(unknownStop.group, 'pending');
  assert.equal(unknownStop.action, 'resume');
  assert.match(unknownStop.reason, /個別に止まった理由.*記録はありません/);
  assert.doesNotMatch(unknownStop.reason, /時間切れ|上限に達した|検査を止めた/);
  assert.match(unknownStop.nextStep, /再開用の記録がない/);
  const checkedOnly = ja('page-limit', { state: 'unvisited' }, { check: { status: 200, contentType: 'text/html' } });
  assert.equal(checkedOnly.group, 'pending');
  assert.equal(checkedOnly.evidence.status, 200);
  assert.notEqual(checkedOnly.group, 'audited');
  for (const reason of ['cancelled', 'page-limit', 'check-limit', 'sitemap-document-limit', 'sitemap-url-limit']) assert.equal(ja(reason, { state: 'unvisited' }).action, 'resume');
});

test('checked resources remain outside HTML inspection even when the response is successful HTML', () => {
  const resource = row(null, { state: 'checked-resource', role: 'resource', status: 200, contentType: 'text/html' });
  for (const lang of ['en', 'ja']) {
    const diagnosis = diagnoseCoverage(resource, { lang });
    assert.equal(diagnosis.id, 'checked-resource');
    assert.equal(diagnosis.group, 'outside');
    assert.equal(diagnosis.evidence.status, 200);
    assert.equal(diagnosis.evidence.contentType, 'text/html');
    assert.match(diagnosis.reason, lang === 'ja' ? /HTMLの解析やSEOの検査はしていません/ : /HTML was not parsed.*SEO.*not inspected/);
    assert.match(diagnosis.nextStep, lang === 'ja' ? /代わりにHTML/ : /return HTML/);
  }
  const summary = summarizeCoverage([resource]);
  assert.equal(summary.counts.outside, 1);
  assert.equal(summary.counts.audited, 0);
  assert.equal(summary.notAudited, 1);
});

test('resource queue explanations retain the recorded stopping reason without promising an HTML audit', () => {
  for (const reason of [null, 'cancelled', 'check-limit', 'page-limit', 'report-size-limit']) {
    const diagnosis = ja(reason, { state: 'unvisited', role: 'resource' });
    assert.equal(diagnosis.group, 'pending');
    assert.equal(diagnosis.action, 'resume');
    assert.equal(diagnosis.evidence.reason, reason);
    assert.match(diagnosis.reason, /通信結果を確認する予定/);
    assert.match(diagnosis.reason, /HTMLの解析やSEOの検査を待っているURLではありません/);
    assert.match(diagnosis.nextStep, /通信結果/);
  }
  const legacy = diagnoseCoverage({ url: 'https://example.com/image.webp', state: 'unvisited', reason: null });
  assert.equal(legacy.id, 'not-visited', 'A filename cannot restore a missing resource role from an old report.');
  assert.equal(diagnoseCoverage({ url: 'https://example.com/image.webp', state: 'audited' }).group, 'audited', 'An explicitly inspected page can have any filename.');
});

test('batch evidence limits are resumable while an oversized single page needs a different inspection', () => {
  for (const reason of ['reference-limit', 'report-size-limit']) {
    const deferred = ja(reason, { state: 'unvisited' });
    const oversized = ja(reason, { state: 'unavailable' });
    assert.equal(deferred.group, 'pending');
    assert.equal(deferred.action, 'resume');
    assert.equal(oversized.group, 'review');
    assert.equal(oversized.action, 'settings');
    assert.notEqual(deferred.id, oversized.id);
    assert.match(oversized.reason, /同じ条件の再実行だけでは完了しません/);
  }
  assert.equal(ja('body-limit').action, 'settings');
});

test('HTTP and transport failures preserve observations and give appropriate next actions without guessing root causes', () => {
  const forbidden = ja('http-403');
  assert.equal(forbidden.evidence.status, 403);
  assert.equal(forbidden.owner, 'site');
  assert.match(forbidden.reason, /応答だけでは確定できません/);
  assert.match(forbidden.nextStep, /アクセスログ/);
  assert.doesNotMatch(forbidden.reason, /WAF|IP.*ブロック|国.*制限/);
  const throttled = ja('http-429');
  assert.equal(throttled.action, 'retry');
  assert.match(throttled.nextStep, /時間を空けて/);
  assert.match(throttled.nextStep, /すぐに連続して再実行しない/);
  const timeout = ja('timeout');
  assert.match(timeout.reason, /リンク切れとは判定できません/);
  assert.equal(timeout.evidence.status, null);
  const unavailable = ja('http-503');
  assert.match(unavailable.reason, /どの部分が原因かまでは分かりません/);
  assert.match(unavailable.nextStep, /ログ/);
  assert.equal(ja('dns-error').evidence.status, null);
  assert.match(ja('connection-error').reason, /原因かは特定できません/);
  assert.match(ja('no-response').reason, /根本原因までは記録されていません/);
});

test('robots errors name robots.txt rather than attributing its response to the target page', () => {
  const unavailable = ja('robots-unavailable:http-503');
  assert.match(unavailable.reason, /robots\.txt/);
  assert.match(unavailable.reason, /このページへのアクセスを保留/);
  assert.equal(unavailable.evidence.status, null);
  assert.equal(unavailable.evidence.reason, 'robots-unavailable:http-503');
  assert.match(unavailable.nextStep, /意図した巡回ルールは維持/);
  const excluded = ja('robots-disallowed');
  assert.equal(excluded.owner, 'site');
  assert.match(excluded.nextStep, /意図した除外はそのまま/);
  assert.doesNotMatch(excluded.nextStep, /robots.*(?:無効|無視)|respectRobots/);
});

test('genuine exclusions and aliases do not receive a false broken-page repair', () => {
  const asset = ja('non-html', { state: 'not-html', status: 200, contentType: 'application/pdf' });
  assert.equal(asset.group, 'outside');
  assert.equal(asset.action, 'none');
  assert.match(asset.nextStep, /意図どおり.*修正不要/);
  assert.match(asset.nextStep, /Webページのはずなら/);
  const badAsset = ja('non-html', { state: 'not-html', status: 404, contentType: 'application/pdf' });
  assert.equal(badAsset.id, 'http-404');
  assert.equal(badAsset.action, 'site');
  const alias = ja('Audited as https://example.com/final', { state: 'redirect-alias' });
  assert.equal(alias.action, 'none');
  assert.equal(alias.evidence.finalUrl, 'https://example.com/final');
  for (const reason of ['outside-path', 'outside-origin', 'redirect-outside-scope', 'external-not-checked']) {
    assert.equal(ja(reason).group, 'outside');
    assert.equal(ja(reason).action, 'settings');
  }
  assert.equal(ja('sitemap-redirect-outside-origin').group, 'outside');
});

test('optional default sitemaps and declared missing sitemaps have different remedies', () => {
  const optional = ja('http-404', { source: 'default', state: 'missing' }, { kind: 'sitemap' });
  const declared = ja('http-404', { source: 'robots', state: 'unverified' }, { kind: 'sitemap' });
  assert.equal(optional.id, 'optional-sitemap-missing');
  assert.equal(optional.action, 'none');
  assert.match(optional.nextStep, /ページの修正は不要/);
  assert.equal(declared.id, 'http-404');
  assert.equal(declared.action, 'site');
  assert.match(declared.nextStep, /Sitemap行や親サイトマップ/);
  const wrapped = ja('sitemap-fetch-failed:http-404', { source: 'robots' });
  assert.equal(wrapped.id, 'http-404');
  assert.equal(wrapped.evidence.reason, 'sitemap-fetch-failed:http-404');
  assert.equal(wrapped.evidence.status, 404);
  assert.match(wrapped.nextStep, /Sitemap/);
});

test('sitemap format diagnoses target the recorded kind of problem', () => {
  assert.match(ja('invalid-sitemap-xml').nextStep, /タグや特殊文字/);
  assert.match(ja('invalid-sitemap-encoding').nextStep, /UTF-8/);
  assert.match(ja('invalid-sitemap-gzip').nextStep, /gzipファイル.*展開/);
  assert.match(ja('invalid-sitemap-entries').nextStep, /loc.*完全なURL/);
  const read = ja(null, { state: 'read' }, { kind: 'sitemap' });
  assert.equal(read.id, 'sitemap-read');
  assert.match(read.reason, /各ページの検査完了を意味するものではありません/);
});

test('unknown and malicious reason strings remain evidence, never an invented correction or object lookup', () => {
  for (const reason of [null, 'some-new-reason', 'constructor', '__proto__', '<script>alert(1)</script>']) {
    const diagnosis = ja(reason);
    assert.equal(diagnosis.group, 'unknown');
    assert.equal(diagnosis.action, 'investigate');
    assert.equal(diagnosis.evidence.reason, reason);
    assert.match(diagnosis.reason, /根拠がないまま/);
    assert.match(diagnosis.nextStep, /レポートをツールの管理者/);
  }
});

test('summary uses response evidence from arrays or Maps without mutating rows', () => {
  const rows = [row(null), row(null, { url: 'https://example.com/done', state: 'audited' })];
  const before = JSON.stringify(rows);
  const checks = [{ requestedUrl: 'https://example.com/page', status: 403, contentType: 'text/html', reason: 'http-403', finalUrl: 'https://example.com/login' }];
  for (const input of [checks, new Map(checks.map(check => [check.requestedUrl, check]))]) {
    const summary = summarizeCoverage(rows, { checks: input, lang: 'en' });
    assert.equal(summary.total, 2);
    assert.equal(summary.notAudited, 1);
    assert.equal(summary.counts.audited, 1);
    assert.equal(summary.groups.find(group => group.id === 'http-403').evidence.finalUrl, 'https://example.com/login');
    assert.match(summary.groups.find(group => group.id === 'http-403').nextStep, /access logs/);
  }
  assert.equal(JSON.stringify(rows), before);
});
