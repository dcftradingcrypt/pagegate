import {
  canonicalSiteUrl, effectiveFragment, findCheck, findPage, hasAnchor, isCompletePage,
  isSuccessful, pageReferences, referencesTo, resolveSitePath, withoutFragment, withReportIndex,
} from './compare.mjs';
import { analyzeSeo } from './seo.mjs';

const HTML_TYPES = new Set(['text/html', 'application/xhtml+xml']);
const ASSET_KINDS = new Set(['image', 'script', 'stylesheet']);
const mimeType = (type) => String(type ?? '').split(';', 1)[0].trim().toLowerCase();

/** Findings represent observed HTTP/HTML facts, not browser or business-flow tests. */
export function analyzeReport(report) {
  return withReportIndex(report, () => analyzeIndexedReport(report));
}

function analyzeIndexedReport(report) {
  const findings = new Map();
  const findingEvidence = new Map();
  const references = report.references ?? [];
  const seeded = new Set((report.config?.seedUrls ?? []).map(withoutFragment));
  const referencesFor = (target) => referencesTo(report, target);
  const add = ({ rule, severity = 'error', targetUrl, sourceUrl, evidence = [], title, detail, fix, stableKey }) => {
    const key = stableKey ?? `${rule}|${canonicalSiteUrl(targetUrl, report, { fragment: rule === 'missing-anchor' })}`;
    const previous = findings.get(key);
    if (previous) {
      const ids = findingEvidence.get(key);
      for (const reference of evidence) if (!ids.has(reference.id)) { ids.add(reference.id); previous.evidenceIds.push(reference.id); }
      return;
    }
    const ids = new Set(evidence.map((reference) => reference.id));
    findingEvidence.set(key, ids);
    findings.set(key, {
      stableKey: key, rule, severity,
      sourceUrl: sourceUrl ?? evidence[0]?.sourceUrl ?? targetUrl,
      targetUrl,
      evidenceIds: [...ids],
      title, detail, fix,
    });
  };

  for (const check of report.checks ?? []) {
    const targetUrl = withoutFragment(check.requestedUrl);
    const evidence = referencesFor(targetUrl);
    if (check.outcome === 'broken' && [404, 410].includes(check.status)) {
      const missingRoute = seeded.has(targetUrl);
      add({
        rule: missingRoute ? 'missing-route' : 'http-error', targetUrl, evidence,
        title: missingRoute ? 'A previously known page is missing' : 'A destination returns an HTTP error',
        detail: `${targetUrl} returned HTTP ${check.status}.${missingRoute ? ' This route was explicitly included for rechecking, even if navigation no longer links to it.' : ''}`,
        fix: missingRoute
          ? 'Restore this page or add a redirect to the intended replacement. Removing its navigation link does not repair existing bookmarks or search results.'
          : 'Correct the referring URL, restore the missing file or page, or redirect the old URL to its intended replacement.',
      });
    } else if (check.outcome === 'broken' && check.status >= 500 && check.status <= 599) {
      add({
        rule: 'server-error', targetUrl, evidence, title: 'A destination returned a server error',
        detail: `${targetUrl} returned HTTP ${check.status} during this scan.`,
        fix: 'Open this URL and check the application or hosting logs. Repair the server response, then scan again to distinguish a persistent failure from a temporary outage.',
      });
    } else if (check.outcome === 'broken' && String(check.reason ?? '').startsWith('redirect-')) {
      add({
        rule: 'redirect-error', targetUrl, evidence, title: 'A redirect could not reach a destination',
        detail: `${targetUrl} could not be followed: ${check.reason}. The recorded redirect chain shows the responses observed.`,
        fix: 'Check the recorded redirect chain. Remove loops, repair missing Location headers, or shorten the redirect path. If the chain is intentional, review the scan redirect limit before increasing it.',
      });
    } else if (check.outcome === 'unverified') {
      add({
        rule: 'check-unverified', severity: 'warning', targetUrl, evidence, title: 'This destination could not be verified',
        detail: `${targetUrl} was not conclusively checked${check.status ? ` (HTTP ${check.status})` : ''}: ${check.reason ?? 'no definitive response'}. This is not proof of a broken link.`,
        fix: 'Review the access or network reason and retry with appropriate settings. A timeout, denied request, rate limit, or scan limit must not be treated as a confirmed 404.',
      });
    }

    if (isSuccessful(check) && HTML_TYPES.has(mimeType(check.contentType))) {
      const assetEvidence = evidence.filter((reference) => ASSET_KINDS.has(reference.kind));
      if (assetEvidence.length) {
        add({
          rule: 'asset-type-mismatch', targetUrl, evidence: assetEvidence,
          title: 'An asset URL returns an HTML page',
          detail: `A reference requesting ${[...new Set(assetEvidence.map((reference) => reference.kind))].join(', ')} received ${check.contentType} with HTTP ${check.status}. A successful status alone does not prove the asset loaded.`,
          fix: 'Correct the asset path or server rewrite rule. Serve the image, JavaScript, or CSS file with the appropriate content type instead of an HTML fallback page.',
        });
      }
    }
  }

  for (const page of report.pages ?? []) {
    if (page.parseState !== 'truncated') continue;
    add({
      rule: 'check-unverified', severity: 'warning', targetUrl: withoutFragment(page.url),
      evidence: referencesFor(page.url), title: 'This HTML response was only partially read',
      detail: 'The response exceeded the configured HTML size limit. References near the end and anchor targets may be missing from the scan.',
      fix: 'Review the response size and, if appropriate, raise the HTML byte limit before rescanning. Missing anchors cannot be confirmed from a truncated document.',
    });
  }

  for (const reference of references) {
    if (reference.kind !== 'link') continue;
    const check = findCheck(report, reference.targetUrl);
    const fragment = effectiveFragment(reference.targetUrl, check);
    if (fragment === null || !isSuccessful(check)) continue;
    const page = findPage(report, reference.targetUrl, check);
    if (!isCompletePage(page) || hasAnchor(page, reference.targetUrl, check)) continue;
    add({
      rule: 'missing-anchor', targetUrl: reference.targetUrl, evidence: [reference],
      title: 'A linked section is missing from the served HTML',
      detail: `The page was fully read, but no element with id or legacy anchor name ${JSON.stringify(fragment)} was found. JavaScript-created targets are outside this HTTP scan.`,
      fix: 'Restore the matching id/name or update the referring fragment. If JavaScript creates the target, verify that behavior in a real browser before treating this finding as a release blocker.',
    });
  }

  for (const contract of report.config?.criticalLinks ?? []) {
    let sourceUrl;
    let destination;
    try {
      sourceUrl = resolveSitePath(contract.sourcePath ?? '/', report);
      destination = resolveSitePath(contract.destination, report);
    } catch { continue; }
    const page = findPage(report, sourceUrl);
    if (!isCompletePage(page) || page.evidenceTruncated) {
      add({
        rule: 'check-unverified', severity: 'warning', targetUrl: sourceUrl, sourceUrl,
        title: 'A required link could not be checked',
        detail: `The source page for ${JSON.stringify(contract.label ?? contract.id)} was not completely read. Its required link has not been proved present or absent.`,
        fix: 'Make this source page accessible and allow enough pages and HTML bytes for the scan, then check the contract again.',
      });
      continue;
    }
    const matches = pageReferences(report, page).filter((reference) => reference.kind === 'link' && reference.targetUrl === destination);
    const minimum = Math.max(1, contract.minOccurrences ?? 1);
    if (matches.length >= minimum) continue;
    add({
      rule: 'critical-link-missing', targetUrl: destination, sourceUrl: page.finalUrl ?? page.url,
      evidence: matches, stableKey: `critical-link-missing|${encodeURIComponent(contract.id)}`,
      title: `Required link missing: ${contract.label ?? contract.id}`,
      detail: `${sourceUrl} contains ${matches.length} matching HTTP link${matches.length === 1 ? '' : 's'} to ${destination}; this contract requires at least ${minimum}. Only links in served HTML are counted.`,
      fix: `Restore the intended link to ${destination} on this page, or update the explicit contract if the navigation requirement changed. Link presence does not test form submission, signup, or purchase completion.`,
    });
  }

  const severityOrder = { error: 0, warning: 1, info: 2 };
  const priorityOrder = { high: 0, medium: 1, low: 2 };
  return [...findings.values(), ...analyzeSeo(report)].sort((left, right) => severityOrder[left.severity] - severityOrder[right.severity]
    || (priorityOrder[left.priority] ?? 1) - (priorityOrder[right.priority] ?? 1) || left.rule.localeCompare(right.rule) || left.targetUrl.localeCompare(right.targetUrl));
}
