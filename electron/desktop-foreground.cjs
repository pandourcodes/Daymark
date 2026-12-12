const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const path=require('node:path');
const {copyFileSync,mkdtempSync,rmdirSync,unlinkSync}=require('node:fs');
const {app}=require('electron');

const {watchX11}=require('./x11-foreground.cjs');
const widgetSupported=process.platform==='win32'||(process.platform==='linux'&&Boolean(process.env.DISPLAY)&&!process.env.WAYLAND_DISPLAY&&process.env.XDG_SESSION_TYPE!=='wayland');

function watchDesktop(onFocus) {
  if(process.platform==='linux'&&widgetSupported) return watchX11(onFocus);
  if(process.platform!=='win32') return undefined;
  const name='DaymarkDesktopForeground.exe';
  let temporary;
  let file=path.join(process.resourcesPath,name);
  function cleanup(){
    if(!temporary) return;
    try {unlinkSync(file);} catch(error) {if(error.code!=='ENOENT') throw error;}
    rmdirSync(temporary);
  }
  if(!app.isPackaged) {
    temporary=mkdtempSync(path.join(app.getPath('temp'),'daymark-foreground-'));
    file=path.join(temporary,name);
    try {copyFileSync(path.join(__dirname,'../build/generated',name),file);}
    catch(error) {
      cleanup();
      console.error('My Day could not start the desktop helper. Run npm.cmd run build.',error);
      return undefined;
    }
  }
  let active=true;
  const watcher=spawn(file,[],{windowsHide:true,stdio:['pipe','pipe','ignore']});
  watcher.stdin.on('error',()=>{});
  const lines=createInterface({input:watcher.stdout});
  lines.on('line',line=>{
    const match=/^(desktop|window) ([0-9a-f]{1,16})$/.exec(line);
    if(active&&match) onFocus(match[1]==='desktop',BigInt('0x'+match[2]));
  });
  watcher.on('error',error=>console.error('My Day could not watch the Windows desktop.',error));
  watcher.on('close',()=>{
    try {cleanup();} catch(error) {console.error(error);}
    if(active) onFocus(false,0n);
  });
  return {
    exclude(handle) {
      if(active&&!watcher.stdin.destroyed) watcher.stdin.write(handle.toString(16)+'\n');
    },
    stop() {
      active=false;
      lines.close();
      watcher.stdin.end();
      watcher.kill();
    }
  };
}
module.exports={watchDesktop,widgetSupported};
