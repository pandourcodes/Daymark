const kinds=['progress','tasks','calendar'];
const designs=['studio','glass','blueprint','ledger','orbit','after-hours','telemetry','tideglass','vesper'];
const defaults={enabled:false,kinds,startAtLogin:true,design:'studio',width:376,checklistHeight:296};
const titles={progress:'Daily progress',tasks:'Task checklist',calendar:'Consistency heatmap'};

function withWidgetDefaults(value) {
  const {wallpaperStyle: _retired, ...preferences}=value??{};
  return {...defaults,...preferences};
}

function validPreferences(value) {
  return value && typeof value.enabled==='boolean' && typeof value.startAtLogin==='boolean'
    && Array.isArray(value.kinds) && value.kinds.length<=kinds.length
    && new Set(value.kinds).size===value.kinds.length && value.kinds.every(kind=>kinds.includes(kind))
    && designs.includes(value.design)
    && Number.isInteger(value.width) && value.width>=310 && value.width<=600
    && Number.isInteger(value.checklistHeight) && value.checklistHeight>=170 && value.checklistHeight<=620;
}

function pointOnScreen(point,width,height,area) {
  return {
    x:Math.round(Math.min(Math.max(point.x,area.x),area.x+Math.max(0,area.width-width))),
    y:Math.round(Math.min(Math.max(point.y,area.y),area.y+Math.max(0,area.height-height)))
  };
}

function createWidgets({screen,createWindow,attachDesktop,startMove,savePosition,onLost}) {
  const windows=new Map();
  let drag;

  function stopDrag(persist) {
    if (!drag) return;
    const movement=drag;
    drag=undefined;
    clearInterval(movement.timer);
    clearTimeout(movement.timeout);
    movement.transport.close();
    if (persist) savePosition(movement.current.kind,movement.current.position);
  }

  function updateDrag() {
    if (!drag || drag.current.win.isDestroyed()) return;
    const current=drag.current;
    const cursor=screen.getCursorScreenPoint();
    const point={x:cursor.x-drag.offset.x,y:cursor.y-drag.offset.y};
    const position=pointOnScreen(point,current.width,current.height,screen.getDisplayNearestPoint(cursor).workArea);
    if (position.x===current.position.x&&position.y===current.position.y) return;
    current.position=position;
    drag.transport.move(position);
  }

  function entryFor(sender) {
    return [...windows.values()].find(entry=>!entry.win.isDestroyed()&&entry.win.webContents===sender);
  }

  function dragGesture(sender,phase) {
    const entry=entryFor(sender);
    if (!entry) return;
    if (phase==='end') {
      if (drag?.current!==entry) return;
      updateDrag();
      stopDrag(true);
    } else if (phase==='start' && !drag) {
      const cursor=screen.getCursorScreenPoint();
      drag={
        current:entry,
        offset:{x:cursor.x-entry.position.x,y:cursor.y-entry.position.y},
        transport:startMove(entry.win),
        timer:setInterval(updateDrag,32),
        timeout:setTimeout(()=>stopDrag(true),30000)
      };
    }
  }

  function closeKind(kind) {
    const previous=windows.get(kind);
    if (!previous) return;
    if (drag?.current===previous) stopDrag(false);
    windows.delete(kind);
    if (!previous.win.isDestroyed()) previous.win.destroy();
  }

  function close() {
    for (const kind of windows.keys()) closeKind(kind);
  }

  function open(kind,geometry) {
    const {position,width,height}=geometry;
    const {win,loaded}=createWindow({
      title:'Daymark · '+titles[kind],width,height,...position,
      frame:false,transparent:true,backgroundColor:'#00000000',resizable:false,
      movable:false,minimizable:false,maximizable:false,skipTaskbar:true
    },{widgets:kind});
    const current={kind,win,position,width,height,ready:null};
    windows.set(kind,current);
    win.once('closed',()=>{
      if (windows.get(kind)!==current) return;
      if (drag?.current===current) stopDrag(false);
      windows.delete(kind);
      onLost?.();
    });
    current.ready=(async()=>{
      try {
        await loaded;
        if (windows.get(kind)!==current || win.isDestroyed()) return 'off';
        win.showInactive();
        const attachment=await attachDesktop(win);
        return windows.get(kind)===current?attachment:'off';
      } catch (error) {
        if (windows.get(kind)!==current) return 'off';
        closeKind(kind);
        throw error;
      }
    })();
    return current.ready;
  }

  async function sync(preferences,force=false,savedPositions={},legacyPosition) {
    const selected=preferences.enabled?kinds.filter(kind=>preferences.kinds.includes(kind)):[];
    for (const kind of windows.keys()) if (!selected.includes(kind)) closeKind(kind);
    if (!selected.length) return 'off';

    const heights={
      progress:preferences.design==='telemetry'?208:178,
      tasks:preferences.checklistHeight+32,
      calendar:324
    };
    const margin=16,gap=4;
    const primary=(legacyPosition?screen.getDisplayNearestPoint(legacyPosition):screen.getPrimaryDisplay()).workArea;
    const columnWidth=Math.min(preferences.width,Math.max(1,primary.width-margin*2));
    const anchor=legacyPosition||{x:primary.x+primary.width-columnWidth-margin,y:primary.y+margin};
    let next={...anchor};
    const opening=selected.map(kind=>{
      const previous=windows.get(kind);
      const existingPosition=savedPositions[kind] || previous?.position;
      const area=existingPosition?screen.getDisplayNearestPoint(existingPosition).workArea:primary;
      const width=Math.min(preferences.width,Math.max(1,area.width-margin*2));
      const height=Math.min(heights[kind],Math.max(1,area.height-margin*2));
      if (next.y+height>primary.y+primary.height && next.y!==anchor.y) {
        next={x:next.x-columnWidth-gap,y:anchor.y};
      }
      const position=pointOnScreen(existingPosition||next,width,height,area);
      next.y+=height+gap;

      if (previous && !force && previous.width===width && previous.height===height) return previous.ready;
      closeKind(kind);
      return open(kind,{position,width,height});
    });
    const placements=await Promise.all(opening);
    if (placements.includes('fallback')) return 'fallback';
    return placements.includes('desktop')?'desktop':'off';
  }

  async function reattach() {
    const entries=[...windows.values()].filter(entry=>!entry.win.isDestroyed());
    if (!entries.length) return 'off';
    const placements=await Promise.all(entries.map(entry=>attachDesktop(entry.win)));
    if (placements.includes('fallback')) return 'fallback';
    return placements.includes('desktop')?'desktop':'off';
  }

  return {sync,reattach,close,dragGesture,hasSender:sender=>Boolean(entryFor(sender))};
}

module.exports={createWidgets,kinds,defaults,validPreferences,withWidgetDefaults};
