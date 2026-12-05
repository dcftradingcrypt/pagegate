import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runCheck } from './run.mjs';
import { createCrawlSessionAsync, exportCrawlCheckpoint, getCrawlSessionProgress } from './crawler.mjs';
import { validateConfig } from './config.mjs';
import { SCAN_LIMITS } from './limits.mjs';
import { validateReport, renderHtml, renderMarkdown, VERSION } from './report.mjs';
const webRoot=path.resolve(fileURLToPath(new URL('../web/',import.meta.url)));
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon'};
const tokenMatches=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
// Frontiers can contain hundreds of thousands of URLs. Keep a small number of
// reusable runtimes; persisted browser checkpoints remain the durable source.
const MAX_CRAWL_SESSIONS=2;
const configKey=config=>JSON.stringify({...config,basePath:undefined,seedUrls:config.seedUrls??[],criticalLinks:config.criticalLinks??[]});
const normalizedScope=(value,startUrl)=>{if(value.startsWith('//'))throw new Error('basePath must be a site-relative path beginning with one /.');const pathname=new URL(value,startUrl).pathname;return pathname.endsWith('/')?pathname:`${pathname}/`;};
async function readJson(req) {
  let size=0; const chunks=[];
  for await (const chunk of req) { size+=chunk.length; if(size>100*1024*1024) throw new Error('Request exceeds 100 MiB. Export a smaller scope or compare large reports with the CLI.'); chunks.push(chunk); }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('The request must contain valid JSON.');}
}
export async function startServer({port=4390,host='127.0.0.1',portFallback=false}={}) {
  if(host!=='127.0.0.1') throw new Error('The local app binds to 127.0.0.1 only.');
  if(!Number.isInteger(Number(port))||Number(port)<0||Number(port)>65535) throw new Error('Invalid local port.');
  const token=randomBytes(32).toString('hex'), jobs=new Map(), crawlSessions=new Map();
  let actualPort=Number(port);
  const server=http.createServer(async(req,res)=>{
    const send=(code,data,headers={})=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(typeof data==='string'?data:JSON.stringify(data));};
    try {
      const allowedHosts=new Set([`127.0.0.1:${actualPort}`,`localhost:${actualPort}`]);
      if(!allowedHosts.has(req.headers.host)) return send(403,{error:'Use the local PageGate address shown in your terminal.'});
      if(req.headers.origin && !new Set([`http://127.0.0.1:${actualPort}`,`http://localhost:${actualPort}`]).has(req.headers.origin)) return send(403,{error:'Cross-origin requests are not allowed.'});
      const url=new URL(req.url,`http://127.0.0.1:${actualPort}`), pathname=url.pathname;
      if(pathname.startsWith('/api/')) {
        if(req.method==='GET'&&pathname==='/api/status') return send(200,{mode:'local',version:VERSION,token,limits:{maxPages:SCAN_LIMITS.maxPages,maxChecks:SCAN_LIMITS.maxChecks}});
        if(req.method!=='GET'&&(!tokenMatches(req.headers['x-pagegate-token'],token)||!String(req.headers['content-type']||'').startsWith('application/json'))) return send(403,{error:'Missing local session token or JSON content type. Reload the app.'});
        if(req.method==='POST'&&pathname==='/api/jobs') {
          if([...jobs.values()].some(j=>j.state==='running')) return send(409,{error:'A check is already running. Wait for it or cancel it first.'});
          const body=await readJson(req), current=validateConfig(body.current);
          const baseline=body.baseline ? (body.baseline.kind ? validateReport(body.baseline) : validateConfig(body.baseline)) : null;
          if(body.checkpointMode!==undefined&&!['full','delta'].includes(body.checkpointMode)) return send(400,{error:'checkpointMode must be full or delta.'});
          const incremental=body.checkpointMode==='delta';
          if(body.crawlSession&&!incremental) return send(400,{error:'A crawlSession requires checkpointMode delta.'});
          if(incremental&&baseline) return send(400,{error:'An incremental crawl cannot also use a comparison baseline.'});
          // Reading the body yields. Recheck before reserving the runtime so two
          // simultaneous POSTs cannot both start against the same frontier.
          if([...jobs.values()].some(j=>j.state==='running')) return send(409,{error:'A check is already running. Wait for it or cancel it first.'});
          let crawl=null;
          if(incremental) {
            if(body.crawlSession) {
              if(body.continuation!=null) return send(400,{error:'Use either a crawlSession or a continuation, not both.'});
              const requested=body.crawlSession;
              if(typeof requested!=='object'||typeof requested.id!=='string'||!Number.isInteger(requested.batch)||requested.batch<0) return send(400,{error:'A crawlSession needs its id and exact completed batch.'});
              crawl=crawlSessions.get(requested.id);
              if(!crawl) return send(409,{error:'The crawl session is no longer available. Resume from the saved browser checkpoint.'});
              if(crawl.busy||requested.batch!==crawl.batch) return send(409,{error:'The crawl session has already advanced or is still running. Use the latest completed batch.'});
              if(configKey(current)!==crawl.configKey||(current.basePath!==undefined&&normalizedScope(current.basePath,current.startUrl)!==crawl.basePath)) return send(409,{error:'The crawl configuration or scope changed. Resume from a saved checkpoint with the intended settings.'});
            } else {
              // Reserve the job before restoring a large saved frontier. The
              // restore yields and can be cancelled through the same job API.
              crawl={id:randomBytes(16).toString('hex'),runtime:null,configKey:configKey(current),basePath:current.basePath??body.continuation?.basePath??'/',batch:body.continuation?.batch??0,busy:false};
              while(crawlSessions.size>=MAX_CRAWL_SESSIONS) crawlSessions.delete(crawlSessions.keys().next().value);
            }
            // Map order tracks recent use, including a resumed existing crawl.
            crawlSessions.delete(crawl.id);crawlSessions.set(crawl.id,crawl);crawl.busy=true;
          }
          // Completed batches are persisted by the browser before continuing.
          // Retain only the current/previous server result, not eight frontiers.
          while(jobs.size>=2) jobs.delete(jobs.keys().next().value);
          const id=randomBytes(10).toString('hex'), controller=new AbortController();
          const job={id,state:'running',phase:baseline?'baseline':'current',progress:{},report:null,error:null,controller};jobs.set(id,job);
          if(crawl) job.crawlSession={id:crawl.id,batch:crawl.batch};
          send(202,{id,...(crawl?{crawlSession:job.crawlSession}:{})});
          const onProgress=event=>{job.phase=event.phase;job.progress=event;};
          const execute=async()=>{
            let session=crawl?.runtime??null;
            if(!baseline&&((crawl&&!session)||body.continuation)) {
              job.phase='preparing';job.progress={phase:'preparing'};
              session=await createCrawlSessionAsync(current,body.continuation??null,{signal:controller.signal,onProgress});
              if(crawl) {
                const progress=getCrawlSessionProgress(session);
                crawl.runtime=session;crawl.basePath=progress.basePath;crawl.batch=progress.batch;
                job.crawlSession={id:crawl.id,batch:crawl.batch};
              }
              // The private runtime now owns the restored collections. Do not
              // retain the input arrays for the lifetime of every saved job.
              body.continuation=null;
            }
            return runCheck({current,baseline,continuation:session?null:body.continuation??null},{signal:controller.signal,...(session?{session,checkpointMode:crawl?'delta':body.checkpointMode??'full'}:{}),onProgress});
          };
          execute().then(report=>{
            if(crawl) {
              const progress=getCrawlSessionProgress(crawl.runtime);
              crawl.batch=progress.batch;crawl.basePath=progress.basePath;crawl.busy=false;
              job.crawlSession={id:crawl.id,batch:crawl.batch};
            }
            job.report=report;job.state=controller.signal.aborted?'cancelled':'done';
          }).catch(error=>{
            // An exceptional exit may leave partial work in memory. Only the
            // last successfully persisted checkpoint is safe to resume.
            if(crawl){crawlSessions.delete(crawl.id);delete job.crawlSession;}
            job.state=controller.signal.aborted?'cancelled':'error';job.error=error.message;
          });
          return;
        }
        const match=pathname.match(/^\/api\/jobs\/([a-f0-9]+)(?:\/(cancel|export))?$/), job=match&&jobs.get(match[1]);
        if(!job) return send(404,{error:'No such check. Start a new check from the local app.'});
        if(req.method==='POST'&&match[2]==='cancel') {job.controller.abort();return send(200,{id:job.id,state:job.state});}
        if(req.method==='GET'&&match[2]==='export') {
          if(!job.report) return send(409,{error:'The report is not ready yet.'});
          const lang=url.searchParams.get('lang')==='ja'?'ja':'en';
          const format=url.searchParams.get('format')||'json', renderer={json:r=>JSON.stringify(r,null,2),html:r=>renderHtml(r,{lang}),markdown:r=>renderMarkdown(r,{lang})}[format];
          if(!renderer) return send(400,{error:'Use json, html, or markdown.'});
          const ext={json:'json',html:'html',markdown:'md'}[format];
          let report=job.report;
          if(format==='json'&&job.crawlSession) {
            const crawl=crawlSessions.get(job.crawlSession.id);
            // A later runtime must never masquerade as an older batch's
            // checkpoint. Historical exports retain their exact delta report.
            if(crawl&&!crawl.busy&&crawl.batch===job.crawlSession.batch) {
              report={...report,continuation:exportCrawlCheckpoint(crawl.runtime)};
              delete report.continuationDelta;
            }
          }
          return send(200,renderer(report),{'Content-Type':format==='json'?mime['.json']:format==='html'?mime['.html']:'text/markdown; charset=utf-8','Content-Disposition':`attachment; filename="pagegate-report.${ext}"`});
        }
        if(req.method==='GET'&&!match[2]) {const {controller:_,...publicJob}=job;return send(200,publicJob);}
        return send(405,{error:'Method not supported.'});
      }
      if(!['GET','HEAD'].includes(req.method)) return send(405,{error:'Method not supported.'});
      let relative;
      try{relative=decodeURIComponent(pathname).replace(/^\//,'');}catch{return send(400,{error:'Malformed URL.'});}
      if(relative.includes('\\')||relative.split('/').some(p=>p.startsWith('.'))) return send(404,{error:'Not found.'});
      const file=path.resolve(webRoot,relative||'index.html');
      if(file!==webRoot&&!file.startsWith(webRoot+path.sep)) return send(404,{error:'Not found.'});
      let bytes;try{bytes=await readFile(file);}catch{return send(404,{error:'Not found.'});}
      res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"});
      res.end(req.method==='HEAD'?undefined:bytes);
    } catch(error) { if(!res.headersSent) send(400,{error:error.message}); else res.end(); }
  });
  server.requestTimeout=30000;server.headersTimeout=15000;
  const listen=listenPort=>new Promise((resolve,reject)=>{
    const failed=error=>{server.removeListener('listening',ready);reject(error);};
    const ready=()=>{server.removeListener('error',failed);resolve();};
    server.once('error',failed);server.once('listening',ready);server.listen(listenPort,host);
  });
  try{await listen(Number(port));}catch(error){
    if(!portFallback||Number(port)===0||error.code!=='EADDRINUSE')throw error;
    await listen(0);
  }
  actualPort=server.address().port;
  const close=async()=>{for(const job of jobs.values()) job.controller.abort();crawlSessions.clear();await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();});};
  return {server,url:`http://${host}:${actualPort}/`,usedFallback:Number(port)!==0&&actualPort!==Number(port),close};
}
