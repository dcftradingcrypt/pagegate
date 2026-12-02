import { mkdir,writeFile,appendFile } from 'node:fs/promises';
import { validateConfig } from '../src/config.mjs';
import { runCheck } from '../src/run.mjs';
import { renderHtml,renderMarkdown,reportSummary,gateExitCode } from '../src/report.mjs';
try{
  // This workflow is a website scan: an interior starting URL must not quietly
  // restrict traversal to that URL's directory. CLI users can still choose scope.
  const maxPages=Number(process.env.PAGEGATE_MAX_PAGES||5000);
  const shared={basePath:'/',maxPages,maxChecks:Number(process.env.PAGEGATE_MAX_CHECKS||Math.min(100000,Math.max(3000,maxPages*10))),concurrency:2,checkExternal:process.env.PAGEGATE_EXTERNAL==='true'};
  const current=validateConfig({...shared,startUrl:process.env.PAGEGATE_CURRENT_URL});
  const baseline=process.env.PAGEGATE_BASELINE_URL?validateConfig({...shared,startUrl:process.env.PAGEGATE_BASELINE_URL}):null;
  const timeLimitMs=Number(process.env.PAGEGATE_TIME_LIMIT_MS??28*60*1000);
  if(!Number.isInteger(timeLimitMs)||timeLimitMs<50||timeLimitMs>28*60*1000)throw new Error('PAGEGATE_TIME_LIMIT_MS must be an integer from 50 to 1680000.');
  const controller=new AbortController();
  const timer=setTimeout(()=>{console.error('The scan time budget was reached. Saving the completed checks as a partial report.');controller.abort();},timeLimitMs);
  timer.unref();
  let report;
  let lastProgress=0;
  try{report=await runCheck({current,baseline},{signal:controller.signal,onProgress:event=>{if(Date.now()-lastProgress>10000){lastProgress=Date.now();console.log(`[${event.phase}/${event.stage}] ${event.pages||0} page records; ${event.auditedPages||0} HTML/SEO audited; ${event.discoveredPages||0} discovered; ${event.checks||0} destinations.`);}}});}finally{clearTimeout(timer);}
  await mkdir('reports',{recursive:true});
  await writeFile('reports/pagegate.json',JSON.stringify(report,null,2)+'\n');
  await writeFile('reports/pagegate.html',renderHtml(report));
  await writeFile('reports/pagegate.md',renderMarkdown(report));
  const summary=reportSummary(report),scan=report.kind==='comparison'?report.current:report;
  console.log(JSON.stringify({summary,coverage:scan.coverage,discovery:scan.discovery?{counts:scan.discovery.counts,sitemaps:scan.discovery.sitemaps}:undefined,findingsShown:Math.min(scan.findings.length,20),findings:scan.findings.slice(0,20).map(({rule,severity,targetUrl,title,titleJa})=>({rule,severity,targetUrl,title,titleJa}))},null,2));
  if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,`# ${summary.title}\n\n${summary.pages} page records · ${summary.checks} destination checks.\n\nScope: the starting website's origin, including internal links and discovered sitemap pages. Limits: ${current.maxPages} page records and ${current.maxChecks} destinations per site. This run's chosen scope is ${scan.coverage.complete?'complete':'incomplete'}; this is not proof that every possible website URL was discovered.\n\nDownload **pagegate-report** under Artifacts to open the HTML report or import its JSON into the report viewer.\n\nExit 1 means confirmed problems; exit 2 means incomplete checks. Reports are saved in both cases. A shared 28-minute time budget saves partial results before the workflow timeout.\n`);
  process.exitCode=gateExitCode(report);
}catch(error){console.error(error.message);process.exitCode=2;}
