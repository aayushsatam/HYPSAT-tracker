const { Router } = require('express');
const { z } = require('zod');
const { eq } = require('drizzle-orm');
const { db, t, first, withId } = require('../db');
const { requireProjectRole } = require('../middleware/auth');
const { HttpError, parse } = require('../services/http');
const { buildFeed } = require('../services/feed');
const clock = require('../services/clock');
const meetingService = require('../services/workMeetings');
const pdf = require('../services/pdf');
const { updatesSummary } = require('../services/updatesSummary');
const { canView } = require('./projects');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });
const messageSchema = z.strictObject({ text: z.string().trim().min(1).max(2000) });

router.get('/feed', canView, async (req, res) => {
  const isLead = req.membership?.projectRole === 'lead';
  res.json({ items: await buildFeed(req.params.projectId, { isLead }) });
});

// A designed PDF of everything said in Updates so far.
router.get('/updates-summary', canView, async (req, res) => {
  pdf.projectSummary(res, await updatesSummary(req.params.projectId));
});

const teamMeetingSchema = z.strictObject({
  title: z.string().trim().max(200).default(''),
  link: z.string(),
  startsAt: z.string(),
  timezone: z.string(),
  repeat: z.enum(['none', 'daily', 'weekly']),
});

// Only someone who may assign work calls the team together; The name and
// the people come from the project, never from the request.
router.post(
  '/team-meeting',
  requireProjectRole(['lead', 'member']),
  async (req, res) => {
    if (req.user.globalRole !== 'admin' && !req.user.canAssignWork) {
      throw new HttpError(403, 'Only a boss can schedule meetings');
    }
    const asked = parse(teamMeetingSchema, req.body);
    const id = req.params.projectId;
    const project = first(
      await db.select().from(t.projects).where(eq(t.projects.id, id)),
    );
    if (project.status === 'completed') {
      throw new HttpError(409, 'This project is finished');
    }
    const members = await db
      .select()
      .from(t.projectMembers)
      .where(eq(t.projectMembers.projectId, id));
    const others = members
      .map((m) => String(m.userId))
      .filter((userId) => userId !== String(req.user.id));
    if (!others.length) throw new HttpError(400, 'Add people to this project first');
    const input = parse(meetingService.meetingSchema, {
      ...asked,
      title: asked.title || `${project.title} team meeting`.slice(0, 200),
      // A repeating meeting stops at the project's deadline.
      until: asked.repeat === 'none' ? null : project.deadline,
      attendeeIds: others,
    });
    await meetingService.create(req.user, input);
    res.status(201).json({ ok: true });
  },
);

router.post(
  '/messages',
  requireProjectRole(['lead', 'member', 'approver']),
  async (req, res) => {
    const { text } = parse(messageSchema, req.body);
    const [message] = await db
      .insert(t.messages)
      .values({
        projectId: req.params.projectId,
        userId: req.user.id,
        text,
        at: clock.now(),
      })
      .returning();
    res.status(201).json({ message: withId(message) });
  },
);

module.exports = router;
