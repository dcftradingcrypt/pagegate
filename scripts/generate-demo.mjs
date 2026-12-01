import { startFixture } from '../examples/fixture-server.mjs';
import { runCheck } from '../src/run.mjs';
import { writeFile,mkdir } from 'node:fs/promises';
import { renderHtml,renderMarkdown } from '../src/report.mjs';
import { fileURLToPath } from 'node:url';
const fixture=await startFixture();
try{
  const common={allowPrivate:true,maxPages:40,maxChecks:200,criticalLinks:[{id:'desktop-download',label:'Keep the desktop download destination',sourcePath:'/',destination:'https://downloads.example.org/pagegate-demo/app-v1.zip',minOccurrences:1}]};
  const report=await runCheck({baseline:{...common,startUrl:fixture.url+'live/'},current:{...common,startUrl:fixture.url+'preview/'}});
  report.example={title:'Northstar release check',source:'fixture',description:'Real HTTP checks against the included local fixture. The preview intentionally contains defects. These are not findings about a real business.',generatedBy:'npm run demo:generate'};
  const directory=fileURLToPath(new URL('../web/examples/',import.meta.url));await mkdir(directory,{recursive:true});
  await writeFile(directory+'demo.json',JSON.stringify(report,null,2)+'\n');
  await writeFile(directory+'demo.html',renderHtml(report));
  await writeFile(directory+'demo.md',renderMarkdown(report));
  console.log(JSON.stringify({baseline:report.baseline.coverage,current:report.current.coverage,delta:Object.fromEntries(Object.entries(report.delta).map(([k,v])=>[k,v.map(f=>({rule:f.rule,target:f.targetUrl,refs:f.evidenceIds.length}))]))},null,2));
}finally{await fixture.close();}
