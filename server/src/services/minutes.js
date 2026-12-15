const { z } = require('zod');
const { and, eq, inArray, isNull, lte, sql } = require('drizzle-orm');
const { db, t, withId } = require('../db');
const actions = require('./actions');
const audit = require('./audit');
const { HttpError } = require('./http');
const clock = require('./clock');

const minutesSchema = z.strictObject({
  content: z.string().trim().min(1).max(20000),
  decisions: z.array(z.string().trim().min(1).max(1000)).max(50).default([]),
  actionItems: z.array(actions.newActionSchema).max(50).default([]),
});
const addendumSchema = z.strictObject({ text: z.string().trim().min(1).max(10000) });

function canWrite(meeting, membership) {
  return (
    membership.projectRole === 'lead' ||
    String(meeting.scribeId) === String(membership.userId)
  );
}

async function submitMinutes(meeting, user, input) {
  const { projectId } = meeting;
  for (const item of input.actionItems) {
    await actions.assertAssignable(projectId, item.assigneeId);
  }
  const submittedAt = clock.now();
  const next = await actions.nextMeeting(projectId, meeting.scheduledAt);
  // One transaction: only one submission can win the claim on the meeting, and
  // if anything after it fails, the claim is undone with it.
  const minutes = await db.transaction(async (tx) => {
    const claimed = await tx
      .update(t.meetings)
      .set({
        status: 'completed',
        minutesSubmittedAt: submittedAt,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(t.meetings.id, meeting.id),
          inArray(t.meetings.status, ['scheduled', 'missed']),
          isNull(t.meetings.minutesSubmittedAt),
          lte(t.meetings.scheduledAt, submittedAt),
        ),
      )
      .returning({ id: t.meetings.id });
    if (!claimed.length) {
      throw new HttpError(
        409,
        meeting.scheduledAt > submittedAt
          ? 'Minutes open once the meeting has started'
          : 'Minutes were already submitted or the meeting is not open',
      );
    }
    const [row] = await tx
      .insert(t.meetingMinutes)
      .values({
        projectId,
        meetingId: meeting.id,
        content: input.content,
        decisions: input.decisions,
        writtenBy: user.id,
        submittedAt,
      })
      .returning();
    if (!input.actionItems.length) return row;
    const created = await tx
      .insert(t.actionItems)
      .values(
        input.actionItems.map((item, i) => ({
          ...item,
          projectId,
          meetingId: next?.id ?? null,
          meetingIds: next ? [next.id] : [],
          sourceKey: `minutes:${meeting.id}:${i}`,
          createdBy: user.id,
          assignedAt: submittedAt,
        })),
      )
      .returning({ id: t.actionItems.id });
    const [linked] = await tx
      .update(t.meetingMinutes)
      .set({ actionItems: created.map((c) => c.id) })
      .where(eq(t.meetingMinutes.id, row.id))
      .returning();
    return linked;
  });
  await actions.carryOver(projectId);
  await audit.record(user.id, 'minutes.lock', projectId, minutes.id);
  return withId(minutes);
}

async function addAddendum(meeting, user, text) {
  const entry = { text, writtenBy: user.id, at: clock.now() };
  const [minutes] = await db
    .update(t.meetingMinutes)
    .set({
      addenda: sql`${t.meetingMinutes.addenda} || ${JSON.stringify([entry])}::jsonb`,
      updatedAt: new Date(),
    })
    .where(
      and(eq(t.meetingMinutes.meetingId, meeting.id), eq(t.meetingMinutes.locked, true)),
    )
    .returning();
  if (!minutes) throw new HttpError(404, 'No minutes to add to');
  await audit.record(user.id, 'minutes.addendum', meeting.projectId, minutes.id);
  return withId(minutes);
}

module.exports = {
  minutesSchema,
  addendumSchema,
  canWrite,
  submitMinutes,
  addAddendum,
};
