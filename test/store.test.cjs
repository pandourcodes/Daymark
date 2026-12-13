const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {openStore,dateKey,matches}=require('../electron/store.cjs');
const task={title:'Read',category:'Reading',schedule:'daily',days:[]};
const save=(store,day,overrides={})=>store.apply({kind:'saveTask',task:{...task,...overrides}},day);

test('schedule matching uses local weekdays across a month and leap day',()=>{
  assert.equal(dateKey(new Date(2024,1,29,23,55)),'2024-02-29');
  assert.equal(matches({schedule:'weekdays'},'2024-02-29'),true);
  assert.equal(matches({schedule:'weekends'},'2024-03-02'),true);
  assert.equal(matches({schedule:'custom',days:[6]},'2024-03-02'),true);
  assert.equal(matches({schedule:'once',date:'2024-03-01'},'2024-03-02'),false);
});

test('skipped days become incomplete on reopening and corrections persist',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'daymark-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const db=path.join(dir,'workspace.sqlite');
  let store=openStore(db);
  const {tasks:[{id}]}=save(store,'2024-02-28');
  store.close();
  store=openStore(db);
  const state=store.apply(undefined,'2024-03-02');
  assert.deepEqual(state.records.map(row=>[row.day,row.status]),[
    ['2024-03-02','pending'],['2024-03-01','incomplete'],['2024-02-29','incomplete'],['2024-02-28','incomplete']
  ]);
  store.apply({kind:'status',id,day:'2024-02-29',status:'completed'},'2024-03-02');
  store.close();
  store=openStore(db);
  assert.equal(store.apply(undefined,'2024-03-03').records.find(row=>row.day==='2024-02-29').status,'completed');
  store.close();
});

test('rescheduling preserves historical title, category, and status until explicit deletion',()=>{
  const store=openStore(':memory:');
  const {tasks:[{id}]}=save(store,'2024-03-01');
  const {records:[{completedAt}]}=store.apply({kind:'status',id,day:'2024-03-01',status:'completed'},'2024-03-01');
  assert.ok(Number.isFinite(Date.parse(completedAt)));
  const edited=store.apply({kind:'saveTask',id,task:{...task,title:'Run',category:'Health',schedule:'once',date:'2024-03-04'}},'2024-03-02');
  assert.equal(edited.records.length,1);
  const scheduled=store.apply(undefined,'2024-03-04');
  assert.equal(scheduled.records[0].title,'Run');
  assert.equal(scheduled.records[0].status,'pending');
  assert.deepEqual(scheduled.records[1],{id,day:'2024-03-01',title:'Read',category:'Reading',status:'completed',completedAt});
  const deleted=store.apply({kind:'deleteTask',id},'2024-03-04');
  assert.deepEqual(deleted.tasks,[]);
  assert.deepEqual(deleted.records,[]);
  assert.deepEqual(store.apply(undefined,'2024-03-05').records,[]);
  store.close();
});

test('future tasks stay neutral and invalid actions do not corrupt data',()=>{
  const store=openStore(':memory:');
  const state=save(store,'2024-03-01',{schedule:'once',date:'2024-03-04'});
  assert.equal(state.records.length,0);
  assert.throws(()=>store.apply({kind:'status',id:state.tasks[0].id,day:'2024-03-04',status:'completed'},'2024-03-01'));
  assert.throws(()=>save(store,'2024-03-01',{schedule:'custom'}));
  assert.equal(store.apply(undefined,'2024-03-04').records[0].status,'pending');
  store.close();
});

test('opt-in backfills only matching dates this month and preserves editable history',()=>{
  const store=openStore(':memory:');
  const today='2026-12-09';
  const normal=save(store,today);
  assert.deepEqual(normal.records.map(row=>row.day),[today]);
  const {tasks,records}=store.apply({
    kind:'saveTask',includeEarlierThisMonth:true,
    task:{...task,title:'Weekend reading',schedule:'weekends'}
  },today);
  const {id}=tasks.find(item=>item.title==='Weekend reading');
  assert.deepEqual(records.filter(row=>row.id===id).map(row=>[row.day,row.status]),[
    ['2026-12-06','incomplete'],['2026-12-05','incomplete']
  ]);
  store.apply({kind:'status',id,day:'2026-12-05',status:'completed'},today);
  const next=store.apply(undefined,'2026-12-12');
  assert.equal(next.records.find(row=>row.id===id&&row.day==='2026-12-05').status,'completed');
  assert.equal(next.records.find(row=>row.id===id&&row.day==='2026-12-12').status,'pending');
  const deleted=store.apply({kind:'deleteTask',id},'2026-12-12');
  assert.ok(deleted.records.length>0);
  assert.ok(deleted.records.every(row=>row.id===normal.tasks[0].id));
  assert.ok(store.apply(undefined,'2026-12-13').records.every(row=>row.id!==id));
  store.close();
});

test('past one-time dates require opt-in and cannot extend before the current month',()=>{
  const store=openStore(':memory:');
  const today='2026-12-09';
  const action={kind:'saveTask',task:{...task,schedule:'once',date:'2026-12-03'}};
  assert.throws(()=>store.apply(action,today));
  assert.throws(()=>store.apply({...action,includeEarlierThisMonth:true,task:{...action.task,date:'2026-11-30'}},today));
  const state=store.apply({...action,includeEarlierThisMonth:true},today);
  assert.deepEqual(state.records.map(row=>[row.day,row.status]),[['2026-12-03','incomplete']]);
  store.close();
});
test('archive pauses scheduling, restore resumes it, and archived tasks can be deleted permanently',()=>{
  const store=openStore(':memory:');
  const {tasks:[{id}]}=save(store,'2026-12-01');
  store.apply({kind:'status',id,day:'2026-12-01',status:'completed'},'2026-12-01');
  const archive=store.apply({kind:'archiveTask',id},'2026-12-02');
  assert.deepEqual(archive.tasks,[]);
  assert.deepEqual(archive.archivedTasks.map(task=>task.id),[id]);
  assert.deepEqual(archive.records.map(row=>[row.day,row.status]),[['2026-12-01','completed']]);
  assert.equal(store.apply(undefined,'2026-12-04').records.length,1);
  const restored=store.apply({kind:'restoreTask',id},'2026-12-05');
  assert.deepEqual(restored.archivedTasks,[]);
  assert.deepEqual(restored.tasks.map(task=>task.id),[id]);
  assert.deepEqual(restored.records.map(row=>[row.day,row.status]),[
    ['2026-12-05','pending'],['2026-12-01','completed']
  ]);
  store.apply({kind:'archiveTask',id},'2026-12-05');
  const deleted=store.apply({kind:'deleteTask',id},'2026-12-05');
  assert.deepEqual(deleted.archivedTasks,[]);
  assert.deepEqual(deleted.records,[]);
  assert.deepEqual(store.apply(undefined,'2026-12-06').records,[]);
  store.close();
});
test('reminder enablement sets a two-hour timer while other settings retain it',()=>{
  const {intervalMs}=require('../electron/reminders.cjs');
  const store=openStore(':memory:');
  const save=(name,reminder)=>store.apply({kind:'settings',settings:{name,reminder}}).settings;
  const start=Date.now();
  const enabled=save('',true);
  assert.ok(enabled.nextReminderAt>=start+intervalMs&&enabled.nextReminderAt<=Date.now()+intervalMs);
  assert.equal(save('Daymark',true).nextReminderAt,enabled.nextReminderAt);
  assert.equal(save('Daymark',false).nextReminderAt,0);
  assert.ok(save('Daymark',true).nextReminderAt>=enabled.nextReminderAt);
  store.close();
});

test('same-day title and category edits update every status and repair stale records without rewriting History',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'daymark-category-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const filename=path.join(dir,'workspace.sqlite');
  const today='2026-12-10', yesterday='2026-12-09';
  let store=openStore(filename);
  const statuses=['pending','completed','incomplete'];
  const ids=statuses.map(status=>save(store,yesterday,{title:status}).tasks.find(task=>task.title===status).id);
  for(const [i,status] of statuses.entries()){
    const id=ids[i];
    const initial=store.apply({kind:'status',id,day:today,status},today).records.find(row=>row.id===id&&row.day===today);
    const edited=store.apply({kind:'saveTask',id,task:{...task,title:status+' renamed',category:'Study'}},today);
    assert.deepEqual(edited.records.find(row=>row.id===id&&row.day===today),{...initial,title:status+' renamed',category:'Study'});
  }
  store.close();
  const db=new (require('node:sqlite').DatabaseSync)(filename);
  db.prepare('UPDATE records SET title=?, category=? WHERE day=?').run('Old name','Personal',today);
  db.close();
  store=openStore(filename);
  const {records}=store.apply(undefined,today);
  for(const [i,status] of statuses.entries()){
    const current=records.find(row=>row.id===ids[i]&&row.day===today);
    const historical=records.find(row=>row.id===ids[i]&&row.day===yesterday);
    assert.equal(current.title,status+' renamed');
    assert.equal(current.category,'Study');
    assert.equal(current.status,status);
    assert.equal(historical.title,status);
    assert.equal(historical.category,'Reading');
  }
  store.close();
});
