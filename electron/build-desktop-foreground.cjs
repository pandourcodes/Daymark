const {execFileSync}=require('node:child_process');
const path=require('node:path');
const {mkdirSync}=require('node:fs');

if(process.platform==='win32') {
  const output=path.join(__dirname,'../build/generated');
  mkdirSync(output,{recursive:true});
  const framework=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  execFileSync(framework,['/nologo','/target:exe','/platform:x64','/optimize+',
    '/out:'+path.join(output,'DaymarkDesktopForeground.exe'),path.join(__dirname,'DesktopForeground.cs')],
    {stdio:'inherit',windowsHide:true});
}
