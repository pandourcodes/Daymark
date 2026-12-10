const test=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const {createWidgets,withWidgetDefaults}=require('../electron/widgets.cjs');
const {openStore}=require('../electron/store.cjs');

function fixture() {
  const windows=[];
  const cursor={x:0,y:0};
  const workArea={x:-800,y:30,width:800,height:500};
  const manager=createWidgets({
    screen:{getPrimaryDisplay:()=>({workArea}),getCursorScreenPoint:()=>({...cursor})},
    createWindow:(options,query)=>{
      const win=new EventEmitter();
      const load=Promise.withResolvers();
      Object.assign(win,{
        options,query,webContents:{},shown:false,destroyed:false,
        bounds:options,
        setBounds:bounds=>{win.bounds=bounds;},
        getBounds:()=>win.bounds,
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
  return {manager,windows,workArea,cursor};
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
  assert.equal(win.bounds.height,200);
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

test('temporary hide survives refresh and the widget can be restored',async()=>{
  const {manager,windows}=fixture();
  manager.sync({enabled:true});
  const first=windows[0];
  manager.hide();
  first.load.resolve();
  await first.load.promise;
  manager.sync({enabled:true});
  assert.equal(first.win.shown,false);
  assert.equal(manager.hasSender(first.win.webContents),false);
  assert.equal(windows.length,1);
  manager.show({enabled:true});
  assert.equal(windows.length,2);
  manager.sync({enabled:false});
  assert.equal(windows[1].win.destroyed,true);
});

test('old enabled widget preferences migrate to My Day and new settings persist',()=>{
  assert.deepEqual(withWidgetDefaults({enabled:true,kinds:['tasks'],startAtLogin:false,design:'glass'}),{enabled:true,startAtLogin:false,style:'normal',width:448,height:854});
  assert.equal(withWidgetDefaults({enabled:true,kinds:[]}).enabled,false);
  const store=openStore(':memory:');
  assert.throws(()=>store.apply({kind:'widgetPreferences',preferences:{enabled:true}}),/Invalid widget preferences/);
  const preferences={enabled:true,startAtLogin:false,style:'glass',width:340,height:520};
  assert.deepEqual(store.apply({kind:'widgetPreferences',preferences}).settings.widgets,preferences);
  store.close();
});

test('the overlay yields to the focused main window without losing its bounds or showing during sync',async()=>{
  const {manager,windows}=fixture();
  manager.suspend(true);
  manager.sync({enabled:true});
  const {win,load}=windows[0];
  load.resolve();
  await load.promise;
  assert.equal(win.shown,false);
  manager.suspend(false);
  manager.resize(true);
  assert.equal(win.shown,true);
  manager.suspend(true);
  manager.sync({enabled:true});
  assert.equal(win.shown,false);
  manager.suspend(false);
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
