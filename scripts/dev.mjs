import { parseArgs } from 'node:util';
import { startServer } from '../src/server.mjs';
import { startFixture } from '../examples/fixture-server.mjs';
const {values}=parseArgs({options:{port:{type:'string'},host:{type:'string'},strictPort:{type:'boolean'}}});
const fixture=await startFixture({port:4391});
try{
  const app=await startServer({port:Number(values.port||4390),host:values.host||'127.0.0.1'});
  console.log(`PageGate dev: ${app.url}\nHTTP fixture: ${fixture.url}live/ and ${fixture.url}preview/ (explicitly allow private addresses in the scan form).`);
  let closing=false;const close=async()=>{if(closing)return;closing=true;await Promise.all([app.close(),fixture.close()]);};process.on('SIGINT',close);process.on('SIGTERM',close);
}catch(error){await fixture.close();throw error;}
