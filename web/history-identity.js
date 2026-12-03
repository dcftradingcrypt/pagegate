/**
 * Restore an already validated portable backup under a fresh session identity.
 * Only identity headers change: reports, evidence and the large URL ledger
 * remain shared. This helper does not generate IDs or alter browser storage.
 */
export function rekeySavedCrawl(report, newSessionId) {
  const bundle = report?.savedCrawl, oldSessionId = bundle?.sessionId;
  if (!bundle || bundle.version !== 1 || typeof oldSessionId !== 'string' || !oldSessionId || !Array.isArray(bundle.batches)) {
    throw new TypeError('A validated saved crawl backup is required.');
  }
  if (typeof newSessionId !== 'string' || !/^[A-Za-z\d_-]{1,100}$/u.test(newSessionId) || newSessionId === oldSessionId) {
    throw new TypeError('A different valid session ID is required.');
  }

  const identity = value => value?.sessionId === oldSessionId ? { ...value, sessionId: newSessionId } : value;
  const deltaIdentity = value => {
    if (!value || typeof value !== 'object') return value;
    const next = identity(value), summary = identity(value.summary);
    return summary === value.summary ? next : { ...next, summary };
  };
  const scanIdentity = scan => {
    if (!scan || typeof scan !== 'object') return scan;
    let next = scan;
    for (const key of ['continuation', 'crawlProgress', 'continuationDelta']) {
      const value = key === 'continuationDelta' ? deltaIdentity(scan[key]) : identity(scan[key]);
      if (value === scan[key]) continue;
      if (next === scan) next = { ...scan };
      next[key] = value;
    }
    return next;
  };

  const savedCrawl = {
    ...bundle,
    sessionId: newSessionId,
    batches: bundle.batches.map(item => ({ ...item, report: scanIdentity(item.report) })),
  };
  if (Object.hasOwn(bundle, 'checkpoint')) savedCrawl.checkpoint = identity(bundle.checkpoint);
  if (report.kind === 'comparison') {
    return { ...report, current: scanIdentity(report.current), baseline: scanIdentity(report.baseline), savedCrawl };
  }
  return { ...scanIdentity(report), savedCrawl };
}
