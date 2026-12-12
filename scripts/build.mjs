import { VERSION } from '../src/version.mjs';
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.join(root, 'dist');
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp(path.join(root, 'web'), out, { recursive: true });
await writeFile(path.join(out, '.nojekyll'), '');
let html = (await readFile(path.join(out, 'index.html'), 'utf8')).replace('id="version-label"></span>', `id="version-label">${VERSION}</span>`);
if (!html.includes('PageGate')) throw new Error('Missing app entry');
// A new HTML deployment must not reuse an older cached translation/controller.
let app = await readFile(path.join(out, 'app.js'), 'utf8');
const sharedNames = ['url-growth-state.js', 'inspection-plan.js', 'inspection-recovery.js', 'coverage-diagnosis.js', 'crawl-details.js', 'session-store.js', 'crawl-recovery.js', 'crawl-integrity.js', 'url-growth-view.js', 'checkpoint-chunks.js', 'checkpoint-journal.js', 'crawl-recovery-store.js', 'session-findings.js', 'ai-findings-export.js', 'history-identity.js', 'gsc-evidence.js', 'gsc-panel.js'];
const sharedVersions = new Map();
for (const name of sharedNames) {
  let content = await readFile(path.join(out, name), 'utf8');
  for (const [dependency, versioned] of sharedVersions) content = content.replaceAll(`'./${dependency}'`, `'./${versioned}'`).replaceAll(`"./${dependency}"`, `"./${versioned}"`);
  const bytes = Buffer.from(content);
  const versioned = `${path.basename(name, '.js')}.${createHash('sha256').update(bytes).digest('hex').slice(0, 12)}.js`;
  await writeFile(path.join(out, versioned), bytes);
  await rm(path.join(out, name));
  sharedVersions.set(name, versioned);
  app = app.replaceAll(`'./${name}'`, `'./${versioned}'`).replaceAll(`"./${name}"`, `"./${versioned}"`);
}
await writeFile(path.join(out, 'app.js'), app);
for (const name of ['app.js','styles.css']) {
  const bytes=await readFile(path.join(out,name));
  const extension=path.extname(name),hash=createHash('sha256').update(bytes).digest('hex').slice(0,12);
  const versioned=`${path.basename(name,extension)}.${hash}${extension}`;
  await rename(path.join(out,name),path.join(out,versioned));
  html=html.replaceAll(`"./${name}"`,`"./${versioned}"`).replaceAll(`"${name}"`,`"${versioned}"`);
}
await writeFile(path.join(out,'index.html'),html);
console.log('Built static report viewer in dist/. Scanning runs in the hosted or local app.');
