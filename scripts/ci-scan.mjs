import { mkdir,writeFile,appendFile } from 'node:fs/promises';
import { validateConfig } from '../src/config.mjs';
import { runCheck } from '../src/run.mjs';
import { renderHtml,renderMarkdown,reportSummary,gateExitCode } from '../src/report.mjs';
try{
  // This workflow is a website scan: an interior starting URL must not quietly
  // restrict traversal to that URL's directory. CLI users can still choose scope.
  const shared={basePath:'/',maxPages:Number(process.env.PAGEGATE_MAX_PAGES||500),maxChecks:Number(process.env.PAGEGATE_MAX_CHECKS||3000),concurrency:2,checkExternal:process.env.PAGEGATE_EXTERNAL==='true'};
  const current=validateConfig({...shared,startUrl:process.env.PAGEGATE_CURRENT_URL});
  const baseline=process.env.PAGEGATE_BASELINE_URL?validateConfig({...shared,startUrl:process.env.PAGEGATE_BASELINE_URL}):null;
  const timeLimitMs=Number(process.env.PAGEGATE_TIME_LIMIT_MS??12*60*1000);
  if(!Number.isInteger(timeLimitMs)||timeLimitMs<50||timeLimitMs>12*60*1000)throw new Error('PAGEGATE_TIME_LIMIT_MS must be an integer from 50 to 720000.');
  const controller=new AbortController();
  const timer=setTimeout(()=>{console.error('The scan time budget was reached. Saving the completed checks as a partial report.');controller.abort();},timeLimitMs);
  timer.unref();
  let report;
  try{report=await runCheck({current,baseline},{signal:controller.signal});}finally{clearTimeout(timer);}
  await mkdir('reports',{recursive:true});
  await writeFile('reports/pagegate.json',JSON.stringify(report,null,2)+'\n');
  await writeFile('reports/pagegate.html',renderHtml(report));
  await writeFile('reports/pagegate.md',renderMarkdown(report));
  const summary=reportSummary(report),scan=report.kind==='comparison'?report.current:report;
  console.log(JSON.stringify({summary,coverage:scan.coverage,findings:scan.findings},null,2));
  if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,`# ${summary.title}\n\n${summary.pages} page records · ${summary.checks} destination checks.\n\nScope: the starting website's origin, including internal links and discovered sitemap pages. Limits: ${current.maxPages} page records and ${current.maxChecks} destinations per site. This run's chosen scope is ${scan.coverage.complete?'complete':'incomplete'}; this is not proof that every possible website URL was discovered.\n\nDownload **pagegate-report** under Artifacts to open the HTML report or import its JSON into the report viewer.\n\nExit 1 means confirmed problems; exit 2 means incomplete checks. Reports are saved in both cases. A shared 12-minute time budget saves partial results before the workflow timeout.\n`);
  process.exitCode=gateExitCode(report);
}catch(error){console.error(error.message);process.exitCode=2;}
