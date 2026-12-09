function unfinishedCount({today,records}) {
  return records.filter(row=>row.day===today && row.status!=='completed').length;
}

function reminderSlot({today,settings}) { return today+'T'+settings.time; }

function dueCount(snapshot,time) {
  const {settings}=snapshot;
  if (!settings.reminder || time<settings.time || settings.lastReminder===reminderSlot(snapshot)) return 0;
  return unfinishedCount(snapshot);
}

module.exports={dueCount,unfinishedCount,reminderSlot};
