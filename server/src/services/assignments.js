// A signed record of assigned work. The boss describes it and sets the finish
// date (agreed offline in a meeting); the employee signs, which starts the work.
// Each step is one guarded update to one document, and signatures, updates and
// history are only appended to.
const { createHash } = require('node:crypto');
const { z } = require('zod');
const { randomUUID } = require('node:crypto');
const { and, eq, sql } = require('drizzle-orm');
const { db, t, first, withId } = require('../db');
const users = require('./users');
const { notify } = require('./notify');
const { calculatePoints } = require('./points');
const { HttpError } = require('./http');
const { localDate, isTimeZone } = require('./dates');
const clock = require('./clock');

const text = (max) => z.string().trim().min(1).max(max);
const optionalText = z.string().trim().max(5000).default('');
const hashField = z.string().length(64);

const termsShape = {
  title: text(200),
  details: optionalText,
  doneMeans: text(5000),
  // The finish date the boss sets.
  neededBy: z.iso.date('Choose the finish date'),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
};

const schemas = {
  create: z.strictObject({
    ...termsShape,
    employeeId: z.uuid('Choose an employee'),
    timezone: z.string().refine(isTimeZone, 'Unknown time zone'),
  }),
  sign: z.strictObject({
    // Hash of the task wording and date the employee had on screen.
    termsHash: hashField,
    note: optionalText,
    signatureType: z.enum(['drawn', 'typed']),
    signature: z.string().trim().min(2).max(500_000),
    agreed: z.literal(true, 'You must tick the agreement box'),
  }),
  update: z.strictObject({ text: text(5000) }),
  submit: z.strictObject({ note: text(5000) }),
  review: z.discriminatedUnion('approve', [
    z.strictObject({ approve: z.literal(true), comment: optionalText }),
    z.strictObject({ approve: z.literal(false), comment: text(5000) }),
  ]),
  revise: z.strictObject(termsShape),
  cancel: z.strictObject({ reason: text(5000) }),
  notice: z.strictObject({ message: text(5000) }),
  reply: z.strictObject({ reply: text(5000) }),
};

const sha256 = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
// Key order is fixed here so the hashes are stable.
const termsOf = (a) => ({
  title: a.title,
  details: a.details,
  doneMeans: a.doneMeans,
  difficulty: a.difficulty,
});
const termsHash = (a) => sha256({ ...termsOf(a), deadline: a.neededBy });

const activeAgreement = (a) =>
  a.agreements.find((g) => g.version === a.activeVersion) ?? null;

/** Lateness is computed from dates, never typed in by anyone. */
function lateness(a, now = clock.now()) {
  const agreement = activeAgreement(a);
  if (!agreement) return { overdue: false, submittedLate: false };
  const after = (date) => localDate(date, a.timezone) > agreement.dueDate;
  return {
    overdue: a.status === 'in_progress' && after(now),
    submittedLate: ['submitted', 'completed'].includes(a.status) && after(a.submittedAt),
  };
}

function requireStatus(a, ...allowed) {
  if (!allowed.includes(a.status)) {
    throw new HttpError(409, 'This is no longer possible. Reload the page.');
  }
}

const entry = (user, what, comment = '') => ({
  at: clock.now(),
  by: user.id,
  byName: user.name,
  text: what,
  comment,
});

// Appends one value to a jsonb list column.
const append = (column, value) => sql`${column} || ${JSON.stringify([value])}::jsonb`;
const APPENDABLE = {
  agreements: t.assignments.agreements,
  updates: t.assignments.updates,
  notices: t.assignments.notices,
};

/** Applies a change only if nobody else changed the record in the meantime. */
async function commit(a, set, user, what, comment, push = {}) {
  const pushes = {};
  for (const [field, value] of Object.entries(push)) {
    pushes[field] = append(APPENDABLE[field], value);
  }
  const saved = first(
    await db
      .update(t.assignments)
      .set({
        ...set,
        ...pushes,
        events: append(t.assignments.events, entry(user, what, comment)),
        rev: sql`${t.assignments.rev} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(t.assignments.id, a.id), eq(t.assignments.rev, a.rev)))
      .returning(),
  );
  if (!saved)
    throw new HttpError(409, 'Someone else just changed this. Reload the page.');
  return saved;
}

function assertNotPast(date, timezone, label) {
  if (date && date < localDate(clock.now(), timezone)) {
    throw new HttpError(400, `${label} cannot be in the past`);
  }
}

async function create(boss, input) {
  const employee = await users.findById(input.employeeId);
  if (!employee) throw new HttpError(404, 'Employee not found');
  if (String(employee.id) === String(boss.id)) {
    throw new HttpError(400, 'You cannot assign work to yourself');
  }
  assertNotPast(input.neededBy, input.timezone, 'The finish date');
  const [row] = await db
    .insert(t.assignments)
    .values({
      ...input,
      bossId: boss.id,
      events: [entry(boss, `assigned this work to ${employee.name}`)],
    })
    .returning();
  const saved = withId(row);
  await notify(
    employee.id,
    `New work: ${saved.title}`,
    `Finish by ${saved.neededBy}. Please read it and sign.`,
  );
  return saved;
}

/** The employee's signature. It starts the work; no approval is needed. */
async function sign(a, user, input, ip) {
  // The last two are only on records made before signing alone started work.
  requireStatus(a, 'awaiting_estimate', 'declined', 'awaiting_approval');
  if (input.termsHash !== termsHash(a)) {
    throw new HttpError(409, 'The task changed. Reload and read it again.');
  }
  if (!a.neededBy || a.neededBy < localDate(clock.now(), a.timezone)) {
    throw new HttpError(409, 'Ask your boss to set a new finish date first.');
  }
  if (
    input.signatureType === 'drawn' &&
    !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(input.signature)
  ) {
    throw new HttpError(400, 'The drawn signature must be a PNG image');
  }
  if (input.signatureType === 'typed' && input.signature.length > 100) {
    throw new HttpError(400, 'The typed name is too long');
  }
  const { note, signatureType, signature } = input;
  const terms = termsOf(a);
  const dueDate = a.neededBy;
  const version = a.agreements.length + 1;
  const saved = await commit(
    a,
    { status: 'in_progress', proposal: null, activeVersion: version },
    user,
    `signed: will finish by ${dueDate}`,
    note,
    {
      agreements: {
        terms,
        dueDate,
        note,
        hash: sha256({ ...terms, dueDate, employeeId: String(a.employeeId) }),
        signatureType,
        signature,
        signedAt: clock.now(),
        ip,
        version,
      },
    },
  );
  await notify(
    a.bossId,
    `Signed: ${a.title}`,
    `${user.name} signed. Finish by ${dueDate}.`,
  );
  return saved;
}

/** A progress note while the work is running. */
function addUpdate(a, user, { text: note }) {
  requireStatus(a, 'in_progress');
  return commit(a, {}, user, 'added a work update', '', {
    updates: { at: clock.now(), text: note },
  });
}

function submit(a, user, { note }) {
  requireStatus(a, 'in_progress');
  const now = clock.now();
  const late = localDate(now, a.timezone) > activeAgreement(a).dueDate;
  return commit(
    a,
    { status: 'submitted', submittedAt: now, proposal: null },
    user,
    late ? 'submitted the work, after the agreed date' : 'submitted the work on time',
    note,
  );
}

function review(a, boss, { approve, comment }) {
  requireStatus(a, 'submitted');
  const points = approve && {
    ...calculatePoints(a),
    awardedAt: clock.now(),
  };
  return commit(
    a,
    approve
      ? { status: 'completed', points }
      : { status: 'in_progress', submittedAt: null },
    boss,
    approve
      ? `approved the finished work: ${points.total} points`
      : 'sent the work back; the agreed date stays the same',
    comment,
  );
}

async function revise(a, boss, input) {
  requireStatus(
    a,
    'awaiting_estimate',
    'declined',
    'awaiting_approval',
    'in_progress',
    'submitted',
  );
  assertNotPast(input.neededBy, a.timezone, 'The finish date');
  const missed = lateness(a).overdue
    ? ` while it was overdue (due ${activeAgreement(a).dueDate})`
    : '';
  const saved = await commit(
    a,
    {
      ...input,
      status: 'awaiting_estimate',
      proposal: null,
      activeVersion: null,
      submittedAt: null,
    },
    boss,
    `changed the task${missed}; a new signature is needed`,
  );
  await notify(a.employeeId, `Task changed: ${saved.title}`, 'Please sign again.');
  return saved;
}

function cancel(a, boss, { reason }) {
  if (['completed', 'cancelled'].includes(a.status)) {
    throw new HttpError(409, 'This work is already closed');
  }
  return commit(
    a,
    { status: 'cancelled', proposal: null },
    boss,
    'cancelled this work',
    reason,
  );
}

async function lateNotice(a, boss, { message }) {
  const { overdue, submittedLate } = lateness(a);
  if (!overdue && !submittedLate) {
    throw new HttpError(409, 'This work is not late against a signed date');
  }
  const saved = await commit(a, {}, boss, 'sent a late notice', message, {
    notices: {
      _id: randomUUID(),
      message,
      sentAt: clock.now(),
      dueDate: activeAgreement(a).dueDate,
      reply: null,
      repliedAt: null,
    },
  });
  await notify(a.employeeId, `Late notice: ${a.title}`, message);
  return saved;
}

async function replyToNotice(a, user, noticeId, { reply }) {
  const index = a.notices.findIndex((n) => String(n._id) === noticeId);
  if (index < 0) throw new HttpError(404, 'Notice not found');
  if (a.notices[index].repliedAt) {
    throw new HttpError(409, 'You already replied to this notice');
  }
  const notices = a.notices.map((n, i) =>
    i === index ? { ...n, reply, repliedAt: clock.now() } : n,
  );
  return commit(
    a,
    { notices },
    user,
    'confirmed seeing the late notice and replied',
    reply,
  );
}

module.exports = {
  schemas,
  termsHash,
  activeAgreement,
  lateness,
  create,
  sign,
  addUpdate,
  submit,
  review,
  revise,
  cancel,
  lateNotice,
  replyToNotice,
};
