const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createWidgets,defaults,validPreferences}=require('../electron/widgets.cjs');
const {openStore}=require('../electron/store.cjs');

function fixture() {
  const panels=[];
  const display={workArea:{x:-800,y:30,width:800,height:500}};
  const screen={getPrimaryDisplay:()=>display,getDisplayNearestPoint:()=>display};
  const manager=createWidgets({screen,attachDesktop:async win=>{win.attached=true;return 'desktop';},
    createWindow:(options,query)=>{
      const win=new EventEmitter();
      const load=Promise.withResolvers();
      Object.assign(win,{
        options,query,webContents:{},shown:false,attached:false,destroyed:false,
        isDestroyed:()=>win.destroyed,destroy:()=>{win.destroyed=true;win.emit('closed');},
        showInactive:()=>{win.shown=true;}
      });
      panels.push({win,load});
      return {win,loaded:load.promise};
    }});
  return {manager,panels};
}

test('widgets open in separate windows and disabling one keeps the others open',async()=>{
  const {manager,panels}=fixture();
  assert.equal(await manager.sync(defaults),'off');
  const all={...defaults,enabled:true};
  const opening=manager.sync(all);
  assert.deepEqual(panels.map(({win})=>win.query.widgets),['progress','tasks','calendar']);
  for(const {win,load} of panels){
    assert.ok(manager.hasSender(win.webContents));
    assert.equal(win.shown,false);
    assert.ok(win.options.x>=-800&&win.options.x+win.options.width<=0);
    assert.ok(win.options.y>=30&&win.options.y+win.options.height<=530);
    assert.equal(win.options.frame,false);
    assert.equal(win.options.skipTaskbar,true);
    load.resolve();
  }
  assert.equal(await opening,'desktop');
  assert.ok(panels.every(({win})=>win.shown&&win.attached));
  await manager.sync(all);
  assert.equal(panels.length,3);
  await manager.sync({...all,kinds:['tasks']});
  assert.equal(panels[0].win.destroyed,true);
  assert.equal(panels[1].win.destroyed,false);
  assert.equal(panels[2].win.destroyed,true);
  await manager.sync({...all,enabled:false});
  assert.equal(panels[1].win.destroyed,true);
  assert.equal(manager.hasSender(panels[1].win.webContents),false);
});

test('rapid changes and widget load failures leave only the selected window available',async()=>{
  const {manager,panels}=fixture();
  const initial=manager.sync({...defaults,enabled:true,kinds:['calendar']});
  const next=manager.sync({...defaults,enabled:true,kinds:['progress']});
  panels[0].load.resolve();
  assert.equal(await initial,'off');
  panels[1].load.reject(Error('Load failed'));
  await assert.rejects(next,/Load failed/);
  assert.equal(panels[1].win.destroyed,true);
});

test('widget preferences persist and are validated independently of reminders',()=>{
  const store=openStore(':memory:');
  const today='2026-12-09';
  const preferences={...defaults,enabled:true,kinds:['tasks'],startAtLogin:false};
  assert.ok(validPreferences(preferences));
  store.apply({kind:'widgetPreferences',preferences},today);
  assert.throws(()=>store.apply({kind:'widgetPreferences',preferences:{...preferences,kinds:['tasks','tasks']}},today));
  const snapshot=store.apply({kind:'settings',settings:{name:'Daymark',reminder:true,time:'21:00'}},today);
  assert.deepEqual(snapshot.settings.widgets,preferences);
  assert.equal(snapshot.settings.reminder,true);
  store.close();
});
test('only the widget being dragged moves, and its position is restored on reopen',async()=>{
  const area={x:0,y:0,width:1000,height:600};
  let cursor={x:685,y:25};
  const moved=[],windows=[];
  const saved={};
  let closed=false;
  const manager=createWidgets({
    screen:{getPrimaryDisplay:()=>({workArea:area}),getDisplayNearestPoint:()=>({workArea:area}),getCursorScreenPoint:()=>cursor},
    createWindow:(options)=>{
      const win=new EventEmitter();
      Object.assign(win,{webContents:{},isDestroyed:()=>false,destroy:()=>win.emit('closed'),showInactive:()=>{}});
      windows.push({win,options});
      return {win,loaded:Promise.resolve()};
    },
    attachDesktop:async()=> 'desktop',
    startMove:win=>({move:position=>moved.push({win,position}),close:()=>{closed=true;}}),
    savePosition:(kind,position)=>{saved[kind]=position;}
  });
  const enabled={...defaults,enabled:true,kinds:['progress','tasks']};
  await manager.sync(enabled);
  manager.dragGesture(windows[0].win.webContents,'start');
  cursor={x:500,y:200};
  manager.dragGesture(windows[1].win.webContents,'end');
  assert.deepEqual(saved,{});
  manager.dragGesture(windows[0].win.webContents,'end');
  assert.deepEqual(saved,{progress:{x:423,y:191}});
  assert.ok(moved.every(({win})=>win===windows[0].win));
  assert.deepEqual(moved.at(-1).position,saved.progress);
  assert.equal(closed,true);
  await manager.sync(enabled,true,saved);
  assert.equal(windows[2].options.x,saved.progress.x);
  assert.equal(windows[2].options.y,saved.progress.y);
  assert.equal(windows[3].options.x,windows[1].options.x);
  assert.equal(windows[3].options.y,windows[1].options.y);
  manager.close();
});

test('theme selection persists and rejects unknown palettes without changing widget preferences',()=>{
  const store=openStore(':memory:');
  const today='2026-12-09';
  assert.equal(store.apply(undefined,today).settings.theme,'forest');
  const {settings}=store.apply({kind:'theme',theme:'amber'},today);
  assert.equal(settings.theme,'amber');
  assert.throws(()=>store.apply({kind:'theme',theme:'unknown'},today));
  const after=store.apply({kind:'settings',settings:{name:'Daymark',reminder:false,time:'21:00'}},today);
  assert.equal(after.settings.theme,'amber');
  assert.deepEqual(after.settings.widgets,settings.widgets);
  store.close();
});
test('old widget preferences receive the new dimensions and layout fields',()=>{
  const store=openStore(':memory:');
  store.saveSettings({widgets:{enabled:true,kinds:['tasks'],startAtLogin:false}});
  const value=store.apply().settings.widgets;
  assert.deepEqual(value,{...defaults,enabled:true,kinds:['tasks'],startAtLogin:false});
  assert.throws(()=>store.apply({kind:'widgetPreferences',preferences:{...value,width:99999}}));
  assert.throws(()=>store.apply({kind:'widgetPreferences',preferences:{...value,design:'unknown'}}));
  const preferences={...value,width:450,checklistHeight:410,design:'orbit'};
  assert.deepEqual(store.apply({kind:'widgetPreferences',preferences}).settings.widgets,preferences);
  store.close();
});

test('a design change keeps the live desktop window and a resize uses the saved position',async()=>{
  const {manager,panels}=fixture();
  const preferences={...defaults,enabled:true,kinds:['tasks']};
  const opening=manager.sync(preferences);
  panels[0].load.resolve();
  await opening;
  await manager.sync({...preferences,design:'glass'});
  assert.equal(panels.length,1);
  const resize=manager.sync({...preferences,width:430,checklistHeight:400},false,{tasks:{x:-600,y:45}});
  assert.equal(panels[1].win.options.width,430);
  assert.equal(panels[1].win.options.height,432);
  assert.equal(panels[1].win.options.x,-600);
  assert.equal(panels[1].win.options.y,45);
  panels[1].load.resolve();
  await resize;
  manager.close();
});
test('premium widget designs are selectable without changing widget size or visibility',()=>{
  const store=openStore(':memory:');
  const layout={...defaults,enabled:true,width:430,checklistHeight:390,kinds:['tasks','calendar']};
  for(const design of ['after-hours','telemetry','tideglass','vesper']){
    const preferences={...layout,design};
    store.apply({kind:'widgetPreferences',preferences});
    assert.deepEqual(store.apply().settings.widgets,preferences);
  }
  store.close();
});
test('all seven premium themes can be selected and persist with the desktop design',()=>{
  const store=openStore(':memory:');
  const preferences={...defaults,enabled:true,design:'tideglass'};
  store.apply({kind:'widgetPreferences',preferences});
  for(const theme of ['violet-horizon','arctic-aurora','emerald-dusk','ember-sky','moonlit-blossom','aurora-tide','golden-eclipse']){
    store.apply({kind:'theme',theme});
    const saved=store.apply().settings;
    assert.equal(saved.theme,theme);
    assert.deepEqual(saved.widgets,preferences);
  }
  store.close();
});
test('retired wallpaper preferences keep the existing card design and dimensions',()=>{
  const store=openStore(':memory:');
  const preferences={...defaults,enabled:true,design:'vesper',width:430,checklistHeight:390};
  store.saveSettings({widgets:{...preferences,wallpaperStyle:'halo'},widgetPositions:{progress:{x:346,y:107}}});
  const {settings}=store.apply();
  assert.deepEqual(settings.widgets,preferences);
  assert.deepEqual(settings.widgetPositions,{progress:{x:346,y:107}});
  store.close();
});
test('standard dark themes and moved premium themes retain valid stored identifiers',()=>{
  const store=openStore(':memory:');
  for(const theme of ['graphite','slate','amber','neon']){
    store.apply({kind:'theme',theme});
    assert.equal(store.apply().settings.theme,theme);
  }
  store.close();
});
test('reattach retries desktop attachment on open widget windows without recreating them',async()=>{
  let placement='fallback';
  const panels=[];
  const display={workArea:{x:0,y:0,width:800,height:500}};
  const manager=createWidgets({
    screen:{getPrimaryDisplay:()=>display,getDisplayNearestPoint:()=>display},
    attachDesktop:async()=>placement,
    createWindow:(options,query)=>{
      const win=new EventEmitter();
      Object.assign(win,{options,query,webContents:{},destroyed:false,isDestroyed:()=>win.destroyed,destroy:()=>{win.destroyed=true;win.emit('closed');},showInactive:()=>{}});
      panels.push(win);
      return {win,loaded:Promise.resolve()};
    }
  });
  assert.equal(await manager.reattach(),'off');
  assert.equal(await manager.sync({...defaults,enabled:true,kinds:['progress']}),'fallback');
  placement='desktop';
  assert.equal(await manager.reattach(),'desktop');
  assert.equal(panels.length,1);
  manager.close();
});