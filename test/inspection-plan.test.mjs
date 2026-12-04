import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeInspectionMode, createInspectionPolicy, classifyInspectionUrl,
  newInspectionGroup, updateInspectionGroup, selectInspectionGroup,
  validateInspectionPolicy, validateInspectionGroup, validateInspectionSummary,
} from '../web/inspection-plan.js';

const origin = 'https://inspection.example';
const url = path => origin + path;
const policy = createInspectionPolicy(url('/blog/'));
const classify = path => classifyInspectionUrl(url(path), policy);
function group(paths) {
  let result = newInspectionGroup(classify(paths[0]), url(paths[0]));
  for (const path of paths.slice(1)) result = updateInspectionGroup(result, url(path));
  return result;
}

test('diagnostic focus derives from the entry section and respects path boundaries', () => {
  assert.equal(normalizeInspectionMode(), 'full');
  assert.equal(normalizeInspectionMode(null), 'full');
  assert.equal(normalizeInspectionMode('diagnostic'), 'full', 'old saved settings cannot reactivate representative sampling');
  assert.throws(() => normalizeInspectionMode('quick'), /mode/);
  for (const entry of ['/blog', '/blog/', '/blog/a.html', '/en/blog', '/ko/blog/a.html', '/zh-tw/blog/']) {
    assert.equal(createInspectionPolicy(url(entry)).focusPath, '/blog/');
  }
  for (const entry of ['/', '/index.html', '/en/', '/ja/index.html']) assert.equal(createInspectionPolicy(url(entry)).focusPath, null);
  assert.equal(createInspectionPolicy(url('/blog/a.html'), '/blog').focusPath, '/blog/');
  assert.throws(() => createInspectionPolicy(url('/blogger/a.html'), '/blog'), /outside/);
  assert.throws(() => createInspectionPolicy(url('/blog/'), '/blog/../'), /normalized/);
  assert.throws(() => createInspectionPolicy(url('/blog/'), '//elsewhere/'), /crawl path/);
  assert.throws(() => createInspectionPolicy('file:///blog/'), /HTTP/);
  assert.throws(() => createInspectionPolicy('https://user:password@inspection.example/blog/'), /credentials/);
  assert.equal(classify('/blog/a123.html').kind, 'full');
  assert.equal(classify('/blogger/a123.html').kind, 'pattern');
  assert.equal(classify('/blog-other/a123.html').kind, 'pattern');
});

test('language variants retain the focus while independent language groups stay separate', () => {
  for (const locale of ['en', 'ko', 'zh', 'ru', 'vi', 'zh-hans', 'pt-br']) {
    assert.deepEqual(classify(`/${locale}/blog/a123.html`), { kind: 'full', language: locale });
  }
  const base = classify('/catalog/a123.html'), english = classify('/en/catalog/a123.html'), korean = classify('/ko/catalog/a123.html');
  assert.equal(base.kind, 'pattern');
  assert.equal(english.kind, 'pattern');
  assert.notEqual(base.groupKey, english.groupKey);
  assert.notEqual(english.groupKey, korean.groupKey);
  assert.equal(classify('/xy/blog/a123.html').kind, 'pattern', 'an unknown two-letter directory is not silently treated as a language');
  assert.equal(classify('/help/').kind, 'full');
  assert.equal(classify('/en/').kind, 'full');
  assert.equal(classify('/catalog/index.html').kind, 'full');
});

test('resource classification uses only known file extensions, including inside the focus', () => {
  for (const path of ['/blog/image.jpg', '/blog/style.css?v=2', '/blog/script.mjs', '/blog/book.PDF', '/en/blog/icon.svg', '/files/manual%2Epdf']) {
    assert.equal(classify(path).kind, 'resource', path);
  }
  for (const path of ['/blog/article.html', '/blog/article.php', '/blog/file.custom', '/help/image', '/image.svg/info/']) {
    assert.equal(classify(path).kind, 'full', path);
  }
  assert.equal(classify('/catalog/a1.html').kind, 'pattern', 'HTML filenames are not asset exclusions');
});

test('query grouping preserves identity, order, repeated names, and focused article IDs', () => {
  assert.equal(classify('/blog/?p=1').kind, 'full');
  assert.equal(classify('/blog/?p=2').kind, 'full');
  assert.equal(classify('/?p=1').kind, 'full');
  assert.equal(classify('/blog/article.html?utm_source=a&id=2').kind, 'full');
  const tracking = classify('/blog/article.html?utm_source=a&utm_medium=b');
  assert.equal(tracking.kind, 'pattern');
  assert.equal(tracking.groupKey, classify('/blog/article.html?utm_source=x&utm_medium=y').groupKey);
  assert.notEqual(tracking.groupKey, classify('/blog/article.html?utm_medium=b&utm_source=a').groupKey);
  assert.notEqual(classify('/search?q=a&q=b').groupKey, classify('/search?q=a').groupKey);
  assert.equal(classify('/search?q=a').groupKey, classify('/search?q=b').groupKey);
  assert.notEqual(classify('/catalog/1.html?color=a').groupKey, classify('/catalog/2.html?color=a').groupKey, 'different base paths are not collapsed by query grouping');
  const actual = url('/search?q=b&q=a');
  assert.deepEqual(newInspectionGroup(classify('/search?q=b&q=a'), actual).selected, []);
  assert.equal(selectInspectionGroup(newInspectionGroup(classify('/search?q=b&q=a'), actual)).first, actual, 'the actual URL is kept unchanged');
});

test('patterns describe numeric and UUID shapes without hard-coded site directories', () => {
  assert.equal(classify('/products/a10456.html').pattern, '/products/{id}.html');
  assert.equal(classify('/makers/a10456.html').pattern, '/makers/{id}.html');
  assert.equal(classify('/works/lulu00007.html').pattern, '/works/{id}.html');
  assert.equal(classify('/catalog/h_1741skgc00012.html').pattern, '/catalog/{id}.html');
  assert.equal(classify('/catalog/123/detail/').pattern, '/catalog/{id}/detail/');
  assert.equal(classify('/anything/550e8400-e29b-41d4-a716-446655440000.html').pattern, '/anything/{id}.html');
  assert.equal(classify('/anything/deadbeefdeadbeef.html').pattern, '/anything/{id}.html');
  assert.equal(classify('/catalog/a%31.html').kind, 'full', 'escaped digits do not create an inferred numeric family');
  assert.equal(classify('/products/about.html').kind, 'full');
});

test('representatives are the naturally first, second, and last actual URLs', () => {
  const paths = ['/catalog/a10.html', '/catalog/a2.html', '/catalog/a100.html', '/catalog/a1.html', '/catalog/a20.html'];
  const open = group(paths), before = structuredClone(open), selected = selectInspectionGroup(open);
  assert.equal(open.total, 5);
  assert.deepEqual(open, before, 'selection does not mutate the open group');
  assert.deepEqual(selected.selected, ['/catalog/a1.html', '/catalog/a2.html', '/catalog/a100.html'].map(url));
  assert.equal(selected.closed, true);
  assert.equal(Object.isFrozen(selected), true);
  assert.equal(Object.isFrozen(selected.selected), true);
  assert.throws(() => { selected.total++; }, TypeError, 'cached validation only trusts immutable groups');
  assert.ok(selected.selected.every(candidate => paths.map(url).includes(candidate)), 'selection never constructs a URL');
  assert.deepEqual(selectInspectionGroup(group(['/catalog/a1.html'])).selected, [url('/catalog/a1.html')]);
  assert.deepEqual(selectInspectionGroup(group(['/catalog/a2.html', '/catalog/a1.html'])).selected, [url('/catalog/a1.html'), url('/catalog/a2.html')]);
});

test('closed groups keep representatives frozen while recording later discovered URLs', () => {
  const selected = selectInspectionGroup(group(['/catalog/a2.html', '/catalog/a3.html', '/catalog/a9.html']));
  const before = structuredClone(selected), added = updateInspectionGroup(selected, url('/catalog/a10.html'));
  assert.deepEqual(selected, before);
  assert.equal(added.total, 4);
  assert.equal(added.last, url('/catalog/a10.html'));
  assert.deepEqual(added.selected, selected.selected);
  assert.equal(selectInspectionGroup(added), added, 'selecting a closed group cannot keep extending an endless next-page chain');
  const earlier = updateInspectionGroup(added, url('/catalog/a1.html'));
  assert.equal(earlier.first, url('/catalog/a1.html'));
  assert.equal(earlier.second, url('/catalog/a2.html'));
  assert.deepEqual(earlier.selected, selected.selected);
  assert.equal(updateInspectionGroup(earlier, selected.selected[1]), earlier, 'known representatives are not counted twice');
});

test('long numeric identifiers and large counters remain exact', () => {
  const g = group(['/catalog/999999999999999999999.html', '/catalog/1000000000000000000000.html', '/catalog/2.html']);
  assert.equal(g.first, url('/catalog/2.html'));
  assert.equal(g.last, url('/catalog/1000000000000000000000.html'));
  const large = { ...g, total: 1000001 };
  assert.equal(updateInspectionGroup(large, url('/catalog/3.html')).total, 1000002);
  assert.throws(() => updateInspectionGroup({ ...g, total: Number.MAX_SAFE_INTEGER }, url('/catalog/3.html')), /exactly/);
});

test('validators preserve normalized plans and reject contradictory or foreign evidence', () => {
  for (const validate of [validateInspectionPolicy, validateInspectionGroup, validateInspectionSummary]) {
    assert.equal(validate(), null);
    assert.equal(validate(null), null);
    assert.throws(() => validate({}));
  }
  assert.deepEqual(validateInspectionPolicy(policy), policy);
  const selected = selectInspectionGroup(group(['/catalog/a2.html', '/catalog/a3.html', '/catalog/a9.html']));
  assert.deepEqual(validateInspectionGroup(selected), selected);
  assert.throws(() => validateInspectionGroup({ ...selected, first: url('/blog/a2.html') }), /belong/);
  assert.throws(() => validateInspectionGroup({ ...selected, selected: [selected.selected[0], selected.selected[0]] }), /group/);
  assert.throws(() => validateInspectionGroup({ ...selected, selected: [] }), /representatives/);
  assert.throws(() => validateInspectionGroup({ ...selected, closed: false }), /representatives/);
  assert.throws(() => validateInspectionGroup({ ...selected, total: 1.5 }), /group/);
  assert.throws(() => validateInspectionGroup({ ...selected, second: selected.last }), /boundaries/);
  assert.throws(() => validateInspectionGroup({ ...selected, selected: [url('/catalog/a1.html')] }), /boundaries/);
  assert.throws(() => validateInspectionGroup({ ...selected, first: `${selected.first}#fragment` }), /normalized/);
  assert.throws(() => updateInspectionGroup(selected, url('/another/a10.html')), /belong/);
  const summary = { version: 1, mode: 'diagnostic', focusPath: '/blog/', groupCount: 3, omitted: 1000001, linkChecks: 15, activePending: 0, planComplete: true };
  assert.deepEqual(validateInspectionSummary(summary), summary);
  assert.throws(() => validateInspectionSummary({ ...summary, activePending: 1 }), /active work/);
  assert.throws(() => validateInspectionSummary({ ...summary, omitted: -1 }), /omitted/);
  assert.throws(() => validateInspectionSummary({ ...summary, linkChecks: Number.MAX_SAFE_INTEGER + 1 }), /linkChecks/);
});
