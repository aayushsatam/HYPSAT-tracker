// Helpers shared by the calendar, the meeting reminders and Buddy.

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MAX_PER_MEETING = 400;

export const DEFAULT_REMINDERS = [1440, 60]; // a day and an hour before

/** The calendar day of a moment in the meeting's own time zone, YYYY-MM-DD. */
const dayIn = (ms, timeZone) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(ms));

/** Every start of this meeting that falls in [from, to). Daily and weekly ones repeat. */
export function occurrences(meeting, from, to) {
  const start = new Date(meeting.startsAt).getTime();
  // A cancelled meeting shows once, crossed out, where it was.
  if (meeting.repeat === 'none' || meeting.status === 'cancelled') {
    return start >= from && start < to ? [start] : [];
  }
  const step = meeting.repeat === 'daily' ? DAY : WEEK;
  const found = [];
  for (
    let t = start + Math.max(0, Math.ceil((from - start) / step)) * step;
    t < to && found.length < MAX_PER_MEETING;
    t += step
  ) {
    if (meeting.until && dayIn(t, meeting.timezone) > meeting.until) break;
    found.push(t);
  }
  return found;
}

/** The next time this meeting starts at or after `from`, or null. */
export const nextStart = (meeting, from) =>
  meeting.status === 'cancelled'
    ? null
    : (occurrences(meeting, from, from + WEEK + DAY)[0] ?? null);

const plural = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** Minutes, as people say it: "1 day", "2 hours", "15 minutes". */
export function reminderLabel(minutes) {
  if (minutes % 1440 === 0) return plural(minutes / 1440, 'day');
  if (minutes % 60 === 0) return plural(minutes / 60, 'hour');
  return plural(minutes, 'minute');
}

/** "1 day, 1 hour and 15 minutes", largest first. */
export function reminderList(offsets) {
  const labels = [...offsets].sort((a, b) => b - a).map(reminderLabel);
  return labels.length < 3
    ? labels.join(' and ')
    : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
}

/** How long is left, roughly, for speech: "15 minutes", "1 hour", "2 days". */
export function roughTime(ms) {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 90) return plural(minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (hours < 36) return plural(hours, 'hour');
  return plural(Math.round(hours / 24), 'day');
}
