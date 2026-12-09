import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { color, key, longDate, monthName, monthStart, offset, parse, tally, weekdays, type RecordRow } from './model';
type Props = { today:string; days:Map<string,RecordRow[]>; inspect:(day:string)=>void; selected?:string; compact?:boolean };
function description(day:string,rows:RecordRow[],today:string) {
  if(day>today) return longDate(day)+' · Future date';
  const stats=tally(rows);
  return longDate(day)+(stats.total?` · ${stats.pct}% · ${stats.complete} of ${stats.total} completed`:' · No scheduled tasks');
}
export function Legend() {
  return <div className="legend"><span>0%</span>{['missed','low','medium','high','perfect'].map(level=><i className={level} key={level}/>)}<span>100%</span></div>;
}
export function Calendar({today,days,inspect,selected,compact}:Props) {
  const [month,setMonth]=useState(()=>monthStart(selected||today));
  const first=offset(month,-parse(month).getDay());
  const count=Math.ceil((parse(month).getDay()+parse(offset(monthStart(month,1),-1)).getDate())/7)*7;
  return <section className={selected?'calendar picker-calendar':compact?'calendar calendar-compact':'card calendar'}><div className="card-heading">{!selected&&!compact&&<h2>Monthly Consistency</h2>}<div className="period"><button className="icon" aria-label="Previous month" onClick={()=>setMonth(monthStart(month,-1))}><ChevronLeft/></button><span>{monthName(month)}</span><button className="icon" aria-label="Next month" disabled={!!selected&&month>=monthStart(today)} onClick={()=>setMonth(monthStart(month,1))}><ChevronRight/></button></div></div>
    <div className="month-grid">{weekdays.map(day=><b key={day} aria-label={day}>{day[0]}</b>)}
      {Array.from({length:count},(_,index)=>{
        const day=offset(first,index), outside=!day.startsWith(month.slice(0,7));
        const rows=selected?[]:days.get(day)||[];
        const label=selected?longDate(day):description(day,rows,today);
        const appearance=outside?'outside':selected?'neutral':color(rows,day,today);
        return <button className={`date ${appearance} ${day===today?'today':''}`} key={day} title={label} aria-label={label} aria-pressed={selected?day===selected:undefined} aria-current={day===today?"date":undefined} disabled={day>today} onClick={()=>inspect(day)}>{parse(day).getDate()}</button>;
      })}
    </div>{!selected&&<Legend/>}</section>;
}
export function Yearly({today,days,inspect}:Props) {
  const [year,setYear]=useState(Number(today.slice(0,4)));
  const first=new Date(year,0,1,12), start=offset(key(first),-first.getDay());
  const last=key(new Date(year,11,31,12));
  const dates:string[]=[];
  for(let day=start;day<=last;day=offset(day,1)) dates.push(day);
  const yearDays=new Map([...days].filter(([day])=>day.startsWith(String(year))));
  const stats=tally([...yearDays.values()].flat());
  let streak=0,longest=0;
  for(const day of [...yearDays.keys()].sort()) {if(yearDays.get(day)!.every(row=>row.status==='completed')) longest=Math.max(longest,++streak); else if(day<today) streak=0;}
  return <section className="card year"><div className="card-heading"><h2>Yearly Consistency</h2><div className="period"><button aria-label="Previous year" className="icon" onClick={()=>setYear(year-1)}><ChevronLeft/></button>{year}<button aria-label="Next year" className="icon" onClick={()=>setYear(year+1)}><ChevronRight/></button></div></div>
    <div className="summary"><span>Consistency <strong>{stats.total?`${stats.pct}%`:'—'}</strong></span><span>Tasks completed <strong>{stats.complete}</strong></span><span>Longest streak <strong>{longest} days</strong></span></div>
    <div className="year-scroll"><div className="year-grid">{dates.map(day=>{
      if(!day.startsWith(String(year))) return <i key={day}/>;
      const rows=days.get(day)||[], label=description(day,rows,today);
      return <button title={label} aria-label={label} key={day} className={color(rows,day,today)} disabled={day>today} onClick={()=>inspect(day)}/>;
    })}</div></div><Legend/>
    <div className="months">{Array.from({length:12},(_,i)=>{const month=key(new Date(year,i,1,12));const result=tally([...yearDays].filter(([day])=>day.startsWith(month.slice(0,7))).flatMap(([,rows])=>rows));return <div key={month}>{parse(month).toLocaleDateString(undefined,{month:'short'})}<strong>{result.total?result.pct+'%':'—'}</strong></div>;})}</div>
  </section>;
}
