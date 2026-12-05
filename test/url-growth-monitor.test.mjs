import test from 'node:test';
import assert from 'node:assert/strict';
import { createUrlGrowthMonitor, matchUrlGrowthCause, validateUrlGrowthState, URL_GROWTH_EVIDENCE_BYTES } from '../web/url-growth-state.js';
import { extractPage } from '../src/extract.mjs';

const origin = 'https://example.test';
const absolute = value => new URL(value, origin).href;
const page = (value, overrides = {}) => ({ url: absolute(value), finalUrl: absolute(value), status: 200, parseState: 'complete', seo: { version: 1 }, ...overrides });
const ref = (source, target, overrides = {}) => ({ id: `ref-${source}`, kind: 'link', sourceUrl: absolute(source), targetUrl: absolute(target), rawHref: target, ...overrides });
function next(source, path) {
  const target = new URL(path, origin), previous = new URL(source, origin);
  target.searchParams.set('history', previous.pathname + previous.search);
  return target.href;
}
function reproduce({ source = `${origin}/a`, monitor = createUrlGrowthMonitor({ origin }) } = {}) {
  const observed = [];
  for (let index = 0; index < 8 && !monitor.snapshot().causes.length; index++) {
    const target = next(source, new URL(source).pathname === '/a' ? '/b' : '/a');
    observed.push({ source, target }); monitor.observePage(page(source), [ref(source, target)]); source = target;
  }
  return { monitor, observed, target: source };
}

test('a connected repeated copy transition reproduces growth before fetching the next URL', () => {
  const { monitor, observed, target } = reproduce(), saved = monitor.snapshot();
  assert.equal(saved.causes.length, 1); assert.ok(observed.length < 8);
  assert.equal(saved.causes[0].status, 'reproduced');
  assert.deepEqual(saved.causes[0].paths.toSorted(), ['/a', '/b']);
  assert.deepEqual(saved.causes[0].parameters, ['history']);
  assert.equal(saved.causes[0].evidence.at(-1).targetUrl, target);
  assert.equal(monitor.matchUrl(target)?.id, saved.causes[0].id);
  assert.equal(monitor.matchEdge(observed.at(-1).source, ref(observed.at(-1).source, target))?.id, saved.causes[0].id);
  assert.deepEqual(validateUrlGrowthState(JSON.parse(JSON.stringify(saved)), { origin }), saved);
});

test('normal return URLs, a nested shape alone, URL inputs, finite stages, and disconnected examples do not establish a hold', () => {
  const monitor = createUrlGrowthMonitor({ origin });
  const cases = [
    ['/a', '/b?return_to=%2Fa'],
    ['/inspect?url=%2Fa%3Fnext%3D%252Fa', '/inspect?url=%2Fother'],
    ['/stage?step=1', next('/stage?step=1', '/stage?step=2')],
    ['/stage?step=2', next('/stage?step=2', '/stage?step=3')],
    ['/a?history=%2Funknown', next('/a?history=%2Funknown', '/b')],
    ['/a?history=%2Fdifferent', next('/a?history=%2Fdifferent', '/b')],
  ];
  for (const [source, target] of cases) monitor.observePage(page(source), [ref(source, target)]);
  assert.equal(monitor.snapshot().causes.length, 0);
  for (const [, target] of cases) assert.equal(monitor.matchUrl(absolute(target)), null);
});

test('meaningful query values, path, language, query order and repeated values cannot inherit another transition hold', () => {
  const { monitor, target } = reproduce();
  for (const mutate of [
    value => { value.pathname = '/en/a'; },
    value => { value.searchParams.set('page', '2'); },
    value => { value.searchParams.set('items', 'a,c'); },
    value => { value.searchParams.append('history', '/other'); },
    value => { value.searchParams.set('q', target); },
  ]) {
    const candidate = new URL(target); mutate(candidate); assert.equal(monitor.matchUrl(candidate.href), null, candidate.href);
  }
  const unrelated = new URL('/inspect', origin); unrelated.searchParams.set('url', target);
  assert.equal(monitor.matchUrl(unrelated.href), null, 'a literal witness inside an unrelated URL input cannot match');
  assert.equal(monitor.matchEdge(`${origin}/independent`, ref('/independent', target)), null);
});

test('a changed ordinary field inside the copied history breaks ancestry even when it still contains a witness', () => {
  const { monitor, target } = reproduce(), changed = new URL(target);
  const parent = new URL(changed.searchParams.get('history'), origin); parent.searchParams.set('page', '2');
  changed.searchParams.set('history', parent.pathname + parent.search);
  assert.equal(monitor.matchUrl(changed.href), null);
});

test('proof survives a save boundary, grows from actual links, and retains no repeated variant ledger', () => {
  let monitor = createUrlGrowthMonitor({ origin }), source = `${origin}/a`;
  const firstTarget = next(source, '/b'); monitor.observePage(page(source), [ref(source, firstTarget)]);
  monitor = createUrlGrowthMonitor({ origin, state: JSON.parse(JSON.stringify(monitor.snapshot())) });
  const { observed, target } = reproduce({ source: firstTarget, monitor });
  assert.equal(monitor.snapshot().causes.length, 1);
  const saved = monitor.snapshot(), bytes = JSON.stringify(saved).length;
  source = target;
  for (let index = 0; index < 10; index++) {
    const following = next(source, new URL(source).pathname === '/a' ? '/b' : '/a');
    assert.ok(monitor.matchUrl(following)); monitor.observePage(page(source), [ref(source, following)]); source = following;
  }
  assert.equal(JSON.stringify(monitor.snapshot()).length, bytes);
  assert.equal(saved.causes.length, 1); assert.ok(observed.length < 8);
});

test('404, partial HTML, resource responses and redirects away from copied URLs do not reproduce growth', () => {
  for (const override of [{ status: 404 }, { status: 403 }, { status: 429 }, { parseState: 'truncated' }, { evidenceTruncated: true }, { seo: undefined }]) {
    const monitor = createUrlGrowthMonitor({ origin }); let source = `${origin}/a`;
    for (let index = 0; index < 6; index++) {
      const target = next(source, new URL(source).pathname === '/a' ? '/b' : '/a');
      monitor.observePage(page(source, override), [ref(source, target)]); source = target;
    }
    assert.equal(monitor.snapshot().causes.length, 0, JSON.stringify(override));
  }
  const monitor = createUrlGrowthMonitor({ origin });
  const target = next('/a', '/b'); monitor.observePage(page('/a'), [ref('/a', target)]);
  monitor.observePage(page(target, { finalUrl: absolute('/clean') }), [ref('/clean', '/a')]);
  assert.equal(monitor.snapshot().causes.length, 0);
});

test('saved rules must be derived from complete connected proof, not caller supplied templates', () => {
  const { monitor } = reproduce(), saved = monitor.snapshot();
  const forged = JSON.parse(JSON.stringify(saved)); forged.causes[0].transitions[0].source.path = '/anything';
  assert.throws(() => validateUrlGrowthState(forged, { origin }), /does not match/u);
  const disconnected = JSON.parse(JSON.stringify(saved)); disconnected.causes[0].evidence[1].sourceUrl = absolute('/unrelated');
  assert.throws(() => validateUrlGrowthState(disconnected, { origin }), /connected|source request/u);
  assert.equal(matchUrlGrowthCause(absolute('/a'), saved, { origin }), null);
});

test('parallel copied history keeps comparison item selection and exact href evidence', () => {
  const monitor = createUrlGrowthMonitor({ origin });
  let source = new URL('/compare?items=one%2Ctwo', origin).href;
  const evidence = [];
  for (let index = 0; index < 8 && !monitor.snapshot().causes.length; index++) {
    const previous = new URL(source), target = new URL(previous.pathname === '/compare' ? '/products/one' : '/compare', origin);
    if (target.pathname === '/compare') {
      target.searchParams.set('items', 'one,two,three');
      target.searchParams.set('from', previous.searchParams.get('from'));
      target.searchParams.set('product-from', previous.pathname + previous.search + '#product-comparison');
    } else target.searchParams.set('from', previous.pathname + previous.search + '#comparison-reviews');
    const href = target.pathname + target.search + '#details';
    const html = `<a href="${href.replaceAll('&', '&amp;')}">Details</a>`;
    const parsed = extractPage(html, { url: source });
    assert.equal(parsed.references[0].rawHref, href);
    monitor.observePage(page(source), parsed.references); evidence.push({ source, target: target.href, href }); source = target.href;
  }
  const saved = monitor.snapshot(); assert.equal(saved.causes.length, 1);
  assert.ok(saved.causes[0].parameters.includes('product-from'));
  assert.equal(saved.causes[0].evidence.at(-1).rawHref, evidence.at(-1).href);
  assert.ok(monitor.matchUrl(source));
  const changed = new URL(source); changed.searchParams.set('items', 'one,other');
  assert.equal(monitor.matchUrl(changed.href), null, 'different selected products remain separately inspectable');
  assert.deepEqual(validateUrlGrowthState(JSON.parse(JSON.stringify(saved)), { origin }), saved);
});

test('published proof snapshots are immutable and original cross-origin requests remain recorded', () => {
  const monitor = createUrlGrowthMonitor({ origin }), target = next('/a', '/b');
  monitor.observePage(page('/a', { url: 'https://old.example.test/a' }), [ref('/a', target)]);
  const snapshot = monitor.snapshot();
  assert.equal(snapshot.evidenceEdges[0].requestedUrl, 'https://old.example.test/a');
  assert.deepEqual(validateUrlGrowthState(JSON.parse(JSON.stringify(snapshot)), { origin }), snapshot);
  assert.throws(() => { snapshot.evidenceEdges[0].targetUrl = absolute('/forged'); }, TypeError);
  assert.throws(() => { snapshot.evidenceEdges.push({}); }, TypeError);
});

test('extract retains the full raw href when the ordinary snippet is shorter', () => {
  const href = `/target?return_to=${encodeURIComponent(`/source?q=${'a'.repeat(700)}`)}`;
  const parsed = extractPage(`<a href="${href}">Next</a><img src="/image.png">`, { url: absolute('/source') });
  assert.equal(parsed.references[0].rawHref, href);
  assert.ok(parsed.references[0].snippet.length <= 500);
  assert.equal(parsed.references[1].rawHref, undefined);
});

test('the diagnostic memory budget preserves established proof and records incomplete reproduction without matching omitted witnesses', () => {
  const { monitor, target: held } = reproduce(), causeId = monitor.snapshot().causes[0].id;
  const links = [];
  for (let index = 0; index < 100; index++) {
    const source = `${origin}/source-${index}?value=${'x'.repeat(3000)}`;
    const target = next(source, `/destination-${index}`); links.push(target);
    monitor.observePage(page(source), [ref(source, target)]);
  }
  const saved = monitor.snapshot();
  assert.equal(saved.causes[0].id, causeId); assert.equal(monitor.matchUrl(held)?.id, causeId);
  assert.equal(saved.limitation.reason, 'evidence-memory-budget');
  assert.ok(saved.limitation.unretainedEdges > 0);
  assert.equal(saved.limitation.byteBudget, URL_GROWTH_EVIDENCE_BYTES);
  assert.ok(JSON.stringify(saved).length * 2 < URL_GROWTH_EVIDENCE_BYTES);
  for (const target of links) assert.equal(monitor.matchUrl(target), null, 'incomplete reproduction cannot invent a hold');
  const restored = createUrlGrowthMonitor({ origin, state: JSON.parse(JSON.stringify(saved)) });
  assert.deepEqual(restored.snapshot(), saved);
  assert.equal(restored.matchUrl(held)?.id, causeId);
});

test('probe priority only orders actual served copy links and never fetches a held continuation', () => {
  const monitor = createUrlGrowthMonitor({ origin }), a = absolute('/a'), b = next(a, '/b');
  monitor.observePage(page(a), [ref(a, b)]);
  assert.equal(monitor.probePriority(b), 1);
  assert.equal(monitor.probePriority(absolute('/invented')), 0);
  const c = next(b, '/c'), again = next(b, '/a');
  monitor.observePage(page(b), [ref(b, c), ref(b, again)]);
  assert.equal(monitor.probePriority(c), 2);
  assert.equal(monitor.probePriority(again), 3);
  assert.deepEqual(new Set(monitor.probeTargets()), new Set([b, c, again]));
  assert.equal(monitor.snapshot().causes.length, 0, 'scheduling preference is not reproduction proof');
  const { monitor: complete, target } = reproduce();
  assert.equal(complete.probePriority(target), 0);
  assert.equal(complete.hasWitnessTarget(target), false);
});
