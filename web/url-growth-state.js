// A hold is justified by a repeated, connected sequence of served links, not
// by a URL pattern alone. These helpers run in both the crawler and storage
// validation so an imported checkpoint cannot invent its own hold conditions.
const fail = message => { throw new Error(`URL growth evidence: ${message}`); };
const list = value => Array.isArray(value) ? value : [];
const key = value => JSON.stringify(value);
// This is diagnostic working memory, never a URL/crawl limit. When it fills,
// normal inspection continues and the missing reproduction evidence is shown.
export const URL_GROWTH_EVIDENCE_BYTES = 2 * 1024 * 1024;
const STATE_OVERHEAD_BYTES = 1024;
const sizes = new WeakMap();
const causeIndexes = new WeakMap(), proofIndexes = new WeakMap();
function bytesOf(value) {
  if (!sizes.has(value)) sizes.set(value, key(value).length * 2 + 16);
  return sizes.get(value);
}
function proofBytes(causes, edges) {
  return causes.reduce((sum, cause) => sum + bytesOf(cause), STATE_OVERHEAD_BYTES) + edges.reduce((sum, edge) => sum + bytesOf(edge), 0);
}
function causesForPath(state, path) {
  const causes = list(state?.causes);
  let index = causeIndexes.get(causes);
  if (!index) {
    index = new Map();
    for (const cause of causes) for (const target of new Set(cause.transitions.map(item => item.target.path))) {
      if (!index.has(target)) index.set(target, []);
      index.get(target).push(cause);
    }
    if (Object.isFrozen(causes)) causeIndexes.set(causes, index);
  }
  return index.get(path) ?? [];
}
function proofIndex(cause) {
  let index = proofIndexes.get(cause);
  if (!index) {
    index = { witnesses: new Set(cause.witnessUrls), targets: new Map() };
    for (const transition of cause.transitions) {
      if (!index.targets.has(transition.target.path)) index.targets.set(transition.target.path, []);
      index.targets.get(transition.target.path).push(transition);
    }
    if (Object.isFrozen(cause)) proofIndexes.set(cause, index);
  }
  return index;
}
function freeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const item of Object.values(value)) freeze(item);
  return Object.freeze(value);
}

function url(value, origin) {
  if (typeof value !== 'string' || !/^(?:\/|https?:\/\/)/iu.test(value)) return null;
  try {
    const parsed = new URL(value, origin);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin || parsed.username || parsed.password) return null;
    return parsed;
  } catch { return null; }
}
function identity(value, origin) {
  const parsed = url(value, origin);
  if (!parsed) return null;
  parsed.hash = '';
  return parsed.href;
}
function requestIdentity(value, origin) {
  try {
    const parsed = new URL(value, origin);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    parsed.hash = '';
    return parsed.href;
  } catch { return null; }
}
function nested(value, origin) {
  const parsed = url(value, origin);
  return parsed ? { url: identity(value, origin), fragment: parsed.hash, absolute: /^https?:\/\//iu.test(value) } : null;
}
function sourcePattern(source, previous, origin) {
  const sourceUrl = url(source, origin), entries = [...sourceUrl.searchParams];
  const inherited = previous && previous.targetUrl === source ? previous.transition.target.query : [];
  return {
    path: sourceUrl.pathname,
    query: entries.map(([name, value], index) => inherited[index]?.kind !== 'literal' && inherited[index] && nested(value, origin)
      ? { name, kind: 'history' } : { name, kind: 'literal', value }),
  };
}

// Only directly observed copies are dynamic. URL-shaped inputs, page numbers,
// languages, product IDs, and repeated/ordered ordinary values stay literal.
function transitionFor(edge, previous, origin) {
  const source = url(edge.sourceUrl, origin), target = url(edge.targetUrl, origin);
  if (!source || !target || edge.targetUrl.length <= edge.sourceUrl.length) return null;
  const pattern = sourcePattern(edge.sourceUrl, previous, origin), entries = [...source.searchParams];
  let copiesSource = false;
  const query = [...target.searchParams].map(([name, value]) => {
    const child = nested(value, origin);
    if (child?.url === edge.sourceUrl) {
      copiesSource = true;
      return { name, kind: 'source-url', fragment: child.fragment, absolute: child.absolute };
    }
    if (child) for (let index = 0; index < entries.length; index++) {
      if (pattern.query[index].kind !== 'history') continue;
      if (nested(entries[index][1], origin)?.url === child.url) return { name, kind: 'source-query-url', sourceIndex: index, fragment: child.fragment, absolute: child.absolute };
    }
    return { name, kind: 'literal', value };
  });
  return copiesSource ? { source: pattern, target: { path: target.pathname, query } } : null;
}

function matchesTransition(sourceValue, targetValue, transition, origin) {
  const source = url(sourceValue, origin), target = url(targetValue, origin);
  if (!source || !target || source.pathname !== transition.source.path || target.pathname !== transition.target.path) return false;
  const sourceEntries = [...source.searchParams], targetEntries = [...target.searchParams];
  if (sourceEntries.length !== transition.source.query.length || targetEntries.length !== transition.target.query.length) return false;
  for (let index = 0; index < sourceEntries.length; index++) {
    const [name, value] = sourceEntries[index], rule = transition.source.query[index];
    if (name !== rule.name || (rule.kind === 'literal' ? value !== rule.value : !nested(value, origin))) return false;
  }
  for (let index = 0; index < targetEntries.length; index++) {
    const [name, value] = targetEntries[index], rule = transition.target.query[index];
    if (name !== rule.name) return false;
    if (rule.kind === 'literal') { if (value !== rule.value) return false; continue; }
    const child = nested(value, origin);
    if (!child || child.fragment !== rule.fragment || child.absolute !== rule.absolute) return false;
    const expected = rule.kind === 'source-url' ? identity(sourceValue, origin) : nested(sourceEntries[rule.sourceIndex]?.[1], origin)?.url;
    if (!expected || child.url !== expected) return false;
  }
  return true;
}

function predecessors(targetValue, transition, origin) {
  const target = url(targetValue, origin);
  if (!target || target.pathname !== transition.target.path) return [];
  const entries = [...target.searchParams], result = [];
  if (entries.length !== transition.target.query.length) return result;
  for (let index = 0; index < entries.length; index++) {
    if (transition.target.query[index].kind !== 'source-url') continue;
    const parent = nested(entries[index][1], origin)?.url;
    if (parent && parent.length < targetValue.length && matchesTransition(parent, targetValue, transition, origin)) result.push(parent);
  }
  return result;
}

// Follow only the demonstrated transformations backwards. Finding a witness
// buried inside some unrelated URL-valued input is not enough to match a hold.
function witnessedAncestry(value, cause, origin) {
  const { witnesses, targets } = proofIndex(cause), pending = [value], visited = new Set();
  while (pending.length) {
    const current = pending.pop();
    if (witnesses.has(current)) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const path = url(current, origin)?.pathname;
    for (const transition of targets.get(path) ?? []) pending.push(...predecessors(current, transition, origin));
  }
  return false;
}

export function matchUrlGrowthCause(value, state, { origin } = {}) {
  const target = identity(value, origin);
  if (!target) return null;
  for (const cause of causesForPath(state, url(target, origin).pathname)) for (const transition of proofIndex(cause).targets.get(url(target, origin).pathname) ?? []) {
    for (const source of predecessors(target, transition, origin)) if (witnessedAncestry(source, cause, origin)) return cause;
  }
  return null;
}

export function matchUrlGrowthEdge(sourceValue, reference, state, { origin } = {}) {
  const source = identity(sourceValue, origin), target = identity(reference?.targetUrl, origin);
  if (!source || !target || reference?.kind !== 'link') return null;
  for (const cause of causesForPath(state, url(target, origin).pathname)) {
    if (!cause.transitions.some(transition => matchesTransition(source, target, transition, origin))) continue;
    if (witnessedAncestry(source, cause, origin)) return cause;
  }
  return null;
}

function edgeRecord(value, origin) {
  if (!value || typeof value !== 'object') fail('invalid link witness.');
  const sourceUrl = identity(value.sourceUrl, origin), targetUrl = identity(value.targetUrl, origin);
  if (!sourceUrl || !targetUrl || sourceUrl !== value.sourceUrl || targetUrl !== value.targetUrl || sourceUrl.length > 32768 || targetUrl.length > 32768 ||
      value.sourceStatus !== 200 || value.sourceParseState !== 'complete') fail('a witness requires complete same-site HTML and its exact URLs.');
  const requestedUrl = requestIdentity(value.requestedUrl ?? sourceUrl, origin), finalUrl = identity(value.finalUrl ?? sourceUrl, origin);
  if (!requestedUrl || requestedUrl.length > 32768 || finalUrl !== sourceUrl) fail('invalid source request evidence.');
  const rawHref = value.rawHref ?? null;
  if ((rawHref !== null && (typeof rawHref !== 'string' || rawHref.length * 2 > URL_GROWTH_EVIDENCE_BYTES)) || typeof value.referenceId !== 'string' || value.referenceId.length > 33000) fail('invalid href evidence.');
  // A base element can change resolution; the observed resolved target remains
  // authoritative. Keep the exact raw attribute, not a rewritten URL snippet.
  return { sourceUrl, targetUrl, rawHref, referenceId: value.referenceId, sourceStatus: 200, sourceParseState: 'complete', requestedUrl, finalUrl,
    ...(Number.isSafeInteger(value.line) && value.line >= 0 ? { line: value.line } : {}),
    ...(Number.isSafeInteger(value.column) && value.column >= 0 ? { column: value.column } : {}) };
}

function causeId(evidence, cycleStart) {
  // The full proof is independently validated; this short ID is presentation
  // identity only, never permission to hold a URL.
  const value = key([evidence[cycleStart].sourceUrl, evidence.at(-1).sourceUrl, evidence.at(-1).targetUrl]);
  let a = 2166136261, b = 2246822507;
  for (let index = 0; index < value.length; index++) { a = Math.imul(a ^ value.charCodeAt(index), 16777619); b = Math.imul(b ^ value.charCodeAt(index), 3266489909); }
  return `url-growth-${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`;
}

function makeCause(evidence, cycleStart, origin) {
  const computed = []; let previous = null;
  for (const edge of evidence) {
    if (previous && previous.targetUrl !== edge.sourceUrl) fail('the reproduction links are not connected.');
    const transition = transitionFor(edge, previous, origin);
    if (!transition) fail('the recorded href does not copy the source URL.');
    previous = { ...edge, transition }; computed.push(previous);
  }
  const first = computed[cycleStart], last = computed.at(-1);
  if (!first || cycleStart >= computed.length - 1 || first.sourceUrl === last.sourceUrl || first.sourceUrl.length >= last.sourceUrl.length ||
      key(first.transition) !== key(last.transition) || !first.transition.source.query.some(item => item.kind === 'history')) fail('the proof does not reproduce the same history-copy transition.');
  const transitions = [...new Map(computed.slice(cycleStart, -1).map(edge => [key(edge.transition), edge.transition])).values()];
  const paths = [...new Set(transitions.flatMap(item => [item.source.path, item.target.path]))];
  const parameters = [...new Set(transitions.flatMap(item => item.target.query.filter(field => field.kind !== 'literal').map(field => field.name)))];
  return {
    id: causeId(evidence, cycleStart), status: 'reproduced', cycleStart, paths, parameters, evidence, transitions,
    witnessUrls: computed.slice(cycleStart, -1).map(edge => edge.sourceUrl),
  };
}

export function validateUrlGrowthState(value, { origin } = {}) {
  if (value == null) return null;
  if (!value || value.version !== 1 || !Array.isArray(value.causes) || !Array.isArray(value.evidenceEdges)) fail('invalid saved state.');
  const causes = [], ids = new Set();
  for (const input of value.causes) {
    if (!input || input.status !== 'reproduced' || !Number.isSafeInteger(input.cycleStart) || input.cycleStart < 0 || !Array.isArray(input.evidence)) fail('invalid reproduced cause.');
    const cause = makeCause(input.evidence.map(edge => edgeRecord(edge, origin)), input.cycleStart, origin);
    if (input.id !== cause.id || key(input.transitions) !== key(cause.transitions) || key(input.witnessUrls) !== key(cause.witnessUrls) || key(input.paths) !== key(cause.paths) || key(input.parameters) !== key(cause.parameters) || ids.has(cause.id)) fail('the saved hold rule does not match its reproduction evidence.');
    ids.add(cause.id); causes.push(cause);
  }
  const seen = new Set(), evidenceEdges = [];
  for (const input of value.evidenceEdges) {
    const edge = edgeRecord(input, origin), id = `${edge.sourceUrl}\n${edge.targetUrl}`;
    if (seen.has(id)) fail('duplicate saved link witness.');
    if (!transitionFor(edge, null, origin)) fail('the saved href does not copy its source URL.');
    seen.add(id); evidenceEdges.push(edge);
  }
  let limitation;
  if (value.limitation !== undefined) {
    const item = value.limitation;
    if (!item || item.reason !== 'evidence-memory-budget' || item.byteBudget !== URL_GROWTH_EVIDENCE_BYTES || !Number.isSafeInteger(item.unretainedEdges) || item.unretainedEdges < 1) fail('invalid diagnostic memory limitation.');
    limitation = { reason: item.reason, unretainedEdges: item.unretainedEdges, byteBudget: item.byteBudget };
  }
  if (proofBytes(causes, evidenceEdges) > URL_GROWTH_EVIDENCE_BYTES) fail('saved diagnostic evidence exceeds its working-memory budget; crawl URLs are retained separately.');
  return freeze({ version: 1, causes, evidenceEdges, ...(limitation ? { limitation } : {}) });
}

export function createUrlGrowthMonitor({ origin, state = null } = {}) {
  const initial = validateUrlGrowthState(state, { origin }) ?? freeze({ version: 1, causes: [], evidenceEdges: [] });
  let causes = initial.causes, edges = initial.evidenceEdges, limitation = initial.limitation, cached = initial, dirty = false;
  let retainedBytes = proofBytes(causes, edges);
  const byTarget = new Map(), byPair = new Set();
  function index(edge, preparedTransition = null) {
    const previous = byTarget.get(edge.sourceUrl), transition = preparedTransition ?? transitionFor(edge, previous, origin);
    if (!transition) return;
    const record = { ...edge, transition, previous };
    if (!byTarget.has(edge.targetUrl)) byTarget.set(edge.targetUrl, record);
    byPair.add(`${edge.sourceUrl}\n${edge.targetUrl}`);
    return record;
  }
  // Parents precede children in live observations. Saved cause proofs preserve
  // that order and seed recognition without re-inspecting historical pages.
  function rebuildIndex() {
    byTarget.clear(); byPair.clear();
    for (const cause of causes) for (const edge of cause.evidence) index(edge);
    for (const edge of edges) index(edge);
  }
  rebuildIndex();
  const current = () => ({ version: 1, causes, evidenceEdges: edges, ...(limitation ? { limitation } : {}) });
  const snapshot = () => {
    if (dirty) { cached = freeze(current()); dirty = false; }
    return cached;
  };
  function evidenceLimited() {
    limitation = { reason: 'evidence-memory-budget', unretainedEdges: (limitation?.unretainedEdges ?? 0) + 1, byteBudget: URL_GROWTH_EVIDENCE_BYTES };
    dirty = true;
  }
  function observePage(page, references = []) {
    if (page?.status !== 200 || page.parseState !== 'complete' || page.seo?.version !== 1 || page.evidenceTruncated) return snapshot();
    const sourceUrl = identity(page.finalUrl ?? page.url, origin);
    if (!sourceUrl) return snapshot();
    for (const reference of references) {
      if (reference.kind !== 'link' || identity(reference.sourceUrl, origin) !== sourceUrl) continue;
      if (matchUrlGrowthEdge(sourceUrl, reference, current(), { origin })) continue;
      const targetUrl = identity(reference.targetUrl, origin);
      if (!targetUrl || byPair.has(`${sourceUrl}\n${targetUrl}`)) continue;
      const edge = { sourceUrl, targetUrl, rawHref: typeof reference.rawHref === 'string' ? reference.rawHref : typeof reference.raw === 'string' ? reference.raw : null, referenceId: String(reference.id ?? ''), sourceStatus: 200, sourceParseState: 'complete', requestedUrl: requestIdentity(page.url, origin) ?? sourceUrl, finalUrl: sourceUrl,
        ...(Number.isSafeInteger(reference.line) ? { line: reference.line } : {}), ...(Number.isSafeInteger(reference.column) ? { column: reference.column } : {}) };
      const transition = transitionFor(edge, byTarget.get(edge.sourceUrl), origin);
      if (!transition) continue;
      const edgeBytes = bytesOf(edge);
      if (retainedBytes + edgeBytes > URL_GROWTH_EVIDENCE_BYTES) { evidenceLimited(); continue; }
      const record = index(edge, transition);
      if (edges === cached.evidenceEdges) edges = [...edges];
      edges.push(edge); retainedBytes += edgeBytes; dirty = true;
      const chain = []; let ancestor = record;
      while (ancestor) { chain.push(ancestor); ancestor = ancestor.previous; }
      chain.reverse();
      const signature = key(record.transition);
      const cycleStart = chain.findIndex((item, index) => index < chain.length - 1 && item.sourceUrl.length < record.sourceUrl.length && key(item.transition) === signature && item.transition.source.query.some(field => field.kind === 'history'));
      if (cycleStart < 0) continue;
      const evidence = chain.map(({ transition, previous, ...item }) => item), cause = makeCause(evidence, cycleStart, origin);
      // Once reproduced, retain its first proof. Matching URL variants remain
      // in the crawler's pending ledger; they do not multiply this proof store.
      const provenPairs = new Set(evidence.map(item => `${item.sourceUrl}\n${item.targetUrl}`));
      const nextCauses = causes.some(existing => existing.id === cause.id) ? causes : [...causes, cause];
      const nextEdges = edges.filter(item => !provenPairs.has(`${item.sourceUrl}\n${item.targetUrl}`) && !matchUrlGrowthEdge(item.sourceUrl, { kind: 'link', targetUrl: item.targetUrl }, { causes: nextCauses }, { origin }));
      const nextBytes = proofBytes(nextCauses, nextEdges);
      if (nextBytes > URL_GROWTH_EVIDENCE_BYTES) { evidenceLimited(); continue; }
      causes = nextCauses; edges = nextEdges; retainedBytes = nextBytes; rebuildIndex();
    }
    return snapshot();
  }
  function probePriority(value) {
    const target = identity(value, origin), record = target && byTarget.get(target);
    if (!record || matchUrlGrowthCause(target, current(), { origin })) return 0;
    const targetPath = url(target, origin).pathname;
    for (let previous = record; previous; previous = previous.previous) {
      if (url(previous.sourceUrl, origin).pathname === targetPath) return 3;
    }
    return record.previous ? 2 : 1;
  }
  return {
    observePage, snapshot, probePriority,
    hasWitnessTarget: value => probePriority(value) > 0,
    probeTargets: () => [...new Set(edges.map(edge => edge.targetUrl))].filter(value => probePriority(value) > 0),
    matchUrl: value => matchUrlGrowthCause(value, current(), { origin }),
    matchEdge: (source, reference) => matchUrlGrowthEdge(source, reference, current(), { origin }),
  };
}
