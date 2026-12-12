const { app, BrowserWindow, ipcMain, Menu, Notification, Tray, nativeImage, dialog, powerMonitor, screen, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const {existsSync,readFileSync,writeFileSync,renameSync}=require('node:fs');
const accountPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const { googleSignIn } = require('./google-auth.cjs');
let googleAttempt;
const { openStore } = require('./store.cjs');
const { checkReminder } = require('./reminders.cjs');
const { createWidgets } = require('./widgets.cjs');
const {watchDesktop,widgetSupported}=require('./desktop-foreground.cjs');
let reminderNotification;
let desktopWatch;
let store, workspaceId=null, main, tray, timer, reminderWindow, widgets, quitting = false, currentDay;
const renderer = path.join(__dirname,'../dist/index.html');
const logo = path.join(__dirname,'../build/logo.png');
const appId=app.isPackaged?'app.daymark.desktop':'app.daymark.desktop.dev';
const onlineSmoke = process.argv.includes('--social-smoke-test');
const googleSmoke = process.argv.includes('--google-smoke-test');
const smoke = googleSmoke || onlineSmoke || process.argv.includes('--smoke-test');
if (smoke) app.setPath('userData',require('node:fs').mkdtempSync(path.join(app.getPath('temp'),'daymark-social-')));
const backgroundLaunch=process.argv.includes('--daymark-background');

function createWindow(options, query = {}) {
  const win = new BrowserWindow({
    backgroundColor:'#f8f6f2',show:false,icon:logo,...options,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:!smoke}
  });
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',event=>event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
  const loaded=win.loadFile(renderer,{query});
  return {win,loaded};
}
function windowFor(options, query = {}, reveal = win=>win.show(), revealInSmoke=false) {
  const {win,loaded}=createWindow(options,query);
  if (!smoke || revealInSmoke) win.once('ready-to-show',()=>reveal(win));
  void loaded.catch(error=>{console.error('Daymark window failed to load',error);if(win===reminderWindow)win.destroy();});
  return win;
}
function showMain() {
  if (main.isMinimized()) main.restore();
  main.show();
  main.focus();
}
function widgetLoginEnabled(preferences) {
  return preferences.enabled && preferences.startAtLogin;
}
function setWidgetLogin(openAtLogin) {
  if (process.platform!=='win32' || !app.isPackaged) return;
  app.setLoginItemSettings({name:'Daymark',path:process.execPath,args:['--daymark-background'],openAtLogin});
}
function syncWidgets(preferences) {
  if(quitting||(!widgetSupported&&!smoke)) return;
  const desktopOnly=preferences.mode==='desktop'||(preferences.mode===undefined&&preferences.enabled);
  if(!smoke && desktopOnly && !desktopWatch) {
    desktopWatch=watchDesktop(widgets.desktopFocus);
    desktopWatch?.exclude(widgets.nativeHandle());
  } else if(!desktopOnly && desktopWatch) {
    desktopWatch.stop();
    desktopWatch=undefined;
    widgets.desktopFocus(false,0n);
  }
  widgets.sync(preferences);
}
function refreshWidgets() {
  if(!quitting) syncWidgets(store.apply().settings.widgets);
}
function authorized(event) {
  if (event.senderFrame?.parent || (![main,reminderWindow].some(win=>win && !win.isDestroyed() && win.webContents===event.sender) && !widgets.hasSender(event.sender))) throw Error('Unknown window.');
}
function refresh() {
  for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send('daymark:refresh');
}
function showReminder(count, scheduledDay) {
  if(reminderWindow||quitting) return;
  if(process.platform==='linux'&&!smoke&&Notification.isSupported()){
    reminderNotification?.close();
    const body=count===1?'You have 1 unfinished task today.':'You have '+count+' unfinished tasks today.';
    const alert=new Notification({title:'Daymark reminder',body,icon:logo});
    reminderNotification=alert;
    alert.on('click',()=>{showMain();main.webContents.send('daymark:show-today');});
    alert.once('close',()=>{if(reminderNotification===alert) reminderNotification=undefined;});
    alert.show();
    const snapshot=store.apply();
    const plan=checkReminder(snapshot,Date.now());
    if(plan) store.saveSettings({...snapshot.settings,nextReminderAt:plan.next});
    return;
  }
  const {x,y,width,height}=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const popupWidth=380, popupHeight=172;
  let chime, stopChime;
  reminderWindow=windowFor({
    title:'Daymark reminder',width:popupWidth,height:popupHeight,
    x:x+Math.max(0,width-popupWidth-18),y:y+Math.max(0,height-popupHeight-18),
    frame:false,resizable:false,alwaysOnTop:true,skipTaskbar:true
  },{reminder:String(count),theme:store.apply().settings.theme},win=>{
    const latest=store.apply();
    const plan=checkReminder(latest,Date.now());
    if(latest.today!==scheduledDay || plan?.count!==count) {
      win.close();
      return;
    }
    win.showInactive();
    store.saveSettings({...latest.settings,nextReminderAt:plan.next});
    shell.beep();
    chime=setInterval(()=>shell.beep(),650);
    stopChime=setTimeout(()=>clearInterval(chime),1500);
  },true);
  const popup=reminderWindow;
  const timeout=setTimeout(()=>{if(!popup.isDestroyed())popup.close();},45000);
  popup.once('closed',()=>{clearTimeout(timeout);clearInterval(chime);clearTimeout(stopChime);reminderWindow=undefined;});
}

function runCheck() {
  try {
    const snapshot=store.apply();
    if (currentDay!==snapshot.today) { currentDay=snapshot.today; refresh(); }
    if(!snapshot.settings.reminder) {reminderWindow?.close();reminderNotification?.close();}
    if(reminderWindow) return;
    const plan=checkReminder(snapshot,Date.now());
    if(!plan) return;
    if(plan.count) showReminder(plan.count,snapshot.today);
    else store.saveSettings({...snapshot.settings,nextReminderAt:plan.next});
  } catch(error) { console.error('Daymark reminder check failed',error); }
}
if (!app.requestSingleInstanceLock() && !smoke) app.quit();
else app.whenReady().then(async()=>{
  const root=app.getPath('userData');
  const selection=path.join(root,'active-account.txt');
  if(!smoke&&existsSync(selection)) {
    const saved=readFileSync(selection,'utf8').trim();
    if(accountPattern.test(saved)) workspaceId=saved;
  }
  const workspacePath=id=>path.join(root,id?'account-'+id+'.sqlite':'daymark.sqlite');
  store=openStore(workspacePath(workspaceId));
  if(process.platform==='win32') app.setAppUserModelId(appId);
  Menu.setApplicationMenu(null);
  widgets=createWidgets({screen,createWindow,initialDesktop:smoke,onHandle:handle=>desktopWatch?.exclude(handle)});
  function mainOnly(event) {
    authorized(event);
    if(event.sender!==main.webContents) throw Error('Open Daymark to manage accounts.');
  }
  ipcMain.handle('daymark:workspace',(event,id,adopt)=>{
    mainOnly(event);
    if(id!==null && (typeof id!=='string'||!accountPattern.test(id))) throw Error('Invalid account.');
    if(id===workspaceId) return {...store.apply(),workspaceId};
    const next=openStore(workspacePath(id));
    try {
      const previous=store.apply().settings;
      const preferences=next.apply().settings;
      if (adopt && id && workspaceId===null) {
        const local=store.backup(), destination=next.backup();
        if(!destination.data.versions.length&&local.data.versions.length) next.restore(destination.digest,local.data);
      }
      next.saveSettings({...preferences,theme:previous.theme,widgets:previous.widgets});
      if(!smoke) {
        writeFileSync(selection+'.tmp',id||'');
        renameSync(selection+'.tmp',selection);
      }
    } catch(error) {
      next.close();
      throw error;
    }
    store.close();
    store=next;
    workspaceId=id;
    reminderWindow?.close();
    reminderNotification?.close();
    if(!smoke) {
      refreshWidgets();
      runCheck();
    }
    refresh();
    return {...store.apply(),workspaceId};
  });
  ipcMain.handle('daymark:workspace-backup',(event,id)=>{
    mainOnly(event);
    if(id!==workspaceId) throw Error('The active account changed.');
    return store.backup();
  });
  ipcMain.handle('daymark:workspace-restore',(event,id,digest,data)=>{
    mainOnly(event);
    if(id!==workspaceId) throw Error('The active account changed.');
    if(typeof digest!=='string'||!data||JSON.stringify(data).length>7_000_000) throw Error('Invalid backup.');
    const result=store.restore(digest,data);
    if(!result.data.records.length){reminderWindow?.close();reminderNotification?.close();}
    refresh();
    return result;
  });
  ipcMain.handle('daymark:apply',async(event,action)=>{
    authorized(event);
    if (['widgetPreferences','theme'].includes(action?.kind) && event.sender!==main.webContents) throw Error('Open Settings in Daymark.');
    if (widgets.hasSender(event.sender) && action && !['saveTask','status'].includes(action.kind)) throw Error('Action unavailable in My Day.');
    const previousLogin=action?.kind==='widgetPreferences'?widgetLoginEnabled(store.apply().settings.widgets):undefined;
    const result=store.apply(action);
    if (!smoke && action?.kind==='widgetPreferences') {
      const nextLogin=widgetLoginEnabled(result.settings.widgets);
      if (nextLogin!==previousLogin) setWidgetLogin(nextLogin);
      syncWidgets(result.settings.widgets);
    }
    if (action?.kind) for (const win of BrowserWindow.getAllWindows()) if(win.webContents!==event.sender) win.webContents.send('daymark:refresh');
    if (!smoke && action?.kind) setImmediate(runCheck);
    return {...result,workspaceId};
  });
  ipcMain.handle('daymark:google-sign-in',async(event,origin,key)=>{
    authorized(event);
    if(event.sender!==main.webContents || typeof origin!=='string' || typeof key!=='string') throw Error('Open Friends in Daymark.');
    if(googleAttempt) throw Error('Google sign-in is already open.');
    const controller=new AbortController();
    googleAttempt=controller;
    try {
      const session=await googleSignIn({origin,key,openBrowser:url=>shell.openExternal(url),signal:controller.signal});
      showMain();
      return session;
    } finally {
      googleAttempt=undefined;
    }
  });
  ipcMain.handle('daymark:cancel-google',event=>{
    authorized(event);
    if(event.sender!==main.webContents) throw Error('Open Friends in Daymark.');
    googleAttempt?.abort();
  });
  ipcMain.handle('daymark:open-today',event=>{
    authorized(event);
    if (event.sender!==reminderWindow?.webContents) throw Error('Unknown reminder window.');
    showMain();
    main.webContents.send('daymark:show-today');
    reminderWindow.close();
  });
  ipcMain.handle('daymark:edge-widget',(event,command)=>{
    authorized(event);
    if (!widgets.hasSender(event.sender)) throw Error('Unknown widget.');
    if (command==='expand' || command==='collapse') widgets.resize(command==='expand');
    else throw Error('Invalid widget command.');
  });
  ipcMain.handle('daymark:widget-size',(event,phase,edge)=>{
    authorized(event);
    if(!widgets.hasSender(event.sender)) throw Error('Unknown widget.');
    const size=widgets.dragSize(phase,edge);
    if(size) {
      const {settings}=store.apply();
      store.apply({kind:'widgetPreferences',preferences:{...settings.widgets,...size}});
      refresh();
    }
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
  main=windowFor({title:'Daymark',width:1480,height:880,minWidth:880,minHeight:590},{widgetSupport:String(widgetSupported||smoke),platform:process.platform},win=>{if(!backgroundLaunch)win.show();});
  if(process.platform==='win32') {
    const appPath=app.getAppPath();
    main.setAppDetails({
      appId,
      appIconPath:app.isPackaged?process.execPath:path.join(appPath,'build','icon.ico'),
      relaunchCommand:'"'+process.execPath+'"'+(app.isPackaged?'':' "'+appPath+'"'),
      relaunchDisplayName:'Daymark'
    });
  }
  main.on('focus',()=>widgets.desktopFocus(false,0n));
  if (smoke) {
    main.webContents.on('console-message',event=>{if(event.level==='error') console.error(event.message);});
    main.webContents.on('did-fail-load',()=>app.exit(1));
    main.webContents.once('did-finish-load',async()=>{
      try {
        if (googleSmoke) {
          showMain();
          await main.webContents.executeJavaScript(`(async()=>{
            async function waitFor(read, attempts) {
              for(let attempt=0;attempt<attempts;attempt++) {
                const value=read();
                if(value) return value;
                const error=document.querySelector('.social-page [role=alert]');
                if(error) throw Error(error.textContent);
                await new Promise(resolve=>setTimeout(resolve,100));
              }
              throw Error('Expected the Google sign-in screen or account profile.');
            }
            const login=await waitFor(()=>[...document.querySelectorAll('dialog button')].find(button=>button.textContent==='Continue with Google'),80);
            login.click();
            await waitFor(()=>document.querySelector('dialog p')?.textContent.startsWith('Choose the username')||(!document.querySelector('dialog')&&document.querySelector('.progress-card')),1250);
          })()`);
          console.log('Live Google sign-in returned to Daymark and loaded the social profile.');
          app.exit(0);
          return;
        }
        const result=await main.webContents.executeJavaScript(`(async()=>{
          async function waitFor(read) {
            for(let i=0;i<60;i++) {
              const result=read();
              if(result) return result;
              await new Promise(resolve=>setTimeout(resolve,50));
            }
            throw Error('Expected UI element or state did not appear on '+document.querySelector('h1')?.textContent+' for '+read.toString());
          }
          function nav(label) {
            [...document.querySelectorAll('nav button')].find(button=>button.textContent.trim()===label).click();
          }
          await waitFor(()=>document.querySelector('.progress-card'));
          if (document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content.includes('.supabase.co')) {
            (await waitFor(()=>[...document.querySelectorAll('dialog button')].find(button=>button.textContent==='Use Daymark offline'))).click();
            await waitFor(()=>!document.querySelector('dialog'));
          }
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
        if (onlineSmoke) {
          await main.webContents.executeJavaScript(`(async()=>{
            const waitFor=async read=>{
              for(let attempt=0;attempt<80;attempt++) { const value=read(); if(value) return value; await new Promise(resolve=>setTimeout(resolve,50)); }
              throw Error(document.querySelector('.social-page [role=alert]')?.textContent||'Expected social UI did not load');
            };
            const nav=label=>[...document.querySelectorAll('nav button')].find(button=>button.textContent.trim()===label).click();
            window.confirm=()=>true;
            nav('Settings');
            (await waitFor(()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Sign in or create a guest profile'))).click();
            (await waitFor(()=>[...document.querySelectorAll('dialog button')].find(button=>button.textContent==='Continue as guest'))).click();
            await waitFor(()=>!document.querySelector('dialog'));
            nav('Friends');
            const username=await waitFor(()=>document.querySelector('.social-page h2')?.textContent.match(/^@guest[0-9a-f]{16}$/)?.[0]);
            const workspace=await window.daymark.apply();
            if(!workspace.workspaceId||workspace.tasks.length) throw Error('The guest workspace inherited offline tasks.');
            const accountTask={title:'Private workspace task',category:'Personal',schedule:'daily',days:[],date:workspace.today};
            const taskState=await window.daymark.apply({kind:'saveTask',task:accountTask});
            const taskId=taskState.tasks[0].id;
            await window.daymark.apply({kind:'status',id:taskId,day:workspace.today,status:'completed'});
            const backup=await window.daymark.workspaceBackup(workspace.workspaceId);
            const other='cccccccc-cccc-4ccc-cccc-cccccccccccc';
            const newWorkspace=await window.daymark.openWorkspace(other);
            if(newWorkspace.tasks.length) throw Error('A second account could see the first account’s tasks.');
            const empty=await window.daymark.workspaceBackup(other);
            await window.daymark.workspaceRestore(other,empty.digest,backup.data);
            const restored=await window.daymark.apply();
            if(restored.tasks[0]?.title!==accountTask.title||restored.records[0]?.status!=='completed') throw Error('Workspace restore did not recover progress.');
            await window.daymark.openWorkspace(workspace.workspaceId);
            const tab=label=>[...document.querySelectorAll('.social-tabs button')].find(button=>button.textContent.trim()===label);
            (await waitFor(()=>tab('Challenges'))).click();
            const title=await waitFor(()=>document.querySelector('input[name=title]'));
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(title,'App smoke challenge');
            title.dispatchEvent(new Event('input',{bubbles:true}));
            const duration=document.querySelector('.social-panel select');
            duration.value='1';
            duration.dispatchEvent(new Event('change',{bubbles:true}));
            (await waitFor(()=>[...document.querySelectorAll('.social-panel button')].find(button=>button.textContent==='Create challenge'))).click();
            const reviewButton=label=>[...document.querySelectorAll('.social-confirm button')].find(button=>button.textContent===label);
            (await waitFor(()=>reviewButton('Cancel'))).click();
            await waitFor(()=>!title.disabled&&title.value==='App smoke challenge');
            (await waitFor(()=>[...document.querySelectorAll('.social-panel button')].find(button=>button.textContent==='Create challenge'))).click();
            (await waitFor(()=>reviewButton('Confirm create'))).click();
            const challengeCard=await waitFor(()=>document.querySelector('.social-membership[aria-label="App smoke challenge"]'));
            if(!challengeCard.textContent.includes('App smoke challenge')||!challengeCard.textContent.includes('Leave challenge')||challengeCard.textContent.includes('Share my task details')) throw Error('Challenge membership did not show its name and leave control.');
            tab('Leaderboard').click();
            const picker=await waitFor(()=>document.querySelector('.social-leaderboard-picker select'));
            if(document.querySelector('.social-board')) throw Error('The leaderboard opened before selecting a challenge.');
            const option=[...picker.options].find(option=>option.textContent==='App smoke challenge');
            if(!option) throw Error('Challenge missing from leaderboard picker.');
            picker.value=option.value;
            picker.dispatchEvent(new Event('change',{bubbles:true}));
            await waitFor(()=>document.querySelector('.social-board progress'));
            (await waitFor(()=>document.querySelector('.social-task-row'))).closest('details').open=true;
            tab('Challenges').click();
            (await waitFor(()=>document.querySelector('.social-membership .social-leave'))).click();
            (await waitFor(()=>[...document.querySelectorAll('.social-confirm button')].find(button=>button.textContent==='Confirm leave'))).click();
            await waitFor(()=>!document.querySelector('.social-membership'));

            tab('Friend activity').click();
            await waitFor(()=>document.querySelector('.social-panel h2')?.textContent==='Friend activity');
            (await waitFor(()=>tab('Sharing'))).click();
            await waitFor(()=>document.querySelector('.social-privacy input'));
            if([...document.querySelectorAll('.social-privacy input')].some(input=>input.checked)) throw Error('Privacy should be off by default.');
            nav('Settings');
            await waitFor(()=>[...document.querySelectorAll('input')].find(input=>'@'+input.value===username));
            const photo=await waitFor(()=>document.querySelector('.social-profile-photo input'));
            const canvas=document.createElement('canvas');
            const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
            const files=new DataTransfer();
            files.items.add(new File([image],'avatar.png',{type:'image/png'}));
            photo.files=files.files;
            photo.dispatchEvent(new Event('change',{bubbles:true}));
            await waitFor(()=>document.querySelector('.profile img')?.naturalWidth===192);
            (await waitFor(()=>[...document.querySelectorAll('.social-profile-photo button')].find(button=>button.textContent==='Remove photo'))).click();
            await waitFor(()=>!document.querySelector('.profile img'));
            const logout=await waitFor(()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Sign out'));
            logout.click();
            await waitFor(()=>[...document.querySelectorAll('button')].some(button=>button.textContent==='Sign in or create a guest profile'));
            nav('Friends');
            await waitFor(()=>[...document.querySelectorAll('.social-sign-in button')].some(button=>button.textContent==='Continue with Google'));
            await waitFor(()=>[...document.querySelectorAll('.social-sign-in button')].some(button=>button.textContent==='Continue as guest'));
            document.querySelector('.profile').click();
            const inlineSignIn=await waitFor(()=>[...document.querySelectorAll('.popover button')].find(button=>button.textContent==='Sign in'));
            inlineSignIn.click();
            await waitFor(()=>[...document.querySelectorAll('dialog button')].some(button=>button.textContent==='Continue with Google'));
            document.querySelector('dialog button[aria-label="Close"]').click();
            nav('Today');
            await waitFor(()=>document.querySelector('.progress-card'));
            const signedOut=await window.daymark.apply();
            if(signedOut.workspaceId||signedOut.tasks.some(task=>task.title===accountTask.title)) throw Error('Signed-out workspace exposed account tasks.');
          })()`);
          console.log('Offline onboarding, account isolation and restore, friends, privacy defaults, and sign-out passed in Electron.');
          app.exit(0);
          return;
        }
        const preferences={enabled:true,startAtLogin:false};
        store.apply({kind:'widgetPreferences',preferences});
        refreshWidgets();
        const dock=BrowserWindow.getAllWindows().find(win=>widgets.hasSender(win.webContents));
        if (!dock) throw Error('My Day did not open.');
        const originalBackground=await dock.webContents.executeJavaScript(`new Promise(resolve=>{
          function read() {
            const tab=document.querySelector('.edge-handle');
            if(tab) resolve(getComputedStyle(tab).backgroundColor);
            else requestAnimationFrame(read);
          }
          read();
        })`);
        await main.webContents.executeJavaScript("window.daymark.apply({kind:'theme',theme:'violet-horizon'})");
        await dock.webContents.executeJavaScript(`(async()=>{
          async function waitFor(read) {
            for(let attempt=0;attempt<60;attempt++) {
              const value=read();
              if(value) return value;
              await new Promise(resolve=>setTimeout(resolve,50));
            }
            throw Error('My Day widget state did not appear.');
          }
          const handle=await waitFor(()=>document.querySelector('.edge-handle'));
          await waitFor(()=>document.documentElement.dataset.theme==='violet-horizon');
          if(getComputedStyle(handle).backgroundColor===${JSON.stringify(originalBackground)}) throw Error('The widget did not adopt the app theme.');
          handle.click();
          const button=label=>[...document.querySelectorAll('.edge-header button,.edge-history-actions button')].find(item=>item.textContent.trim()===label);
          (await waitFor(()=>button('Pin'))).click();
          await waitFor(()=>button('Unpin'));
          button('History').click();
          await waitFor(()=>document.querySelector('.edge-grid button[aria-pressed=true]'));
          button('Choose date').click();
          const picker=await waitFor(()=>document.querySelector('.edge-date-picker input'));
          const olderDay=(Number(picker.max.slice(0,4))-1)+'-01-01';
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(picker,olderDay);
          picker.dispatchEvent(new Event('input',{bubbles:true}));
          picker.dispatchEvent(new Event('change',{bubbles:true}));
          document.querySelector('.edge-date-picker [type=submit]').click();
          await waitFor(()=>document.querySelector('.edge-task-heading')?.textContent.includes('Selected day'));
          button('Choose date').click();
          (await waitFor(()=>[...document.querySelectorAll('.edge-date-picker button')].find(item=>item.textContent==='Today'))).click();
          await waitFor(()=>document.querySelector('.edge-task-heading')?.textContent.includes('Today'));
          button('Back').click();
          (await waitFor(()=>document.querySelector('.edge-add'))).click();
          const name=await waitFor(()=>document.querySelector('.edge-add-form input'));
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(name,'Widget smoke task');
          name.dispatchEvent(new Event('input',{bubbles:true}));
          (await waitFor(()=>document.querySelector('.edge-add-form button:not([disabled])'))).click();
          (await waitFor(()=>document.querySelector('[role=checkbox][aria-label="Widget smoke task"]'))).click();
          await waitFor(()=>document.querySelector('[role=checkbox][aria-label="Widget smoke task"][aria-checked=true]'));
        })()`);
        if (dock.getBounds().width<=54) throw Error('My Day did not resize.');
        store.apply({kind:'widgetPreferences',preferences:{...preferences,style:'glass',width:340,height:520}});
        refreshWidgets();
        refresh();
        await dock.webContents.executeJavaScript(`new Promise((resolve,reject)=>{
          let attempts=0;
          function check() {
            if(document.querySelector('.edge-widget').dataset.style==='glass') resolve();
            else if(attempts++>=60) reject(Error('Widget style did not update.'));
            else setTimeout(check,50);
          }
          check();
        })`);
        const workArea=screen.getPrimaryDisplay().workArea;
        const {width,height}=dock.getBounds();
        if(width!==Math.min(340,workArea.width)||height!==Math.min(520,workArea.height-Math.min(32,Math.floor(workArea.height/10)))) throw Error('Widget size did not update.');
        await dock.webContents.executeJavaScript(`(() => {
          const widget=document.querySelector('.edge-widget');
          const page=document.documentElement;
          const originalTheme=page.dataset.theme;
          const originalStyle=widget.dataset.style;
          const history=[...widget.querySelectorAll('.edge-header button')].find(button=>button.textContent==='History');
          history.click();
          return new Promise((resolve,reject)=>requestAnimationFrame(()=>{
            try {
              const colors=()=>[...widget.querySelectorAll('.edge-legend i')].map(swatch=>getComputedStyle(swatch).backgroundColor);
              const expected=['rgb(160, 166, 173)','rgb(225, 115, 115)','rgb(184, 217, 144)','rgb(128, 187, 112)','rgb(69, 149, 94)','rgb(34, 97, 62)'].join('|');
              for(const theme of [originalTheme,'neon']) {
                page.dataset.theme=theme;
                for(const style of ['normal','glass','mist','midnight','paper']) {
                  widget.dataset.style=style;
                  if(colors().join('|')!==expected) throw Error('The activity palette changed.');
                  for(const [level,index] of [['neutral',0],['perfect',5]]) {
                    const cell=widget.querySelector('.edge-grid button.'+level);
                    if(!cell||getComputedStyle(cell).backgroundColor!==colors()[index]) throw Error('A heatmap cell does not match its legend.');
                  }
                }
              }
              const badge=widget.querySelector('.completed .edge-time');
              if(!badge||getComputedStyle(badge).backgroundColor!=='rgb(239, 223, 196)') throw Error('Paper completion time did not use the light badge.');
              resolve();
            } catch(error) {reject(error);}
            finally {page.dataset.theme=originalTheme;widget.dataset.style=originalStyle;}
          }));
        })()`);
        main.emit('focus');
        if(dock.isVisible()) throw Error('My Day still covers the focused app.');
        main.emit('blur');
        if(dock.isVisible()) throw Error('My Day reappeared when a native control took focus.');
        widgets.desktopFocus(true,0n);
        if(!dock.isVisible()||dock.getBounds().width<=54) throw Error('My Day did not restore its expanded state.');
        widgets.desktopFocus(false,0n);
        if(dock.isVisible()) throw Error('My Day stayed visible over another app.');
        widgets.desktopFocus(true,0n);
        if(!dock.isVisible()) throw Error('My Day did not return to the desktop.');
        const closed=new Promise(resolve=>dock.once('closed',resolve));
        store.apply({kind:'widgetPreferences',preferences:{...preferences,enabled:false}});
        refreshWidgets();
        await closed;
        if (BrowserWindow.getAllWindows().some(win=>widgets.hasSender(win.webContents))) throw Error('My Day stayed open after disabling.');
        const snapshot=store.apply();
        store.apply({kind:'saveTask',task:{title:'Reminder smoke task',category:'Personal',schedule:'once',days:[],date:snapshot.today}});
        const due=Date.now()-1;
        store.saveSettings({...snapshot.settings,reminder:true,nextReminderAt:due});
        runCheck();
        const popup=reminderWindow;
        if(!popup) throw Error('A due reminder did not open.');
        await new Promise(resolve=>popup.once('show',resolve));
        if(!popup.isVisible()||store.apply().settings.nextReminderAt<=due) throw Error('Reminder did not advance its schedule.');
        const dismissed=new Promise(resolve=>popup.once('closed',resolve));
        popup.close();
        await dismissed;
        runCheck();
        if(reminderWindow) throw Error('The reminder repeated before its next interval.');
        console.log('Two-hour reminder popup and repeat scheduling passed.');
        await main.webContents.executeJavaScript(`(async()=>{
          const waitFor=async read=>{
            for(let i=0;i<60;i++){const value=read();if(value)return value;await new Promise(resolve=>setTimeout(resolve,50));}
            throw Error('Task data reset UI did not load.');
          };
          [...document.querySelectorAll('nav button')].find(button=>button.textContent.trim()==='Settings').click();
          (await waitFor(()=>[...document.querySelectorAll('button')].find(button=>button.textContent==='Delete all task data'))).click();
          const field=await waitFor(()=>document.querySelector('dialog input'));
          const submit=document.querySelector('dialog .delete-button');
          if(!submit.disabled) throw Error('Reset did not require confirmation.');
          const before=await window.daymark.apply();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'DELETE');
          field.dispatchEvent(new Event('input',{bubbles:true}));
          await waitFor(()=>!submit.disabled);
          submit.click();
          await waitFor(()=>!document.querySelector('dialog'));
          const after=await window.daymark.apply();
          if(after.records.length||after.tasks.length||after.archivedTasks.length) throw Error('Reset left task data behind.');
          if(JSON.stringify(before.settings)!==JSON.stringify(after.settings)) throw Error('Reset changed user settings.');
        })()`);
        console.log('Offline task reset and typed confirmation passed.');
        console.log('My Day theme sync, expansion, pin, History date picker, task creation, completion, desktop visibility and disabling passed.');
        app.exit(0);
      } catch (error) { console.error(error); app.exit(1); }
    });
    setTimeout(()=>app.exit(1),googleSmoke?145000:20000).unref();
    return;
  }
  tray=new Tray(nativeImage.createFromPath(logo).resize({width:32,height:32}));
  tray.setToolTip('Daymark');
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Open Daymark',click:showMain},
    ...(widgetSupported?[{label:'Widget settings',click:()=>{showMain();main.webContents.send('daymark:show-settings');}}]:[]),
    {label:'Quit Daymark',click:()=>app.quit()}
  ]));
  tray.on('click',showMain);
  main.on('close',event=>{if(!quitting){event.preventDefault();main.hide();}});
  timer=setInterval(runCheck,15000);
  powerMonitor.on('resume',()=>{runCheck();refreshWidgets();});
  screen.on('display-metrics-changed',()=>refreshWidgets());
  screen.on('display-added',()=>refreshWidgets());
  screen.on('display-removed',()=>refreshWidgets());
  setWidgetLogin(widgetLoginEnabled(store.apply().settings.widgets));
  refreshWidgets();
  runCheck();
}).catch(error=>{console.error(error);app.exit(1);});
app.on('second-instance',(_event,args)=>{if(main&&!args.includes('--daymark-background'))showMain();});
app.on('before-quit',()=>{quitting=true;googleAttempt?.abort();clearInterval(timer);desktopWatch?.stop();widgets?.close();});
