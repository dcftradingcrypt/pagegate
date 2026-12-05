import { SCAN_DEFAULTS, SCAN_LIMITS } from './limits.mjs';
import { normalizeInspectionMode } from '../web/inspection-plan.js';

const numbers={maxPages:[1,SCAN_LIMITS.maxPages,SCAN_DEFAULTS.maxPages],maxChecks:[1,SCAN_LIMITS.maxChecks,SCAN_DEFAULTS.maxChecks],concurrency:[1,8,4],timeoutMs:[100,60000,8000],maxHtmlBytes:[1024,5000000,2000000],maxRedirects:[1,12,8]};
export function httpUrl(value,label='URL') {
  let u; try { u=new URL(value); } catch { throw new Error(`${label} must be a complete http:// or https:// URL.`); }
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password) throw new Error(`${label} must use HTTP(S) and must not contain a username or password.`);
  u.hash=''; return u.href;
}
export function validateConfig(input) {
  if(!input||typeof input!=='object') throw new Error('A scan configuration is required.');
  const config={startUrl:httpUrl(input.startUrl,'Site URL')};
  if(input.releaseUrlGrowthHolds!==undefined){if(typeof input.releaseUrlGrowthHolds!=='boolean')throw new Error('releaseUrlGrowthHolds must be true or false.');config.releaseUrlGrowthHolds=input.releaseUrlGrowthHolds;}
  if(input.inspectionMode!==undefined) config.inspectionMode=normalizeInspectionMode(input.inspectionMode);
  for(const [key,[min,max,defaultValue]] of Object.entries(numbers)) {
    const val=input[key]===undefined?defaultValue:Number(input[key]);
    if(!Number.isInteger(val)||val<min||val>max) throw new Error(`${key} must be between ${min} and ${max}.`);
    config[key]=val;
  }
  for(const key of ['checkExternal','allowPrivate']) { if(input[key]!==undefined && typeof input[key]!=='boolean') throw new Error(`${key} must be true or false.`); config[key]=input[key]??false; }
  if(input.respectRobots!==undefined && typeof input.respectRobots!=='boolean') throw new Error('respectRobots must be true or false.');
  config.respectRobots=input.respectRobots??true;
  if(input.discoverSitemaps!==undefined && typeof input.discoverSitemaps!=='boolean') throw new Error('discoverSitemaps must be true or false.');
  config.discoverSitemaps=input.discoverSitemaps??true;
  if(input.basePath!==undefined && input.basePath!=='') { if(typeof input.basePath!=='string'||!input.basePath.startsWith('/')||/[?#\\]/.test(input.basePath)) throw new Error('basePath must be an absolute URL path, without a query or fragment.'); config.basePath=input.basePath; }
  if(input.seedUrls!==undefined) { if(!Array.isArray(input.seedUrls)||input.seedUrls.length>SCAN_LIMITS.seedUrls) throw new Error(`seedUrls must contain at most ${SCAN_LIMITS.seedUrls} URLs.`); config.seedUrls=input.seedUrls.map(u=>httpUrl(u,'Seed URL')); }
  if(input.criticalLinks!==undefined) {
    if(!Array.isArray(input.criticalLinks)||input.criticalLinks.length>50) throw new Error('criticalLinks must contain at most 50 link contracts.');
    const ids=new Set();
    config.criticalLinks=input.criticalLinks.map(c=>{
      if(!c||typeof c.id!=='string'||!c.id||c.id.length>100||ids.has(c.id)) throw new Error('Every link contract needs a unique id (1–100 characters).');
      ids.add(c.id);
      if(typeof c.sourcePath!=='string'||!c.sourcePath.startsWith('/')||c.sourcePath.startsWith('//')||c.sourcePath.length>2000) throw new Error('A contract sourcePath must begin with one slash.');
      if(typeof c.destination!=='string'||c.destination.length>4000) throw new Error('A contract destination is required.');
      if(c.destination.startsWith('/')) { if(c.destination.startsWith('//')) throw new Error('Use an absolute https:// URL for external destinations.'); } else httpUrl(c.destination,'Contract destination');
      const minOccurrences=c.minOccurrences??1;
      if(!Number.isInteger(minOccurrences)||minOccurrences<1||minOccurrences>100) throw new Error('minOccurrences must be between 1 and 100.');
      return {id:c.id,label:String(c.label||c.id).slice(0,200),sourcePath:c.sourcePath,destination:c.destination,minOccurrences};
    });
  }
  return config;
}
