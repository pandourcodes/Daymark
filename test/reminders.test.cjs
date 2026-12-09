const test=require('node:test');
const assert=require('node:assert/strict');
const {dueCount,unfinishedCount,reminderSlot}=require('../electron/reminders.cjs');

test('reminder waits until the chosen time and counts only today’s unfinished tasks',()=>{
  const today='2026-12-09';
  const snapshot={today,settings:{reminder:true,time:'21:00',lastReminder:''},records:[
    {day:today,status:'pending'},{day:today,status:'incomplete'},{day:today,status:'completed'},
    {day:'2026-12-08',status:'incomplete'},{day:'2026-12-10',status:'pending'}
  ]};
  assert.equal(unfinishedCount(snapshot),2);
  assert.equal(dueCount(snapshot,'20:59'),0);
  assert.equal(dueCount(snapshot,'21:00'),2);
  assert.equal(dueCount(snapshot,'22:00'),2);
  snapshot.settings.lastReminder=reminderSlot(snapshot);
  assert.equal(dueCount(snapshot,'22:30'),0);
  snapshot.settings.time='22:15';
  assert.equal(dueCount(snapshot,'22:14'),0);
  assert.equal(dueCount(snapshot,'22:15'),2);
  snapshot.settings.lastReminder=today;
  assert.equal(dueCount(snapshot,'22:30'),2);
  snapshot.settings.reminder=false;
  assert.equal(dueCount(snapshot,'22:30'),0);
});

test('reminder is skipped when today’s list is empty or complete',()=>{
  const today='2026-12-09',settings={reminder:true,time:'21:00',lastReminder:''};
  assert.equal(dueCount({today,settings,records:[]},'21:00'),0);
  assert.equal(dueCount({today,settings,records:[{day:today,status:'completed'}]},'21:00'),0);
});