import { scanSite } from './crawler.mjs';
import { compareReports, mapSiteUrl } from './compare.mjs';
import { validateReport } from './report.mjs';

export async function runCheck({current,baseline=null,continuation=null},{signal,onProgress,session,checkpointMode}={}) {
  if (baseline && (continuation || session)) throw new Error('A continuation cannot also use a comparison baseline. Start a separate comparison.');
  let before = null;
  if(baseline) {
    before = baseline.kind === 'scan' ? validateReport(baseline) : baseline.kind === 'comparison' ? validateReport(baseline).current : await scanSite(baseline,{signal,onProgress:event=>onProgress?.({...event,stage:event.phase,phase:'baseline'})});
  }
  const config={...current};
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
  // scanSite validates the checkpoint and restores an omitted scope. Do that
  // once at the crawl boundary instead of rewalking the entire saved URL set.
  const after=await scanSite(config,{signal,continuation,session,checkpointMode,onProgress:event=>onProgress?.({...event,stage:event.phase,phase:'current'})});
  return before ? {schemaVersion:1,kind:'comparison',baseline:before,current:after,delta:compareReports(before,after)} : after;
}
