const { and, eq, gt, lte } = require('drizzle-orm');
const { db, t, withIds } = require('../db');
const users = require('./users');
const { claimKey, releaseKey } = require('./notify');
const mailer = require('./mailer');
const { DAY_MS, localDate } = require('./dates');
const clock = require('./clock');

/** The unique key is claimed before sending, so re-runs send nothing twice. */
async function sendOnce(key, userId, subject, text) {
  if (!(await claimKey(key))) return 0;
  try {
    const user = await users.findById(userId);
    await mailer.send({ to: user.email, subject, text });
    return 1;
  } catch (err) {
    await releaseKey(key); // retry on the next run
    console.error('Reminder failed:', err.message);
    return 0;
  }
}

/** At most one signature reminder per signer per day. */
async function remindSigners() {
  let sent = 0;
  const pending = withIds(
    await db.select().from(t.projects).where(eq(t.projects.status, 'pending_signatures')),
  );
  for (const p of pending) {
    const day = localDate(clock.now(), p.timezone);
    for (const userId of p.pendingSignerIds) {
      sent += await sendOnce(
        `sign:${p.id}:${p.revision}:${userId}:${day}`,
        userId,
        `Signature needed: ${p.title}`,
        `Please review and sign "${p.title}".`,
      );
    }
  }
  return sent;
}

/**
 * Meeting reminders go to everyone 48h ahead, with a check-in nudge for those
 * who have not submitted: early enough to land before the 24h report draft.
 */
async function remindMeetings() {
  const now = clock.now();
  const meetings = withIds(
    await db
      .select()
      .from(t.meetings)
      .where(
        and(
          eq(t.meetings.status, 'scheduled'),
          gt(t.meetings.scheduledAt, now),
          lte(t.meetings.scheduledAt, new Date(now.getTime() + 2 * DAY_MS)),
        ),
      ),
  );
  let sent = 0;
  for (const m of meetings) {
    const [project] = await db
      .select()
      .from(t.projects)
      .where(and(eq(t.projects.id, m.projectId), eq(t.projects.status, 'active')));
    if (!project) continue;
    const when = m.scheduledAt.toISOString();
    const submitted = new Set(
      (
        await db
          .select()
          .from(t.weeklyCheckins)
          .where(eq(t.weeklyCheckins.meetingId, m.id))
      ).map((c) => String(c.userId)),
    );
    for (const member of await db
      .select()
      .from(t.projectMembers)
      .where(eq(t.projectMembers.projectId, m.projectId))) {
      const id = String(member.userId);
      sent += await sendOnce(
        `meeting:${m.id}:${when}:${id}`,
        id,
        `Upcoming meeting: ${project.title}, week ${m.weekNumber}`,
        `The week ${m.weekNumber} meeting is at ${when}.`,
      );
      if (['lead', 'member'].includes(member.projectRole) && !submitted.has(id)) {
        sent += await sendOnce(
          `checkin:${m.id}:${when}:${id}`,
          id,
          `Check-in missing: ${project.title}, week ${m.weekNumber}`,
          `Please submit your check-in before ${when}.`,
        );
      }
    }
  }
  return sent;
}

module.exports = { remindSigners, remindMeetings };
