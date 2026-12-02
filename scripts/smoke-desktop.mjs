import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { access, cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { startFixture } from '../examples/fixture-server.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const temp=await mkdtemp(path.join(os.tmpdir(),'PageGate portable smoke '));
let fixture,child;
try{
  const archiveIndex=process.argv.indexOf('--archive');
  if(archiveIndex!==-1){
    const explicit=process.argv[archiveIndex+1];
    const entries=await readdir(path.join(root,'dist-desktop'));
    const archives=entries.filter(name=>name.endsWith('.zip')||name.endsWith('.tar.gz'));
    if(!explicit&&archives.length!==1)throw new Error('Expected exactly one archive, or pass --archive <path>.');
    const archive=explicit?path.resolve(explicit):path.join(root,'dist-desktop',archives[0]);
    execFileSync(process.platform==='win32'?'python':'python3',[path.join(root,'scripts','archive-desktop.py'),'--extract',archive,temp],{stdio:'pipe'});
  }else{
    await cp(path.join(root,'dist-desktop','PageGate'),path.join(temp,'PageGate'),{recursive:true});
  }
  const directory=path.join(temp,'PageGate');
  const metadata=JSON.parse(await readFile(path.join(directory,'build.json'),'utf8'));
  const pkg=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
  assert.equal(metadata.version,pkg.version);
  assert.equal(metadata.platform,process.platform);
  assert.equal(metadata.arch,process.arch);
  await assert.rejects(access(path.join(directory,'node_modules')));
  const launcher=path.join(directory,metadata.launcher);
  const env={...process.env,PAGEGATE_NO_PAUSE:'1'};
  child=process.platform==='win32'
    ? spawn('cmd.exe',['/d','/s','/c',`""${launcher}" --no-open --port 0"`],{cwd:temp,env,windowsVerbatimArguments:true,stdio:['ignore','pipe','pipe']})
    : spawn(launcher,['--no-open','--port','0'],{cwd:temp,env,stdio:['ignore','pipe','pipe']});
  let output='';
  const address=await new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error(`Portable launcher did not become ready. ${output}`)),15000);
    const inspect=chunk=>{
      output+=chunk.toString();
      const match=output.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if(match){clearTimeout(timeout);resolve(match[0]);}
    };
    child.stdout.on('data',inspect);child.stderr.on('data',inspect);
    child.once('error',error=>{clearTimeout(timeout);reject(error);});
    child.once('exit',code=>{clearTimeout(timeout);reject(new Error(`Portable launcher exited ${code}. ${output}`));});
  });
  const status=await (await fetch(`${address}api/status`)).json();
  assert.equal(status.mode,'local');
  assert.equal(status.version,pkg.version);
  const html=await (await fetch(address)).text();
  assert.match(html,/PageGate/);
  assert.equal((await fetch(`${address}app.js`)).status,200);
  assert.equal((await fetch(`${address}styles.css`)).status,200);
  const denied=await fetch(`${address}api/jobs`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  assert.equal(denied.status,403);
  fixture=await startFixture();
  const created=await fetch(`${address}api/jobs`,{method:'POST',headers:{'Content-Type':'application/json','X-PageGate-Token':status.token},body:JSON.stringify({current:{startUrl:fixture.url+'preview/',allowPrivate:true,maxPages:20,maxChecks:100}})});
  assert.equal(created.status,202);
  const {id}=await created.json();
  let job;
  const deadline=Date.now()+20000;
  do{
    job=await (await fetch(`${address}api/jobs/${id}`)).json();
    if(job.state!=='running')break;
    await delay(100);
  }while(Date.now()<deadline);
  assert.equal(job.state,'done',job.error??'Portable scan did not finish.');
  assert.equal(job.report.kind,'scan');
  assert.ok(job.report.findings.some(f=>f.rule==='http-error'),'Packaged scanner must detect the broken fixture link.');
  assert.ok(job.report.findings.some(f=>f.category==='seo'),'Packaged scanner must include SEO advice.');
  assert.ok(job.report.pages.some(p=>p.url.endsWith('/preview/guides/setup/')&&p.parseState==='complete'),'Packaged scanner must audit sitemap-only pages.');
  assert.ok(job.report.pages.some(p=>p.url.endsWith('/preview/help/billing/details/')&&p.parseState==='complete'),'Packaged scanner must follow links beyond the homepage.');
  assert.ok(job.report.discovery.counts.fromSitemaps>0,'Packaged scanner must report sitemap discovery.');
  const exported=await fetch(`${address}api/jobs/${id}/export?format=html&lang=ja`);
  assert.equal(exported.status,200);
  assert.match(await exported.text(),/<html lang="ja"/);
  console.log(`Portable smoke passed: ${metadata.platform}/${metadata.arch}; launcher from a path with spaces; local UI; linked and sitemap-only pages; real HTTP + SEO scan; Japanese export.`);
}finally{
  if(child&&child.exitCode===null){
    const closed=once(child,'close').catch(()=>{});
    if(process.platform==='win32'){
      try{execFileSync('taskkill',['/pid',String(child.pid),'/T','/F'],{stdio:'ignore'});}catch{}
    }else child.kill('SIGTERM');
    await Promise.race([closed,delay(3000)]);
    if(child.exitCode===null)child.kill('SIGKILL');
  }
  await fixture?.close();
  await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
