import { VERSION } from '../src/version.mjs';
import { build } from 'esbuild';
import { readFile, readdir, mkdir, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, process.argv.includes('--sites') ? 'dist' : 'dist-hosted');
const contentTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.md': 'text/markdown; charset=utf-8' };
const digest = value => createHash('sha256').update(value).digest('hex').slice(0, 12);

export async function buildHostedAssets() {
  const bundled = await build({
    absWorkingDir: root,
    entryPoints: ['hosted/browser-runner.mjs'],
    bundle: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
    plugins: [{ name: 'pagegate-browser-network', setup(builder) {
      builder.onResolve({ filter: /(?:^|\/)network\.mjs$/ }, args => {
        if (path.resolve(args.resolveDir, args.path) === path.join(root, 'src/network.mjs')) {
          return { path: path.join(root, 'hosted/browser-network.mjs') };
        }
      });
    } }],
  });
  const runner = bundled.outputFiles[0].text;
  const assets = { '/runner.js': { body: runner, contentType: contentTypes['.js'] } };
  async function collect(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const relative = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) await collect(path.join(directory, entry.name), relative);
      else {
        const contentType = contentTypes[path.extname(entry.name)];
        if (!contentType) throw new Error(`Unsupported hosted asset: ${relative}`);
        assets[relative] = { body: await readFile(path.join(directory, entry.name), 'utf8'), contentType };
      }
    }
  }
  await collect(path.join(root, 'web'));
  assets['/index.html'].body = assets['/index.html'].body.replace('id="version-label"></span>', `id="version-label">${VERSION}</span>`);
  const runnerName = `/runner.${digest(runner)}.js`;
  assets[runnerName] = assets['/runner.js'];
  assets['/app.js'].body = assets['/app.js'].body.replaceAll("'./runner.js'", `'./${runnerName.slice(1)}'`).replaceAll('"./runner.js"', `"./${runnerName.slice(1)}"`);
  const sharedVersions = new Map();
  for (const name of ['url-growth-state.js', 'inspection-plan.js', 'inspection-recovery.js', 'coverage-diagnosis.js', 'crawl-details.js', 'session-store.js', 'crawl-recovery.js', 'crawl-integrity.js', 'url-growth-view.js', 'checkpoint-chunks.js', 'checkpoint-journal.js', 'crawl-recovery-store.js', 'session-findings.js', 'ai-findings-export.js', 'history-identity.js', 'gsc-evidence.js', 'gsc-panel.js']) {
    for (const [dependency, versioned] of sharedVersions) assets[`/${name}`].body = assets[`/${name}`].body.replaceAll(`'./${dependency}'`, `'./${versioned}'`).replaceAll(`"./${dependency}"`, `"./${versioned}"`);
    const versioned = `${path.basename(name, '.js')}.${digest(assets[`/${name}`].body)}.js`;
    assets[`/${versioned}`] = assets[`/${name}`];
    sharedVersions.set(name, versioned);
    assets['/app.js'].body = assets['/app.js'].body.replaceAll(`'./${name}'`, `'./${versioned}'`).replaceAll(`"./${name}"`, `"./${versioned}"`);
  }
  for (const name of ['app.js', 'styles.css']) {
    const asset = assets[`/${name}`];
    const versioned = `${path.basename(name, path.extname(name))}.${digest(asset.body)}${path.extname(name)}`;
    assets[`/${versioned}`] = asset;
    assets['/index.html'].body = assets['/index.html'].body.replaceAll(`"./${name}"`, `"./${versioned}"`).replaceAll(`"${name}"`, `"${versioned}"`);
  }
  assets['/'] = assets['/index.html'];
  return assets;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const assets = await buildHostedAssets();
  await rm(out, { recursive: true, force: true });
  await mkdir(path.join(out, 'server'), { recursive: true });
  await build({
    absWorkingDir: root,
    stdin: { contents: `import {createWorker} from './hosted/worker.mjs';\nexport default createWorker(${JSON.stringify(assets)});`, resolveDir: root, sourcefile: 'pagegate-hosted-entry.mjs' },
    outfile: path.join(out, 'server/index.js'),
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
  });
  await writeFile(path.join(out, 'server/wrangler.json'), `${JSON.stringify({ name: 'pagegate', main: './index.js', compatibility_date: '2026-05-15', compatibility_flags: ['global_fetch_strictly_public'] }, null, 2)}\n`);
  if (process.argv.includes('--sites')) {
    const manifest = JSON.parse(await readFile(path.join(root, '.openai/hosting.json'), 'utf8'));
    if (!manifest.project_id || manifest.static) throw new Error('Hosted builds require a registered Worker Site manifest.');
    await mkdir(path.join(out, '.openai'), { recursive: true });
    await writeFile(path.join(out, '.openai/hosting.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  }
  console.log(`Built PageGate browser scanner and Worker in ${path.relative(root, out)}/.`);
}
