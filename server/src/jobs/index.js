const lifecycle = require('../services/lifecycle');
const meetings = require('../services/meetings');
const reports = require('../services/reports');
const notifications = require('../services/notifications');
const workMeetings = require('../services/workMeetings');
const { cleanOutbox } = require('../services/relay');

// Every task must be idempotent: a re-run is a no-op for processed records.
const tasks = [
  ['reconcile', lifecycle.reconcileActive],
  ['missed-meetings', meetings.sweepMissed],
  ['signature-reminders', notifications.remindSigners],
  ['meeting-reminders', notifications.remindMeetings],
  ['zoom-meeting-reminders', workMeetings.remindDueMeetings],
  ['pre-meeting-reports', reports.generateDueReports],
  ['outbox-cleanup', cleanOutbox],
];

async function runJobs() {
  for (const [name, task] of tasks) {
    try {
      await task();
    } catch (err) {
      console.error(`Job ${name} failed:`, err.message);
    }
  }
}

function startJobs() {
  const cron = require('node-cron');
  // Meeting reminders run every minute so a "15 minutes before" arrives on time;
  // everything else is fine every five.
  cron.schedule(
    '* * * * *',
    () =>
      workMeetings
        .remindDueMeetings()
        .catch((err) => console.error('Reminders failed:', err.message)),
    { noOverlap: true },
  );
  return cron.schedule('*/5 * * * *', runJobs, { noOverlap: true });
}

module.exports = { tasks, runJobs, startJobs };
