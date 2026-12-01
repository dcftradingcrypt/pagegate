import { mkdir,writeFile,appendFile } from 'node:fs/promises';
import { validateConfig } from '../src/config.mjs';
import { runCheck } from '../src/run.mjs';
import { renderHtml,renderMarkdown,reportSummary,gateExitCode } from '../src/report.mjs';
try{
  const shared={maxPages:Number(process.env.PAGEGATE_MAX_PAGES||40),concurrency:2,checkExternal:process.env.PAGEGATE_EXTERNAL==='true'};
  const current=validateConfig({...shared,startUrl:process.env.PAGEGATE_CURRENT_URL});
  const baseline=process.env.PAGEGATE_BASELINE_URL?validateConfig({...shared,startUrl:process.env.PAGEGATE_BASELINE_URL}):null;
  const report=await runCheck({current,baseline});
  await mkdir('reports',{recursive:true});
  await writeFile('reports/pagegate.json',JSON.stringify(report,null,2)+'\n');
  await writeFile('reports/pagegate.html',renderHtml(report));
  await writeFile('reports/pagegate.md',renderMarkdown(report));
  const summary=reportSummary(report),scan=report.kind==='comparison'?report.current:report;
  console.log(JSON.stringify({summary,coverage:scan.coverage,findings:scan.findings},null,2));
  if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,`# ${summary.title}\n\n${summary.pages} page records · ${summary.checks} destination checks.\n\nDownload **pagegate-report** under Artifacts to open the HTML report or import its JSON into the report viewer.\n\nExit 1 means confirmed problems; exit 2 means incomplete checks. Reports are saved in both cases.\n`);
  process.exitCode=gateExitCode(report);
}catch(error){console.error(error.message);process.exitCode=2;}
