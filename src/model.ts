export type Status = 'completed' | 'incomplete' | 'pending';
export type Schedule = 'daily' | 'weekdays' | 'weekends' | 'custom' | 'once';
export type TaskInput = { title:string; category:string; schedule:Schedule; days:number[]; date:string };
export type Task = TaskInput & { id:string };
export type RecordRow = { id:string; day:string; title:string; category:string; status:Status; completedAt?:string|null };
export const widgetStyles = {normal:'Normal',glass:'Soft glass',mist:'Mist',midnight:'Midnight',paper:'Paper'} as const;
export type WidgetPreferences = { enabled:boolean; mode:'off'|'desktop'|'always'; startAtLogin:boolean; style:keyof typeof widgetStyles; width:number; height:number; side:'left'|'right'; position:number|null };
export type Theme = 'forest' | 'lavender' | 'glacier' | 'amber' | 'indigo' | 'neon' | 'graphite' | 'slate' | 'violet-horizon' | 'arctic-aurora' | 'emerald-dusk' | 'ember-sky' | 'moonlit-blossom' | 'aurora-tide' | 'golden-eclipse';
export type Settings = { name:string; reminder:boolean; reminderMinutes:30|60|120|300; nextReminderAt:number; widgets:WidgetPreferences; theme:Theme };
export type WorkspaceBackup = {data:{versions:unknown[];records:unknown[]};digest:string};
export type Snapshot = { workspaceId?:string|null; today:string; tasks:Task[]; archivedTasks:Task[]; records:RecordRow[]; settings:Settings };
export type Action =
  | {kind:'saveTask'; id?:string; task:TaskInput; includeEarlierThisMonth?:boolean}
  | {kind:'archiveTask' | 'restoreTask' | 'deleteTask'; id:string}
  | {kind:'status'; id:string; day:string; status:Status}
  | {kind:'settings'; settings:Settings}
  | {kind:'widgetPreferences'; preferences:WidgetPreferences}
  | {kind:'theme'; theme:Theme};
declare global {
  interface Window {
    daymark?: {
      googleSignIn(origin:string,key:string):Promise<import('./social-api').Session>;
      cancelGoogle():Promise<void>;
      openWorkspace(id:string|null,adopt?:boolean):Promise<Snapshot>;
      workspaceBackup(id:string|null):Promise<WorkspaceBackup>;
      workspaceRestore(id:string|null,digest:string,data:WorkspaceBackup['data']):Promise<WorkspaceBackup>;
      apply(action?:Action):Promise<Snapshot>;
      subscribe(callback:()=>void):()=>void;
      openMain(day?:string):Promise<void>;
      widgetSize(phase:'start'|'move'|'end',edge?:string):Promise<void>;
      edgeWidget(command:'expand'|'collapse'):Promise<void>;
      openToday():Promise<void>;
      onShowToday(callback:(day?:string)=>void):()=>void;
      onShowSettings(callback:()=>void):()=>void;
      exportReport(png:string):Promise<boolean>;
    };
  }
}
export const categories = ['Learning','Study','Reading','Health','Work','Personal'];
export const weekdays = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export const schedules: Record<Schedule,string> = {daily:'Every day',weekdays:'Weekdays',weekends:'Weekends',custom:'Selected days',once:'One time'};
export const parse = (key:string) => new Date(key+'T12:00:00');
export const key = (date:Date) => [date.getFullYear(),date.getMonth()+1,date.getDate()].map((v,i)=>String(v).padStart(i?2:4,'0')).join('-');
export const offset = (day:string,n:number) => { const date=parse(day); date.setDate(date.getDate()+n); return key(date); };
export const monthStart = (day:string,n=0) => { const date=parse(day); return key(new Date(date.getFullYear(),date.getMonth()+n,1,12)); };
export const monthName = (day:string) => parse(day).toLocaleDateString(undefined,{month:'long',year:'numeric'});
export const longDate = (day:string) => parse(day).toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric',year:'numeric'});
export const yearStart = (day:string) => day.slice(0,4)+'-01-01';
export function tally(rows:RecordRow[]) {
  const complete = rows.filter(row=>row.status==='completed').length;
  const incomplete = rows.filter(row=>row.status==='incomplete').length;
  return {complete,incomplete,total:rows.length,pct:rows.length?complete===rows.length?100:Math.min(99,Math.round(100*complete/rows.length)):0};
}
export function daysOf(rows:RecordRow[]) {
  const days = new Map<string,RecordRow[]>();
  for (const row of rows) {
    if (!days.has(row.day)) days.set(row.day,[]);
    days.get(row.day)!.push(row);
  }
  return days;
}
export function streaks(days:Map<string,RecordRow[]>,today:string) {
  let current=0,longest=0;
  for (const day of [...days.keys()].sort()) {
    const rows=days.get(day)!;
    if (rows.every(row=>row.status==='completed')) { current++; longest=Math.max(longest,current); }
    else if (day<today) current=0;
  }
  return {current,longest};
}
export function color(rows:RecordRow[], day:string, today:string) {
  if (!rows.length || day>today) return 'neutral';
  const {complete,total}=tally(rows);
  if (!complete) return 'missed';
  if (complete===total) return 'perfect';
  const rate=complete/total;
  return rate<.34?'low':rate<.67?'medium':'high';
}
export function taskStats(rows:RecordRow[]) {
  const tasks=new Map<string,RecordRow[]>();
  for(const row of rows) {
    if(!tasks.has(row.id)) tasks.set(row.id,[]);
    tasks.get(row.id)!.push(row);
  }
  return [...tasks.values()].map(group=>({id:group[0].id,title:group[0].title,...tally(group)}));
}
