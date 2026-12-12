const { DatabaseSync } = require('node:sqlite');
const { createHash, randomUUID } = require('node:crypto');
const {defaultMinutes,validMinutes}=require('./reminders.cjs');
const {defaults:widgetDefaults,withWidgetDefaults}=require('./widgets.cjs');
const {themes}=require('./themes.cjs');

function dateKey(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n,i) => String(n).padStart(i ? 2 : 4,'0')).join('-');
}
function parseDate(key) { return new Date(key + 'T12:00:00'); }
function matches(task, day) {
  const weekday = parseDate(day).getDay();
  switch (task.schedule) {
    case 'daily': return true;
    case 'weekdays': return weekday > 0 && weekday < 6;
    case 'weekends': return weekday === 0 || weekday === 6;
    case 'custom': return task.days.includes(weekday);
    case 'once': return task.date === day;
  }
}
const defaults = { name: '', reminder: false, reminderMinutes:defaultMinutes, nextReminderAt:0, widgets:widgetDefaults, theme:'forest' };
function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS task_versions (id TEXT, effective TEXT, data TEXT, PRIMARY KEY(id,effective));
    CREATE TABLE IF NOT EXISTS records (id TEXT, day TEXT, title TEXT, category TEXT, status TEXT, PRIMARY KEY(id,day));
    CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT);
  `);
  if (!db.prepare('PRAGMA table_info(records)').all().some(column=>column.name==='completedAt')) {
    db.exec('ALTER TABLE records ADD COLUMN completedAt TEXT');
  }
  function transaction(fn) {
    db.exec('BEGIN');
    try { const value = fn(); db.exec('COMMIT'); return value; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  function versions() {
    return db.prepare('SELECT * FROM task_versions ORDER BY effective').all();
  }
  function taskDefinitions(rows, day) {
    const latest = new Map();
    for (const row of rows) if (row.effective <= day) latest.set(row.id,JSON.parse(row.data));
    return [...latest.values()];
  }
  function active(rows, day) {
    return taskDefinitions(rows,day).filter(task=>!task.archived);
  }
  function populate(day, rows, status) {
    const insert = db.prepare('INSERT OR IGNORE INTO records(id,day,title,category,status) VALUES(?,?,?,?,?)');
    for (const task of active(rows,day)) if (matches(task,day)) insert.run(task.id,day,task.title,task.category,status);
  }
  const updateCategory = db.prepare('UPDATE records SET category=? WHERE day=? AND id=? AND category<>?');
  function syncCategory(task, day) {
    updateCategory.run(task.category,day,task.id,task.category);
  }
  function reconcile(today) {
    const rows = versions();
    if (!rows.length) return;
    const last = db.prepare('SELECT max(day) AS day FROM records WHERE day < ?').get(today).day;
    const cursor = parseDate(last || rows[0].effective);
    if (last) cursor.setDate(cursor.getDate()+1);
    for (;dateKey(cursor)<=today;cursor.setDate(cursor.getDate()+1)) {
      const key = dateKey(cursor);
      populate(key,rows,key===today?'pending':'incomplete');
      if(key===today) for(const task of active(rows,today)) syncCategory(task,today);
    }
    db.prepare("UPDATE records SET status='incomplete' WHERE day < ? AND status='pending'").run(today);
  }
  function settings() {
    const value={...defaults,...JSON.parse(db.prepare('SELECT data FROM settings WHERE id=1').get()?.data || '{}')};
    return {...value,widgets:withWidgetDefaults(value.widgets)};
  }
  function saveSettings(value) {
    db.prepare('INSERT OR REPLACE INTO settings VALUES(1,?)').run(JSON.stringify(value));
  }
  function snapshot(today) {
    const definitions=taskDefinitions(versions(),today);
    return {
      today,
      tasks:definitions.filter(task=>!task.archived),
      archivedTasks:definitions.filter(task=>task.archived),
      records:db.prepare('SELECT * FROM records ORDER BY day DESC, rowid').all().map(row=>({...row})),
      settings:settings()
    };
  }
  function saveVersion(task, today) {
    db.prepare('INSERT OR REPLACE INTO task_versions VALUES(?,?,?)').run(task.id,today,JSON.stringify(task));
    if (task.archived || !matches(task,today)) {
      db.prepare("DELETE FROM records WHERE day=? AND id=? AND status='pending'").run(today,task.id);
    } else {
      db.prepare("INSERT OR IGNORE INTO records(id,day,title,category,status) VALUES(?,?,?,?,'pending')").run(task.id,today,task.title,task.category);
      db.prepare("UPDATE records SET title=? WHERE day=? AND id=? AND status='pending' AND title<>?").run(task.title,today,task.id,task.title);
    }
    if(!task.archived) syncCategory(task,today);
  }
  function apply(action = {}, today = dateKey()) {
    return transaction(() => {
      reconcile(today);
      switch(action.kind) {
        case undefined: break;
        case 'saveTask': {
          const previous = active(versions(),today).find(task=>task.id===action.id);
          if (action.id && !previous) throw Error('Task was not found.');
          const backfillStart = !previous && action.includeEarlierThisMonth===true
            ? today.slice(0,7)+'-01'
            : today;
          const task = sanitizeTask(action.task,previous?.id || randomUUID(),backfillStart,previous);
          if (backfillStart<today) {
            const insert = db.prepare("INSERT OR IGNORE INTO records(id,day,title,category,status) VALUES(?,?,?,?,'incomplete')");
            for (const cursor=parseDate(backfillStart); dateKey(cursor)<today; cursor.setDate(cursor.getDate()+1)) {
              const day=dateKey(cursor);
              if (matches(task,day)) insert.run(task.id,day,task.title,task.category);
            }
          }
          saveVersion(task,today);
          break;
        }
        case 'archiveTask':
        case 'restoreTask': {
          const task=taskDefinitions(versions(),today).find(item=>item.id===action.id);
          if (!task) throw Error('Task was not found.');
          const archived=action.kind==='archiveTask';
          if (Boolean(task.archived)!==archived) saveVersion({...task,archived},today);
          break;
        }
        case 'deleteTask': {
          if (typeof action.id!=='string' || !action.id) throw Error('Invalid task.');
          db.prepare('DELETE FROM records WHERE id=?').run(action.id);
          db.prepare('DELETE FROM task_versions WHERE id=?').run(action.id);
          break;
        }
        case 'status': {
          if (!['pending','completed','incomplete'].includes(action.status) || action.day>today || (action.day<today && action.status==='pending')) throw Error('Invalid status for this date.');
          const completedAt=action.status==='completed' && action.day===today ? new Date().toISOString() : null;
          const result = db.prepare("UPDATE records SET completedAt=CASE WHEN status='completed' AND ?='completed' THEN completedAt ELSE ? END,status=? WHERE id=? AND day=?").run(action.status,completedAt,action.status,action.id,action.day);
          if (!result.changes) throw Error('Scheduled task was not found.');
          break;
        }
        case 'theme': {
          if (!themes.includes(action.theme)) throw Error('Unknown theme.');
          saveSettings({...settings(),theme:action.theme});
          break;
        }
        case 'widgetPreferences': {
          if (!action.preferences || typeof action.preferences!=='object' || Array.isArray(action.preferences)) throw Error('Invalid widget preferences.');
          const {enabled,startAtLogin}=action.preferences;
          if (typeof enabled!=='boolean' || typeof startAtLogin!=='boolean') throw Error('Invalid widget preferences.');
          const widgets=withWidgetDefaults(action.preferences);
          saveSettings({...settings(),widgets});
          break;
        }
        case 'settings': {
          const {name,reminder} = action.settings;
          if (typeof name!=='string'||typeof reminder!=='boolean') throw Error('Invalid settings.');
          const previous=settings();
          const reminderMinutes=action.settings.reminderMinutes??previous.reminderMinutes;
          if(!validMinutes(reminderMinutes)) throw Error('Choose a valid reminder interval.');
          const restart=!previous.reminder||previous.reminderMinutes!==reminderMinutes;
          const nextReminderAt=reminder?(restart?Date.now()+reminderMinutes*60_000:previous.nextReminderAt):0;
          saveSettings({...previous,name:name.trim().slice(0,60),reminder,reminderMinutes,nextReminderAt});
          break;
        }
        default: throw Error('Unknown action.');
      }
      return snapshot(today);
    });
  }
  function backup() {
    const data={
      versions:db.prepare('SELECT * FROM task_versions ORDER BY effective,id').all(),
      records:db.prepare('SELECT * FROM records ORDER BY day,id').all()
    };
    return {data,digest:createHash('sha256').update(JSON.stringify(data)).digest('hex')};
  }
  function restore(expected,data) {
    return transaction(()=>{
      if(backup().digest!==expected) throw Error('Tasks changed while syncing. Try again.');
      if(!Array.isArray(data?.versions)||!Array.isArray(data?.records)) throw Error('Invalid workspace backup.');
      const dayPattern=/^\d{4}-\d{2}-\d{2}$/;
      const validDay=value=>typeof value==='string'&&dayPattern.test(value)&&dateKey(parseDate(value))===value;
      const validId=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/i.test(value);
      const recordIds=new Set();
      db.exec('DELETE FROM records; DELETE FROM task_versions;');
      const saveTask=db.prepare('INSERT INTO task_versions(id,effective,data) VALUES(?,?,?)');
      const saveRecord=db.prepare('INSERT INTO records(id,day,title,category,status,completedAt) VALUES(?,?,?,?,?,?)');
      for(const version of data.versions){
        if(!validId(version.id)||!validDay(version.effective)||typeof version.data!=='string') throw Error('Invalid saved task.');
        const source=JSON.parse(version.data);
        if(source.id!==version.id||!validDay(source.date)) throw Error('Invalid saved task details.');
        const task=sanitizeTask(source,version.id,source.date,source);
        saveTask.run(task.id,version.effective,JSON.stringify(source.archived?{...task,archived:true}:task));
        recordIds.add(task.id);
      }
      for(const record of data.records){
        if(!recordIds.has(record.id)||!validDay(record.day)||typeof record.title!=='string'||record.title.length>140||
          !['Learning','Study','Reading','Health','Work','Personal'].includes(record.category)||
          !['completed','incomplete','pending'].includes(record.status)) throw Error('Invalid saved progress.');
        const time=typeof record.completedAt==='string'&&Number.isFinite(Date.parse(record.completedAt))?record.completedAt:null;
        saveRecord.run(record.id,record.day,record.title,record.category,record.status,time);
      }
      return backup();
    });
  }
  return {apply, saveSettings, backup, restore, close:()=>db.close()};
}
function sanitizeTask(input,id,earliestDate,previous) {
  const title = typeof input?.title==='string' ? input.title.trim().slice(0,140) : '';
  if (!title || !['daily','weekdays','weekends','custom','once'].includes(input.schedule)) throw Error('Enter a task name and schedule.');
  const categories = ['Learning','Study','Reading','Health','Work','Personal'];
  if (!categories.includes(input.category)) throw Error('Choose a category.');
  const days = Array.isArray(input.days) ? [...new Set(input.days.filter(n=>Number.isInteger(n)&&n>=0&&n<=6))] : [];
  if (input.schedule==='custom' && !days.length) throw Error('Choose at least one weekday.');
  const date = input.schedule==='once' ? input.date : earliestDate;
  if (typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date)||dateKey(parseDate(date))!==date||(date<earliestDate&&(previous?.schedule!=='once'||date!==previous.date))) throw Error('Choose a date in the allowed range.');
  return {id,title,category:input.category,schedule:input.schedule,days,date};
}
module.exports = {openStore,dateKey,matches};