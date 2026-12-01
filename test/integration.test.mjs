import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as pause } from 'node:timers/promises';
import { startFixture } from '../examples/fixture-server.mjs';
import { startServer } from '../src/server.mjs';
import { gateExitCode,renderHtml,renderMarkdown,validateReport } from '../src/report.mjs';
const exec=promisify(execFile), root=fileURLToPath(new URL('../',import.meta.url));

test('CLI compares two actual sites, catches unlinked removed route, preserves old issue and writes usable exports',async()=>{
  const fixture=await startFixture(),folder=await mkdtemp(path.join(tmpdir(),'pagegate-'));
  try{
    const json=path.join(folder,'result.json'),html=path.join(folder,'result.html'),md=path.join(folder,'fix.md');
    let code=0;
    try{await exec(process.execPath,[path.join(root,'bin/pagegate.mjs'),'scan',fixture.url+'preview/','--baseline',fixture.url+'live/','--allow-private','--quiet','--contracts',path.join(root,'examples/contracts.json'),'--out',json,'--html',html,'--markdown',md],{timeout:30000});}catch(e){code=e.code;if(!Number.isInteger(code))throw e;}
    assert.equal(code,1);
    const report=validateReport(JSON.parse(await readFile(json,'utf8'))),rules=new Set(report.delta.added.map(f=>f.rule));
    for(const rule of ['missing-route','http-error','missing-anchor','critical-link-missing','asset-type-mismatch'])assert.ok(rules.has(rule),`missing ${rule}`);
    assert.ok(report.delta.existing.some(f=>f.targetUrl.endsWith('/legal/')),'old legal error should stay existing');
    assert.ok(report.delta.resolved.some(f=>f.targetUrl.endsWith('/assets/logo-retired.svg')),'removed bad logo reference should resolve');
    assert.equal(report.delta.notRechecked.length,0);
    const shared=report.delta.added.find(f=>f.targetUrl.endsWith('/support/'));
    assert.ok(shared.evidenceIds.length>=4,'shared footer cause retains all referring pages');
    assert.equal(fixture.hits.get('/preview/support/'),1,'shared dead destination fetched once');
    assert.match(await readFile(html,'utf8'),/Suggested fix/);
    assert.match(await readFile(md,'utf8'),/served HTML line/);
    assert.equal(gateExitCode(report),1);
  }finally{await fixture.close();await rm(folder,{recursive:true,force:true});}
});

test('local app runs real HTTP checks and rejects forged cross-origin start',async()=>{
  const fixture=await startFixture(),app=await startServer({port:0});
  try{
    const entry=await fetch(app.url);assert.equal(entry.status,200);assert.match(await entry.text(),/<title>PageGate/);
    const status=await fetch(app.url+'api/status').then(r=>r.json());
    assert.equal(status.mode,'local');
    const headers={'Content-Type':'application/json','X-PageGate-Token':status.token};
    const body=JSON.stringify({current:{startUrl:fixture.url+'live/',allowPrivate:true}});
    const blocked=await fetch(app.url+'api/jobs',{method:'POST',headers:{...headers,Origin:'https://unrelated.example'},body});
    assert.equal(blocked.status,403);
    const response=await fetch(app.url+'api/jobs',{method:'POST',headers,body});assert.equal(response.status,202);
    const {id}=await response.json();let job;
    for(let n=0;n<150;n++){job=await fetch(app.url+'api/jobs/'+id).then(r=>r.json());if(job.state!=='running')break;await pause(20);}
    assert.equal(job.state,'done',job.error||'job did not finish');
    validateReport(job.report);assert.ok(job.report.pages.length>=5);assert.ok(job.report.checks.some(c=>c.status===404));
    const download=await fetch(app.url+`api/jobs/${id}/export?format=html`);assert.match(download.headers.get('content-disposition'),/attachment/);assert.match(await download.text(),/PageGate/);
  }finally{await app.close();await fixture.close();}
});

test('portable report escapes hostile served HTML instead of executing it',()=>{
  const report={schemaVersion:1,kind:'scan',toolVersion:'0.1.0',startUrl:'https://example.org/',finishedAt:'2026-12-02T00:00:00Z',config:{checkExternal:false},pages:[],checks:[],coverage:{complete:false,unverified:1,notes:['<script>bad()</script>']},references:[{id:'x',sourceUrl:'javascript:alert(1)',targetUrl:'https://example.org/missing',line:4,snippet:'<img src=x onerror=alert(1)>',text:'</summary><script>bad()</script>'}],findings:[{stableKey:'x',rule:'http-error',severity:'error',sourceUrl:'javascript:alert(1)',targetUrl:'https://example.org/missing',evidenceIds:['x'],title:'Broken <img>',detail:'<script>bad()</script>',fix:'Fix this link.'}]};
  const html=renderHtml(report);assert.ok(!html.includes('<script>'));assert.ok(!html.includes('href="javascript:'));assert.match(html,/&lt;img src=x/);assert.match(html,/default-src 'none'/);
});

test('exports explain incomplete baseline even when current scan completed without errors',()=>{
  const scan={schemaVersion:1,kind:'scan',startUrl:'https://example.org/',finishedAt:'2026-12-02T00:00:00Z',config:{},pages:[],checks:[],references:[],findings:[],coverage:{complete:true,unverified:0,notes:[]}};
  const report={schemaVersion:1,kind:'comparison',baseline:{...scan,coverage:{complete:false,unverified:1,notes:['A baseline route timed out.']}},current:scan,delta:{added:[],existing:[],resolved:[],notRechecked:[]}};
  assert.equal(gateExitCode(report),2);
  assert.match(renderHtml(report),/Baseline:<\/strong> incomplete/);
  assert.match(renderHtml(report),/Baseline: A baseline route timed out\./);
  assert.match(renderMarkdown(report),/Baseline coverage: incomplete/);
});
