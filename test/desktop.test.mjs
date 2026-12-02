import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from '../src/server.mjs';
import { browserLaunchCommand } from '../src/desktop.mjs';

test('desktop startup safely finds another port and validates the actual origin',async()=>{
  const occupied=http.createServer((req,res)=>res.end('another application'));
  await new Promise(resolve=>occupied.listen(0,'127.0.0.1',resolve));
  let app;
  try{
    const port=occupied.address().port;
    await assert.rejects(startServer({port}),error=>error.code==='EADDRINUSE');
    app=await startServer({port,portFallback:true});
    assert.equal(app.usedFallback,true);
    assert.notEqual(new URL(app.url).port,String(port));
    const status=await fetch(`${app.url}api/status`);
    assert.equal(status.status,200);
    assert.equal((await status.json()).mode,'local');
    const wrongOrigin=await fetch(`${app.url}api/status`,{headers:{Origin:`http://127.0.0.1:${port}`}});
    assert.equal(wrongOrigin.status,403);
    assert.equal(await (await fetch(`http://127.0.0.1:${port}/`)).text(),'another application');
  }finally{
    await app?.close();
    await new Promise(resolve=>occupied.close(resolve));
  }
});

test('browser launcher accepts only the app root and never builds a shell command',()=>{
  for(const bad of ['https://example.com/','http://127.0.0.1/','http://127.0.0.1:4390/?x=&calc','http://127.0.0.1:4390/api/status','http://user:pass@127.0.0.1:4390/','file:///tmp/app']) {
    assert.throws(()=>browserLaunchCommand(bad));
  }
  const windows=browserLaunchCommand('http://127.0.0.1:4390/','win32');
  assert.equal(windows.command,'rundll32.exe');
  assert.deepEqual(windows.args,['url.dll,FileProtocolHandler','http://127.0.0.1:4390/']);
  assert.deepEqual(browserLaunchCommand('http://127.0.0.1:4390/','darwin'),{command:'open',args:['http://127.0.0.1:4390/']});
});
