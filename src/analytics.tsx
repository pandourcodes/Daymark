import { useState } from 'react';
import { Download } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { daysOf, longDate, monthName, monthStart, offset, parse, streaks, tally, taskStats, weekdays, yearStart, key, type Snapshot } from './model';

export function Analytics({data,run}:{data:Snapshot;run:(fn:()=>Promise<unknown>)=>void}) {
  const [period,setPeriod]=useState('weekly');
  const [report,setReport]=useState(false);
  const [month,setMonth]=useState(monthStart(data.today));
  const monday=offset(data.today,-((parse(data.today).getDay()+6)%7));
  const starts:Record<string,string>={daily:data.today,weekly:monday,monthly:monthStart(data.today),yearly:yearStart(data.today)};
  const rows=data.records.filter(row=>row.day>=starts[period]&&row.day<=data.today);
  const stats=tally(rows), tasks=taskStats(rows);
  const best=[...tasks].filter(task=>task.complete>0).sort((a,b)=>b.complete-a.complete)[0];
  const missed=[...tasks].filter(task=>task.incomplete>0).sort((a,b)=>b.incomplete-a.incomplete)[0];
  const bestDay=weekdays.map((label,i)=>({label,...tally(rows.filter(row=>parse(row.day).getDay()===i))})).filter(day=>day.total).sort((a,b)=>b.complete/b.total-a.complete/a.total)[0];
  const chartKeys=period==='yearly'?Array.from({length:12},(_,i)=>monthStart(yearStart(data.today),i)).filter(day=>day<=data.today):
    Array.from({length:period==='monthly'?parse(offset(monthStart(data.today,1),-1)).getDate():period==='weekly'?7:1},(_,i)=>offset(starts[period],i)).filter(day=>day<=data.today);
  const chart=chartKeys.map(day=>{
    const monthly=period==='yearly';
    const result=tally(rows.filter(row=>monthly?row.day.startsWith(day.slice(0,7)):row.day===day));
    return {name:parse(day).toLocaleDateString(undefined,monthly?{month:'short'}:period==='monthly'?{day:'numeric'}:{weekday:'short'}),completion:result.total?result.pct:null};
  });
  const recentMonths=Array.from({length:6},(_,i)=>monthStart(data.today,i-5)).map(day=>{
    const result=tally(data.records.filter(row=>row.day.startsWith(day.slice(0,7))));
    return {name:parse(day).toLocaleDateString(undefined,{month:'short'}),completion:result.total?result.pct:null};
  });
  const reportRows=data.records.filter(row=>row.day<=data.today&&row.day.startsWith(month.slice(0,7)));
  const previous=tally(data.records.filter(row=>row.day.startsWith(monthStart(month,-1).slice(0,7))));
  const monthly=tally(reportRows), days=daysOf(reportRows);
  const perfect=[...days.values()].filter(group=>group.every(row=>row.status==='completed')).length;
  const consistent=taskStats(reportRows).filter(task=>task.complete).sort((a,b)=>b.complete/b.total-a.complete/a.total||b.complete-a.complete)[0];
  const change=monthly.total&&previous.total?((monthly.pct>=previous.pct?'+':'')+(monthly.pct-previous.pct)+' pp'):'—';
  const entries=[['Monthly consistency',monthly.total?monthly.pct+'%':'—'],['Completed tasks',monthly.complete],['Incomplete tasks',monthly.incomplete],['Perfect days',perfect],['Longest streak',streaks(days,data.today).longest+' days'],['Most consistent task',consistent?.title||'—'],['Change from previous month',change]];
  function exportImage() {
    const canvas=document.createElement('canvas');canvas.width=1080;canvas.height=1080;
    const ctx=canvas.getContext('2d')!;
    const palette=getComputedStyle(document.documentElement);
    const bg=ctx.createLinearGradient(0,0,1080,1080);
    bg.addColorStop(0,palette.getPropertyValue('--report-start').trim());
    bg.addColorStop(1,palette.getPropertyValue('--report-end').trim());ctx.fillStyle=bg;ctx.fillRect(0,0,1080,1080);
    ctx.fillStyle='#d9efcc';ctx.font='bold 32px system-ui';ctx.fillText('DAYMARK',66,82);
    ctx.fillStyle='#fffaf0';ctx.font='bold 67px system-ui';ctx.fillText(monthName(month),66,185,940);
    entries.forEach(([label,value],i)=>{const y=275+i*104;ctx.fillStyle='#d9efcc';ctx.font='26px system-ui';ctx.fillText(String(label),66,y);ctx.fillStyle='#fffaf0';ctx.font='bold 36px system-ui';ctx.fillText(String(value),66,y+44,940);});
    run(()=>window.daymark!.exportReport(canvas.toDataURL('image/png')));
  }
  return <div className="stack">
    <div className="card-heading"><div className="segmented"><button className={!report?'selected':''} onClick={()=>setReport(false)}>Analytics</button><button className={report?'selected':''} onClick={()=>setReport(true)}>Monthly report</button></div>
      {report?<input type="month" aria-label="Report month" value={month.slice(0,7)} max={data.today.slice(0,7)} onChange={event=>{if(event.target.value)setMonth(event.target.value+'-01');}}/>:
        <select aria-label="Analytics period" value={period} onChange={event=>setPeriod(event.target.value)}>{['daily','weekly','monthly','yearly'].map(value=><option key={value} value={value}>{value[0].toUpperCase()+value.slice(1)}</option>)}</select>}
    </div>
    {report?<section className="card report"><div className="card-heading"><h2>{monthName(month)}</h2><button className="secondary" onClick={exportImage}><Download/> Export PNG</button></div><dl className="report-grid">{entries.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></section>:
    <><section className="card"><div className="card-heading"><h2>Completion summary</h2><span className="muted">{period==='daily'?longDate(data.today):`${starts[period]} – ${key(parse(data.today))}`}</span></div><div className="summary"><span>Completion <strong>{stats.total?stats.pct+'%':'—'}</strong></span><span>Completed <strong>{stats.complete}</strong></span><span>Incomplete <strong>{stats.incomplete}</strong></span></div></section>
    <div className="chart-pair"><Chart title="Completion by period" data={chart}/><Chart title="Monthly completion trends" data={recentMonths}/></div>
    <section className="card"><h2>Task performance</h2><div className="summary"><span>Most completed <strong>{best?.title||'—'}</strong></span><span>Most frequently missed <strong>{missed?.title||'—'}</strong></span><span>Best weekday <strong>{bestDay?.label||'—'}</strong></span></div>
      {tasks.length>0&&<table><thead><tr><th>Task</th><th>Completed</th><th>Incomplete</th><th>Completion</th></tr></thead><tbody>{tasks.map(task=><tr key={task.id}><td>{task.title}</td><td>{task.complete}</td><td>{task.incomplete}</td><td>{task.pct}%</td></tr>)}</tbody></table>}
    </section></>}
  </div>;
}
function Chart({title,data}:{title:string;data:{name:string;completion:number|null}[]}) {
  return <section className="card"><h2>{title}</h2><div className="chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={data}><CartesianGrid vertical={false} stroke="var(--chart-grid)"/><XAxis dataKey="name" tickLine={false} tick={{fill:'var(--muted)'}}/><YAxis tick={{fill:'var(--muted)'}} domain={[0,100]} width={40} tickFormatter={value=>value+'%'} tickLine={false}/><Tooltip contentStyle={{background:'var(--card)',borderColor:'var(--line)',color:'var(--text)'}} itemStyle={{color:'var(--text)'}} cursor={{fill:'var(--control)'}} formatter={value=>[value+'%','Completion']}/><Bar dataKey="completion" fill="var(--chart-bar)" radius={[6,6,0,0]}/></BarChart></ResponsiveContainer></div></section>;
}
