const test=require('node:test');
const assert=require('node:assert/strict');
const {intervalMs,checkReminder}=require('../electron/reminders.cjs');

test('reminders recur every two hours and count only unfinished tasks today',()=>{
  const today='2026-12-09',now=Date.UTC(2026,11,9,8);
  const snapshot={today,settings:{reminder:true,nextReminderAt:now+intervalMs},records:[
    {day:today,status:'pending'},{day:today,status:'incomplete'},{day:today,status:'completed'},
    {day:'2026-12-08',status:'incomplete'},{day:'2026-12-10',status:'pending'}
  ]};
  assert.equal(checkReminder(snapshot,now+intervalMs-1),undefined);
  const first=checkReminder(snapshot,now+intervalMs);
  assert.deepEqual(first,{next:now+2*intervalMs,count:2});
  snapshot.settings.nextReminderAt=first.next;
  assert.equal(checkReminder(snapshot,now+intervalMs+1),undefined);
  const wake=now+8*intervalMs;
  assert.deepEqual(checkReminder(snapshot,wake),{next:wake+intervalMs,count:2});
  snapshot.settings.reminder=false;
  assert.equal(checkReminder(snapshot,wake),undefined);
});

test('empty or complete days advance the schedule silently and legacy settings start a new interval',()=>{
  const today='2026-12-09',now=Date.UTC(2026,11,9,8);
  for(const records of [[],[{day:today,status:'completed'}]]) {
    assert.deepEqual(checkReminder({today,settings:{reminder:true,nextReminderAt:now},records},now),
      {next:now+intervalMs,count:0});
  }
  assert.deepEqual(checkReminder({today,settings:{reminder:true,time:'21:00'},records:[{day:today,status:'pending'}]},now),
    {next:now+intervalMs,count:0});
});

test('each supported reminder interval sets the next check after it fires',()=>{
  for(const reminderMinutes of [30,60,120,300]){
    const start=Date.UTC(2026,11,9,8);
    const delay=reminderMinutes*60_000;
    const snapshot={today:'2026-12-09',settings:{reminder:true,reminderMinutes,nextReminderAt:start+delay},
      records:[{day:'2026-12-09',status:'pending'}]};
    assert.equal(checkReminder(snapshot,start+delay-1),undefined);
    assert.deepEqual(checkReminder(snapshot,start+delay),{next:start+delay*2,count:1});
  }
});
