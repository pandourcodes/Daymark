const defaults = {enabled:false,mode:'off',startAtLogin:true,style:'normal',width:448,height:854,side:'right',position:null};

const minWidth=320, minHeight=420;
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
const edges=new Set(['n','ne','e','se','s','sw','w','nw']);

function withWidgetDefaults(value) {
  if (!value || typeof value !== 'object') return {...defaults};
  const mode=['off','desktop','always'].includes(value.mode)?value.mode:
    value.enabled===true&&(!Array.isArray(value.kinds)||value.kinds.length>0)?'desktop':'off';
  return {
    mode,enabled:mode!=='off',
    startAtLogin:value.startAtLogin !== false,
    style:['normal','glass','mist','midnight','paper'].includes(value.style)?value.style:defaults.style,
    width:Number.isInteger(value.width)?clamp(value.width,minWidth,1600):defaults.width,
    height:Number.isInteger(value.height)?clamp(value.height,minHeight,1600):defaults.height,
    side:value.side==='left'?'left':'right',
    position:Number.isFinite(value.position)?clamp(value.position,0,1):null
  };
}

function createWidgets({screen,createWindow,initialDesktop=false,onHandle=()=>{},onError=console.error}) {
  let window, ready=false, expanded=false, desktop=initialDesktop;
  let appearance=defaults, drag;
  const tabSize=54;
  function bounds(placement=appearance) {
    const area=screen.getPrimaryDisplay().workArea;
    const top=Math.min(32,Math.floor(area.height/10));
    const width=Math.min(expanded?appearance.width:54,area.width);
    const height=Math.min(expanded?appearance.height:tabSize,area.height-top);
    const track=Math.max(0,area.height-tabSize);
    const offset=placement.position===null?top:Math.round(track*placement.position);
    return {x:placement.side==='left'?area.x:area.x+area.width-width,
      y:area.y+Math.min(offset,area.height-height),width,height};
  }
  function handleOf(win) {
    if(!win||win.isDestroyed()) return 0n;
    const handle=win.getNativeWindowHandle();
    return handle.length>=8?handle.readBigUInt64LE():BigInt(handle.readUInt32LE());
  }
  function close() {
    if(window && !window.isDestroyed()) window.destroy();
  }
  function sync(preferences) {
    appearance=withWidgetDefaults(preferences);
    if(!appearance.enabled) {
      close();
      return;
    }
    if(window) {
      window.setBounds(bounds());
      updateVisibility();
      return;
    }
    const {win,loaded}=createWindow({
      ...bounds(),title:'Daymark · My Day',frame:false,transparent:true,backgroundColor:'#00000000',
      resizable:false,movable:false,skipTaskbar:true,alwaysOnTop:true,hasShadow:false
    },{widgets:'edge'});
    window=win;
    onHandle(handleOf(win));
    win.once('closed',()=>{
      if(window===win) {
        window=undefined;
        onHandle(0n);
        ready=false;
        expanded=false;
        drag=undefined;
      }
    });
    void loaded.then(()=>{
      if(window!==win || win.isDestroyed()) return;
      ready=true;
      updateVisibility();
    }).catch(error=>{
      if(win.isDestroyed()) return;
      win.destroy();
      onError(error);
    });
  }
  function updateVisibility() {
    if(!window||!ready) return;
    if(appearance.mode==='always'||desktop) {
      if(!window.isVisible()) window.showInactive();
    } else {
      drag=undefined;
      if(window.isVisible()) window.hide();
    }
  }
  return {
    sync,close,
    nativeHandle:()=>handleOf(window),
    desktopFocus(isDesktop,owner) {
      const ownHandle=handleOf(window);
      desktop=isDesktop||Boolean(desktop&&owner!==0n&&owner===ownHandle);
      updateVisibility();
    },
    hasSender:sender=>Boolean(window && !window.isDestroyed() && window.webContents===sender),
    dragSize(phase,edge) {
      if(!window||!expanded||(appearance.mode!=='always'&&!desktop)) return;
      if(phase==='start') {
        if(edge!=='position'&&!edges.has(edge)) throw Error('Invalid resize edge.');
        drag={edge,start:screen.getCursorScreenPoint(),bounds:window.getBounds()};
        return;
      }
      if(phase!=='move'&&phase!=='end') throw Error('Invalid resize command.');
      if(!drag) return;
      const cursor=screen.getCursorScreenPoint();
      const area=screen.getPrimaryDisplay().workArea;
      const {edge:side,start,bounds:initial}=drag;
      if(side==='position') {
        const placement={
          side:cursor.x<area.x+area.width/2?'left':'right',
          position:clamp((cursor.y-area.y-tabSize/2)/Math.max(1,area.height-tabSize),0,1)
        };
        window.setBounds(bounds(placement));
        if(phase==='end') {
          drag=undefined;
          appearance={...appearance,...placement};
          return placement;
        }
        return;
      }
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
    }
  };
}
module.exports={defaults,withWidgetDefaults,createWidgets};
