// Local QA for the hosted UI. Production publishes hosted/worker.mjs, never this server.
import http from 'node:http';
import { parseArgs } from 'node:util';
import { Readable } from 'node:stream';
import { buildHostedAssets } from './build-hosted.mjs';
import { createWorker } from '../hosted/worker.mjs';
import { requestOnce } from '../src/network.mjs';
import { startFixture } from '../examples/fixture-server.mjs';

const { values } = parseArgs({ options: { port: { type: 'string' }, host: { type: 'string' }, strictPort: { type: 'boolean' } } });
const port = Number(values.port || 4390);
if (values.host && values.host !== '127.0.0.1') throw new Error('Preview binds to loopback only.');
const fixture = await startFixture({ port: 4391 });
const assets = await buildHostedAssets();
const worker = createWorker(assets, { fetchImpl: async (url, options) => {
  const target = new URL(url);
  const isFixture = target.hostname === 'fixture.pagegate.example.com';
  const actual = isFixture ? new URL(`${target.pathname}${target.search}`, fixture.url).href : target.href;
  const response = await requestOnce(actual, {
    timeoutMs: 12000, maxBytes: 10000000, readMode: 'text', allowPrivate: isFixture, signal: options.signal,
  });
  const headers = {};
  if (response.contentType) headers['Content-Type'] = `${response.contentType}; charset=utf-8`;
  if (response.location) headers.Location = response.location.startsWith(fixture.url)
    ? response.location.replace(fixture.url, 'https://fixture.pagegate.example.com/') : response.location;
  const body = isFixture ? response.body.replaceAll(fixture.url, 'https://fixture.pagegate.example.com/') : response.body;
  return new Response([204, 205, 304].includes(response.status) ? null : body, { status: response.status, headers });
} });
const server = http.createServer(async (req, res) => {
  try {
    if (![ `127.0.0.1:${port}`, `localhost:${port}` ].includes(req.headers.host)) { res.writeHead(403); res.end('Use the preview address.'); return; }
    const controller = new AbortController();
    req.on('aborted', () => controller.abort());
    const options = { method: req.method, headers: req.headers, signal: controller.signal };
    if (!['GET', 'HEAD'].includes(req.method)) { options.body = Readable.toWeb(req); options.duplex = 'half'; }
    const response = await worker.fetch(new Request(`http://${req.headers.host}${req.url}`, options));
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(res); else res.end();
  } catch (error) { if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end(error.message); }
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
console.log(`PageGate hosted preview: http://127.0.0.1:${port}/\nQA fixture: https://fixture.pagegate.example.com/live/ and /preview/ (local fixture only).`);
let stopping = false;
async function close() { if (stopping) return; stopping = true; await fixture.close(); server.close(); server.closeIdleConnections(); }
process.on('SIGINT', close); process.on('SIGTERM', close);
