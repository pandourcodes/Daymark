const defaults = {enabled:false,startAtLogin:true,style:'normal',width:448,height:854};

const minWidth=320, minHeight=420;
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const edges=new Set(['n','ne','e','se','s','sw','w','nw']);

function withWidgetDefaults(value) {
  if (!value || typeof value !== 'object') return {...defaults};
  return {
    enabled:value.enabled === true && (!Array.isArray(value.kinds) || value.kinds.length > 0),
    startAtLogin:value.startAtLogin !== false,
    style:['normal','glass','mist','midnight','paper'].includes(value.style)?value.style:defaults.style,
    width:Number.isInteger(value.width)?clamp(value.width,minWidth,1600):defaults.width,
    height:Number.isInteger(value.height)?clamp(value.height,minHeight,1600):defaults.height
  };
}

function createWidgets({screen,createWindow,onError=console.error}) {
  let window, ready=false, expanded=false, hidden=false, suspended=false;
  let appearance=defaults, drag;
  function bounds() {
    const area=screen.getPrimaryDisplay().workArea;
    const top=Math.min(32,Math.floor(area.height/10));
    const width=Math.min(expanded?appearance.width:54,area.width);
    const height=Math.min(expanded?appearance.height:200,area.height-top);
    return {x:area.x+area.width-width,y:area.y+top,width,height};
  }
  function close() {
    if(window && !window.isDestroyed()) window.destroy();
  }
  function sync(preferences) {
    appearance=withWidgetDefaults(preferences);
    if(!preferences.enabled) {
      hidden=false;
      close();
      return;
    }
    if(hidden) return;
    if(window) {
      window.setBounds(bounds());
      return;
    }
    const {win,loaded}=createWindow({
      ...bounds(),title:'Daymark · My Day',frame:false,transparent:true,backgroundColor:'#00000000',
      resizable:false,movable:false,skipTaskbar:true,alwaysOnTop:true,hasShadow:false
    },{widgets:'edge'});
    window=win;
    win.once('closed',()=>{
      if(window===win) {
        window=undefined;
        ready=false;
        expanded=false;
        drag=undefined;
      }
    });
    void loaded.then(()=>{
      if(window!==win || win.isDestroyed()) return;
      ready=true;
      if(!suspended) win.showInactive();
    }).catch(error=>{
      if(win.isDestroyed()) return;
      win.destroy();
      onError(error);
    });
  }
  return {
    sync,close,
    suspend(value) {
      if(suspended===value) return;
      suspended=value;
      if(!window||!ready) return;
      if(suspended) {drag=undefined;window.hide();}
      else window.showInactive();
    },
    hasSender:sender=>Boolean(window && !window.isDestroyed() && window.webContents===sender),
    dragSize(phase,edge) {
      if(!window||!expanded||suspended) return;
      if(phase==='start') {
        if(!edges.has(edge)) throw Error('Invalid resize edge.');
        drag={edge,start:screen.getCursorScreenPoint(),bounds:window.getBounds()};
        return;
      }
      if(phase!=='move'&&phase!=='end') throw Error('Invalid resize command.');
      if(!drag) return;
      const cursor=screen.getCursorScreenPoint();
      const area=screen.getPrimaryDisplay().workArea;
      const {edge:side,start,bounds:initial}=drag;
      const right=initial.x+initial.width, bottom=initial.y+initial.height;
      const dx=cursor.x-start.x, dy=cursor.y-start.y;
      const x=side.includes('w')?clamp(initial.x+dx,Math.max(area.x,right-1600),right-Math.min(minWidth,initial.width)):initial.x;
      const y=side.includes('n')?clamp(initial.y+dy,Math.max(area.y,bottom-1600),bottom-Math.min(minHeight,initial.height)):initial.y;
      const width=side.includes('e')?clamp(initial.width+dx,Math.min(minWidth,initial.width),Math.min(1600,area.x+area.width-x)):right-x;
      const height=side.includes('s')?clamp(initial.height+dy,Math.min(minHeight,initial.height),Math.min(1600,area.y+area.height-y)):bottom-y;
      window.setBounds({x,y,width,height});
      if(phase==='end') {
        drag=undefined;
        const adjusted={};
        if(width!==initial.width) adjusted.width=width;
        if(height!==initial.height) adjusted.height=height;
        appearance=withWidgetDefaults({...appearance,...adjusted});
        if(Object.keys(adjusted).length) return adjusted;
      }
    },
    resize(value) {
      if(expanded===value) return;
      drag=undefined;
      expanded=value;
      if(window) window.setBounds(bounds());
    },
    hide() {
      hidden=true;
      close();
    },
    show(preferences) {
      hidden=false;
      sync(preferences);
      if(!suspended && ready && !window?.isVisible()) window?.showInactive();
    }
  };
}
module.exports={defaults,withWidgetDefaults,createWidgets};
