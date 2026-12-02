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
let html = await readFile(path.join(out, 'index.html'), 'utf8');
if (!html.includes('PageGate')) throw new Error('Missing app entry');
// A new HTML deployment must not reuse an older cached translation/controller.
const diagnosis = 'coverage-diagnosis.js';
const diagnosisBytes = await readFile(path.join(out, diagnosis));
const diagnosisName = `coverage-diagnosis.${createHash('sha256').update(diagnosisBytes).digest('hex').slice(0, 12)}.js`;
await rename(path.join(out, diagnosis), path.join(out, diagnosisName));
const app = await readFile(path.join(out, 'app.js'), 'utf8');
await writeFile(path.join(out, 'app.js'), app.replaceAll(`'./${diagnosis}'`, `'./${diagnosisName}'`).replaceAll(`"./${diagnosis}"`, `"./${diagnosisName}"`));
for (const name of ['app.js','styles.css']) {
  const bytes=await readFile(path.join(out,name));
  const extension=path.extname(name),hash=createHash('sha256').update(bytes).digest('hex').slice(0,12);
  const versioned=`${path.basename(name,extension)}.${hash}${extension}`;
  await rename(path.join(out,name),path.join(out,versioned));
  html=html.replaceAll(`"./${name}"`,`"./${versioned}"`).replaceAll(`"${name}"`,`"${versioned}"`);
}
await writeFile(path.join(out,'index.html'),html);
console.log('Built static report viewer in dist/. Scanning runs in the hosted or local app.');
