import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { extractPage } from '../src/extract.mjs';
import { analyzeReport } from '../src/analyze.mjs';
import { scanSite } from '../src/crawler.mjs';
import { analyzeSeo, createSeoAudit, withResponseSeo, SEO_RULES } from '../src/seo.mjs';
import { createBrowserFetchUrl } from '../hosted/browser-network.mjs';
import { createWorker } from '../hosted/worker.mjs';

const origin = 'https://example.test';
function document({ title = 'Useful page', description = 'What this specific page helps visitors do.', canonical = `${origin}/`, head = '', body = '<h1>Useful page</h1>', lang = 'en' } = {}) {
  return `<!doctype html><html lang="${lang}"><head><title>${title}</title><meta name="description" content="${description}">${canonical === null ? '' : `<link rel="canonical" href="${canonical}">`}<meta name="viewport" content="width=device-width, initial-scale=1">${head}</head><body>${body}</body></html>`;
}
function report() {
  return { schemaVersion: 1, kind: 'scan', startUrl: `${origin}/`, effectiveOrigin: origin, config: { basePath: '/', criticalLinks: [] }, pages: [], references: [], checks: [], findings: [], coverage: { complete: true } };
}
function page(scan, path, html, { finalPath = path, parseState = 'complete', status = 200, xRobotsTag = [], linkHeader = [] } = {}) {
  const url = new URL(path, origin).href, finalUrl = new URL(finalPath, origin).href;
  const extracted = extractPage(html, { url: finalUrl });
  const check = { requestedUrl: url, finalUrl, status, contentType: 'text/html', outcome: 'ok', xRobotsTag, linkHeader, redirectChain: [] };
  const record = { url, finalUrl, status, parseState, title: extracted.title, ids: extracted.ids, referenceIds: extracted.references.map((reference) => reference.id), seo: withResponseSeo(extracted.seo, check) };
  scan.pages.push(record); scan.checks.push(check); scan.references.push(...extracted.references);
  return record;
}
const rules = (scan) => analyzeSeo(scan).map((finding) => finding.rule);

test('metadata evidence has source positions without becoming navigable crawl references', () => {
  const html = '<!doctype html><html lang="ja"><head>\n<title>予定の作り方</title>\n<meta name="description" content="勤務表を作る手順">\n<link rel="canonical" href="https://example.test/manual"></head><body><h1>予定の作り方</h1><a href="/next" rel="nofollow sponsored">次へ</a><template><meta name="robots" content="noindex"><img src="hidden.png"></template></body></html>';
  const extracted = extractPage(html, { url: `${origin}/manual` });
  assert.equal(extracted.references.length, 1);
  assert.equal(extracted.references[0].rel, 'nofollow sponsored');
  assert.equal(extracted.references[0].relTruncated, false);
  assert.equal(extracted.seo.titleElements[0].line, 2);
  assert.equal(extracted.seo.descriptions[0].line, 3);
  assert.equal(extracted.seo.titleElements[0].text, '予定の作り方');
  assert.equal(extracted.seo.lang.text, 'ja');
  assert.match(extracted.seo.descriptions[0].snippet, /勤務表を作る手順/u);
  assert.equal(extracted.seo.robots.length, 0);
  assert.equal(extracted.seo.images.length, 0);
});

test('complete deliberate metadata and decorative images need no invented SEO repair', () => {
  const scan = report();
  page(scan, '/', document({ head: '<script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage","name":"Useful page"}</script>', body: '<h1>Useful page</h1><img src="/flourish.svg" alt="">' }));
  assert.deepEqual(analyzeSeo(scan), []);
  assert.equal(createSeoAudit(scan).rules.length, SEO_RULES.length);
  assert.deepEqual(createSeoAudit(scan).pagesEvaluated, [`${origin}/`]);
});

test('missing metadata creates specific advisory fixes without changing HTTP gate severities', () => {
  const scan = report(); page(scan, '/', '<html><head><title> </title><meta name="description" content=""></head><body>Content</body></html>');
  const findings = analyzeReport(scan);
  assert.ok(findings.some((finding) => finding.rule === 'seo-title-missing' && finding.priority === 'high'));
  assert.ok(findings.some((finding) => finding.rule === 'seo-description-missing'));
  assert.ok(findings.some((finding) => finding.rule === 'seo-lang-missing' && finding.category === 'accessibility'));
  assert.ok(findings.every((finding) => finding.severity !== 'error' && finding.fixJa && finding.guideUrl && finding.observations.length));
  assert.ok(findings.every((finding) => finding.evidenceIds.length === 0));
});

test('partial HTML and old reports without SEO extraction are not treated as failed SEO checks', () => {
  const scan = report();
  page(scan, '/partial', '<title></title>', { parseState: 'truncated' });
  page(scan, '/blocked', '', { parseState: 'unavailable', status: 403 });
  const old = page(scan, '/old', ''); delete old.seo;
  assert.deepEqual(analyzeSeo(scan), []);
  assert.deepEqual(createSeoAudit(scan).pagesEvaluated, []);
});

test('duplicate metadata identifies all affected distinct pages but excludes redirected aliases', () => {
  const scan = report();
  page(scan, '/a', document({ canonical: `${origin}/a`, title: 'Same page', description: 'Same description' }));
  page(scan, '/alias-a', document({ canonical: `${origin}/a`, title: 'Same page', description: 'Same description' }), { finalPath: '/a' });
  page(scan, '/b', document({ canonical: `${origin}/b`, title: '  Same   PAGE ', description: 'Same description' }));
  const duplicates = analyzeSeo(scan).filter((finding) => finding.rule === 'seo-title-duplicate');
  assert.equal(duplicates.length, 2);
  assert.deepEqual(duplicates[0].relatedPages, [`${origin}/a`, `${origin}/b`]);
  assert.equal(duplicates[0].observations.length, 2);
  assert.equal(analyzeSeo(scan).filter((finding) => finding.rule === 'seo-description-duplicate').length, 2);
});

test('self-canonical numbered pagination with explicit rel links may share titles and descriptions', () => {
  const scan = report(), first = '/en/genres/g1_2.html', next = '/en/genres/g1_3.html';
  page(scan, first, document({ canonical: origin + first, head: `<link rel="next" href="${next}">` }));
  page(scan, next, document({ canonical: origin + next, head: `<link rel="prev" href="${first}">` }));
  assert.ok(!rules(scan).some(rule => rule.endsWith('-duplicate')));
  assert.equal(scan.references.length, 0, 'pagination metadata must not add requests to the crawl link budget');
  assert.equal(scan.pages[0].seo.paginationLinks[0].evidence, 'rel');
  assert.equal(scan.pages[0].seo.paginationLinks[0].resolvedUrl, origin + next);
  assert.equal(scan.pages[0].seo.canonicals[0].resolvedUrl, origin + first);
  assert.equal(scan.pages[1].seo.canonicals[0].resolvedUrl, origin + next);
});

test('classed or labeled numeric navigation proves filename and query pagination including page one', () => {
  const cases = [
    ['/en/genres/g1_2.html', '/en/genres/g1_3.html', '2', '3'],
    ['/en/genres/g1.html', '/en/genres/g1_2.html', '1', '2'],
    ['/en/list?category=games&page=2', '/en/list?category=games&page=3', '2', '3'],
    ['/en/list?category=games', '/en/list?category=games&paged=2', '1', '2']
  ];
  for (const [first, next, firstNumber, nextNumber] of cases) {
    const scan = report();
    page(scan, first, document({ canonical: origin + first, body: `<h1>List</h1><nav aria-label="Page navigation"><a href="${next}">${nextNumber}</a></nav>` }));
    page(scan, next, document({ canonical: origin + next, body: `<h1>List</h1><div class="wp-pagenavi"><a href="${first}">${firstNumber}</a></div>` }));
    assert.ok(!rules(scan).some(rule => rule.endsWith('-duplicate')), first);
    assert.equal(scan.pages[0].seo.paginationLinks[0].evidence, 'navigation');
  }
});

test('Japanese labeled previous and next navigation proves directory pagination', () => {
  const scan = report(), first = '/blog/', next = '/blog/page/2/';
  page(scan, first, document({ lang: 'ja', canonical: origin + first, body: `<h1>一覧</h1><nav aria-label="ページ送り"><a href="${next}">次のページ</a></nav>` }));
  page(scan, next, document({ lang: 'ja', canonical: origin + next, body: `<h1>一覧</h1><nav aria-label="ページ送り"><a href="${first}">前のページ</a></nav>` }));
  assert.ok(!rules(scan).some(rule => rule.endsWith('-duplicate')));
});

test('ordinary numbered articles remain duplicate findings without proven pagination', () => {
  const scan = report();
  for (const [path, target] of [['/articles/guide_2.html', '/articles/guide_3.html'], ['/articles/guide_3.html', '/articles/guide_2.html']]) {
    page(scan, path, document({ canonical: origin + path, body: `<h1>Article</h1><div class="related-posts"><a href="${target}">3</a></div>` }));
  }
  assert.equal(analyzeSeo(scan).filter(finding => finding.rule === 'seo-title-duplicate').length, 2);
  assert.equal(analyzeSeo(scan).filter(finding => finding.rule === 'seo-description-duplicate').length, 2);
  assert.ok(scan.pages.every(page => page.seo.paginationLinks.length === 0));

  const nextArticles = report();
  page(nextArticles, '/articles/123/', document({ canonical: `${origin}/articles/123/`, head: '<link rel="next" href="/articles/124/">' }));
  page(nextArticles, '/articles/124/', document({ canonical: `${origin}/articles/124/`, head: '<link rel="prev" href="/articles/123/">' }));
  assert.equal(analyzeSeo(nextArticles).filter(finding => finding.rule === 'seo-title-duplicate').length, 2, 'adjacent article IDs are not a supported page-number family');
});

test('article navigation and negated pagination classes never prove a numbered series', () => {
  const cases = [
    { name: 'bare body rel', markup: (target, relation) => `<a rel="${relation}" href="${target}">Next</a>` },
    { name: 'article navigation label', markup: (target, relation) => `<nav aria-label="Article navigation"><a rel="${relation}" href="${target}">${relation === 'next' ? 'Next' : 'Previous'} article</a></nav>` },
    { name: 'article label overrides page-number child', markup: (target, relation, number) => `<nav aria-label="Article navigation"><a class="page-numbers" rel="${relation}" href="${target}">${number}</a></nav>` },
    { name: 'article text overrides pagination class', markup: (target, relation) => `<nav class="pagination"><a rel="${relation}" href="${target}">${relation === 'next' ? 'Next' : 'Previous'} article</a></nav>` },
    ...['no-pagination', 'not-pagination', 'non-pagination', 'pagination-disabled'].map(className => ({ name: className, markup: (target, _relation, number) => `<section class="${className}"><h2>Related articles</h2><a href="${target}">${number}</a></section>` }))
  ];
  for (const { name, markup } of cases) {
    const scan = report();
    for (const number of [2, 3]) {
      const path = `/articles/story_${number}.html`, target = `/articles/story_${number === 2 ? 3 : 2}.html`;
      page(scan, path, document({ canonical: origin + path, body: `<h1>Independent story ${number}</h1>${markup(target, number === 2 ? 'next' : 'prev', number === 2 ? 3 : 2)}` }));
    }
    assert.equal(analyzeSeo(scan).filter(finding => finding.rule.endsWith('-duplicate')).length, 4, name);
    assert.ok(scan.pages.every(page => page.seo.paginationLinks.length === 0), name);
  }
});

test('hidden, inert, and aria-hidden pagination is not evidence for suppressing duplicate findings', () => {
  for (const attribute of ['hidden', 'inert', 'aria-hidden="true"']) {
    const scan = report();
    for (const number of [2, 3]) {
      const path = `/articles/story_${number}.html`, target = `/articles/story_${number === 2 ? 3 : 2}.html`;
      page(scan, path, document({ canonical: origin + path, body: `<h1>Independent story ${number}</h1><section ${attribute}><nav class="pagination"><a href="${target}">${number === 2 ? 3 : 2}</a></nav></section>` }));
    }
    assert.equal(analyzeSeo(scan).filter(finding => finding.rule.endsWith('-duplicate')).length, 4, attribute);
    assert.ok(scan.pages.every(page => page.seo.paginationLinks.length === 0), attribute);
  }
});

test('head next and previous links on numbered filenames require matching unambiguous main headings', () => {
  for (const bodies of [
    ['<h1>A story about cats</h1>', '<h1>A story about dogs</h1>'],
    ['<p>No main heading</p>', '<p>No main heading</p>'],
    ['<h1>Stories</h1><h1>Related</h1>', '<h1>Stories</h1><h1>Related</h1>']
  ]) {
    const scan = report();
    page(scan, '/articles/story_2.html', document({ canonical: `${origin}/articles/story_2.html`, head: '<link rel="next" href="/articles/story_3.html">', body: bodies[0] }));
    page(scan, '/articles/story_3.html', document({ canonical: `${origin}/articles/story_3.html`, head: '<link rel="prev" href="/articles/story_2.html">', body: bodies[1] }));
    assert.equal(analyzeSeo(scan).filter(finding => finding.rule.endsWith('-duplicate')).length, 4, bodies.join(' / '));
  }
});

test('visible pagination context still permits body next and previous links', () => {
  const scan = report();
  for (const number of [2, 3]) {
    const path = `/en/genres/g1_${number}.html`, target = `/en/genres/g1_${number === 2 ? 3 : 2}.html`;
    page(scan, path, document({ canonical: origin + path, body: `<h1>Genre list</h1><nav class="pagination"><a rel="${number === 2 ? 'next' : 'prev'}" href="${target}">${number === 2 ? 'Next' : 'Previous'} page</a></nav>` }));
  }
  assert.ok(!rules(scan).some(rule => rule.endsWith('-duplicate')));
});

test('independent categories or articles sharing pagination metadata are still reviewed', () => {
  const scan = report();
  for (const category of ['g1', 'g2']) for (const number of [2, 3]) {
    const path = `/en/genres/${category}_${number}.html`, other = `/en/genres/${category}_${number === 2 ? 3 : 2}.html`;
    page(scan, path, document({ canonical: origin + path, body: `<h1>List</h1><div class="pagination"><a href="${other}">${number === 2 ? 3 : 2}</a></div>` }));
  }
  assert.equal(analyzeSeo(scan).filter(finding => finding.rule === 'seo-title-duplicate').length, 4);
  const mixed = report();
  page(mixed, '/list?page=2', document({ canonical: `${origin}/list?page=2`, head: '<link rel="next" href="/list?page=3">' }));
  page(mixed, '/list?page=3', document({ canonical: `${origin}/list?page=3`, head: '<link rel="prev" href="/list?page=2">' }));
  page(mixed, '/independent-article', document({ canonical: `${origin}/independent-article` }));
  assert.equal(analyzeSeo(mixed).filter(finding => finding.rule === 'seo-title-duplicate').length, 3, 'one pagination pair must not hide an unrelated duplicate');
});

test('pagination exceptions preserve language, origin, and non-pagination query boundaries', () => {
  const cases = [
    { first: '/en/list?page=2', next: '/ja/list?page=3', firstLang: 'en', nextLang: 'ja' },
    { first: '/list?page=2', next: '/list?page=3', firstLang: 'en', nextLang: 'ja' },
    { first: '/list?page=2&category=a', next: '/list?page=3&category=b' },
    { first: '/list?page=2&sort=newest', next: '/list?page=3&sort=oldest' },
    { first: '/list?page=2', next: 'https://other.test/list?page=3' },
    { first: '/list?page=2', next: '/list?page=3', firstLang: '', nextLang: '' }
  ];
  for (const { first, next, firstLang = 'en', nextLang = 'en' } of cases) {
    const scan = report();
    page(scan, first, document({ lang: firstLang, canonical: new URL(first, origin).href, head: `<link rel="next" href="${next}">` }));
    page(scan, next, document({ lang: nextLang, canonical: new URL(next, origin).href, head: `<link rel="prev" href="${first}">` }));
    assert.equal(analyzeSeo(scan).filter(finding => finding.rule === 'seo-title-duplicate').length, 2, `${first} → ${next} (${firstLang}/${nextLang})`);
  }
});

test('old reports without pagination evidence retain qualified manual-review findings', () => {
  const scan = report();
  for (const number of [2, 3]) {
    const path = `/en/genres/g1_${number}.html`;
    const record = page(scan, path, document({ canonical: origin + path }));
    delete record.seo.paginationLinks; delete record.seo.paginationLinksTruncated;
  }
  const duplicates = analyzeSeo(scan).filter(finding => finding.rule.endsWith('-duplicate'));
  assert.equal(duplicates.length, 4);
  assert.ok(duplicates.every(finding => /paginated sequence may share/u.test(finding.fix) && /ページ送りではタイトル・説明文を共通/u.test(finding.fixJa)));
});

test('pagination metadata exceptions do not suppress conflicting or missing canonical findings', () => {
  const scan = report(), first = '/en/genres/g1_2.html', next = '/en/genres/g1_3.html';
  page(scan, first, document({ canonical: origin + first, head: `<link rel="canonical" href="${origin}/other"><link rel="next" href="${next}">` }));
  page(scan, next, document({ canonical: null, head: `<link rel="prev" href="${first}">` }));
  const found = rules(scan);
  assert.ok(!found.some(rule => rule.endsWith('-duplicate')));
  assert.ok(found.includes('seo-canonical-conflict'));
  assert.ok(found.includes('seo-canonical-missing'));
});

test('pagination evidence is bounded and preserves explicit next links after a long numeric pager', () => {
  const numeric = Array.from({ length: 100 }, (_, index) => `<a href="/en/list?page=${index + 1}">${index + 1}</a>`).join('');
  const extracted = extractPage(document({ body: `<h1>List</h1><nav class="pagination">${numeric}<a rel="next" href="/en/list?page=2">Next</a></nav>` }), { url: `${origin}/en/list?page=1` });
  assert.equal(extracted.seo.paginationLinks.length, 32);
  assert.equal(extracted.seo.paginationLinksTruncated, true);
  assert.ok(extracted.seo.paginationLinks.some(link => link.evidence === 'rel' && link.relation === 'next'));
  assert.equal(extracted.references.length, 101, 'existing navigation links remain ordinary crawl references without duplicate metadata entries');
});

test('large duplicate groups retain every finding with bounded examples and the true affected count', () => {
  const makeGroup = (count) => {
    const scan = report();
    for (let number = 0; number < count; number++) {
      const path = `/page-${String(number).padStart(4, '0')}`;
      page(scan, path, document({ canonical: `${origin}${path}`, title: 'Shared title', description: 'Shared description' }));
    }
    return analyzeSeo(scan).filter((finding) => finding.rule.endsWith('-duplicate'));
  };
  const small = makeGroup(100), large = makeGroup(200);
  assert.equal(small.length, 200);
  assert.equal(large.length, 400);
  for (const finding of large) {
    assert.equal(finding.relatedPageCount, 200);
    assert.equal(finding.relatedPages.length, 50);
    assert.equal(finding.relatedPagesTruncated, true);
    assert.equal(finding.observationCount, 200);
    assert.equal(finding.observations.length, 20);
    assert.match(finding.detail, /first 50 of 200 affected pages/u);
    assert.match(finding.detailJa, /全200ページのうち先頭50件/u);
  }
  const titles = large.filter((finding) => finding.rule === 'seo-title-duplicate');
  assert.equal(new Set(titles.map((finding) => finding.targetUrl)).size, 200);
  assert.equal(titles.at(-1).targetUrl, `${origin}/page-0199`);
  assert.ok(JSON.stringify(large).length < JSON.stringify(small).length * 2.1, 'doubling a duplicate group must not quadruple its serialized findings');
  const exact = makeGroup(50);
  assert.ok(exact.every((finding) => finding.relatedPages.length === 50 && finding.relatedPageCount === 50 && !finding.relatedPagesTruncated));
});

test('intentional canonical copies and noindex pages do not trigger duplicate metadata nags', () => {
  const scan = report();
  page(scan, '/a', document({ canonical: `${origin}/a` }));
  page(scan, '/copy', document({ canonical: `${origin}/a` }));
  page(scan, '/preview', document({ canonical: `${origin}/preview`, head: '<meta name="robots" content="noindex">' }));
  assert.ok(!rules(scan).some((rule) => rule.endsWith('-duplicate')));
  assert.equal(analyzeSeo(scan).filter((finding) => finding.rule === 'seo-noindex').length, 1);
  const noindex = report(); page(noindex, '/', '<title>Private preview</title><meta name="robots" content="none">');
  assert.ok(!rules(noindex).includes('seo-description-missing'));
  assert.ok(!rules(noindex).includes('seo-canonical-missing'));
});

test('repeated identical HTML and HTTP canonical declarations still identify intentional copies', () => {
  const scan = report();
  for (const path of ['/a', '/copy']) {
    page(scan, path, document({ canonical: `${origin}/a` }), { linkHeader: [`<${origin}/a>; rel="canonical"`] });
  }
  const found = rules(scan);
  assert.ok(!found.includes('seo-canonical-conflict'));
  assert.ok(!found.includes('seo-title-duplicate'));
  assert.ok(!found.includes('seo-description-duplicate'));
});

test('truncated metadata labels do not produce false duplicate findings', () => {
  const scan = report(), prefix = 'a'.repeat(1100);
  page(scan, '/a', document({ title: prefix + 'one', canonical: `${origin}/a`, description: 'first' }));
  page(scan, '/b', document({ title: prefix + 'two', canonical: `${origin}/b`, description: 'second' }));
  assert.ok(!rules(scan).includes('seo-title-duplicate'));
});

test('robots meta and headers retain Googlebot scope and restrictive repeated directives', () => {
  const cases = [
    { head: '<meta name="robots" content="index"><meta name="GOOGLEBOT" content="NOINDEX, follow">', headers: [], expected: true },
    { head: '<meta name="googlebot-news" content="noindex"><meta name="bingbot" content="noindex">', headers: [], expected: false },
    { head: '<meta name="robots" content="noindexing">', headers: ['bingbot: noindex, nofollow'], expected: false },
    { head: '', headers: ['googlebot: nofollow, bingbot: noindex'], expected: false },
    { head: '', headers: ['bingbot: noindex, googlebot: index'], expected: false },
    { head: '', headers: ['googlebot-news: noindex'], expected: false },
    { head: '', headers: ['googlebot: nofollow', 'noindex'], expected: true },
    { head: '<meta name="robots" content="index">', headers: ['NoNe'], expected: true },
    { head: '', headers: ['max-snippet:0, max-image-preview:none'], expected: false },
    { head: '', headers: ['otherbot: nofollow, Googlebot: noindex, nofollow'], expected: true },
  ];
  for (const value of cases) {
    const scan = report(), record = page(scan, '/', document({ head: value.head }), { xRobotsTag: value.headers });
    assert.equal(record.seo.indexing.noindex, value.expected, JSON.stringify(value));
    assert.equal(rules(scan).includes('seo-noindex'), value.expected, JSON.stringify(value));
  }
  const body = report(); page(body, '/', document({ body: '<h1>Page</h1><meta name="robots" content="noindex">' }));
  assert.equal(rules(body).includes('seo-noindex'), true);
});

test('HTTP Link canonical is recognized and conflicting HTML canonical is explained', () => {
  const scan = report();
  page(scan, '/', document({ canonical: null }), { linkHeader: ['<https://example.test/a,b>; rel="canonical"; title="one, two", </next>; rel="next"'] });
  assert.ok(!rules(scan).some((rule) => rule.startsWith('seo-canonical-')));
  const conflict = report(); page(conflict, '/', document(), { linkHeader: [`<${origin}/other>; rel="canonical"`] });
  const finding = analyzeSeo(conflict).find((item) => item.rule === 'seo-canonical-conflict');
  assert.equal(finding.observations.length, 2);
  assert.ok(finding.observations.some((item) => item.tag === 'HTTP'));
});

test('canonical checks distinguish invalid URLs, useful relative hints, fragments, placement, and alternate attributes', () => {
  const scan = report();
  page(scan, '/', document({ canonical: 'javascript:alert(1)', head: '<link rel="canonical" href="/guide#section"><link rel="canonical" href="https://example.test/other" hreflang="ja">', body: '<h1>Page</h1><link rel="canonical" href="https://example.test/outside">' }));
  const found = rules(scan);
  for (const rule of ['seo-canonical-invalid', 'seo-canonical-relative', 'seo-canonical-fragment', 'seo-canonical-outside-head', 'seo-canonical-attributes']) assert.ok(found.includes(rule), rule);
  assert.ok(!found.includes('seo-canonical-conflict'), 'invalid, outside-head, and alternate annotations are not competing usable canonical hints');
  const relative = analyzeSeo(scan).find((item) => item.rule === 'seo-canonical-relative');
  assert.equal(relative.severity, 'info');
});

test('image alternatives distinguish missing values from deliberate decorative and ARIA alternatives', () => {
  const scan = report(); page(scan, '/', document({ body: '<h1>Page</h1><img src="/important.jpg"><img src="/decorative.jpg" alt=""><img src="/named.jpg" aria-label="Team photo"><img src="/presentation.jpg" role="presentation"><div hidden><img src="/hidden.jpg"></div><div aria-hidden="true"><img src="/hidden2.jpg"></div><img src="/labelled.jpg" aria-labelledby="caption"><p id="caption">Our team</p><img src="/missing-caption.jpg" aria-labelledby="absent">' }));
  const finding = analyzeSeo(scan).find((item) => item.rule === 'seo-image-alt-missing');
  assert.equal(finding.observations.length, 2);
  assert.equal(finding.observations[0].src, '/important.jpg');
  assert.equal(finding.observations[1].src, '/missing-caption.jpg');
});

test('multiple H1s and ARIA level-one headings do not trigger arbitrary heading penalties', () => {
  const scan = report();
  page(scan, '/a', document({ canonical: `${origin}/a`, body: '<h1>One</h1><h1>Two</h1>' }));
  page(scan, '/b', document({ canonical: `${origin}/b`, body: '<div role="heading" aria-level="1">Topic</div>' }));
  assert.ok(!rules(scan).includes('seo-h1-missing'));
  assert.ok(!rules(scan).includes('seo-h1-multiple'));
});

test('JSON-LD validation is syntax-only and mobile zoom restrictions are actionable', () => {
  const scan = report(); page(scan, '/', document({ head: '<meta name="viewport" content="width=device-width, maximum-scale=1, user-scalable=no"><script type="application/ld+json">{"name":"Bad",}</script><script type="application/ld+json">{"arbitrary":"valid JSON"}</script>' }));
  const findings = analyzeSeo(scan);
  const json = findings.find((finding) => finding.rule === 'seo-structured-data-invalid');
  assert.equal(json.observations.length, 1);
  assert.match(json.detail, /syntax only/u);
  assert.ok(findings.some((finding) => finding.rule === 'seo-viewport-zoom'));
});

test('real HTTP scans preserve distinct robots headers and canonical headers in audit evidence', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/html', 'X-Robots-Tag': ['bingbot: noindex', 'googlebot: noindex'], Link: '<https://example.test/>; rel="canonical"' });
    res.end(document({ canonical: null }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const url = `http://127.0.0.1:${server.address().port}/`;
    const scan = await scanSite({ startUrl: url, allowPrivate: true });
    assert.deepEqual(scan.checks[0].xRobotsTag, ['bingbot: noindex', 'googlebot: noindex']);
    assert.equal(scan.pages[0].seo.indexing.noindex, true);
    assert.deepEqual(scan.seoAudit.pagesEvaluated, [url]);
    assert.ok(scan.findings.some((finding) => finding.rule === 'seo-noindex'));
    assert.ok(!scan.findings.some((finding) => finding.rule === 'seo-canonical-missing'));
  } finally { await new Promise((resolve) => server.close(resolve)); }
});

test('hosted proxy carries scoped robots and HTTP canonicals through the browser transport', async () => {
  const appOrigin = 'https://checker.example.com';
  const worker = createWorker({}, { fetchImpl: async () => new Response(document({ canonical: null }), {
    status: 200, headers: { 'Content-Type': 'text/html', 'X-Robots-Tag': 'bingbot: noindex, googlebot: noindex', Link: '<https://example.com/>; rel="canonical"' },
  }) });
  const fetchUrl = createBrowserFetchUrl((path, options) => worker.fetch(new Request(`${appOrigin}${path}`, {
    ...options, headers: { ...options.headers, Origin: appOrigin },
  })));
  const response = await fetchUrl('https://example.com/', { readMode: 'html' });
  assert.equal(response.check.outcome, 'ok');
  assert.deepEqual(response.check.xRobotsTag, ['bingbot: noindex, googlebot: noindex']);
  const seo = withResponseSeo(extractPage(response.body, { url: 'https://example.com/' }).seo, response.check);
  assert.equal(seo.indexing.noindex, true);
  assert.equal(seo.canonicals[0].fromHeader, true);
  assert.equal(seo.canonicals[0].resolvedUrl, 'https://example.com/');
});
