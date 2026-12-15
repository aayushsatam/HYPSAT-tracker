const { Router } = require('express');
const { z } = require('zod');
const { and, asc, eq, inArray, ne, sql } = require('drizzle-orm');
const { db, t, first, withId, withIds } = require('../db');
const { findProject } = require('../services/projectStore');
const { requireProjectRole } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');
const { localDate } = require('../services/dates');
const { withProjectLock } = require('../services/projectLock');
const actions = require('../services/actions');
const projectService = require('../services/projects');
const meetingService = require('../services/meetings');
const clock = require('../services/clock');
const { present, canView, leadOnly } = require('./projects');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });

const projectIsActive = async (projectId) =>
  (
    await db
      .select({ id: t.projects.id })
      .from(t.projects)
      .where(and(eq(t.projects.id, projectId), eq(t.projects.status, 'active')))
  ).length > 0;

/** Loads the meeting and checks it belongs to the authorised project. */
async function loadMeeting(req, res, next) {
  const { meetingId, projectId } = req.params;
  const meeting =
    objectId.safeParse(meetingId).success &&
    first(
      await db
        .select()
        .from(t.meetings)
        .where(and(eq(t.meetings.id, meetingId), eq(t.meetings.projectId, projectId))),
    );
  if (!meeting) throw new HttpError(404, 'Meeting not found');
  req.meeting = meeting;
  next();
}

router.post('/complete', leadOnly, async (req, res) => {
  const { projectId } = req.params;
  const updated = await withProjectLock(projectId, ['active'], async () => {
    const [project] = await db
      .update(t.projects)
      .set({ status: 'completed', updatedAt: new Date() })
      .where(and(eq(t.projects.id, projectId), eq(t.projects.status, 'active')))
      .returning();
    await meetingService.supersedeFuture(projectId);
    return project;
  });
  res.json({ project: present(withId(updated)) });
});

router.get('/meetings', canView, async (req, res) => {
  const meetings = await db
    .select()
    .from(t.meetings)
    .where(
      and(
        eq(t.meetings.projectId, req.params.projectId),
        ne(t.meetings.status, 'superseded'),
      ),
    )
    .orderBy(asc(t.meetings.scheduledAt));
  res.json({ meetings: withIds(meetings) });
});

router.get('/meetings/:meetingId', canView, loadMeeting, async (req, res) => {
  const [checkins, actionItems] = await Promise.all([
    db
      .select({ checkin: t.weeklyCheckins, name: t.users.name })
      .from(t.weeklyCheckins)
      .innerJoin(t.users, eq(t.users.id, t.weeklyCheckins.userId))
      .where(eq(t.weeklyCheckins.meetingId, req.meeting.id)),
    db
      .select({ item: t.actionItems, name: t.users.name })
      .from(t.actionItems)
      .innerJoin(t.users, eq(t.users.id, t.actionItems.assigneeId))
      .where(sql`${req.meeting.id}::uuid = any(${t.actionItems.meetingIds})`)
      .orderBy(asc(t.actionItems.dueDate)),
  ]);
  res.json({
    meeting: req.meeting,
    checkins: checkins.map(({ checkin, name }) => ({
      ...withId(checkin),
      userId: { _id: checkin.userId, id: checkin.userId, name },
    })),
    actionItems: actionItems.map(({ item, name }) => ({
      ...withId(item),
      assigneeId: { _id: item.assigneeId, id: item.assigneeId, name },
    })),
  });
});

const meetingUpdate = z.strictObject({
  scheduledAt: z.iso.datetime({ offset: true }).optional(),
  status: z.literal('cancelled').optional(),
  scribeId: objectId.nullable().optional(),
});

router.patch('/meetings/:meetingId', leadOnly, loadMeeting, async (req, res) => {
  const input = parse(meetingUpdate, req.body);
  const { projectId } = req.params;
  if (input.scribeId) await actions.assertAssignable(projectId, input.scribeId);
  if (input.scheduledAt) {
    const project = await findProject(projectId);
    const when = new Date(input.scheduledAt);
    if (when <= clock.now() || localDate(when, project.timezone) > project.deadline) {
      throw new HttpError(400, 'Pick a future time on or before the deadline');
    }
  }
  // Rescheduling and cancelling need a scheduled meeting; a scribe can also be
  // set on a past meeting that still has no minutes.
  const changesSchedule = input.scheduledAt || input.status;
  const set = { ...input, updatedAt: new Date() };
  if (input.scheduledAt) set.scheduledAt = new Date(input.scheduledAt);
  const meeting = first(
    await db
      .update(t.meetings)
      .set(set)
      .where(
        and(
          eq(t.meetings.id, req.meeting.id),
          inArray(
            t.meetings.status,
            changesSchedule ? ['scheduled'] : ['scheduled', 'missed'],
          ),
        ),
      )
      .returning(),
  );
  if (!meeting) throw new HttpError(409, 'This meeting can no longer be changed');
  await actions.carryOver(projectId);
  res.json({ meeting });
});

const checkinSchema = z
  .strictObject({
    done: z.string().max(5000).default(''),
    blocked: z.string().max(5000).default(''),
    next: z.string().max(5000).default(''),
  })
  .refine((c) => c.done.trim() || c.blocked.trim() || c.next.trim(), 'Empty check-in');

router.put(
  '/meetings/:meetingId/checkins/:userId',
  requireProjectRole(['lead', 'member']),
  loadMeeting,
  async (req, res) => {
    if (req.params.userId !== String(req.user.id)) {
      throw new HttpError(403, 'You can only submit your own check-in');
    }
    const input = parse(checkinSchema, req.body);
    const open =
      req.meeting.status === 'scheduled' && (await projectIsActive(req.params.projectId));
    if (!open) throw new HttpError(409, 'Check-ins are closed for this meeting');
    const values = {
      ...input,
      projectId: req.params.projectId,
      submittedAt: clock.now(),
    };
    const [checkin] = await db
      .insert(t.weeklyCheckins)
      .values({ meetingId: req.meeting.id, userId: req.user.id, ...values })
      .onConflictDoUpdate({
        target: [t.weeklyCheckins.meetingId, t.weeklyCheckins.userId],
        set: { ...values, updatedAt: new Date() },
      })
      .returning();
    res.json({ checkin: withId(checkin) });
  },
);

router.get('/actions', canView, async (req, res) => {
  const rows = await db
    .select({ item: t.actionItems, name: t.users.name })
    .from(t.actionItems)
    .innerJoin(t.users, eq(t.users.id, t.actionItems.assigneeId))
    .where(eq(t.actionItems.projectId, req.params.projectId))
    .orderBy(asc(t.actionItems.dueDate));
  res.json({
    actionItems: rows.map(({ item, name }) => ({
      ...withId(item),
      assigneeId: { _id: item.assigneeId, id: item.assigneeId, name },
    })),
  });
});

router.post('/actions', requireProjectRole(['lead', 'member']), async (req, res) => {
  const input = parse(actions.newActionSchema, req.body);
  const { projectId } = req.params;
  if (!(await projectIsActive(projectId))) {
    throw new HttpError(409, 'The project is not active');
  }
  await actions.assertAssignable(projectId, input.assigneeId);
  const next = await actions.nextMeeting(projectId);
  const [actionItem] = await db
    .insert(t.actionItems)
    .values({
      ...input,
      projectId,
      meetingId: next?.id ?? null,
      meetingIds: next ? [next.id] : [],
      createdBy: req.user.id,
      assignedAt: clock.now(),
    })
    .returning();
  res.status(201).json({ actionItem: withId(actionItem) });
});

router.patch(
  '/actions/:actionId',
  requireProjectRole(projectService.PROJECT_ROLES),
  async (req, res) => {
    const input = parse(z.strictObject({ status: z.enum(actions.STATUSES) }), req.body);
    const actionId = parse(objectId, req.params.actionId);
    const { projectId } = req.params;
    const item = first(
      await db
        .select()
        .from(t.actionItems)
        .where(
          and(eq(t.actionItems.id, actionId), eq(t.actionItems.projectId, projectId)),
        ),
    );
    if (!item) throw new HttpError(404, 'Action item not found');
    const own = String(item.assigneeId) === String(req.user.id);
    if (!own && req.membership.projectRole !== 'lead') {
      throw new HttpError(403, 'Only the assignee or the boss can update this item');
    }
    const [completed] = await db
      .select({ id: t.projects.id })
      .from(t.projects)
      .where(and(eq(t.projects.id, projectId), eq(t.projects.status, 'completed')));
    if (completed) throw new HttpError(409, 'The project is completed');
    const set = { status: input.status, updatedAt: new Date() };
    if (item.status !== input.status) {
      set.completedAt = input.status === 'done' ? clock.now() : null;
    }
    const [saved] = await db
      .update(t.actionItems)
      .set(set)
      .where(eq(t.actionItems.id, item.id))
      .returning();
    await actions.carryOver(projectId);
    res.json({ actionItem: withId(saved) });
  },
);

module.exports = router;
module.exports.loadMeeting = loadMeeting;
