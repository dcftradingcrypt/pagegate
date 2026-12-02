import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { runCheck } from './run.mjs';
import { validateConfig } from './config.mjs';
import { SCAN_LIMITS } from './limits.mjs';
import { validateReport, renderHtml, renderMarkdown, VERSION } from './report.mjs';
const webRoot=path.resolve(fileURLToPath(new URL('../web/',import.meta.url)));
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon'};
const tokenMatches=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
async function readJson(req) {
  let size=0; const chunks=[];
  for await (const chunk of req) { size+=chunk.length; if(size>100*1024*1024) throw new Error('Request exceeds 100 MiB. Export a smaller scope or compare large reports with the CLI.'); chunks.push(chunk); }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw new Error('The request must contain valid JSON.');}
}
export async function startServer({port=4390,host='127.0.0.1',portFallback=false}={}) {
  if(host!=='127.0.0.1') throw new Error('The local app binds to 127.0.0.1 only.');
  if(!Number.isInteger(Number(port))||Number(port)<0||Number(port)>65535) throw new Error('Invalid local port.');
  const token=randomBytes(32).toString('hex'), jobs=new Map();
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
          // Completed batches are persisted by the browser before continuing.
          // Retain only the current/previous server result, not eight frontiers.
          while(jobs.size>=2) jobs.delete(jobs.keys().next().value);
          const id=randomBytes(10).toString('hex'), controller=new AbortController();
          const job={id,state:'running',phase:baseline?'baseline':'current',progress:{},report:null,error:null,controller};jobs.set(id,job);
          send(202,{id});
          runCheck({current,baseline,continuation:body.continuation??null},{signal:controller.signal,onProgress:event=>{job.phase=event.phase;job.progress=event;}}).then(report=>{job.report=report;job.state=controller.signal.aborted?'cancelled':'done';}).catch(error=>{job.state=controller.signal.aborted?'cancelled':'error';job.error=error.message;});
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
          return send(200,renderer(job.report),{'Content-Type':format==='json'?mime['.json']:format==='html'?mime['.html']:'text/markdown; charset=utf-8','Content-Disposition':`attachment; filename="pagegate-report.${ext}"`});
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
  const close=async()=>{for(const job of jobs.values()) job.controller.abort();await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections();});};
  return {server,url:`http://${host}:${actualPort}/`,usedFallback:Number(port)!==0&&actualPort!==Number(port),close};
}
