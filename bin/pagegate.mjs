#!/usr/bin/env node
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { validateConfig } from '../src/config.mjs';
import { runCheck } from '../src/run.mjs';
import { compareReports } from '../src/compare.mjs';
import { validateReport, renderHtml, renderMarkdown, reportSummary, gateExitCode, VERSION } from '../src/report.mjs';
import { startServer } from '../src/server.mjs';
import { openLocalBrowser } from '../src/desktop.mjs';
import { validateContinuation, continuationFromReport } from '../src/continuation.mjs';
import { runBatches } from '../src/batch-files.mjs';

const help=`PageGate ${VERSION} — website health and SEO checks, with clear fixes.

  pagegate serve [--open] [--port 4390]
  pagegate scan <current-url> [--baseline <production-url-or-json>]
  pagegate compare <baseline.json> <current.json>

Examples:
  pagegate scan https://preview.example.com --baseline https://example.com
  pagegate scan http://localhost:3000 --allow-private --baseline reports/last.json
  pagegate scan https://example.com --all
  pagegate scan https://example.com --all --continue reports/pagegate-crawl/checkpoint.json
  pagegate compare reports/before.json reports/after.json --html comparison.html

Options:
  --open                   Open the local app in your default browser
  --no-open                Keep the browser closed (desktop/headless use)
  --strict-port            Fail if the chosen local port is already in use
  --out <file>              JSON result (default reports/pagegate.json)
  --html <file>             Portable HTML (default reports/pagegate.html)
  --markdown <file>         Repair brief for an issue or developer
  --contracts <file>        JSON array of important link contracts
  --all                    Save bounded batches and continue through the known queue
  --inspection full        Inspect each distinct HTML URL (legacy diagnostic becomes full)
  --continue <file>         Resume a saved checkpoint or report; not a comparison
  --release-held            Inspect one batch of held URLs; keep remaining holds
  --max-pages <n>           Per-batch page limit (default 250, max 10000)
  --max-checks <n>          Per-batch URL-check limit (default 2500, max 100000)
  --timeout <ms>            Per-request timeout (default 8000)
  --concurrency <n>         Concurrent requests (default 4, max 8)
  --base-path <path>        Current site path prefix
  --baseline-base-path     Baseline site path prefix
  --external               Also check exact external destinations
  --allow-private          Explicitly allow localhost/private network targets
  --ignore-robots          Explicitly ignore robots.txt exclusions
  --no-sitemaps            Discover pages from links only
  --json                   Print report JSON to stdout; progress goes to stderr
  --quiet                  Hide progress
  --help                   Show help

Exit codes: 0 no new confirmed errors in completed scope; 1 confirmed errors;
2 incomplete checks, invalid input, or runtime failure. Comparison gates new
errors; existing errors remain visible. HTTP/served HTML only: no JS rendering,
logins, form submissions, or purchase verification. No API keys or account.
`;
const boolean=['release-held','help','version','all','external','allow-private','ignore-robots','no-sitemaps','json','quiet','strictPort','strict-port','open','no-open'];
const strings=['baseline','continue','out','html','markdown','contracts','inspection','max-pages','max-checks','timeout','concurrency','base-path','baseline-base-path','port','host'];
async function save(file,content){await mkdir(path.dirname(path.resolve(file)),{recursive:true});await writeFile(file,content);}
async function loadReport(file){return validateReport(JSON.parse(await readFile(file,'utf8')));}
async function main(){
  const {values,positionals}=parseArgs({options:{...Object.fromEntries(boolean.map(k=>[k,{type:'boolean'}])),...Object.fromEntries(strings.map(k=>[k,{type:'string'}]))},allowPositionals:true});
  if(values.version){console.log(VERSION);return;}
  const [command,...args]=positionals;
  if(values.help||!command){console.log(help);return;}
  if(command==='serve'){
    const app=await startServer({port:Number(values.port??4390),host:values.host||'127.0.0.1',portFallback:!!values.open&&!values.strictPort&&!values['strict-port']});
    console.log(`\nPageGate ${VERSION} is ready: ${app.url}\nScans run on this computer. Keep this window open while using PageGate.\nClose this window or press Ctrl+C to stop.\n\nPageGate を起動しました。ブラウザーで上のアドレスを開いて使えます。\n使用中はこのウィンドウを開いたままにしてください。閉じると終了します。\n`);
    if(app.usedFallback)console.log('The usual port is busy; the address above uses a free port.\n通常のポートが使用中のため、別の空きポートで起動しました。\n');
    let closing=false; const stop=async()=>{if(closing)return;closing=true;await app.close();process.exitCode=0;};process.on('SIGINT',stop);process.on('SIGTERM',stop);
    if(values.open&&!values['no-open']&&!await openLocalBrowser(app.url))console.log(`The browser could not open automatically. Open ${app.url} in your browser.\n自動で開かない場合は、このアドレスをブラウザーに貼り付けてください。\n`);
    return;
  }
  let report,sessionExitCode=null,sessionManifest=null;
  if(command==='compare'){
    if(args.length!==2)throw new Error('compare needs baseline.json and current.json.');
    const beforeFile=await loadReport(args[0]),afterFile=await loadReport(args[1]);
    const baseline=beforeFile.kind==='comparison'?beforeFile.current:beforeFile,current=afterFile.kind==='comparison'?afterFile.current:afterFile;
    report={schemaVersion:1,kind:'comparison',baseline,current,delta:compareReports(baseline,current)};
  } else if(command==='scan'){
    if(args.length!==1)throw new Error('scan needs one current site URL.');
    const input={startUrl:args[0],checkExternal:!!values.external,allowPrivate:!!values['allow-private'],respectRobots:!values['ignore-robots'],discoverSitemaps:!values['no-sitemaps']};
    if(values['release-held']){if(!values.continue)throw new Error('--release-held requires --continue.');input.releaseUrlGrowthHolds=true;}
    if(values.inspection!==undefined)input.inspectionMode=values.inspection;
    if((values.all||values.continue)&&values.baseline)throw new Error('A continued crawl is not a baseline comparison. Run these separately.');
    let continuation=null;
    if(values.continue){const saved=JSON.parse(await readFile(values.continue,'utf8'));continuation=saved.kind?continuationFromReport(saved):validateContinuation(saved);input.basePath=continuation.basePath;}
    if(values.all||values.continue){input.maxPages=250;input.maxChecks=2500;input.basePath??='/';}
    if(values.contracts)input.criticalLinks=JSON.parse(await readFile(values.contracts,'utf8'));
    for(const [flag,key] of Object.entries({'max-pages':'maxPages','max-checks':'maxChecks','timeout':'timeoutMs','concurrency':'concurrency','base-path':'basePath'}))if(values[flag]!==undefined)input[key]=values[flag];
    const current=validateConfig(input);let baseline=null;
    if(values.baseline)baseline=/^https?:\/\//i.test(values.baseline)?validateConfig({...input,startUrl:values.baseline,basePath:values['baseline-base-path']}):await loadReport(values.baseline);
    const controller=new AbortController();const abort=()=>controller.abort();process.once('SIGINT',abort);
    let last=0;
    const onProgress=event=>{if(!values.quiet&&Date.now()-last>350){last=Date.now();process.stderr.write(`[${event.phase}] ${event.pages??0} pages · ${event.checks??0} checks · ${event.url||event.message||''}\n`);}};
    try{
      if(values.all){
        const directory=path.join(path.dirname(path.resolve(values.out||'reports/pagegate.json')),'pagegate-crawl');
        const result=await runBatches({current,continuation,directory,signal:controller.signal,onProgress});report=result.report;sessionExitCode=result.manifest.exitCode;sessionManifest=result.manifest;
        process.stderr.write(`Saved crawl batches: ${path.join(directory,'index.html')}\nContinuation: ${path.join(directory,'checkpoint.json')}\n`);
        if(!report){process.exitCode=sessionExitCode??2;return;}
      }else report=await runCheck({current,baseline,continuation},{signal:controller.signal,onProgress});
    }finally{process.removeListener('SIGINT',abort);}
  } else throw new Error(`Unknown command: ${command}. Use --help.`);
  validateReport(report);
  const out=values.out||'reports/pagegate.json',html=values.html||'reports/pagegate.html';
  await save(out,JSON.stringify(report,null,2)+'\n');await save(html,renderHtml(report));if(values.markdown)await save(values.markdown,renderMarkdown(report));
  if(values.json)console.log(JSON.stringify(report,null,2));
  const s=reportSummary(report);process.stderr.write(`\n${sessionManifest?'Latest batch: ':''}${s.title}. ${s.pages} page records; ${s.checks} destination checks.\nJSON: ${path.resolve(out)}\nHTML: ${path.resolve(html)}\n`);
  if(sessionManifest)process.stderr.write(`All saved batches: ${sessionManifest.confirmedErrors} confirmed error occurrences; ${sessionManifest.batches.length} reports saved; exit code ${sessionManifest.exitCode}.${sessionManifest.previousBatchesUnavailable?' Earlier batch reports are unavailable here; the whole session cannot be cleared.':''}\n`);
  const discovery=(report.kind==='comparison'?report.current:report).discovery;
  if(discovery)process.stderr.write(`Site coverage: ${discovery.counts.pagesDiscovered} page candidates; ${discovery.counts.pagesAudited} HTML + SEO audited; ${discovery.counts.pagesRemaining} not fully audited.\n`);
  if(values.markdown)process.stderr.write(`Fix brief: ${path.resolve(values.markdown)}\n`);
  if(report.continuation)process.stderr.write(`Cumulative crawl: ${report.continuation.counts.audited} audited; ${report.continuation.counts.pending} known pages pending.\n`);
  process.exitCode=sessionExitCode??gateExitCode(report);
}
main().catch(error=>{process.stderr.write(`PageGate: ${error.message}\n`);process.exitCode=2;});
