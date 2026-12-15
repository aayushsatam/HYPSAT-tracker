const { z } = require('zod');
const { and, asc, eq, gt, inArray, isNull, sql } = require('drizzle-orm');
const { db, t, withId } = require('../db');
const { HttpError, objectId } = require('./http');
const projectsService = require('./projects');
const clock = require('./clock');

const newActionSchema = z.strictObject({
  title: z.string().trim().min(1).max(300),
  assigneeId: objectId,
  dueDate: z.iso.date(),
});

const OPEN = ['not_started', 'in_progress', 'blocked'];
const STATUSES = ['not_started', 'in_progress', 'blocked', 'done'];

async function assertAssignable(projectId, userId) {
  const ok = await projectsService.findMember(projectId, userId);
  if (!ok) throw new HttpError(400, 'The assignee must be a project member');
}

/** The first scheduled meeting after `after`. */
async function nextMeeting(projectId, after = clock.now()) {
  const [meeting] = await db
    .select()
    .from(t.meetings)
    .where(
      and(
        eq(t.meetings.projectId, projectId),
        eq(t.meetings.status, 'scheduled'),
        gt(t.meetings.scheduledAt, after),
      ),
    )
    .orderBy(asc(t.meetings.scheduledAt))
    .limit(1);
  return withId(meeting ?? null);
}

/**
 * Moves unfinished items off closed meetings onto the next one. Each move is
 * guarded by the item's current meeting, so running it again does nothing.
 */
async function carryOver(projectId) {
  const items = await db
    .select()
    .from(t.actionItems)
    .where(
      and(eq(t.actionItems.projectId, projectId), inArray(t.actionItems.status, OPEN)),
    );
  const meetings = await db
    .select()
    .from(t.meetings)
    .where(eq(t.meetings.projectId, projectId));
  const byId = new Map(meetings.map((m) => [m.id, m]));
  for (const item of items) {
    const from = item.meetingId && byId.get(item.meetingId);
    if (from?.status === 'scheduled') continue;
    // A dropped future meeting hands its items to whatever comes next from now.
    let after = from?.scheduledAt ?? clock.now();
    if (from?.status === 'superseded') after = clock.now();
    const target = await nextMeeting(projectId, after);
    if (!target) continue;
    await db
      .update(t.actionItems)
      .set({
        meetingId: target.id,
        carriedFromMeetingId: item.meetingId,
        meetingIds: sql`case when ${target.id}::uuid = any(${t.actionItems.meetingIds})
          then ${t.actionItems.meetingIds}
          else array_append(${t.actionItems.meetingIds}, ${target.id}::uuid) end`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(t.actionItems.id, item.id),
          item.meetingId
            ? eq(t.actionItems.meetingId, item.meetingId)
            : isNull(t.actionItems.meetingId),
          inArray(t.actionItems.status, OPEN),
        ),
      );
  }
}

module.exports = { STATUSES, newActionSchema, assertAssignable, nextMeeting, carryOver };
