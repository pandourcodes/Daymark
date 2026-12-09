const {spawnSync}=require('node:child_process');
const path=require('node:path');
if (process.platform==='win32') {
  const compiler=path.join(process.env.SystemRoot||'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  const output=path.join(__dirname,'DaymarkWidgetHost.exe');
  const result=spawnSync(compiler,['/nologo','/target:exe','/optimize+','/out:'+output,path.join(__dirname,'DesktopWidgetHost.cs')],{stdio:'inherit',windowsHide:true});
  if(result.error) throw result.error;
  process.exitCode=result.status??1;
}
