import { useState, type CSSProperties } from 'react';
import { ArrowUpRight, CalendarDays, Check, GripHorizontal, ListChecks, X } from 'lucide-react';
import { Calendar } from './calendar';
import { longDate, parse, tally, type RecordRow, type Status, type WidgetDesign, type WidgetKind, type WidgetPreferences } from './model';
import './desktop-widgets.css';

const widgetLabels: Record<WidgetKind,string> = {progress:'Daily progress',tasks:'Task checklist',calendar:'Consistency heatmap'};

const widgetDesigns: {id:WidgetDesign;label:string}[]=[
  {id:'studio',label:'Studio'},
  {id:'glass',label:'Glass'},
  {id:'blueprint',label:'Blueprint'},
  {id:'ledger',label:'Ledger'},
  {id:'orbit',label:'Orbit'}
];

const premiumDesigns: typeof widgetDesigns = [
  {id:'after-hours',label:'After Hours'},
  {id:'telemetry',label:'Telemetry'},
  {id:'tideglass',label:'Tideglass'},
  {id:'vesper',label:'Vesper'}
];

function WidgetLayout({value,saving,update}:{value:WidgetPreferences;saving:boolean;update:(next:WidgetPreferences)=>void}) {
  const [design,setDesign]=useState(value.design);
  const [width,setWidth]=useState(value.width);
  const [checklistHeight,setHeight]=useState(value.checklistHeight);
  const changed=design!==value.design||width!==value.width||checklistHeight!==value.checklistHeight;
  return <form className="widget-layout" onSubmit={event=>{
    event.preventDefault();
    update({...value,design,width,checklistHeight});
  }}>
    {[{title:'Widget design',designs:widgetDesigns},{title:'Premium designs',designs:premiumDesigns}].map(group=>
      <fieldset className="widget-design-choices" key={group.title} disabled={saving}>
        <legend>{group.title}</legend>
        <div className="widget-design-grid">
          {group.designs.map(({id,label})=><label className="widget-design-option" key={id}>
            <input className="sr-only" type="radio" name="widget-design" value={id} checked={id===design} onChange={()=>setDesign(id)}/>
            <span className="widget-design-preview" data-widget-design={id} aria-hidden="true">
              <span className="desktop-card"><i/><b/><b/></span>
            </span>
            <span>{label}</span>
          </label>)}
        </div>
      </fieldset>
    )}
    <div className="widget-size-controls">
      <label>Widget width <output>{width} px</output>
        <input type="range" min={310} max={600} value={width} disabled={saving} onChange={event=>setWidth(Number(event.target.value))}/>
      </label>
      <label>Checklist height <output>{checklistHeight} px</output>
        <input type="range" min={170} max={620} value={checklistHeight} disabled={saving} onChange={event=>setHeight(Number(event.target.value))}/>
      </label>
    </div>
    <button type="submit" className="primary" disabled={!changed||saving}>Apply widget layout</button>
  </form>;
}

export function WidgetSettings({value,save}:{value:WidgetPreferences;save:(preferences:WidgetPreferences)=>Promise<void>}) {
  const [saving,setSaving]=useState(false);
  function update(next:WidgetPreferences) {
    setSaving(true);
    void save(next).finally(()=>setSaving(false));
  }
  return <section className="card widget-settings">
    <div className="card-heading"><h2>Desktop widgets</h2>
      <button type="button" className={'toggle '+(value.enabled?'enabled':'')} role="switch"
        aria-label="Desktop widgets" aria-checked={value.enabled} disabled={saving}
        onClick={()=>update({...value,enabled:!value.enabled})}><span/></button>
    </div>
    <fieldset className="widget-choices" disabled={!value.enabled||saving}>
      <legend>Show on the desktop</legend>
      {(Object.entries(widgetLabels) as [WidgetKind,string][]).map(([kind,label])=><label key={kind}>
        <input type="checkbox" checked={value.kinds.includes(kind)} onChange={event=>update({
          ...value,kinds:event.target.checked?[...value.kinds,kind]:value.kinds.filter(item=>item!==kind)
        })}/>{label}
      </label>)}
      <label className="widget-login"><input type="checkbox" checked={value.startAtLogin}
        onChange={event=>update({...value,startAtLogin:event.target.checked})}/>Start at Windows sign-in</label>
    </fieldset>
    <WidgetLayout value={value} saving={saving} update={update}/>
  </section>;
}

type DesktopProps={
  kinds: string[];
  preferences: WidgetPreferences;
  today: string;
  days: Map<string,RecordRow[]>;
  change: (row:RecordRow,status:Status)=>void;
  open: (day?:string)=>void;
  move: (phase:'start'|'end')=>void;
  error: React.ReactNode;
};

export function DesktopWidgets({kinds,preferences,today,days,change,open,move,error}:DesktopProps) {
  const rows=days.get(today)||[];
  const {complete,total,pct}=tally(rows);
  const shortDate=parse(today).toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
  return <main className="desktop-stack" data-widget-design={preferences.design} aria-label="Daymark desktop widgets"
    style={{'--checklist-height':preferences.checklistHeight+'px'} as CSSProperties}>
    <div className="desktop-grip" title="Drag to move this widget" aria-label="Drag to move this widget"
      onPointerDown={event=>{
        if(event.button!==0)return;
        event.currentTarget.setPointerCapture(event.pointerId);
        move('start');
      }}
      onPointerUp={()=>move('end')} onLostPointerCapture={()=>move('end')}>
      <GripHorizontal aria-hidden="true"/>
    </div>
    {error}
    {kinds.includes('progress')&&<section className="desktop-card desktop-progress">
      <header><span className="desktop-label"><Check/> Daily progress</span>
        <button className="desktop-icon" aria-label="Open Daymark" title="Open Daymark" onClick={()=>open()}><ArrowUpRight/></button>
      </header>
      <div className="desktop-progress-body">
        <div className="desktop-progress-value"><strong>{total?pct+'%':'—'}</strong>{preferences.design!=='telemetry'&&<span>{total?`${complete} of ${total} complete`:'No tasks today'}</span>}</div>
        <div className="desktop-meter" role="progressbar" aria-label="Daily progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}
          style={{'--widget-progress':pct+'%'} as CSSProperties}><i style={{width:pct+'%'}}/></div>
      </div>
      {preferences.design==='telemetry'&&<dl className="desktop-readouts">
        <div><dt>Done</dt><dd>{complete}</dd></div>
        <div><dt>Remaining</dt><dd>{total-complete}</dd></div>
        <div><dt>Scheduled</dt><dd>{total}</dd></div>
      </dl>}
    </section>}
    {kinds.includes('tasks')&&<section className="desktop-card desktop-checklist">
      <header><span className="desktop-label"><ListChecks/> Today’s tasks</span><time dateTime={today}>{shortDate}</time></header>
      {rows.length?<ul className="desktop-tasks">{rows.map(row=><li key={row.id}>
        <button className={'status '+row.status} aria-label={row.status==='completed'?'Reset '+row.title:'Complete '+row.title}
          onClick={()=>change(row,row.status==='completed'?'pending':'completed')}>
          {row.status==='completed'?<Check/>:row.status==='incomplete'?<X/>:null}
        </button>
        <span title={row.title}>{row.title}</span>
        {row.status==='pending'&&<button className="desktop-icon miss" aria-label={'Mark incomplete: '+row.title} onClick={()=>change(row,'incomplete')}><X/></button>}
      </li>)}</ul>:<p className="desktop-empty">No tasks scheduled for today.</p>}
      {!kinds.includes('progress')&&<button className="desktop-link" onClick={()=>open()}>Open Daymark <ArrowUpRight/></button>}
    </section>}
    {kinds.includes('calendar')&&<section className="desktop-card desktop-calendar">
      <header><span className="desktop-label"><CalendarDays/> Consistency</span>
        {!kinds.includes('progress')&&!kinds.includes('tasks')&&<button className="desktop-icon" aria-label="Open Daymark" title="Open Daymark" onClick={()=>open()}><ArrowUpRight/></button>}
      </header>
      <Calendar today={today} days={days} inspect={day=>open(day===today?undefined:day)} compact/>
    </section>}
  </main>;
}
