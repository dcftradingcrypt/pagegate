import { scanSite } from './crawler.mjs';
import { compareReports, mapSiteUrl } from './compare.mjs';
import { validateReport } from './report.mjs';
import { validateContinuation } from './continuation.mjs';

export async function runCheck({current,baseline=null,continuation=null},{signal,onProgress}={}) {
  if (baseline && continuation) throw new Error('A continuation cannot also use a comparison baseline. Start a separate comparison.');
  const checkpoint = continuation ? validateContinuation(continuation, current) : null;
  let before = null;
  if(baseline) {
    before = baseline.kind === 'scan' ? validateReport(baseline) : baseline.kind === 'comparison' ? validateReport(baseline).current : await scanSite(baseline,{signal,onProgress:event=>onProgress?.({...event,stage:event.phase,phase:'baseline'})});
  }
  const config={...current, ...(checkpoint && current.basePath === undefined ? { basePath: checkpoint.basePath } : {})};
  if(before) {
    // Omitted contracts retain the saved release requirements. Explicit [] is an opt-out.
    if(config.criticalLinks===undefined) config.criticalLinks=(before.config.criticalLinks??[]).map(contract=>({
      ...contract,
      destination:/^https?:\/\//i.test(contract.destination)?mapSiteUrl(contract.destination,before,config):contract.destination,
    }));
    // A working redirect is also a public route. Recheck both its entry and final URL.
    const priorRoutes=before.pages.filter(p=>p.parseState==='complete'&&p.status>=200&&p.status<300).flatMap(p=>[p.url,p.finalUrl].filter(Boolean));
    config.seedUrls=[...new Set([...(config.seedUrls||[]),...priorRoutes.map(url=>mapSiteUrl(url,before,config))])];
  }
  const after=await scanSite(config,{signal,continuation:checkpoint,onProgress:event=>onProgress?.({...event,stage:event.phase,phase:'current'})});
  return before ? {schemaVersion:1,kind:'comparison',baseline:before,current:after,delta:compareReports(before,after)} : after;
}
