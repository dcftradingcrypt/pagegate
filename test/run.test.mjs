import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { scanSite } from '../src/crawler.mjs';
import { runCheck } from '../src/run.mjs';
import { gateExitCode } from '../src/report.mjs';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../bin/pagegate.mjs', import.meta.url));
const defaults = { allowPrivate: true, respectRobots: false };

async function fixture(makeRoutes) {
  let routes;
  const hits = new Map();
  const server = http.createServer((request, response) => {
    hits.set(request.url, (hits.get(request.url) ?? 0) + 1);
    const route = routes[request.url];
    const entry = typeof route === 'string' ? { body: route } : route;
    response.writeHead(entry?.status ?? (entry ? 200 : 404), { 'Content-Type': 'text/html; charset=utf-8', ...(entry?.headers ?? {}) });
    response.end(entry?.body ?? '<p>Missing</p>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  routes = makeRoutes(origin);
  return { origin, hits, close: () => new Promise((resolve) => server.close(resolve)) };
}

function signupRoutes() {
  return {
    '/live/': '<a href="signup/">Sign up</a>',
    '/live/signup/': '<p>Registration</p>',
    '/preview/': '<p>The important signup link was accidentally removed.</p>',
    '/preview/signup/': '<p>Registration</p>',
  };
}

test('CLI inherits contracts from an actual saved baseline when --contracts is omitted', async () => {
  const site = await fixture(signupRoutes);
  const folder = await mkdtemp(path.join(tmpdir(), 'pagegate-contracts-'));
  try {
    const before = await scanSite({ ...defaults, startUrl: `${site.origin}/live/`, criticalLinks: [{ id: 'signup', sourcePath: '/', destination: '/signup/' }] });
    assert.equal(before.findings.filter(finding => !finding.auditVersion).length, 0);
    const baseline = path.join(folder, 'before.json');
    const output = path.join(folder, 'after.json');
    await writeFile(baseline, JSON.stringify(before));
    let exit = 0;
    try {
      await exec(process.execPath, [cli, 'scan', `${site.origin}/preview/`, '--baseline', baseline, '--allow-private', '--ignore-robots', '--quiet', '--out', output, '--html', path.join(folder, 'after.html')], { timeout: 15000 });
    } catch (error) {
      if (!Number.isInteger(error.code)) throw error;
      exit = error.code;
    }
    const result = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(exit, 1);
    assert.equal(result.current.config.criticalLinks[0].id, 'signup');
    assert.ok(result.delta.added.some((finding) => finding.rule === 'critical-link-missing'));
  } finally {
    await site.close();
    await rm(folder, { recursive: true, force: true });
  }
});

test('explicit empty contracts opt out of saved baseline requirements', async () => {
  const site = await fixture(signupRoutes);
  try {
    const before = await scanSite({ ...defaults, startUrl: `${site.origin}/live/`, criticalLinks: [{ id: 'signup', sourcePath: '/', destination: '/signup/' }] });
    const result = await runCheck({ baseline: JSON.parse(JSON.stringify(before)), current: { ...defaults, startUrl: `${site.origin}/preview/`, criticalLinks: [] } });
    assert.deepEqual(result.current.config.criticalLinks, []);
    assert.equal(result.delta.added.filter(finding => !finding.auditVersion).length, 0);
    assert.equal(gateExitCode(result), 0);
  } finally { await site.close(); }
});

test('inherited absolute internal destinations map to preview, while external and relative destinations retain their meaning', async () => {
  const external = 'https://external.example/register#join';
  const site = await fixture((origin) => ({
    '/live/': `<a href="${origin}/live/signup/?from=home#join">Internal absolute</a><a href="contact/">Relative</a><a href="${external}">External</a>`,
    '/live/signup/?from=home': '<h2 id="join">Signup</h2>',
    '/live/contact/': '<p>Contact</p>',
    '/preview/': `<a href="${origin}/preview/signup/?from=home#join">Internal absolute</a><a href="contact/">Relative</a><a href="${external}">External</a>`,
    '/preview/signup/?from=home': '<h2 id="join">Signup</h2>',
    '/preview/contact/': '<p>Contact</p>',
  }));
  try {
    const criticalLinks = [
      { id: 'internal', sourcePath: '/', destination: `${site.origin}/live/signup/?from=home#join` },
      { id: 'relative', sourcePath: '/', destination: '/contact/' },
      { id: 'external', sourcePath: '/', destination: external },
    ];
    const before = await scanSite({ ...defaults, startUrl: `${site.origin}/live/`, criticalLinks });
    const result = await runCheck({ baseline: before, current: { ...defaults, startUrl: `${site.origin}/preview/` } });
    assert.deepEqual(result.current.config.criticalLinks.map((contract) => contract.destination), [`${site.origin}/preview/signup/?from=home#join`, '/contact/', external]);
    assert.equal(before.config.criticalLinks[0].destination, `${site.origin}/live/signup/?from=home#join`, 'baseline remains unchanged');
    assert.equal(result.current.findings.filter(finding => !finding.auditVersion).length, 0);
    assert.equal(gateExitCode(result), 0);
  } finally { await site.close(); }
});

test('comparison rechecks formerly redirecting entry routes even when the new navigation removes them', async () => {
  const site = await fixture(() => ({
    '/live/': '<a href="legacy/">Product</a>',
    '/live/legacy/': { status: 302, headers: { Location: '/live/destination/' } },
    '/live/destination/': '<p>Product</p>',
    '/preview/': '<p>The legacy route was removed from navigation.</p>',
    '/preview/destination/': '<p>Product</p>',
  }));
  try {
    const result = await runCheck({ baseline: { ...defaults, startUrl: `${site.origin}/live/` }, current: { ...defaults, startUrl: `${site.origin}/preview/` } });
    assert.ok(result.current.config.seedUrls.includes(`${site.origin}/preview/legacy/`));
    assert.ok(result.current.config.seedUrls.includes(`${site.origin}/preview/destination/`));
    const missing = result.delta.added.find((finding) => finding.targetUrl === `${site.origin}/preview/legacy/`);
    assert.equal(missing?.rule, 'missing-route');
    assert.equal(site.hits.get('/preview/legacy/'), 1);
    assert.equal(gateExitCode(result), 1);
  } finally { await site.close(); }
});
