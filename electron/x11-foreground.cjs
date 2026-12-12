const {execFile,spawn}=require('node:child_process');
const {createInterface}=require('node:readline');

function watchX11(onFocus) {
  let activeWindow=0n, showingDesktop=false, generation=0, stopped=false;
  const watcher=spawn('xprop',['-root','-spy','_NET_ACTIVE_WINDOW','_NET_SHOWING_DESKTOP'],{stdio:['ignore','pipe','ignore']});
  const lines=createInterface({input:watcher.stdout});
  function report() {
    const version=++generation, owner=activeWindow;
    if(showingDesktop||owner===0n) {onFocus(true,owner);return;}
    execFile('xprop',['-id','0x'+owner.toString(16),'_NET_WM_WINDOW_TYPE'],{timeout:1000},(error,output)=>{
      if(!stopped&&version===generation) onFocus(!error&&/\b_NET_WM_WINDOW_TYPE_DESKTOP\b/.test(output),owner);
    });
  }
  lines.on('line',line=>{
    if(stopped) return;
    if(line.startsWith('_NET_ACTIVE_WINDOW')){
      const handle=/0x([0-9a-f]+)/i.exec(line);
      activeWindow=handle?BigInt('0x'+handle[1]):0n;
      report();
    } else if(line.startsWith('_NET_SHOWING_DESKTOP')){
      showingDesktop=/=\s*1\s*$/.test(line);
      report();
    }
  });
  watcher.on('error',error=>console.error('My Day could not watch the X11 desktop.',error));
  watcher.on('close',()=>{if(!stopped){stopped=true;onFocus(false,0n);}});
  return {
    exclude(){},
    stop(){stopped=true;lines.close();watcher.kill();}
  };
}
module.exports={watchX11};
