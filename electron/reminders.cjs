const intervals=[30,60,120,300];
const defaultMinutes=120;
const intervalMs=defaultMinutes*60_000;
const validMinutes=value=>intervals.includes(value);

function unfinishedCount({today,records}) {
  return records.filter(row=>row.day===today && row.status!=='completed').length;
}

function checkReminder(snapshot,now) {
  const {reminder,nextReminderAt}=snapshot.settings;
  if(!reminder) return;
  const delay=validMinutes(snapshot.settings.reminderMinutes)?snapshot.settings.reminderMinutes*60_000:intervalMs;
  if(!nextReminderAt) return {next:now+delay,count:0};
  if(now>=nextReminderAt) return {next:now+delay,count:unfinishedCount(snapshot)};
}

module.exports={intervalMs,defaultMinutes,validMinutes,checkReminder};
