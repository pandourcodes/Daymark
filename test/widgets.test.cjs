const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createWidgets,withWidgetDefaults}=require('../electron/widgets.cjs');
const {openStore}=require('../electron/store.cjs');

function fixture() {
  const windows=[], handles=[];
  const cursor={x:0,y:0};
  const workArea={x:-800,y:30,width:800,height:500};
  const manager=createWidgets({
    initialDesktop:true,
    onHandle:handle=>handles.push(handle),
    screen:{getPrimaryDisplay:()=>({workArea}),getCursorScreenPoint:()=>({...cursor})},
    createWindow:(options,query)=>{
      const win=new EventEmitter();
      const load=Promise.withResolvers();
      Object.assign(win,{
        options,query,webContents:{},shown:false,destroyed:false,
        bounds:options,
        setBounds:bounds=>{win.bounds=bounds;},
        getBounds:()=>win.bounds,
        getNativeWindowHandle:()=>Buffer.from([42,0,0,0]),
        isDestroyed:()=>win.destroyed,
        destroy:()=>{win.destroyed=true;win.emit('closed');},
        showInactive:()=>{win.shown=true;},
        hide:()=>{win.shown=false;},
        isVisible:()=>win.shown
      });
      windows.push({win,load});
      return {win,loaded:load.promise};
    }
  });
  return {manager,windows,workArea,cursor,handles};
}

test('a single edge panel expands within the work area and returns to its narrow tab',async()=>{
  const {manager,windows,workArea}=fixture();
  manager.sync({enabled:true});
  const {win,load}=windows[0];
  assert.deepEqual(win.query,{widgets:'edge'});
  assert.equal(win.shown,false);
  load.resolve();
  await load.promise;
  assert.equal(win.shown,true);
  assert.equal(manager.hasSender(win.webContents),true);
  assert.equal(win.bounds.x,-54);
  assert.equal(win.bounds.height,54);
  manager.resize(true);
  assert.equal(win.bounds.x,-448);
  assert.equal(win.bounds.y+win.bounds.height,workArea.y+workArea.height);
  manager.sync({enabled:true});
  assert.equal(windows.length,1);
  manager.resize(false);
  assert.equal(win.bounds.x,-54);
  manager.sync({enabled:true,width:340,height:520});
  manager.resize(true);
  assert.equal(win.bounds.x,-340);
  assert.equal(win.bounds.height,468);
});

test('desktop presence and the enable setting control visibility',async()=>{
  const {manager,windows,handles}=fixture();
  manager.desktopFocus(false,99n);
  manager.sync({enabled:true});
  const {win,load}=windows[0];
  load.resolve();
  await load.promise;
  assert.equal(win.shown,false);
  manager.desktopFocus(true,30n);
  assert.equal(win.shown,true);
  manager.desktopFocus(false,42n);
  assert.equal(win.shown,true);
  manager.desktopFocus(false,99n);
  assert.equal(win.shown,false);
  manager.desktopFocus(false,42n);
  assert.equal(win.shown,false);
  manager.desktopFocus(true,30n);
  assert.equal(win.shown,true);
  manager.sync({enabled:false});
  assert.equal(win.destroyed,true);
  assert.deepEqual(handles,[42n,0n]);
});

test('old enabled widget preferences migrate to My Day and new settings persist',()=>{
  assert.deepEqual(withWidgetDefaults({enabled:true,kinds:['tasks'],startAtLogin:false,design:'glass'}),{enabled:true,startAtLogin:false,style:'normal',width:448,height:854,side:'right',position:null,mode:'desktop'});
  assert.equal(withWidgetDefaults({enabled:true,kinds:[]}).enabled,false);
  const store=openStore(':memory:');
  assert.throws(()=>store.apply({kind:'widgetPreferences',preferences:{enabled:true}}),/Invalid widget preferences/);
  const preferences={enabled:true,startAtLogin:false,style:'glass',width:340,height:520,side:'left',position:.5,mode:'desktop'};
  assert.deepEqual(store.apply({kind:'widgetPreferences',preferences}).settings.widgets,preferences);
  store.close();
});

test('desktop visibility changes preserve expanded bounds and prevent settings sync from showing the widget',async()=>{
  const {manager,windows}=fixture();
  manager.desktopFocus(false,99n);
  manager.sync({enabled:true});
  const {win,load}=windows[0];
  load.resolve();
  await load.promise;
  assert.equal(win.shown,false);
  manager.desktopFocus(true,0n);
  manager.resize(true);
  assert.equal(win.shown,true);
  manager.desktopFocus(false,99n);
  manager.sync({enabled:true});
  assert.equal(win.shown,false);
  manager.desktopFocus(true,0n);
  assert.equal(win.shown,true);
  assert.equal(win.bounds.width,448);
});

test('edge drags resize continuously, clamp within the display, and retain the size on reopen',()=>{
  const {manager,windows,cursor}=fixture();
  manager.sync({enabled:true,width:448,height:450});
  const {win}=windows[0];
  manager.resize(true);
  manager.dragSize('start','sw');
  cursor.x=55;
  cursor.y=-23;
  manager.dragSize('move');
  assert.equal(win.bounds.width,393);
  assert.equal(win.bounds.height,427);
  assert.deepEqual(manager.dragSize('end'),{width:393,height:427});
  manager.resize(false);
  manager.resize(true);
  assert.equal(win.bounds.width,393);
  manager.dragSize('start','ne');
  cursor.x=-900;
  cursor.y=900;
  assert.deepEqual(manager.dragSize('end'),{width:320,height:420});
  assert.equal(win.bounds.y,69);
  assert.deepEqual(withWidgetDefaults({width:393,height:427}),{...withWidgetDefaults(null),width:393,height:427});
});

test('the grip moves the widget between desktop edges and keeps its vertical position when collapsed',()=>{
  const {manager,windows,cursor,workArea}=fixture();
  manager.sync({enabled:true});
  const {win}=windows[0];
  manager.resize(true);
  manager.dragSize('start','position');
  cursor.x=workArea.x;
  cursor.y=workArea.y+250;
  manager.dragSize('move');
  assert.equal(win.bounds.x,workArea.x);
  assert.deepEqual(manager.dragSize('end'),{side:'left',position:.5});
  manager.resize(false);
  assert.deepEqual(win.bounds,{x:workArea.x,y:workArea.y+223,width:54,height:54});
});

test('always mode keeps My Day visible over apps and switching back restores desktop-only behavior',async()=>{
  const {manager,windows}=fixture();
  manager.desktopFocus(false,99n);
  manager.sync({mode:'always'});
  windows[0].load.resolve();
  await windows[0].load.promise;
  const {win}=windows[0];
  assert.equal(win.shown,true);
  manager.desktopFocus(false,99n);
  assert.equal(win.shown,true);
  manager.sync({mode:'desktop'});
  assert.equal(win.shown,false);
  manager.desktopFocus(true,30n);
  assert.equal(win.shown,true);
  manager.sync({mode:'off'});
  assert.equal(win.destroyed,true);
});
