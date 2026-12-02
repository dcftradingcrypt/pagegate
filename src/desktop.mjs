import { spawn } from 'node:child_process';

/** Only launch the local app URL. No shell receives user-entered site URLs. */
export function browserLaunchCommand(value, platform=process.platform) {
  const url=new URL(value);
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.pathname!=='/'||url.search||url.hash||url.username||url.password) {
    throw new Error('The browser can only be opened at the local PageGate address.');
  }
  if(platform==='win32')return {command:'rundll32.exe',args:['url.dll,FileProtocolHandler',url.href]};
  if(platform==='darwin')return {command:'open',args:[url.href]};
  return {command:'xdg-open',args:[url.href]};
}

export function openLocalBrowser(url) {
  const {command,args}=browserLaunchCommand(url);
  return new Promise(resolve=>{
    const child=spawn(command,args,{stdio:'ignore',windowsHide:true});
    child.once('error',()=>resolve(false));
    child.once('exit',code=>resolve(code===0));
    // A desktop browser may keep its launcher alive; it must not delay the app.
    const timer=setTimeout(()=>{child.unref();resolve(true);},2500);
    timer.unref();
    child.once('close',()=>clearTimeout(timer));
  });
}
