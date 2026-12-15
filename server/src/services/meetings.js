const { and, desc, eq, gt, isNull, lt, ne } = require('drizzle-orm');
const { db, t } = require('../db');
const { DAY_MS, localDate } = require('./dates');
const actions = require('./actions');
const clock = require('./clock');

const MISSED_AFTER_MS = 2 * DAY_MS;
const MAX_MEETINGS = 520;

/**
 * Every 7 days from the last signature, while the meeting's local date is on or
 * before the deadline. Spacing is exactly 7 x 24h in UTC.
 */
function weeklyDates(signedAt, deadline, timeZone) {
  const dates = [];
  for (let week = 1; week <= MAX_MEETINGS; week += 1) {
    const date = new Date(signedAt.getTime() + week * 7 * DAY_MS);
    if (localDate(date, timeZone) > deadline) break;
    dates.push(date);
  }
  return dates;
}

/** Drops future meetings of older revisions (or all, when `before` is omitted). */
async function supersedeFuture(projectId, beforeRevision) {
  await db
    .update(t.meetings)
    .set({ status: 'superseded', updatedAt: new Date() })
    .where(
      and(
        eq(t.meetings.projectId, projectId),
        eq(t.meetings.status, 'scheduled'),
        gt(t.meetings.scheduledAt, clock.now()),
        beforeRevision ? lt(t.meetings.revision, beforeRevision) : undefined,
      ),
    );
}

/** Idempotent: each (project, revision, sequence) is inserted at most once. */
async function generateMeetings(project) {
  const { id: projectId, revision, activatedAt, deadline, timezone } = project;
  await supersedeFuture(projectId, revision);
  const [last] = await db
    .select()
    .from(t.meetings)
    .where(
      and(
        eq(t.meetings.projectId, projectId),
        lt(t.meetings.revision, revision),
        ne(t.meetings.status, 'superseded'),
      ),
    )
    .orderBy(desc(t.meetings.weekNumber))
    .limit(1);
  const offset = last?.weekNumber ?? 0;
  const dates = weeklyDates(activatedAt, deadline, timezone);
  if (dates.length) {
    await db
      .insert(t.meetings)
      .values(
        dates.map((scheduledAt, i) => ({
          projectId,
          revision,
          sequence: i + 1,
          scheduledAt,
          weekNumber: offset + i + 1,
        })),
      )
      .onConflictDoNothing();
  }
  // An amendment may have landed while we were writing.
  const [still] = await db
    .select({ id: t.projects.id })
    .from(t.projects)
    .where(
      and(
        eq(t.projects.id, projectId),
        eq(t.projects.revision, revision),
        eq(t.projects.status, 'active'),
      ),
    );
  if (!still) {
    await db
      .update(t.meetings)
      .set({ status: 'superseded', updatedAt: new Date() })
      .where(
        and(
          eq(t.meetings.projectId, projectId),
          eq(t.meetings.revision, revision),
          eq(t.meetings.status, 'scheduled'),
        ),
      );
  }
  await actions.carryOver(projectId);
}

/**
 * Marks meetings with no minutes 48h after their time as missed. The status
 * guard makes a re-run a no-op.
 */
async function sweepMissed() {
  const changed = await db
    .update(t.meetings)
    .set({ status: 'missed', updatedAt: new Date() })
    .where(
      and(
        eq(t.meetings.status, 'scheduled'),
        isNull(t.meetings.minutesSubmittedAt),
        lt(t.meetings.scheduledAt, new Date(clock.now().getTime() - MISSED_AFTER_MS)),
      ),
    )
    .returning({ projectId: t.meetings.projectId });
  for (const id of new Set(changed.map((m) => m.projectId))) await actions.carryOver(id);
  return changed.length;
}

module.exports = { weeklyDates, generateMeetings, supersedeFuture, sweepMissed };
