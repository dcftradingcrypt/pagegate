import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGscPages, parseGscScope, joinGscPages } from '../web/gsc-evidence.js';
const scope = { property: 'sc-domain:example.com', start: '2026-11-01', end: '2026-11-28', searchType: 'web', filterMode: 'all' };
const header = 'Top pages,Clicks,Impressions,CTR,Position';
const parse = (body, options = {}) => parseGscPages(header + '\n' + body, { ...scope, ...options });
const exact = 'https://example.com/path/';
const row = (url = exact) => `${url},0,39,0%,8.49`;
const denies = (run, code, line = null) => assert.throws(run, e => e.name === 'GscEvidenceError' && e.code === code && e.row === line);

test('English CSV retains file row, literal zero, numeric format, and exactly the declared scope', () => {
  const result = parse(`"${exact}?values=a,b","1,120","2,240",50%,7.76\r\n`, {
    filterMode: 'filtered', filters: 'Country: Japan; Page includes /path/',
  });
  assert.deepEqual(result.scope, { ...scope, kind: 'domain', propertyKey: 'example.com', filterMode: 'filtered', filters: 'Country: Japan; Page includes /path/' });
  assert.deepEqual(result.rows, [{ url: exact + '?values=a,b', line: 2, clicks: 1120, impressions: 2240, ctr: 50, position: 7.76 }]);
  assert.equal(parse(row()).rows[0].clicks, 0);
});

test('Japanese BOM CSV and reordered headers distinguish unavailable rows and zero position from numeric zeros', () => {
  const csv = '\uFEFF"平均掲載順位","ページ","表示回数","クリック数","ＣＴＲ"\r\n0,https://example.com/,0,,—\r\n';
  assert.deepEqual(parseGscPages(csv, scope).rows, [{ url: 'https://example.com/', line: 2, clicks: null, impressions: 0, ctr: null, position: null }]);
  assert.deepEqual(parse(`${exact},--,–,~,17`).rows[0], { url: exact, line: 2, clicks: null, impressions: null, ctr: null, position: 17 });
});

test('domain and path scope cannot be broadened silently; scheme and path boundary remain distinct', () => {
  assert.equal(parse(row('http://shop.example.com/')).rows.length, 1);
  assert.equal(parseGscScope({ ...scope, property: 'sc-domain:日本.example' }).property, 'sc-domain:xn--wgv71a.example');
  denies(() => parse(row('https://evil-example.com/')), 'crossProperty', 2);
  denies(() => parse(row('https://example.com.evil.org/')), 'crossProperty', 2);
  assert.equal(parse(row(), { property: 'https://example.com/path/' }).rows.length, 1);
  denies(() => parse(row('https://example.com/pathology/foo'), { property: 'https://example.com/path/' }), 'crossProperty', 2);
  denies(() => parse(row('http://example.com/path/'), { property: 'https://example.com/path/' }), 'crossProperty', 2);
  denies(() => parse(row(), { property: 'https://example.com/path?debug=1' }), 'property');
  denies(() => parse(row(), { property: 'https://example.com/path' }), 'property');
  denies(() => parse(row(), { property: 'sc-domain:example.com@evil.org' }), 'property');
  denies(() => parse(row(), { property: 'sc-domain:example.com.' }), 'property');
});

test('scope requires sound date bounds, recognized type, and disclosed filter choice', () => {
  denies(() => parse(row(), { start: '2026-02-29' }), 'dates');
  denies(() => parse(row(), { start: '2026-12-01' }), 'dates');
  denies(() => parse(row(), { searchType: '' }), 'searchType');
  denies(() => parse(row(), { filterMode: '', filters: 'test' }), 'filters');
  denies(() => parse(row(), { filterMode: 'filtered', filters: ' ' }), 'filters');
});

test('a missing row is not synthesized and the export row ceiling is explicit', () => {
  assert.deepEqual(parse('').rows, []);
  const many = Array.from({ length: 1000 }, (_, i) => row(exact + i)).join('\n');
  assert.equal(parse(many).atRowLimit, true);
  denies(() => parse(many + '\n' + row(exact + 'beyond')), 'rowLimit');
  assert.equal(parse(row()).atRowLimit, false);
});

test('unsupported exports and duplicate exact URLs fail rather than combining dimensions or periods', () => {
  denies(() => parseGscPages('Top queries,Clicks,Impressions,CTR,Position\nFoo,0,1,0%,5', scope), 'header');
  denies(() => parseGscPages('Top pages,Previous clicks,Impressions,CTR,Position\n' + row(), scope), 'header');
  denies(() => parse(row() + '\n' + row()), 'duplicate', 3);
  denies(() => parse(row('https://EXAMPLE.com/path/') + '\n' + row()), 'duplicate', 3);
  assert.equal(parse(row(exact + '?a=1&b=2') + '\n' + row(exact + '?b=2&a=1')).rows.length, 2);
});

test('malformed cells and unsupported path formats fail with source line', () => {
  denies(() => parse(row() + '\r\n' + `"${exact},10,20,1%,3`), 'malformed', 3);
  denies(() => parse(`"${exact}"extra,0,39,0%,8.49`), 'malformed', 2);
  denies(() => parse(`${exact},0,39,0%`), 'columns', 2);
  denies(() => parse(`${exact},0,39,0%,9,unexpected`), 'columns', 2);
  denies(() => parse(`${exact},-1,39,0%,8.49`), 'numbers', 2);
  denies(() => parse(`${exact},9,39,101%,8.49`), 'numbers', 2);
  denies(() => parse(`${exact},9,39,0.5,8.49`), 'numbers', 2);
  denies(() => parse(`"${exact}\r\nabc",0,39,0%,8.49`), 'url', 2);
  denies(() => parse(row('https://user@example.com/page')), 'url', 2);
  denies(() => parse(row('javascript:alert(1)')), 'url', 2);
});

test('join uses exact request and exact fetched response separately; no alias, scope projection, or zero synthesized', () => {
  const exactWithQuery = exact + '?ref=1', redirect = exact + 'old', destination = exact + 'new', failed = exact + 'missing', staticOnly = exact + 'unread';
  const rows = parse([exact, exactWithQuery, redirect, destination, failed, staticOnly, exact.slice(0,-1)].map(row).join('\n')).rows;
  const original = structuredClone(rows);
  const result = joinGscPages(rows, {
    pages: [
      { url: exactWithQuery, finalUrl: exact, status: 200, parseState: 'complete' },
      { url: redirect, finalUrl: destination, status: 200, parseState: 'complete' },
    ],
    checks: [
      { requestedUrl: failed, finalUrl: failed, status: 404, outcome: 'broken' },
      { requestedUrl: staticOnly, finalUrl: null, status: null, outcome: 'skipped' },
    ],
  });
  assert.deepEqual(rows, original);
  assert.deepEqual(result.map(r => r.tech), [
    { source: 'final', status: 200, parseState: 'complete', redirected: false },
    { source: 'page', status: 200, parseState: 'complete', redirected: true },
    { source: 'page', status: 200, parseState: 'complete', redirected: true },
    { source: 'final', status: 200, parseState: 'complete', redirected: false },
    { source: 'response', status: 404, parseState: null, redirected: false }, null, null,
  ]);
  assert.deepEqual(joinGscPages(rows, null).map(r => r.tech), rows.map(() => null));
});
