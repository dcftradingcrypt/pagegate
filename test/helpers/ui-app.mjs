import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';

// Run the shipped UI functions against real IndexedDB transactions. The DOM
// fixture only captures rendered output; persistence and export logic are not
// reimplemented here.
const source = await readFile(new URL('../../web/app.js', import.meta.url), 'utf8');
const startup = source.lastIndexOf('\nsearchEvidence = mountGscPanel(');
assert.ok(startup > 0, 'the app startup boundary is available to the test harness');
// Run the shipped shared modules, supplying their exports to this script VM.
const sharedImport = /^import\s*\{([^}]+)\}\s*from\s*['"]\.\/(coverage-diagnosis|crawl-details|session-store|checkpoint-chunks|checkpoint-journal|session-findings|ai-findings-export|history-identity|crawl-recovery|crawl-recovery-store|crawl-integrity|url-growth-view|url-growth-state|inspection-plan|inspection-recovery|gsc-panel)\.js['"];?\s*$/gm;
const diagnosisBindings = {};
for (const imported of source.matchAll(sharedImport)) {
  const module = await import(`../../web/${imported[2]}.js`);
  for (const field of imported[1].split(',')) {
    const [name, local = name] = field.trim().split(/\s+as\s+/);
    assert.ok(name in module, `the UI shared import ${name} exists`);
    diagnosisBindings[local] = module[name];
  }
}
const executable = source.slice(0, startup).replace(sharedImport, '');

export function app(database = new IDBFactory(), options = {}) {
  const nodes = new Map(), downloads = [], listeners = new Map();
  const radios = ['whole', 'quick', 'custom'].map(value => ({ value, checked: value === 'whole' }));
  const node = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      value: '', max: '', checked: false, hidden: false, open: false,
      textContent: '', innerHTML: '', disabled: false,
      setAttribute() {}, getAttribute() {}, addEventListener() {}, close() {},
      showModal() {}, scrollIntoView() {}, focus() {},
      classList: { toggle() {}, add() {}, remove() {} },
    });
    return nodes.get(selector);
  };
  const document = {
    querySelector: node,
    querySelectorAll: selector => selector === 'input[name="scan-preset"]' ? radios : [],
    getElementById: id => node(`#${id}`), documentElement: {}, body: {},
    addEventListener(type, handler) {
      const handlers = listeners.get(type) || []; handlers.push(handler); listeners.set(type, handlers);
    },
  };
  const context = vm.createContext({
    document, navigator: { language: 'ja' },
    localStorage: { getItem() { return null; }, setItem() {} },
    URL, Blob, console, AbortController, crypto: globalThis.crypto,
    location: { hash: '', protocol: 'https:', href: 'https://pagegate.example/' },
    indexedDB: database, IDBKeyRange,
    setTimeout(fn, delay) { const timer = setTimeout(fn, delay); if (delay > 10) timer.unref(); return timer; },
    clearTimeout,
    window: { scrollTo() {}, addEventListener() {} },
    fetch: options.fetch || (async () => { throw new Error('Unexpected network request'); }),
    __downloads: downloads, ...diagnosisBindings,
  });
  vm.runInContext(executable, context);
  vm.runInContext('saveBlob = (blob, name) => __downloads.push({blob, name});', context);
  const run = code => vm.runInContext(code, context);
  const call = (name, ...args) => { context.__args = args; return run(`${name}(...__args)`); };
  const state = run('state');
  state.mode = 'hosted';
  for (const [id, value] of [['max-pages', '250'], ['max-checks', '2500']]) {
    node(`#${id}`).value = value; node(`#${id}`).max = id === 'max-pages' ? '10000' : '100000';
  }
  node('#respect-robots').checked = true;
  node('#discover-sitemaps').checked = true;
  node('#auto-continue').checked = true;
  const click = async (attributes = {}) => {
    const dataset = Object.fromEntries(Object.entries(attributes)
      .filter(([key]) => key.startsWith('data-'))
      .map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), String(value)]));
    const button = { dataset, hasAttribute: name => Object.hasOwn(attributes, name), getAttribute: name => attributes[name] };
    const event = { target: { closest: () => button }, preventDefault() {} };
    for (const handler of listeners.get('click') || []) await handler(event);
  };
  const input = async (id, value) => {
    node(`#${id}`).value = value;
    const event = { target: { id, value } };
    for (const handler of listeners.get('input') || []) await handler(event);
  };
  const change = async (attributes = {}, checked = false) => {
    const dataset = Object.fromEntries(Object.entries(attributes)
      .filter(([key]) => key.startsWith('data-'))
      .map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), String(value)]));
    const target = { dataset, checked, id: attributes.id || '', name: attributes.name || '',
      hasAttribute: name => Object.hasOwn(attributes, name), getAttribute: name => attributes[name] };
    for (const handler of listeners.get('change') || []) await handler({ target });
  };
  return { state, run, call, node, downloads, context, database, document, click, input, change };
}

export const config = {
  startUrl: 'https://example.com/', basePath: '/', maxPages: 250,
  maxChecks: 2500, discoverSitemaps: true, respectRobots: true,
};
export const url = i => `https://example.com/page-${i}/`;
export function checkpoint(sessionId, batch, { done = false, canContinue = !done } = {}) {
  const audited = Array.from({ length: batch }, (_, i) => url(i));
  const pending = done ? [] : [url(batch), url(batch + 1)];
  return {
    version: 1, sessionId, batch, startUrl: config.startUrl,
    origin: 'https://example.com', basePath: '/', audited, processedOther: [],
    pending, pendingSitemaps: [], reviewedSitemaps: [], discoveryIssues: [],
    discoveryComplete: done, canContinue,
    counts: { audited: audited.length, processedOther: 0, pending: pending.length, known: audited.length + pending.length },
  };
}
export function report(sessionId, batch, count = 0, options = {}) {
  const cp = checkpoint(sessionId, batch, options);
  const references = Array.from({ length: count }, (_, i) => ({
    id: `ref-${i}`, sourceUrl: url(batch), targetUrl: url(batch),
    snippet: `<title>Evidence from batch ${batch}, finding ${i}</title>`,
    text: `Batch ${batch}`, tag: 'title', attribute: '', line: i + 1, column: 1,
  }));
  return {
    schemaVersion: 1, kind: 'scan', toolVersion: '0.6.0',
    startUrl: config.startUrl, effectiveOrigin: cp.origin,
    startedAt: `2026-12-02T00:${String(batch).padStart(2, '0')}:00Z`,
    finishedAt: `2026-12-02T00:${String(batch).padStart(2, '0')}:30Z`, config,
    pages: [{ url: url(batch), finalUrl: url(batch), status: 200, title: `Page ${batch}`, ids: [], referenceIds: references.map(r => r.id), parseState: 'complete' }],
    checks: [{ requestedUrl: url(batch), finalUrl: url(batch), status: 200, contentType: 'text/html', reason: null, outcome: 'ok', redirectChain: [] }],
    references,
    findings: Array.from({ length: count }, (_, i) => ({
      stableKey: `same-key-${i}`, rule: 'seo-title-missing', category: 'seo',
      targetUrl: url(batch), sourceUrl: url(batch), severity: 'warning',
      title: `Suggestion ${batch}/${i}`, titleJa: `改善候補 ${batch}/${i}`,
      detail: `Detail ${batch}/${i}`, fix: `Fix ${batch}/${i}`, evidenceIds: [`ref-${i}`],
    })),
    seoAudit: { version: 1, pagesEvaluated: [url(batch)] },
    coverage: {
      complete: options.done || false, cancelled: false,
      pageLimitReached: !options.done, checkLimitReached: false,
      pagesFetched: 1, checksPerformed: 1, skipped: 0, unverified: 0, notes: [],
    },
    discovery: { version: 1, inventoryScope: 'batch', status: options.done ? 'complete' : 'limited', method: 'links+sitemaps', pages: [], sitemaps: [], excluded: [], notes: [] },
    continuation: cp,
  };
}

