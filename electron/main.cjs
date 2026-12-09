const { app, BrowserWindow, ipcMain, Menu, Tray, nativeImage, dialog, powerMonitor, screen, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { openStore } = require('./store.cjs');
const { dueCount, unfinishedCount, reminderSlot } = require('./reminders.cjs');
const { createWidgets } = require('./widgets.cjs');
const {execFile,spawn}=require('node:child_process');
let store, main, tray, timer, reminderWindow, widgets, quitting = false, currentDay, widgetRetryTimer, widgetRetries = 0;
const renderer = path.join(__dirname,'../dist/index.html');
const smoke = process.argv.includes('--smoke-test');
const backgroundLaunch=process.argv.includes('--daymark-background');

function createWindow(options, query = {}) {
  const win = new BrowserWindow({
    backgroundColor:'#f8f6f2',show:false,...options,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:!smoke}
  });
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  const loaded=win.loadFile(renderer,{query});
  return {win,loaded};
}
function windowFor(options, query = {}, reveal = win=>win.show()) {
  const {win,loaded}=createWindow(options,query);
  if (!smoke) win.once('ready-to-show',()=>reveal(win));
  void loaded.catch(error=>{console.error('Daymark window failed to load',error);if(win===reminderWindow)win.destroy();});
  return win;
}
function showMain() {
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}
function widgetHelper() {
  return path.join(app.isPackaged?process.resourcesPath:__dirname,'DaymarkWidgetHost.exe');
}
function widgetHandleArgs(win) {
  const bytes=win.getNativeWindowHandle();
  const handle=bytes.length===8?bytes.readBigUInt64LE():BigInt(bytes.readUInt32LE());
  return [handle.toString(16),String(process.pid)];
}
function startWidgetMove(win) {
  if (process.platform!=='win32') return {move:({x,y})=>win.setPosition(x,y),close:()=>{}};
  const child=spawn(widgetHelper(),[...widgetHandleArgs(win),'move'],{windowsHide:true,stdio:['pipe','ignore','ignore']});
  child.on('error',error=>console.error('Daymark widget movement failed',error));
  child.stdin.on('error',()=>{});
  return {
    move:point=>{
      if(child.exitCode!==null || child.stdin.destroyed) return;
      const {x,y}=screen.dipToScreenPoint(point);
      child.stdin.write(x+' '+y+'\n');
    },
    close:()=>child.stdin.end()
  };
}
function attachDesktop(win) {
  if (process.platform!=='win32') return Promise.resolve('fallback');
  return new Promise(resolve=>{
    execFile(widgetHelper(),widgetHandleArgs(win),{windowsHide:true,timeout:4000},error=>{
      if (error && error.code!==2) console.error('Daymark desktop attachment failed',error);
      resolve(error?'fallback':'desktop');
    });
  });
}
function widgetLoginEnabled(preferences) {
  return preferences.enabled && preferences.kinds.length>0 && preferences.startAtLogin;
}
function setWidgetLogin(openAtLogin) {
  if (process.platform!=='win32' || !app.isPackaged) return;
  app.setLoginItemSettings({name:'Daymark',path:process.execPath,args:['--daymark-background'],openAtLogin});
}
function retryWidgetAttach() {
  if (quitting) return;
  void widgets.reattach().then(placement=>{
    if (placement==='fallback' && process.platform==='win32' && !quitting && widgetRetries<5) {
      widgetRetries++;
      widgetRetryTimer=setTimeout(retryWidgetAttach,2000);
      widgetRetryTimer.unref();
    } else if (placement!=='fallback') {
      widgetRetries=0;
    }
  }).catch(error=>console.error('Daymark desktop widgets failed',error));
}
function refreshWidgets(force=false) {
  if (quitting) return;
  clearTimeout(widgetRetryTimer);
  widgetRetries=0;
  const {widgets:preferences,widgetPositions,widgetPosition}=store.apply().settings;
  void widgets.sync(preferences,force,widgetPositions,widgetPosition).then(placement=>{
    if (placement==='fallback' && process.platform==='win32' && !quitting) {
      widgetRetries=1;
      widgetRetryTimer=setTimeout(retryWidgetAttach,2000);
      widgetRetryTimer.unref();
    }
  }).catch(error=>console.error('Daymark desktop widgets failed',error));
}
function authorized(event) {
  if (event.senderFrame?.parent || (![main,reminderWindow].some(win=>win && !win.isDestroyed() && win.webContents===event.sender) && !widgets.hasSender(event.sender))) throw Error('Unknown window.');
}
function refresh() {
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('daymark:refresh');
}
function localTime() { return new Date().toTimeString().slice(0,5); }

function showReminder(count, scheduledDay) {
  if (reminderWindow || quitting) return;
  const {x,y,width,height}=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const popupWidth=380, popupHeight=172;
  reminderWindow=windowFor({
    title:'Daymark reminder',width:popupWidth,height:popupHeight,
    x:x+Math.max(0,width-popupWidth-18),y:y+Math.max(0,height-popupHeight-18),
    frame:false,resizable:false,alwaysOnTop:true,skipTaskbar:true
  },{reminder:String(count),test:String(!scheduledDay),theme:store.apply().settings.theme},win=>{
    const latest=scheduledDay?store.apply():undefined;
    if (latest) {
      if (latest.today!==scheduledDay || dueCount(latest,localTime())!==count) {
        win.close();
        return;
      }
    }
    win.showInactive();
    if (latest) store.saveSettings({...latest.settings,lastReminder:reminderSlot(latest)});
    shell.beep();
  });
  const popup=reminderWindow;
  const timeout=setTimeout(()=>{if(!popup.isDestroyed())popup.close();},45000);
  popup.once('closed',()=>{clearTimeout(timeout);reminderWindow=undefined;});
}

function runCheck() {
  try {
    const snapshot=store.apply();
    if (currentDay!==snapshot.today) { currentDay=snapshot.today; refresh(); }
    const count=dueCount(snapshot,localTime());
    if (count) showReminder(count,snapshot.today);
  } catch(error) { console.error('Daymark reminder check failed',error); }
}
if (!app.requestSingleInstanceLock() && !smoke) app.quit();
else app.whenReady().then(async()=>{
  store=openStore(smoke?':memory:':path.join(app.getPath('userData'),'daymark.sqlite'));
  app.setAppUserModelId('app.daymark.desktop');
  Menu.setApplicationMenu(null);
  widgets=createWidgets({
    screen,createWindow,attachDesktop,startMove:startWidgetMove,
    savePosition:(kind,position)=>{
      const settings=store.apply().settings;
      store.saveSettings({...settings,widgetPositions:{...settings.widgetPositions,[kind]:position}});
    },
    onLost:()=>setTimeout(refreshWidgets,1000).unref()
  });
  ipcMain.handle('daymark:apply',async(event,action)=>{
    authorized(event);
    if (['widgetPreferences','theme'].includes(action?.kind) && event.sender!==main.webContents) throw Error('Open Settings in Daymark.');
    const previousLogin=action?.kind==='widgetPreferences'?widgetLoginEnabled(store.apply().settings.widgets):undefined;
    const result=store.apply(action);
    if (!smoke && action?.kind==='widgetPreferences') {
      const nextLogin=widgetLoginEnabled(result.settings.widgets);
      if (nextLogin!==previousLogin) setWidgetLogin(nextLogin);
      void widgets.sync(result.settings.widgets,false,result.settings.widgetPositions,result.settings.widgetPosition).catch(error=>{
        console.error('Daymark desktop widgets failed',error);
        dialog.showErrorBox('Daymark widgets','The desktop cards could not open. Turn Desktop widgets off and on to retry.');
      });
    }
    if (action?.kind) for (const win of BrowserWindow.getAllWindows()) if(win.webContents!==event.sender) win.webContents.send('daymark:refresh');
    if (!smoke && action?.kind) setImmediate(runCheck);
    return result;
  });
  ipcMain.handle('daymark:test-reminder',event=>{
    authorized(event);
    if (event.sender!==main.webContents) throw Error('Open reminder settings in Daymark.');
    showReminder(unfinishedCount(store.apply()));
  });
  ipcMain.handle('daymark:open-today',event=>{
    authorized(event);
    if (event.sender!==reminderWindow?.webContents) throw Error('Unknown reminder window.');
    showMain();
    main.webContents.send('daymark:show-today');
    reminderWindow.close();
  });
  ipcMain.handle('daymark:move-widgets',(event,phase)=>{
    authorized(event);
    if (!widgets.hasSender(event.sender) || !['start','end'].includes(phase)) throw Error('Invalid widget movement.');
    widgets.dragGesture(event.sender,phase);
  });
  ipcMain.handle('daymark:open-main',(event,day)=>{
    authorized(event);
    if (!widgets.hasSender(event.sender)) throw Error('Unknown widget.');
    const {today}=store.apply();
    if (day!==undefined && (typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day)||day>today)) throw Error('Invalid date.');
    showMain();
    main.webContents.send('daymark:show-today',day);
  });
  ipcMain.handle('daymark:export',async(event,png)=>{
    authorized(event);
    if (typeof png!=='string'||png.length>5_000_000||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(png)) throw Error('Invalid report image.');
    const result=await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender),{defaultPath:'Daymark monthly report.png',filters:[{name:'PNG image',extensions:['png']}]});
    if (!result.canceled && result.filePath) await fs.writeFile(result.filePath,Buffer.from(png.split(',')[1],'base64'));
    return !result.canceled && Boolean(result.filePath);
  });
  main=windowFor({title:'Daymark',width:1480,height:880,minWidth:880,minHeight:590},{},win=>{if(!backgroundLaunch)win.show();});
  if (smoke) {
    main.webContents.on('did-fail-load',()=>app.exit(1));
    main.webContents.once('did-finish-load',async()=>{
      try {
        const result=await main.webContents.executeJavaScript(`(async()=>{
          async function waitFor(read) {
            for(let i=0;i<60;i++) {
              const result=read();
              if(result) return result;
              await new Promise(resolve=>setTimeout(resolve,50));
            }
            throw Error('Expected UI element or state did not appear');
          }
          function nav(label) {
            [...document.querySelectorAll('nav button')].find(button=>button.textContent.trim()===label).click();
          }
          await waitFor(()=>document.querySelector('.progress-card'));
          const initial=await window.daymark.apply();
          if(initial.records.length) throw Error('Expected an empty workspace');
          nav('Tasks & Schedules');
          (await waitFor(()=>document.querySelector('.primary'))).click();
          const field=await waitFor(()=>document.querySelector('dialog input'));
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'Desktop smoke task');
          field.dispatchEvent(new Event('input',{bubbles:true}));
          document.querySelector('dialog [type=submit]').click();
          await waitFor(()=>document.querySelector('.task-title')?.textContent.includes('Desktop smoke task'));
          nav('Today');
          (await waitFor(()=>document.querySelector('.status.pending'))).click();
          await waitFor(()=>document.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')==='100');
          nav('Calendar');
          await waitFor(()=>document.querySelector('.date.today.perfect'));
          nav('Analytics & Reports');
          await waitFor(()=>document.querySelector('.chart'));
          nav('Yearly Overview');
          await waitFor(()=>document.querySelector('.year-grid .perfect'));
          return 'Dashboard, task creation, completion, calendar, analytics, and yearly overview passed.';
        })()`);
        console.log(result);
        app.exit(0);
      } catch (error) { console.error(error); app.exit(1); }
    });
    setTimeout(()=>app.exit(1),12000).unref();
    return;
  }
  const icon=Buffer.alloc(24*24*4);
  for(let y=0;y<24;y++) for(let x=0;x<24;x++){
    const p=(y*24+x)*4, tick=(x>=5&&x<=11&&Math.abs(y-x-5)<2)||(x>=10&&x<=19&&Math.abs(y+x-26)<2);
    icon.set(tick?[255,255,255,255]:[32,104,52,255],p);
  }
  tray=new Tray(nativeImage.createFromBitmap(icon,{width:24,height:24}));
  tray.setToolTip('Daymark');
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Open Daymark',click:showMain},
    {label:'Widget settings',click:()=>{showMain();main.webContents.send('daymark:show-settings');}},
    {label:'Quit Daymark',click:()=>app.quit()}
  ]));
  tray.on('click',showMain);
  main.on('close',event=>{if(!quitting){event.preventDefault();main.hide();}});
  timer=setInterval(runCheck,15000);
  powerMonitor.on('resume',()=>{runCheck();refreshWidgets();});
  screen.on('display-metrics-changed',()=>refreshWidgets(true));
  screen.on('display-added',()=>refreshWidgets(true));
  screen.on('display-removed',()=>refreshWidgets(true));
  if (widgetLoginEnabled(store.apply().settings.widgets)) setWidgetLogin(true);
  refreshWidgets();
  runCheck();
}).catch(error=>{console.error(error);app.exit(1);});
app.on('second-instance',(_event,args)=>{if(main&&!args.includes('--daymark-background'))showMain();});
app.on('before-quit',()=>{quitting=true;clearInterval(timer);clearTimeout(widgetRetryTimer);widgets?.close();});