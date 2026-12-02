import { build } from 'esbuild';
import { access, chmod, copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const out=path.join(root,'dist-desktop','PageGate');
const names={win32:'Windows',darwin:'macOS',linux:'Linux'};
if(!names[process.platform]||!['x64','arm64'].includes(process.arch))throw new Error('Desktop builds support Windows, macOS, and Linux on x64/arm64.');
if(Number(process.versions.node.split('.')[0])<22)throw new Error('Desktop builds require Node.js 22 or newer. Release builds use Node.js 24.');
const pkg=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
await rm(out,{recursive:true,force:true});
await mkdir(path.join(out,'app','bin'),{recursive:true});
await mkdir(path.join(out,'runtime'),{recursive:true});
await mkdir(path.join(out,'licenses'),{recursive:true});
await build({absWorkingDir:root,entryPoints:['bin/pagegate.mjs'],outfile:path.join(out,'app','bin','pagegate.mjs'),bundle:true,platform:'node',format:'esm',target:'node22',legalComments:'inline'});
await cp(path.join(root,'web'),path.join(out,'app','web'),{recursive:true});
const executable=process.platform==='win32'?'node.exe':'node';
await copyFile(process.execPath,path.join(out,'runtime',executable));
await chmod(path.join(out,'runtime',executable),0o755);
await copyFile(path.join(root,'LICENSE'),path.join(out,'LICENSE'));

// setup-node keeps the original distribution license next to its runtime. The
// exact upstream tag is a fallback for development environments that omit it.
let runtimeLicense;
for(const candidate of [path.join(path.dirname(process.execPath),'LICENSE'),path.join(path.dirname(process.execPath),'..','LICENSE')]){
  try{runtimeLicense=await readFile(candidate,'utf8');break;}catch{}
}
if(!runtimeLicense){
  const response=await fetch(`https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`,{signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error(`Cannot obtain the matching Node.js license (${response.status}). Refusing to distribute without it.`);
  runtimeLicense=await response.text();
}
if(!runtimeLicense.includes('Permission is hereby granted')||runtimeLicense.length<5000)throw new Error('The Node.js license did not contain the expected runtime and third-party notices.');
await writeFile(path.join(out,'licenses','Node.js-LICENSE'),runtimeLicense);
const dependencies=[];
for(const name of ['parse5','entities','ipaddr.js']){
  const dependency=JSON.parse(await readFile(path.join(root,'node_modules',name,'package.json'),'utf8'));
  await copyFile(path.join(root,'node_modules',name,'LICENSE'),path.join(out,'licenses',`${name}-LICENSE`));
  dependencies.push({name,version:dependency.version});
}
let sourceCommit=process.env.GITHUB_SHA||'';
if(!sourceCommit){try{sourceCommit=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();}catch{}}
const launcher=process.platform==='win32'?'Start PageGate.cmd':process.platform==='darwin'?'Start PageGate.command':'PageGate.sh';
const launchText=process.platform==='win32'
  ? '@echo off\r\nsetlocal\r\ncd /d "%~dp0"\r\ntitle PageGate\r\n".\\runtime\\node.exe" ".\\app\\bin\\pagegate.mjs" serve --open %*\r\nif errorlevel 1 (\r\n  echo.\r\n  echo PageGate could not start. See START-HERE.txt for help.\r\n  if not defined PAGEGATE_NO_PAUSE pause\r\n)\r\n'
  : '#!/bin/sh\nset -eu\ncd "$(dirname "$0")"\nexec "./runtime/node" "./app/bin/pagegate.mjs" serve --open "$@"\n';
await writeFile(path.join(out,launcher),launchText,{mode:0o755});
await chmod(path.join(out,launcher),0o755);
const startText=`PageGate ${pkg.version}\n\n1. Extract the entire downloaded archive. Do not run from inside the ZIP.\n2. Open ${launcher}. On Linux, run it in a terminal if your file manager opens it as text.\n3. Your browser opens PageGate. Paste a website address and start checking.\n\nKeep the launch window open while using PageGate. Close it or press Ctrl+C to stop.\nNo Node.js installation, Git installation, account, or API key is needed.\nWebsite checks need an internet connection. Reports/history stay in your browser\nunless you export them. Delete the extracted folder to remove the application.\n\nIf the browser does not open, copy the http://127.0.0.1 address from the window.\nIf the usual port is occupied, PageGate uses another free port. Browser history\nis tied to the local address, so use the usual port again to see earlier history.\n\nmacOS: the launcher is not Apple-notarized. macOS may block its first launch.\nUse the standard macOS approval flow only if you trust this GitHub release.\nDo not disable Gatekeeper. See https://support.apple.com/102445\n\n日本語\n1. ZIPファイルをすべて展開してください。ZIPの中から直接起動しないでください。\n2. ${launcher} を開きます。\n3. 開いたブラウザーに調べたいサイトのURLを入力します。\n使用中は起動用ウィンドウを開いたままにします。閉じると終了します。\nNode.js・Gitのインストール、アカウント登録、APIキーは不要です。\n検査にはインターネット接続が必要です。\n\nDownload/source: https://github.com/dcftradingcrypt/pagegate\nHelp: https://github.com/dcftradingcrypt/pagegate/blob/main/docs/desktop.md\nLicense: MIT. Node.js and dependency notices are included in licenses/.\n`;
await writeFile(path.join(out,'START-HERE.txt'),startText);
const runtimeSha256=createHash('sha256').update(await readFile(path.join(out,'runtime',executable))).digest('hex');
await writeFile(path.join(out,'build.json'),JSON.stringify({name:'PageGate',version:pkg.version,platform:process.platform,arch:process.arch,runtime:process.version,runtimeSha256,sourceCommit,launcher,dependencies},null,2)+'\n');
await access(path.join(out,'app','web','index.html'));
console.log(`Built ${path.relative(root,out)} for ${names[process.platform]} ${process.arch}; Node.js ${process.version}.`);
