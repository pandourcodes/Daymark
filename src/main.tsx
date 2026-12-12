import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Archive, BarChart3, Bell, BookOpen, CalendarDays, Check, ChevronDown, Code2, Crown, Dumbbell, Flame, History, Home, Laptop, Layers, List, MoreHorizontal, Pencil, Plus, RotateCcw, Settings as Gear, Sparkles, Trash2, Users, X } from 'lucide-react';
import { Calendar, Yearly } from './calendar';
import { DesktopWidgets, WidgetSettings } from './desktop-widgets';
import { ThemeSettings } from './themes';
import {cachedProfilePhoto,profilePhotoChanged,loadSocial,finishOnboarding,initializeWorkspace,isGuest,needsOnboarding,resetTaskData,signedIn,signOut,syncInBackground} from './social-api';
const AccountSetup = lazy(()=>import('./social').then(module=>({default:module.AccountSetup})));
const Social = lazy(()=>import('./social').then(module=>({default:module.FriendsPage})));
const UsernameSettings = lazy(()=>import('./social').then(module=>({default:module.SocialUsernameSettings})));
const Analytics = lazy(()=>import('./analytics').then(module=>({default:module.Analytics})));
import { categories, daysOf, longDate, monthStart, offset, schedules, streaks, tally, weekdays, type Action, type RecordRow, type Settings, type Snapshot, type Status, type Task, type TaskInput } from './model';
import logo from '../build/logo.png';
import './styles.css';
import './themes.css';

const nav = [
  ['Today',Home],['Tasks & Schedules',List],['Calendar',CalendarDays],['History',History],
  ['Analytics & Reports',BarChart3],['Yearly Overview',Layers],['Friends',Users],['Settings',Gear]
] as const;
type Page = typeof nav[number][0];
const reminderIntervals={30:'30 minutes',60:'1 hour',120:'2 hours',300:'5 hours'} as const;
const categoryIcons = [Code2,BookOpen,BookOpen,Dumbbell,Laptop,Sparkles];

function App() {
  const [data,setData]=useState<Snapshot>();
  const [accountOpen,setAccountOpen]=useState(()=>!new URLSearchParams(location.search).has('widgets')&&needsOnboarding());
  const [accountRevision,setAccountRevision]=useState(0);
  const [profilePhoto,setProfilePhoto]=useState(cachedProfilePhoto);
  const [page,setPage]=useState<Page>('Today');
  const [error,setError]=useState('');
  const [edit,setEdit]=useState<Task|null|undefined>();
  const [taskToDelete,setTaskToDelete]=useState<Task>();
  const [resetText,setResetText]=useState<string>();
  const [resetBusy,setResetBusy]=useState(false);
  const [selected,setSelected]=useState('');
  const [historyPicker,setHistoryPicker]=useState(false);
  const [themeSaving,setThemeSaving]=useState(false);
  const [popover,setPopover]=useState<'profile'>();
  const widgetKinds=new URLSearchParams(window.location.search).get('widgets');
  const days=useMemo(()=>daysOf(data?.records||[]),[data?.records]);
  const api=window.daymark;
  const theme=data?.settings.theme||'forest';
  useLayoutEffect(()=>{document.documentElement.dataset.theme=theme;},[theme]);
  const run=(fn:()=>Promise<unknown>)=>{setError('');void fn().catch(err=>setError(err instanceof Error?err.message:String(err)));};
  useEffect(()=>{
    if(!api) return;
    let active=true;
    const refresh=()=>{void api.apply().then(value=>{if(active)setData(value);},err=>{if(active)setError(String(err));});};
    if(widgetKinds) refresh();
    else void initializeWorkspace().then(value=>{if(active&&value)setData(value);},()=>refresh());
    const unsub=api.subscribe(refresh);
    const unshow=api.onShowToday(day=>{
      if(day)setSelected(day);
      setPage(day?'History':'Today');setPopover(undefined);setHistoryPicker(false);
    });
    const unsettings=api.onShowSettings(()=>{setPage('Settings');setPopover(undefined);});
    window.addEventListener('focus',refresh);
    return ()=>{active=false;unsub();unshow();unsettings();window.removeEventListener('focus',refresh);};
  },[api,widgetKinds]);
  useEffect(()=>{
    if(!data||widgetKinds) return;
    const sync=()=>syncInBackground(data);
    const delay=window.setTimeout(sync,900);
    window.addEventListener('online',sync);
    return ()=>{window.clearTimeout(delay);window.removeEventListener('online',sync);};
  },[data,widgetKinds,accountRevision]);
  useEffect(()=>{
    if(widgetKinds) return;
    const update=()=>setProfilePhoto(cachedProfilePhoto());
    const fetchPhoto=()=>{if(signedIn()&&navigator.onLine) void loadSocial().catch(()=>{});};
    update();
    fetchPhoto();
    window.addEventListener(profilePhotoChanged,update);
    window.addEventListener('online',fetchPhoto);
    return ()=>{window.removeEventListener(profilePhotoChanged,update);window.removeEventListener('online',fetchPhoto);};
  },[widgetKinds,accountRevision]);
  if(!api) return <main className="startup"><h1>Daymark</h1><p>Open Daymark in Electron to use the local database.</p></main>;
  if(!data&&widgetKinds&&!error) return null;
  if(!data) return <main className="startup"><h1>Daymark</h1><p role={error?'alert':'status'}>{error||'Opening your workspace…'}</p></main>;
  const {today,settings}=data;
  const rows=days.get(today)||[], streak=streaks(days,today);
  const mutate=async(action:Action)=>{setData(await api.apply(action));};
  const statuses=(row:RecordRow,status:Status)=>run(()=>mutate({kind:'status',id:row.id,day:row.day,status}));
  const navigate=(next:Page)=>{setPage(next);setPopover(undefined);};
  const openSignIn=()=>{setPopover(undefined);setAccountOpen(true);};
  const signOutFromMenu=()=>{
    if(isGuest()&&!window.confirm('Signing out permanently ends access to this guest profile. Continue?')) return;
    run(async()=>{await signOut();navigate('Today');setAccountRevision(value=>value+1);});
  };
  const inspect=(day:string)=>{setHistoryPicker(false);setSelected(day);navigate(day===today?'Today':'History');};
  const day=selected&&selected<today?selected:offset(today,-1);
  const greetingHour=new Date().getHours();
  const greeting=greetingHour<12?'Good Morning':greetingHour<18?'Good Afternoon':'Good Evening';
  const calendar=<Calendar today={today} days={days} inspect={inspect}/>;
  const progress=<Progress rows={rows}/>;
  function taskList(list:RecordRow[], history=false) {
    return <TaskList rows={list} historical={history} change={statuses} edit={row=>{
      const task=data?.tasks.find(item=>item.id===row.id);
      if(task)setEdit(task);
    }} canEdit={row=>!!data?.tasks.some(task=>task.id===row.id)} emptyAction={!history?()=>setEdit(null):undefined}/>;
  }
  const feedback=error&&<div className="notice" role="alert">{error}<button className="icon" aria-label="Dismiss error" onClick={()=>setError('')}><X/></button></div>;
  if(widgetKinds) return <DesktopWidgets today={today} preferences={settings.widgets} days={days} mutate={mutate} open={day=>run(()=>api.openMain(day))} command={api.edgeWidget} resize={api.widgetSize} error={feedback}/>;
  return <div className="shell">
    <aside className="sidebar"><div className="brand"><img src={logo} alt="" width={45} height={45}/>Daymark</div>
      <nav aria-label="Main navigation">{nav.map(([label,Icon])=><button key={label} aria-current={page===label?'page':undefined} className={page===label?'active':''} onClick={()=>navigate(label)}><Icon/><span>{label}</span></button>)}</nav>
      <div className="landscape" aria-hidden="true"><i/><i/><i/><i/><b/><b/></div>
    </aside>
    <main className="main">
      <header className="header"><div><h1>{page==='Today'?greeting+(settings.name?', '+settings.name:'')+' 👋':page}</h1>{page==='Today'&&<p>Let’s keep the momentum going!</p>}</div>
        <div className="header-actions">
          <button className="profile" aria-label="Profile" aria-expanded={popover==='profile'} onClick={()=>setPopover(popover==='profile'?undefined:'profile')}><span>{profilePhoto?<img src={profilePhoto} alt=""/>:settings.name.trim().slice(0,1).toUpperCase()||<Users/>}</span><ChevronDown/></button>
          {popover&&<div className="card popover"><strong>{settings.name||'Your profile'}</strong><button className="secondary" onClick={()=>navigate('Settings')}>Settings</button>{signedIn()?<button className="secondary" onClick={signOutFromMenu}>Sign out</button>:<button className="secondary" onClick={openSignIn}>Sign in</button>}</div>}
        </div>
      </header>
      {feedback}
      {page==='Today'&&<div className="dashboard"><div className="stack">
        <div className="metrics">{progress}<Streak icon={<Flame/>} label="Current Streak" value={streak.current}/><Streak icon={<Crown/>} label="Longest Streak" value={streak.longest}/></div>
        {taskList(rows)}
      </div><div className="stack">{calendar}
        <section className="card reminder"><div className="reminder-icon"><Bell/></div><div><h2>Reminder</h2><p>Every {reminderIntervals[settings.reminderMinutes]} when tasks are unfinished</p></div>
          <div className="reminder-controls"><Toggle enabled={settings.reminder} toggle={()=>run(()=>mutate({kind:'settings',settings:{...settings,reminder:!settings.reminder}}))}/></div>
        </section>
      </div></div>}
      {page==='Tasks & Schedules'&&<section className="card"><div className="card-heading"><h2>Scheduled tasks</h2><button className="primary" onClick={()=>setEdit(null)}><Plus/> New task</button></div>
        {data.tasks.length?<ul className="task-list">{data.tasks.map(task=><li key={task.id}><div className="task-title">{task.title}<small>{task.schedule==='once'?longDate(task.date):task.schedule==='custom'?task.days.map(d=>weekdays[d]).join(', '):schedules[task.schedule]}</small></div><Category label={task.category}/><button className="icon" aria-label={'Edit '+task.title} onClick={()=>setEdit(task)}><Pencil/></button><div className="schedule-actions"><button className="secondary" aria-label={'Archive '+task.title} onClick={()=>run(()=>mutate({kind:'archiveTask',id:task.id}))}><Archive/> Archive</button><button className="secondary" aria-label={'Delete '+task.title} onClick={()=>setTaskToDelete(task)}><Trash2/> Delete</button></div></li>)}</ul>:<p className="empty">No tasks scheduled yet.</p>}
        {data.archivedTasks.length>0&&<details className="archived-tasks">
          <summary>Archived tasks ({data.archivedTasks.length})</summary>
          <ul className="task-list">{data.archivedTasks.map(task=><li key={task.id}><span className="task-title">{task.title}</span>
            <div className="schedule-actions"><button className="secondary" aria-label={'Restore '+task.title} onClick={()=>run(()=>mutate({kind:'restoreTask',id:task.id}))}><RotateCcw/> Restore</button>
              <button className="secondary" aria-label={'Permanently delete '+task.title} onClick={()=>setTaskToDelete(task)}><Trash2/> Delete permanently</button></div>
          </li>)}</ul>
        </details>}
      </section>}
      {page==='Calendar'&&<div className="calendar-page">{calendar}</div>}
      {page==='History'&&<div className="stack"><section className="card card-heading"><h2>{longDate(day)}</h2><div className="history-actions"><button className="secondary" onClick={()=>inspect(today)}>Today</button><button className="secondary" aria-haspopup="dialog" onClick={()=>setHistoryPicker(true)}><CalendarDays/> Choose date</button></div></section>{taskList(days.get(day)||[],true)}</div>}
      {page==='Yearly Overview'&&<Yearly today={today} days={days} inspect={inspect}/>}
      {page==='Analytics & Reports'&&<Suspense fallback={<p role="status">Loading analytics…</p>}><Analytics data={data} run={run}/></Suspense>}
      {page==='Friends'&&<Suspense fallback={<p role="status">Opening Friends…</p>}><Social key={accountRevision} snapshot={data} openSettings={()=>navigate('Settings')} onSignIn={()=>setAccountRevision(value=>value+1)}/></Suspense>}
      {page==='Settings'&&<div className="stack"><SettingsForm key={JSON.stringify([settings.name,settings.reminder,settings.reminderMinutes])} settings={settings} save={value=>run(()=>mutate({kind:'settings',settings:value}))}/>
        <Suspense fallback={null}><UsernameSettings key={accountRevision} open={()=>setAccountOpen(true)} snapshot={data} accountChanged={()=>setAccountRevision(value=>value+1)}/></Suspense>
        <ThemeSettings theme={settings.theme} busy={themeSaving} choose={next=>{
          setThemeSaving(true);
          run(async()=>{try {await mutate({kind:'theme',theme:next});} finally {setThemeSaving(false);}});
        }}/>
        <WidgetSettings value={settings.widgets} save={async preferences=>{
          setError('');
          try {await mutate({kind:'widgetPreferences',preferences});}
          catch(err){setError(err instanceof Error?err.message:String(err));}
        }}/>
        <section className="card">
          <h2>Task data</h2>
          <p>Start fresh by clearing all tasks, schedules, and completion history.</p>
          <button className="secondary" onClick={()=>{setError('');setResetText('');}}>Delete all task data</button>
        </section>
      </div>}
    </main>
    {accountOpen&&<Suspense fallback={null}><Modal title="Welcome to Daymark" close={()=>{finishOnboarding();setAccountOpen(false);}}>
      <AccountSetup close={()=>{setAccountOpen(false);setAccountRevision(value=>value+1);}}/>
    </Modal></Suspense>}

    {historyPicker&&<Modal title="Choose a date" close={()=>setHistoryPicker(false)}>
      <Calendar today={today} days={days} selected={day} inspect={inspect}/>
      <div className="picker-footer"><button className="primary" onClick={()=>inspect(today)}>Go to Today</button></div>
    </Modal>}
    {edit!==undefined&&<Modal title={edit?'Edit task':'New task'} close={()=>setEdit(undefined)}><TaskForm task={edit} today={today} save={(task,includeEarlierThisMonth)=>run(async()=>{await mutate({kind:'saveTask',id:edit?.id,task,includeEarlierThisMonth});setEdit(undefined);})}/>{error&&<p className="form-error" role="alert">{error}</p>}</Modal>}
    {resetText!==undefined&&<Modal title="Delete all task data" close={()=>{if(!resetBusy)setResetText(undefined);}}>
      <p>This permanently clears scheduled and archived tasks, completion history, and any cloud task backup for this workspace. Your account, friends, and settings stay in place.</p>
      <form className="form" onSubmit={event=>{
        event.preventDefault();
        if(resetBusy||resetText!=='DELETE') return;
        setResetBusy(true);
        run(async()=>{
          try {
            await resetTaskData(data);
            setData(await api.apply());
            setResetText(undefined);
            navigate('Today');
          } finally {setResetBusy(false);}
        });
      }}>
        <label>Type DELETE to confirm<input value={resetText} disabled={resetBusy} onChange={event=>setResetText(event.target.value)} autoComplete="off"/></label>
        <button className="primary delete-button" disabled={resetBusy||resetText!=='DELETE'}>{resetBusy?'Deleting…':'Permanently delete task data'}</button>
      </form>
      {error&&<p className="form-error" role="alert">{error}</p>}
    </Modal>}
    {taskToDelete&&<Modal title="Delete task" close={()=>setTaskToDelete(undefined)}>
      <p>Delete “{taskToDelete.title}” from every date? This also removes its completion history.</p>
      <button className="primary delete-button" onClick={()=>run(async()=>{await mutate({kind:'deleteTask',id:taskToDelete.id});setTaskToDelete(undefined);})}><Trash2/> Delete task</button>
      {error&&<p className="form-error" role="alert">{error}</p>}
    </Modal>}
  </div>;
}

function Progress({rows}:{rows:RecordRow[]}) {
  const {pct,complete,total}=tally(rows);
  return <section className="card progress-card"><h2>Today’s Progress</h2><div className="progress-value"><strong>{total?pct+'%':'—'}</strong><span>{total?`${complete} of ${total} tasks completed`:'No tasks scheduled'}</span></div><div className="progress-check"><Check strokeWidth={3}/></div><div className="progress-track" role="progressbar" aria-label="Today’s progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><div style={{width:pct+'%'}}/></div></section>;
}
function Streak({icon,label,value}:{icon:ReactNode;label:string;value:number}) {
  return <section className="card streak">{icon}<span>{label}</span><strong>{value} {value===1?'day':'days'}</strong></section>;
}
function Category({label}:{label:string}) {
  const index=categories.indexOf(label),Icon=categoryIcons[index]||Sparkles;
  return <span className={'category cat-'+index}><Icon/>{label}</span>;
}
function TaskList({rows,historical,change,edit,canEdit,emptyAction}:{rows:RecordRow[];historical:boolean;change:(row:RecordRow,status:Status)=>void;edit:(row:RecordRow)=>void;canEdit:(row:RecordRow)=>boolean;emptyAction?:()=>void}) {
  const [menu,setMenu]=useState('');
  return <section className="card task-card"><div className="card-heading"><h2>{historical?'Daily Tasks':'Today’s Tasks'}</h2><span className="muted">{rows.length} {rows.length===1?'task':'tasks'}</span></div>
    {rows.length?<ul className="task-list">{rows.map(row=><li key={row.id}>
      <button className={'status '+row.status} title={row.status} aria-label={row.title+': '+row.status+'. '+(historical?'Toggle completed and incomplete':'Toggle complete')} onClick={()=>change(row,row.status==='completed'?(historical?'incomplete':'pending'):'completed')}>{row.status==='completed'?<Check/>:row.status==='incomplete'?<X/>:null}</button>
      <span className="task-title">{row.title}</span><Category label={row.category}/>
      <div className="row-actions">{row.status==='pending'&&<><button className="icon quick done" aria-label={'Complete '+row.title} onClick={()=>change(row,'completed')}><Check/></button><button className="icon quick miss" aria-label={'Mark incomplete: '+row.title} onClick={()=>change(row,'incomplete')}><X/></button></>}
      <button className="icon" aria-label={'Options for '+row.title} aria-expanded={menu===row.id} onClick={()=>setMenu(menu===row.id?'':row.id)}><MoreHorizontal/></button>
      {menu===row.id&&<div className="card task-menu">{(['completed','incomplete','pending'] as const).filter(status=>status!==row.status&&(!historical||status!=='pending')).map(status=><button key={status} onClick={()=>{change(row,status);setMenu('');}}>Mark {status}</button>)}{canEdit(row)&&<button onClick={()=>{edit(row);setMenu('');}}>Edit schedule</button>}</div>}</div>
    </li>)}</ul>:<div className="empty"><p>No tasks scheduled for this day.</p>{emptyAction&&<button className="secondary" onClick={emptyAction}><Plus/> Add a task</button>}</div>}</section>;
}
function Toggle({enabled,toggle}:{enabled:boolean;toggle:()=>void}) {
  return <button type="button" className={'toggle '+(enabled?'enabled':'')} role="switch" aria-checked={enabled} aria-label="Task reminders" onClick={toggle}><span/></button>;
}
function SettingsForm({settings,save}:{settings:Settings;save:(value:Settings)=>void}) {
  const [value,setValue]=useState(settings);
  const submit=(event:FormEvent)=>{event.preventDefault();save(value);};
  return <form className="card form" onSubmit={submit}>
    <h2>Profile & reminders</h2><label>Display name<input value={value.name} maxLength={60} placeholder="Your name" onChange={event=>setValue({...value,name:event.target.value})}/></label>
    <div className="card-heading"><span>Remind me about unfinished tasks</span><Toggle enabled={value.reminder} toggle={()=>setValue({...value,reminder:!value.reminder})}/></div>
    <label>Reminder interval<select value={value.reminderMinutes} onChange={event=>setValue({...value,reminderMinutes:Number(event.target.value) as Settings['reminderMinutes']})}>
      {Object.entries(reminderIntervals).map(([minutes,label])=><option key={minutes} value={minutes}>{label}</option>)}
    </select></label>
    <div className="reminder-form-actions"><button className="primary" type="submit">Save settings</button></div>
  </form>;
}
function TaskForm({task,today,save}:{task:Task|null;today:string;save:(task:TaskInput,includeEarlierThisMonth:boolean)=>void}) {
  const [value,setValue]=useState<TaskInput>(task||{title:'',category:'Personal',schedule:'daily',days:[],date:today});
  const [backfill,setBackfill]=useState(false);
  const earliest=backfill?monthStart(today):today;
  return <form className="form" onSubmit={event=>{event.preventDefault();save(value,backfill);}}>
    <label>Task name<input autoFocus required maxLength={140} value={value.title} onChange={event=>setValue({...value,title:event.target.value})}/></label>
    <label>Category<select value={value.category} onChange={event=>setValue({...value,category:event.target.value})}>{categories.map(category=><option key={category}>{category}</option>)}</select></label>
    <label>Schedule<select value={value.schedule} onChange={event=>setValue({...value,schedule:event.target.value as TaskInput['schedule'],date:value.date<earliest?earliest:value.date})}>{Object.entries(schedules).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
    {value.schedule==='custom'&&<fieldset><legend>Scheduled weekdays</legend><div className="week-options">{weekdays.map((day,i)=><label key={day}><input type="checkbox" checked={value.days.includes(i)} onChange={event=>setValue({...value,days:event.target.checked?[...value.days,i].sort():value.days.filter(d=>d!==i)})}/>{day}</label>)}</div></fieldset>}
    {value.schedule==='once'&&<label>Date<input type="date" required min={task?.schedule==='once'&&task.date===value.date&&task.date<today?task.date:earliest} value={value.date} onChange={event=>setValue({...value,date:event.target.value})}/></label>}
    {!task&&<label className="backfill-option">
      <input type="checkbox" checked={backfill} onChange={event=>{
        setBackfill(event.target.checked);
        if(!event.target.checked&&value.date<today)setValue({...value,date:today});
      }}/>
      <span>Include this task in past dates this month</span>
    </label>}
    <button type="submit" className="primary">{task?'Save task':'Create task'}</button>
  </form>;
}
function Modal({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  return <dialog ref={node=>{if(node&&!node.open)node.showModal();}} onCancel={event=>{event.preventDefault();close();}} aria-label={title}><div className="card-heading"><h2>{title}</h2><button className="icon" aria-label="Close" onClick={close}><X/></button></div>{children}</dialog>;
}
function ReminderPopup({count}:{count:number}) {
  const [error,setError]=useState(false);
  return <main className="reminder-popup" aria-label="Daymark reminder">
    <div className="reminder-icon"><Bell/></div>
    <div>
      <h2>Daymark reminder</h2>
      <p>{count===1?'You have 1 unfinished task today.':count>0?`You have ${count} unfinished tasks today.`:'You’re caught up for today.'}</p>
      <button className="primary" onClick={()=>void window.daymark?.openToday().catch(()=>setError(true))}>Open Today</button>
      {error&&<span className="form-error" role="alert">Couldn’t open Daymark.</span>}
    </div>
    <button className="icon" aria-label="Dismiss reminder" onClick={()=>window.close()}><X/></button>
  </main>;
}

const params=new URLSearchParams(window.location.search);
if(params.has('widgets'))document.documentElement.classList.add('desktop-widget-window');
if(params.has('reminder'))document.documentElement.dataset.theme=params.get('theme')||'forest';
createRoot(document.getElementById('root')!).render(params.has('reminder')
  ?<ReminderPopup count={Number(params.get('reminder'))}/>
  :<App/>);
