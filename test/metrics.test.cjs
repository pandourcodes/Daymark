const test = require('node:test');
const assert = require('node:assert/strict');
const model = import('../src/model.ts');

test('neutral days preserve streaks and a missed scheduled day resets the current streak',async()=>{
  const {daysOf,streaks}=await model;
  const row=(day,status)=>({day,status});
  const rows=[row('2024-02-28','completed'),row('2024-03-02','completed'),row('2024-03-03','pending')];
  assert.deepEqual(streaks(daysOf(rows),'2024-03-03'),{current:2,longest:2});
  rows[2].status='incomplete';
  assert.deepEqual(streaks(daysOf(rows),'2024-03-04'),{current:0,longest:2});
  rows[2].status='completed';
  assert.deepEqual(streaks(daysOf(rows),'2024-03-04'),{current:3,longest:3});
});

test('leap day offsets, empty days and completion colors are correct',async()=>{
  const {offset,color,tally}=await model;
  assert.equal(offset('2024-03-01',-1),'2024-02-29');
  assert.equal(offset('2025-03-01',-1),'2025-02-28');
  assert.equal(color([],'2024-02-29','2024-03-01'),'neutral');
  assert.equal(color([{status:'completed'}],'2024-03-02','2024-03-01'),'neutral');
  assert.equal(color([{status:'incomplete'}],'2024-02-29','2024-03-01'),'missed');
  assert.equal(color([{status:'completed'}],'2024-02-29','2024-03-01'),'perfect');
  assert.equal(tally([...Array.from({length:200},()=>({status:'completed'})),{status:'pending'}]).pct,99);
});