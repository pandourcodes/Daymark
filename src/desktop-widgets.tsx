import { useEffect, useRef, useState, type PointerEvent, type FormEvent, type ReactNode } from 'react';
import { CalendarDays, Check, ChevronLeft, ChevronRight, GripVertical, Plus, X } from 'lucide-react';
import { color, longDate, offset, parse, streaks, tally, widgetStyles, type Action, type RecordRow, type WidgetPreferences } from './model';
import logo from '../build/logo.png';
import './desktop-widgets.css';

type Command = 'expand' | 'collapse';
type Props = {
  preferences:WidgetPreferences;
  today:string;
  days:Map<string,RecordRow[]>;
  mutate:(action:Action)=>Promise<void>;
  open:(day?:string)=>void;
  command:(command:Command)=>Promise<void>;
  resize:(phase:'start'|'move'|'end',edge?:string)=>Promise<void>;
  error:ReactNode;
};

function completionTime(row:RecordRow) {
  return row.completedAt ? new Date(row.completedAt).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}) : 'Done';
}

function ActivityGrid({today,days,selected,select}:{
  today:string; days:Props['days']; selected:string; select:(day:string)=>void;
}) {
  const lastWeek=offset(today,-parse(today).getDay());
  const weeks=Array.from({length:21},(_,index)=>offset(lastWeek,(index-20)*7));
  return <section className="edge-activity">
    <div className="edge-subhead"><strong>Activity grid</strong><span>Click a block</span></div>
    <div className="edge-months" aria-hidden="true">{weeks.map((week,index)=>{
      const month=week.slice(0,7);
      return <span key={week}>{(index===0 || weeks[index-1].slice(0,7)!==month) && parse(week).toLocaleDateString(undefined,{month:'short'})}</span>;
    })}</div>
    <div className="edge-grid" aria-label="Activity by date">
      {weeks.map(week=><div key={week}>{Array.from({length:7},(_,index)=>{
        const day=offset(week,index), rows=days.get(day)||[], {complete,total}=tally(rows);
        return <button key={day} type="button" className={color(rows,day,today)} disabled={day>today}
          aria-label={longDate(day)+', '+complete+' of '+total+' completed'} title={longDate(day)+': '+complete+'/'+total}
          aria-pressed={day===selected} onClick={()=>select(day)}/>;
      })}</div>)}
    </div>
    <div className="edge-legend">
      No tasks <i className="neutral" aria-hidden="true"/> 0%
      {['missed','low','medium','high','perfect'].map(level=><i key={level} className={level} aria-hidden="true"/>)}
      100%
    </div>
  </section>;
}

export function DesktopWidgets({today,preferences,days,mutate,open,command,resize,error}:Props) {
  const [expanded,setExpanded]=useState(false);
  const [pinned,setPinned]=useState(false);
  const [history,setHistory]=useState(false);
  const [selected,setSelected]=useState<string>();
  const [dateDraft,setDateDraft]=useState<string>();
  const [adding,setAdding]=useState(false);
  const [title,setTitle]=useState('');
  const [busy,setBusy]=useState(false);
  const [failure,setFailure]=useState('');
  const hovered=useRef(false);
  const resizing=useRef<number|undefined>(undefined);
  const resizeFrame=useRef<number|undefined>(undefined);
  const timer=useRef<number|undefined>(undefined);
  const day=selected||today;
  const rows=days.get(day)||[];
  const daily=tally(rows);
  const streak=streaks(days,today);
  const allRows=[...days.values()].flat();
  const activity=tally(allRows);
  const activeDays=[...days.values()].filter(items=>items.length).length;
  const progress=history?activity.pct:daily.pct;

  useEffect(()=>()=>window.clearTimeout(timer.current),[]);
  function run(action:()=>Promise<unknown>) {
    setFailure('');
    void action().catch(reason=>setFailure(reason instanceof Error?reason.message:String(reason)));
  }
  function expand() {
    window.clearTimeout(timer.current);
    setExpanded(true);
    run(()=>command('expand'));
  }
  function collapse() {
    window.clearTimeout(timer.current);
    setExpanded(false);
    const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    timer.current=window.setTimeout(()=>run(()=>command('collapse')),reducedMotion?0:280);
  }
  function leave() {
    hovered.current=false;
    if(resizing.current===undefined&&!pinned&&!adding&&dateDraft===undefined) collapse();
  }
  function endResize(event:PointerEvent) {
    if(resizing.current!==event.pointerId) return;
    cancelAnimationFrame(resizeFrame.current??0);
    resizeFrame.current=undefined;
    resizing.current=undefined;
    run(()=>resize('end'));
    if(!hovered.current&&!pinned&&!adding&&dateDraft===undefined) collapse();
  }
  function closeDatePicker() {
    setDateDraft(undefined);
    if(!pinned&&!hovered.current) collapse();
  }
  function chooseDate(event:FormEvent) {
    event.preventDefault();
    if(!dateDraft || dateDraft>today) return;
    date(dateDraft);
    closeDatePicker();
  }
  function date(day:string) { setSelected(day===today?undefined:day); }
  function update(row:RecordRow,status:RecordRow['status']) {
    run(()=>mutate({kind:'status',id:row.id,day:row.day,status}));
  }
  function submit(event:FormEvent) {
    event.preventDefault();
    if(busy||!title.trim()) return;
    setBusy(true);
    run(async()=>{
      try {
        await mutate({kind:'saveTask',task:{title,category:'Personal',schedule:'once',date:today,days:[]}});
        setTitle('');
        setAdding(false);
        if(!pinned&&!hovered.current) collapse();
      } finally { setBusy(false); }
    });
  }
  return <main className={'edge-widget'+(expanded?' expanded':'')} data-style={preferences.style} data-side={preferences.side} aria-label="My Day widget"
    onMouseEnter={()=>{hovered.current=true;expand();}} onMouseLeave={leave}
    onKeyDown={event=>{if(event.key==='Escape'){
      if(dateDraft!==undefined) { closeDatePicker(); return; }
      setPinned(false);setAdding(false);collapse();
    }}}>
    <button type="button" className="edge-handle" aria-expanded={expanded} aria-label="Expand My Day"
      tabIndex={expanded?-1:0} onClick={expand}>
      <img src={logo} alt="" width={40} height={40}/>
    </button>
    {expanded&&['n','ne','e','se','s','sw','w','nw','position'].map(edge=><div key={edge}
      className={edge==='position'?'edge-move':'edge-resize edge-resize-'+edge}
      title={edge==='position'?'Drag to move My Day to either desktop edge':undefined}
      onPointerDown={event=>{
        if(event.button!==0||resizing.current!==undefined) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        resizing.current=event.pointerId;
        run(()=>resize('start',edge));
      }}
      onPointerMove={event=>{
        if(resizing.current!==event.pointerId||resizeFrame.current!==undefined) return;
        resizeFrame.current=requestAnimationFrame(()=>{
          resizeFrame.current=undefined;
          void resize('move').catch(()=>{});
        });
      }}
      onPointerUp={endResize} onPointerCancel={endResize} onLostPointerCapture={endResize}>{edge==='position'&&<GripVertical size={16} aria-hidden="true"/>}</div>)}
    <div className="edge-body" inert={!expanded}>
      <header className="edge-header"><h1>MY DAY</h1><div>
        <button aria-pressed={pinned} onClick={()=>{setPinned(!pinned);}}> {pinned?'Unpin':'Pin'}</button>
        <button onClick={()=>{setHistory(!history);setAdding(false);setDateDraft(undefined);}}>{history?'Back':'History'}</button>
      </div></header>
      {!history&&<div className="edge-date">
        <button aria-label="Previous day" onClick={()=>date(offset(day,-1))}><ChevronLeft size={15}/></button>
        <span>{longDate(day)}</span>
        <button aria-label="Next day" disabled={day>=today} onClick={()=>date(offset(day,1))}><ChevronRight size={15}/></button>
      </div>}
      <div className="edge-streak">🔥 <strong>{streak.current} day streak</strong></div>
      <div className="edge-summary">{history?<><span>Active days: {activeDays}</span><span>Completed: {activity.complete}</span><span>Best: {streak.longest}d</span></>:<><span>Progress</span><span>{daily.complete}/{daily.total} ({daily.pct}%)</span></>}</div>
      <div className="edge-progress" role="progressbar" aria-label={history?'Overall progress':'Daily progress'} aria-valuenow={progress}><div style={{width:progress+'%'}}/></div>
      {history&&<ActivityGrid today={today} days={days} selected={day} select={date}/>}
      <div className="edge-subhead edge-task-heading">
        <strong>{history?`${day===today?'Today':'Selected day'} · ${parse(day).toLocaleDateString(undefined,{day:'2-digit',month:'short'})} · ${daily.complete}/${daily.total}`:day===today?'Today’s tasks':'Daily tasks'}</strong>
        {history&&<div className="edge-history-actions">
          <button aria-expanded={dateDraft!==undefined} onClick={()=>dateDraft===undefined?setDateDraft(day):closeDatePicker()}><CalendarDays size={15}/> Choose date</button>
          <button onClick={()=>open(day===today?undefined:day)}>Open Day</button>
        </div>}
      </div>
      {history&&dateDraft!==undefined&&<form className="edge-date-picker" onSubmit={chooseDate}>
        <input autoFocus type="date" required aria-label="History date" max={today} value={dateDraft}
          onChange={event=>setDateDraft(event.target.value)}/>
        <button type="submit">Go</button>
        <button type="button" onClick={()=>{date(today);closeDatePicker();}}>Today</button>
      </form>}
      <ul className="edge-tasks">
        {rows.map(row=><li key={row.id} className={row.status}>
          {history?<span className="edge-history-status" aria-hidden="true">{row.status==='completed'?'✓':row.status==='incomplete'?'×':'○'}</span>:
            <button role="checkbox" aria-checked={row.status==='completed'} aria-label={row.title} className="edge-check"
              onClick={()=>update(row,row.status==='completed'?(day===today?'pending':'incomplete'):'completed')}>{row.status==='completed'&&<Check size={16}/>}</button>}
          <span className="edge-title">{row.title}</span>
          {(history||row.status==='completed')&&<span className="edge-time">{row.status==='completed'?completionTime(row):row.status==='pending'?'Pending':'Incomplete'}</span>}
          {!history&&<button className="edge-fail" aria-label={'Mark '+row.title+' incomplete'} title="Mark incomplete" onClick={()=>update(row,'incomplete')}><X size={15}/></button>}
        </li>)}
        {!rows.length&&<li className="edge-empty">No tasks scheduled for this day.</li>}
      </ul>
      {!history&&day===today&&(adding?<form className="edge-add-form" onSubmit={submit}>
        <input autoFocus aria-label="Task name" value={title} maxLength={140} onChange={event=>setTitle(event.target.value)} placeholder="Task name"/>
        <button disabled={busy||!title.trim()}>Add</button>
        <button type="button" aria-label="Cancel adding task" onClick={()=>{setAdding(false);if(!hovered.current&&!pinned)collapse();}}><X size={16}/></button>
      </form>:<button className="edge-add" onClick={()=>setAdding(true)}><Plus size={16}/> Add a task</button>)}
      {failure&&<p className="edge-error" role="alert">{failure}</p>}{error}
      <footer>{history?`${longDate(day)} · ${daily.complete}/${daily.total} completed`:daily.total===0?'No tasks scheduled.':daily.complete===daily.total?'All tasks complete!':`${daily.total-daily.complete} tasks remaining. Keep going!`}</footer>
    </div>
  </main>;
}

export function WidgetSettings({value,save}:{value:WidgetPreferences;save:(value:WidgetPreferences)=>Promise<void>}) {
  const [busy,setBusy]=useState(false);
  async function change(patch:Partial<WidgetPreferences>) {
    setBusy(true);
    try { await save({...value,...patch}); }
    finally { setBusy(false); }
  }
  const platform=new URLSearchParams(location.search);
  if(platform.get('widgetSupport')==='false') return <section className="card edge-settings-card">
    <h2>My Day widget</h2><p>Desktop placement is available on Windows and Linux X11 sessions.</p>
  </section>;
  return <section className="card edge-settings-card">
    <div className="card-heading"><h2>My Day widget</h2></div>
    <p>Hover over the Daymark logo to open My Day. Use the grip to move it to either edge, or drag a corner to resize.</p>
    <div className="edge-settings">
      <fieldset className="edge-customize">
        <legend>Visibility</legend>
        <div className="widget-visibility">
          {([['desktop','Desktop only'],['always','Always show'],['off','Off']] as const).map(([mode,label])=>
            <button type="button" key={mode} className="secondary" aria-pressed={value.mode===mode} disabled={busy}
              onClick={()=>void change({mode,enabled:mode!=='off'})}>{label}</button>)}
        </div>
      </fieldset>
      {platform.get('platform')==='win32'&&<label><input type="checkbox" checked={value.startAtLogin} disabled={busy||!value.enabled} onChange={event=>void change({startAtLogin:event.target.checked})}/> Start at Windows sign-in</label>}
      <fieldset className="edge-customize">
        <legend>Appearance</legend>
        <div className="edge-style-options">
          {Object.entries(widgetStyles).map(([id,label])=><button type="button" key={id} disabled={busy} aria-pressed={value.style===id}
            onClick={()=>void change({style:id as WidgetPreferences['style']})}>
            <span aria-hidden="true" data-style={id} className="edge-style-swatch"><i/><i/><i/></span>
            <span>{label}</span>
          </button>)}
        </div>
      </fieldset>
    </div>
  </section>;
}
