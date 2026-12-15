const { Router } = require('express');
const { z } = require('zod');
const { asc, desc, eq, ne, or, sql } = require('drizzle-orm');
const { db, t, first, withIds } = require('../db');
const users = require('../services/users');
const { requireAuth } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');
const service = require('../services/workMeetings');
const zoom = require('../services/zoom');
const buddy = require('../services/buddy');
const clock = require('../services/clock');

const router = Router();
router.use(requireAuth);

const same = (a, b) => String(a) === String(b);

function requireBoss(req, res, next) {
  if (req.user.globalRole !== 'admin' && !req.user.canAssignWork) {
    throw new HttpError(403, 'Only a boss can schedule meetings');
  }
  next();
}

/** Only the person who scheduled it may change or cancel a meeting. */
async function requireOrganiser(req, res, next) {
  const { id } = req.params;
  const meeting =
    objectId.safeParse(id).success &&
    first(await db.select().from(t.workMeetings).where(eq(t.workMeetings.id, id)));
  const invited =
    meeting &&
    (same(meeting.organiserId, req.user.id) ||
      meeting.attendeeIds.some((a) => same(a, req.user.id)));
  if (!invited) throw new HttpError(404, 'Meeting not found');
  if (!same(meeting.organiserId, req.user.id)) {
    throw new HttpError(403, 'Only the organiser can do this');
  }
  next();
}

async function present(meetings, viewer) {
  const ids = meetings.flatMap((m) => [m.organiserId, ...m.attendeeIds]);
  const names = await users.namesOf(ids);
  // Still "next" for an hour after it starts, so late joiners find the link.
  const from = new Date(clock.now().getTime() - 3600 * 1000);
  return meetings.map((m) => ({
    ...m,
    _id: m.id,
    organiserName: names.get(String(m.organiserId)),
    attendees: m.attendeeIds.map((id) => ({
      id: String(id),
      name: names.get(String(id)),
    })),
    mine: same(m.organiserId, viewer.id),
    nextAt: service.nextOccurrence(m, from),
  }));
}

router.get('/options', (req, res) => res.json({ zoomEnabled: zoom.isConfigured() }));

router.get('/', async (req, res) => {
  const meetings = withIds(
    await db
      .select()
      .from(t.workMeetings)
      .where(
        or(
          eq(t.workMeetings.organiserId, req.user.id),
          sql`${req.user.id}::uuid = any(${t.workMeetings.attendeeIds})`,
        ),
      )
      .orderBy(desc(t.workMeetings.createdAt))
      .limit(200),
  );
  const list = await present(meetings, req.user);
  list.sort((a, b) => (a.nextAt ?? Infinity) - (b.nextAt ?? Infinity));
  res.json({ meetings: list });
});

const send = async (res, meeting, user, status = 200) =>
  res.status(status).json({ meeting: (await present([meeting], user))[0] });

const buddySchema = z.strictObject({
  text: z.string().max(500),
  // The browser's current wall-clock time, "YYYY-MM-DDTHH:mm".
  now: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  draft: z.record(z.string(), z.unknown()).nullish(),
});

/** Buddy: one turn of the "schedule with Buddy" conversation. */
router.post('/buddy', requireBoss, async (req, res) => {
  const input = parse(buddySchema, req.body);
  const people = await db
    .select({ id: t.users.id, name: t.users.name, email: t.users.email })
    .from(t.users)
    .where(ne(t.users.id, req.user.id))
    .orderBy(asc(t.users.name));
  const draft = { ...buddy.emptyDraft(), ...(input.draft ?? {}) };
  // Only ids of people who exist may stay in the draft.
  draft.attendeeIds = (Array.isArray(draft.attendeeIds) ? draft.attendeeIds : []).filter(
    (id) => people.some((p) => p.id === id),
  );
  const zoomEnabled = zoom.isConfigured();
  res.json({
    ...buddy.step({ text: input.text, draft, people, now: input.now, zoomEnabled }),
    zoomEnabled,
  });
});

router.post('/', requireBoss, async (req, res) => {
  const input = parse(service.meetingSchema, req.body);
  await send(res, await service.create(req.user, input), req.user, 201);
});

router.put('/:id', requireOrganiser, async (req, res) => {
  const input = parse(service.meetingSchema, req.body);
  await send(res, await service.update(req.params.id, input), req.user);
});

router.post('/:id/cancel', requireOrganiser, async (req, res) => {
  await send(res, await service.cancel(req.params.id), req.user);
});

module.exports = router;
