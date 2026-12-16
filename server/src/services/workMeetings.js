const { z } = require('zod');
const { and, count, eq, inArray, isNull } = require('drizzle-orm');
const { db, t, first, withId, withIds } = require('../db');
const { notify } = require('./notify');
const zoom = require('./zoom');
const { HttpError } = require('./http');
const {
  DAY_MS,
  DEFAULT_REMINDERS,
  localDate,
  isTimeZone,
  reminderLabel,
} = require('./dates');
const clock = require('./clock');

const WEEK_MS = 7 * DAY_MS;

const BLOCKED_SCHEMES = ['javascript:', 'data:', 'vbscript:', 'file:', 'blob:'];

/** A pasted link: adds https:// when missing; null when it is not a link at all. */
function readLink(value, ctx) {
  const text = /^[a-z][a-z0-9+.-]*:\/\//i.test(value)
    ? value
    : `https://${value.replace(/^\/+/, '')}`;
  let url;
  try {
    url = new URL(text);
  } catch {
    url = null;
  }
  const web = url && ['http:', 'https:'].includes(url.protocol);
  if (
    !url ||
    BLOCKED_SCHEMES.includes(url.protocol) ||
    (web && !url.hostname.includes('.') && url.hostname !== 'localhost')
  ) {
    ctx.addIssue({ code: 'custom', message: 'That does not look like a link' });
    return z.NEVER;
  }
  return text;
}

const meetingFields = z.strictObject({
  createZoom: z.boolean().default(false),
  // A meeting with no link, such as one in a room.
  noLink: z.boolean().default(false),
  // Minutes before the start to remind everyone; leave out for a day and an hour.
  reminders: z.array(z.number().int().min(1).max(10080)).min(1).max(8).optional(),
  title: z.string().trim().min(1).max(200),
  // Any app or website link. Only schemes that could run script are refused.
  link: z.string().trim().max(1000).transform(readLink).optional(),
  notes: z.string().trim().max(2000).default(''),
  startsAt: z.iso.datetime({ offset: true }),
  timezone: z.string().refine(isTimeZone, 'Unknown time zone'),
  repeat: z.enum(['none', 'daily', 'weekly']),
  until: z.iso.date().nullable().default(null),
  attendeeIds: z.array(z.uuid()).min(1, 'Choose at least one person').max(100),
});
const meetingSchema = meetingFields.refine((m) => m.createZoom || m.noLink || m.link, {
  path: ['link'],
  message: 'Paste the meeting link',
});

/**
 * The next time the meeting happens at or after `from`, or null. Weekly meetings
 * are exactly 7 x 24h apart, so a daylight-saving change can shift the hour.
 */
function nextOccurrence(meeting, from) {
  if (meeting.status === 'cancelled') return null;
  const start = meeting.startsAt.getTime();
  if (meeting.repeat === 'none') return start >= from.getTime() ? meeting.startsAt : null;
  const step = meeting.repeat === 'daily' ? DAY_MS : WEEK_MS;
  const steps = Math.max(0, Math.ceil((from.getTime() - start) / step));
  const next = new Date(start + steps * step);
  if (meeting.until && localDate(next, meeting.timezone) > meeting.until) return null;
  return next;
}

const everyone = (m) => [...new Set([m.organiserId, ...m.attendeeIds].map(String))];

function describe(meeting, when) {
  const time = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: meeting.timezone,
  }).format(when);
  return `${time} (${meeting.timezone})${meeting.link ? `\nJoin: ${meeting.link}` : ''}`;
}

async function tellEveryone(meeting, subject, text) {
  for (const id of everyone(meeting)) await notify(id, subject, text);
}

async function checkInput(input) {
  const wanted = [...new Set(input.attendeeIds)];
  const [{ found }] = await db
    .select({ found: count() })
    .from(t.users)
    .where(and(inArray(t.users.id, wanted), isNull(t.users.deletedAt)));
  if (found !== wanted.length) {
    throw new HttpError(404, 'One of those people was not found');
  }
  const startsAt = new Date(input.startsAt);
  if (startsAt <= clock.now()) throw new HttpError(400, 'Pick a time in the future');
  if (
    input.repeat !== 'none' &&
    input.until &&
    input.until < localDate(startsAt, input.timezone)
  ) {
    throw new HttpError(400, 'The last day is before the first meeting');
  }
  return {
    ...input,
    startsAt,
    until: input.repeat === 'none' ? null : input.until,
  };
}

const weekly = (m) =>
  m.repeat === 'none' ? '' : `Repeats every ${m.repeat === 'daily' ? 'day' : 'week'}.\n`;

async function create(organiser, input) {
  const { createZoom, noLink, reminders, ...details } = await checkInput(input);
  details.link ??= '';
  details.reminderOffsets = [...new Set(reminders ?? DEFAULT_REMINDERS)].sort(
    (a, b) => b - a,
  );
  let zoomMeeting = null;
  if (createZoom) {
    if (!zoom.isConfigured()) throw new HttpError(400, 'Zoom is not connected yet');
    zoomMeeting = await zoom.createMeeting(details);
  }
  let meeting;
  try {
    const [row] = await db
      .insert(t.workMeetings)
      .values({
        ...details,
        ...(zoomMeeting && {
          link: zoomMeeting.joinUrl,
          zoomMeetingId: String(zoomMeeting.id),
        }),
        organiserId: organiser.id,
      })
      .returning();
    meeting = withId(row);
  } catch (err) {
    if (zoomMeeting) await zoom.deleteMeeting(zoomMeeting.id).catch(() => {});
    throw err;
  }
  await tellEveryone(
    meeting,
    `Meeting scheduled: ${meeting.title}`,
    `${weekly(meeting)}${describe(meeting, meeting.startsAt)}`,
  );
  return meeting;
}

async function update(id, input) {
  const { createZoom, noLink, reminders, ...details } = await checkInput(input);
  details.link ??= '';
  // Changing a meeting without naming reminders keeps the ones it has.
  if (reminders) details.reminderOffsets = [...new Set(reminders)].sort((a, b) => b - a);
  const current = first(
    await db
      .select()
      .from(t.workMeetings)
      .where(and(eq(t.workMeetings.id, id), eq(t.workMeetings.status, 'active'))),
  );
  if (!current) throw new HttpError(409, 'This meeting is cancelled');
  if (current.zoomMeetingId) {
    // Zoom first: if it refuses, nothing here changes.
    await zoom.updateMeeting(current.zoomMeetingId, details);
    details.link = current.link;
  } else if (createZoom) {
    throw new HttpError(400, 'Schedule a new meeting to create it in Zoom');
  }
  const meeting = first(
    await db
      .update(t.workMeetings)
      .set({ ...details, updatedAt: new Date() })
      .where(and(eq(t.workMeetings.id, id), eq(t.workMeetings.status, 'active')))
      .returning(),
  );
  if (!meeting) throw new HttpError(409, 'This meeting is cancelled');
  await tellEveryone(
    meeting,
    `Meeting changed: ${meeting.title}`,
    `${weekly(meeting)}${describe(meeting, meeting.startsAt)}`,
  );
  return meeting;
}

async function cancel(id) {
  const meeting = first(
    await db
      .update(t.workMeetings)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(and(eq(t.workMeetings.id, id), eq(t.workMeetings.status, 'active')))
      .returning(),
  );
  if (!meeting) throw new HttpError(409, 'This meeting is already cancelled');
  if (meeting.zoomMeetingId) {
    await zoom.deleteMeeting(meeting.zoomMeetingId).catch(() => {
      console.error('Cancelled here, but delete the meeting in Zoom by hand.');
    });
  }
  await tellEveryone(
    meeting,
    `Meeting cancelled: ${meeting.title}`,
    'It will not take place.',
  );
  return meeting;
}

/**
 * Job: reminds the organiser and attendees before each meeting, at the times the
 * meeting asks for (a day and an hour by default). Each reminder has a window:
 * the reminder for 60 minutes covers the last hour, the one for 15 covers the
 * last quarter hour, and so on. Safe to re-run: each person gets each reminder
 * once per channel, and a missed run is made up for as soon as the next one runs.
 */
async function remindDueMeetings() {
  const now = clock.now();
  let sent = 0;
  const active = withIds(
    await db.select().from(t.workMeetings).where(eq(t.workMeetings.status, 'active')),
  );
  for (const meeting of active) {
    const when = nextOccurrence(meeting, now);
    if (!when) continue;
    const awayMinutes = (when - now) / 60_000;
    const offsets = [...(meeting.reminderOffsets ?? DEFAULT_REMINDERS)].sort(
      (a, b) => a - b,
    );
    let smaller = 0;
    for (const offset of offsets) {
      const due = awayMinutes <= offset && awayMinutes > smaller;
      smaller = offset;
      if (!due) continue;
      // The first two keep the names they had before reminders could be chosen.
      const kind = { 60: '1h', 1440: '24h' }[offset] ?? `${offset}m`;
      const lead = `in about ${reminderLabel(offset)}`;
      for (const id of everyone(meeting)) {
        sent += await notify(
          id,
          `Reminder: ${meeting.title} is ${lead}`,
          `${offset <= 180 ? 'Please join on time.\n' : ''}${describe(meeting, when)}`,
          { onceKey: `meet:${meeting.id}:${when.toISOString()}:${kind}` },
        );
      }
    }
  }
  return sent;
}

module.exports = {
  meetingSchema,
  nextOccurrence,
  create,
  update,
  cancel,
  remindDueMeetings,
};
