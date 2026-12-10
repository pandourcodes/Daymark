const intervalMs=2*60*60*1000;

function unfinishedCount({today,records}) {
  return records.filter(row=>row.day===today && row.status!=='completed').length;
}

function checkReminder(snapshot,now) {
  const {reminder,nextReminderAt}=snapshot.settings;
  if(!reminder) return;
  if(!nextReminderAt) return {next:now+intervalMs,count:0};
  if(now>=nextReminderAt) return {next:now+intervalMs,count:unfinishedCount(snapshot)};
}

module.exports={intervalMs,checkReminder};
