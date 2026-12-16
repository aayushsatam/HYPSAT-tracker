const { Router } = require('express');
const { z } = require('zod');
const { scoreboard } = require('../services/points');
const { and, asc, desc, eq, isNull, ne, or, sql } = require('drizzle-orm');
const { db, t, first, withIds } = require('../db');
const users = require('../services/users');
const { requireAuth } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');
const service = require('../services/assignments');
const pdf = require('../services/pdf');
const { onSheet } = require('../services/workDocument');

const router = Router();
router.use(requireAuth);

const isBoss = (user) => user.globalRole === 'admin' || user.canAssignWork;
const same = (a, b) => String(a) === String(b);

function requireBossPermission(req, res, next) {
  if (!isBoss(req.user)) throw new HttpError(403, 'You are not allowed to assign work');
  next();
}

/**
 * Only the two people involved may see a record (admins may read it). `who`
 * limits an action to one of them.
 */
const load =
  (who = 'reader') =>
  async (req, res, next) => {
    const { id } = req.params;
    const a =
      objectId.safeParse(id).success &&
      first(await db.select().from(t.assignments).where(eq(t.assignments.id, id)));
    const boss = a && same(a.bossId, req.user.id);
    const employee = a && same(a.employeeId, req.user.id);
    const admin = req.user.globalRole === 'admin';
    // Do not reveal that a record exists to people who cannot see it.
    if (!a || !(boss || employee || admin)) throw new HttpError(404, 'Not found');
    if ((who === 'boss' && !boss) || (who === 'employee' && !employee)) {
      throw new HttpError(403, `Only the ${who} can do this`);
    }
    req.assignment = a;
    next();
  };

const omitIp = ({ ip, ...rest }) => rest;
// The signature images are only needed on the detail page.
const omitSignature = ({ signature, ...rest }) => rest;
const mine = (user) =>
  or(eq(t.assignments.bossId, user.id), eq(t.assignments.employeeId, user.id));

async function present(list, viewer) {
  const ids = list.flatMap((a) => [a.bossId, a.employeeId]);
  const names = await users.namesOf(ids);
  return list.map((a) => {
    // Network addresses are kept for evidence but not sent to the browser.
    const plain = {
      ...a,
      _id: a.id,
      proposal: a.proposal && omitIp(a.proposal),
      agreements: a.agreements.map(omitIp),
    };
    let myRole = 'admin';
    if (same(a.bossId, viewer.id)) myRole = 'boss';
    if (same(a.employeeId, viewer.id)) myRole = 'employee';
    return {
      ...plain,
      bossName: names.get(String(a.bossId)),
      employeeName: names.get(String(a.employeeId)),
      termsHash: service.termsHash(a),
      myRole,
      ...service.lateness(a),
    };
  });
}

router.get('/', async (req, res) => {
  const rows = await db
    .select()
    .from(t.assignments)
    .where(req.user.globalRole === 'admin' ? undefined : mine(req.user))
    .orderBy(desc(t.assignments.updatedAt))
    .limit(500);
  const list = withIds(rows).map((a) => ({
    ...a,
    proposal: a.proposal && omitSignature(a.proposal),
    agreements: a.agreements.map(omitSignature),
  }));
  res.json({ assignments: await present(list, req.user) });
});

router.get('/people', requireBossPermission, async (req, res) => {
  const everyone = await db
    .select({
      id: t.users.id,
      name: t.users.name,
      email: t.users.email,
      team: t.users.team,
      designation: t.users.designation,
    })
    .from(t.users)
    .where(and(ne(t.users.id, req.user.id), isNull(t.users.deletedAt)))
    .orderBy(asc(t.users.name));
  res.json({ people: everyone });
});

router.post('/', requireBossPermission, async (req, res) => {
  const input = parse(service.schemas.create, req.body);
  const saved = await service.create(req.user, input);
  res.status(201).json({ assignment: (await present([saved], req.user))[0] });
});

const send = async (res, saved, user) =>
  res.json({ assignment: (await present([saved], user))[0] });

// A boss sees the people they gave work to; an employee sees only themselves,
// even one who used to give out work.
router.get('/scores', async (req, res) => {
  const range = parse(
    z.strictObject({ from: z.iso.date().optional(), to: z.iso.date().optional() }),
    req.query,
  );
  const awardedAt = sql`(${t.assignments.points}->>'awardedAt')::timestamptz`;
  let visible; // an admin sees everyone
  if (req.user.globalRole !== 'admin') {
    visible = isBoss(req.user)
      ? mine(req.user)
      : eq(t.assignments.employeeId, req.user.id);
  }
  const records = withIds(
    await db
      .select()
      .from(t.assignments)
      .where(
        and(
          eq(t.assignments.status, 'completed'),
          sql`${t.assignments.points} is not null`,
          visible,
          range.from
            ? sql`${awardedAt} >= ${new Date(`${range.from}T00:00:00Z`)}`
            : undefined,
          range.to
            ? sql`${awardedAt} <= ${new Date(`${range.to}T23:59:59.999Z`)}`
            : undefined,
        ),
      )
      .orderBy(desc(awardedAt)),
  );
  const scores = scoreboard(records);
  const names = await users.namesOf(scores.map((s) => s.employeeId));
  res.json({ scores: scores.map((s) => ({ ...s, name: names.get(s.employeeId) })) });
});

// The combined task sheet for the next meeting. A boss gets the people they gave
// work to (or one of them); an employee gets only their own.
router.get('/sheet', async (req, res) => {
  const query = parse(
    z.object({ employeeId: objectId.optional(), from: z.iso.date().optional() }),
    req.query,
  );
  const found = withIds(
    await db
      .select()
      .from(t.assignments)
      .where(
        and(
          ne(t.assignments.status, 'cancelled'),
          req.user.globalRole === 'admin' ? undefined : mine(req.user),
          query.employeeId ? eq(t.assignments.employeeId, query.employeeId) : undefined,
        ),
      )
      .orderBy(asc(t.assignments.createdAt))
      .limit(500),
  );
  const records = onSheet(await present(found, req.user), query.from);
  if (!records.length) throw new HttpError(404, 'There are no tasks for the sheet');
  pdf.taskSheet(res, records);
});

router.get('/:id', load(), (req, res) => send(res, req.assignment, req.user));

/** POST /:id/<path> by one of the two people, with a validated body. */
function action(path, who, schema, run) {
  router.post(`/:id/${path}`, load(who), async (req, res) => {
    const input = parse(schema, req.body);
    await send(res, await run(req.assignment, req.user, input, req), req.user);
  });
}
const { schemas } = service;
action('sign', 'employee', schemas.sign, (a, u, input, req) =>
  service.sign(a, u, input, req.ip),
);
action('updates', 'employee', schemas.update, service.addUpdate);
action('submit', 'employee', schemas.submit, service.submit);
action('review', 'boss', schemas.review, service.review);
action('revise', 'boss', schemas.revise, service.revise);
action('cancel', 'boss', schemas.cancel, service.cancel);
action('late-notice', 'boss', schemas.notice, service.lateNotice);
action('notices/:noticeId/reply', 'employee', schemas.reply, (a, u, input, req) =>
  service.replyToNotice(a, u, req.params.noticeId, input),
);

router.get('/:id/pdf', load(), async (req, res) => {
  const [record] = await present([req.assignment], req.user);
  pdf.workRecord(res, record);
});

module.exports = router;
