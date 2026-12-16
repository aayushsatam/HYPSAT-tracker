// The boss's employee directory. A new employee gets a set-password link, or a
// temporary password from the boss that they must replace at first sign-in. Once
// they have their own password, the boss can never change it, so the boss cannot
// sign work as them.
const { createHash, randomBytes } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const config = require('../config');
const { and, asc, eq, isNull, ne, or, sql } = require('drizzle-orm');
const { db, t, first, isUniqueViolation } = require('../db');
const mailer = require('./mailer');
const whatsapp = require('./whatsapp');
const { HttpError } = require('./http');
const clock = require('./clock');
const { TEAMS } = require('./teams');

const INVITE_HOURS = 72;

// International format, e.g. +919999999999
const phone = z.union([
  z.literal(''),
  z.string().regex(/^\+[1-9]\d{7,14}$/, 'Use the form +919999999999'),
]);
const details = {
  name: z.string().trim().min(1).max(100),
  phone,
  whatsappOptIn: z.boolean(),
  // Teams are no longer asked for; older records keep whatever they had.
  team: z.enum(TEAMS).optional().default(''),
  designation: z.string().trim().min(1, 'Enter a designation').max(60),
};
const consentRule = [
  (c) => !c.whatsappOptIn || c.phone,
  'Add a phone number to use WhatsApp',
];
// bcrypt only reads the first 72 bytes of a password.
const temporary = z.string().min(8, 'Use at least 8 characters').max(72);
const addSchema = z
  .strictObject({
    ...details,
    email: z.email().transform((v) => v.toLowerCase()),
    password: temporary.optional(),
  })
  .refine(...consentRule);
const passwordSchema = z.strictObject({ password: temporary });
const editSchema = z.strictObject(details).refine(...consentRule);

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

function newInvite() {
  const token = randomBytes(32).toString('base64url');
  return {
    token,
    invite: {
      tokenHash: hashToken(token),
      expiresAt: new Date(clock.now().getTime() + INVITE_HOURS * 3600 * 1000),
    },
  };
}

/** Which real channels exist for this person right now. */
function channelsFor(user) {
  const list = [];
  if (config.SMTP_HOST && !user.email.endsWith('.test')) {
    list.push(['email', (s, t) => mailer.send({ to: user.email, subject: s, text: t })]);
  }
  if (whatsapp.isConfigured() && user.whatsappOptIn && user.phone) {
    list.push([
      'WhatsApp',
      (s, t) => whatsapp.send({ to: user.phone, message: `${s}\n${t}` }),
    ]);
  }
  return list;
}

/** Sends now and says honestly which channels accepted or failed. */
async function deliver(user, subject, text) {
  const sent = [];
  const failed = [];
  for (const [name, send] of channelsFor(user)) {
    try {
      await send(subject, text);
      sent.push(name);
    } catch (err) {
      console.error(`${name} message failed:`, err.message);
      failed.push(name);
    }
  }
  return { sent, failed };
}

/**
 * Sends the set-password link to the employee. The boss is given the link only
 * when nothing could deliver it, to pass on by hand.
 */
async function sendInvite(user, token) {
  // In the fragment, so the token never reaches server logs.
  const link = `${config.CLIENT_ORIGIN}/invite#${token}`;
  const result = await deliver(
    user,
    'Set your Project Tracker password',
    `Hello ${user.name}, open this link to set your password. It works once, for ${INVITE_HOURS} hours: ${link}`,
  );
  return { ...result, link: result.sent.length ? null : link };
}

/** True until the person has a password only they know. */
const isWaiting = (u) => Boolean(u.invite?.tokenHash || u.mustChangePassword);
const STILL_WAITING = or(
  sql`${t.users.invite}->>'tokenHash' is not null`,
  eq(t.users.mustChangePassword, true),
);
// Nobody knows this value: signing in with it is impossible.
const unusableHash = () => bcrypt.hash(randomBytes(32).toString('base64'), 12);

const present = (u) => ({
  id: String(u.id),
  name: u.name,
  email: u.email,
  phone: u.phone,
  team: u.team,
  designation: u.designation,
  whatsappOptIn: u.whatsappOptIn,
  whatsappOptedOut: u.whatsappOptedOut,
  waiting: isWaiting(u),
  temporary: Boolean(u.mustChangePassword),
});

/** A boss manages the people they added; an admin manages everyone else. */
const scopeFor = (boss) =>
  boss.globalRole === 'admin'
    ? and(
        ne(t.users.id, boss.id),
        eq(t.users.globalRole, 'user'),
        isNull(t.users.deletedAt),
      )
    : and(eq(t.users.addedBy, boss.id), isNull(t.users.deletedAt));

async function list(boss) {
  const rows = await db
    .select()
    .from(t.users)
    .where(scopeFor(boss))
    .orderBy(asc(t.users.name));
  return rows.map(present);
}

async function find(boss, id) {
  const user = first(
    await db
      .select()
      .from(t.users)
      .where(and(scopeFor(boss), eq(t.users.id, id))),
  );
  if (!user) throw new HttpError(404, 'Employee not found');
  return user;
}

async function add(boss, input) {
  const { password, ...person } = input;
  const { token, invite } = newInvite();
  let user;
  try {
    [user] = await db
      .insert(t.users)
      .values({
        ...person,
        passwordHash: password ? await bcrypt.hash(password, 12) : await unusableHash(),
        mustChangePassword: Boolean(password),
        invite: password ? null : invite,
        addedBy: boss.id,
      })
      .returning();
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new HttpError(409, 'Someone with that email already has an account');
    }
    throw err;
  }
  return {
    employee: present(user),
    invitation: password ? await sendWelcome(user) : await sendInvite(user, token),
  };
}

/** Says where to sign in. The temporary password is never put in a message. */
async function sendWelcome(user) {
  const address = `${config.CLIENT_ORIGIN}/employee/login`;
  const result = await deliver(
    user,
    'Your Project Tracker account',
    `Hello ${user.name}, sign in at ${address} with your email ${user.email}. Your boss will give you a temporary password, and you will then choose your own.`,
  );
  return { ...result, temporary: true, email: user.email, address };
}

/** Only until they have their own password: never a reset of that one. */
async function setTemporaryPassword(boss, id, password) {
  await find(boss, id);
  const user = first(
    await db
      .update(t.users)
      .set({
        passwordHash: await bcrypt.hash(password, 12),
        mustChangePassword: true,
        invite: null,
        sessionVersion: sql`${t.users.sessionVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(t.users.id, id), STILL_WAITING))
      .returning(),
  );
  if (!user) throw new HttpError(409, 'This person already set their own password');
  return present(user);
}

async function edit(boss, id, input) {
  const user = await find(boss, id);
  // A person's own "no" to WhatsApp cannot be overridden by someone else.
  if (input.whatsappOptIn && user.whatsappOptedOut) {
    throw new HttpError(
      409,
      'This person turned WhatsApp off. Only they can turn it back on.',
    );
  }
  const [saved] = await db
    .update(t.users)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(t.users.id, user.id))
    .returning();
  return present(saved);
}

/** Only for people who have not set a password yet: never a password reset. */
async function reinvite(boss, id) {
  await find(boss, id);
  const { token, invite } = newInvite();
  // A new link also cancels any temporary password.
  const user = first(
    await db
      .update(t.users)
      .set({
        invite,
        passwordHash: await unusableHash(),
        mustChangePassword: false,
        sessionVersion: sql`${t.users.sessionVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(t.users.id, id), STILL_WAITING))
      .returning(),
  );
  if (!user) throw new HttpError(409, 'This person already set their password');
  return sendInvite(user, token);
}

async function testMessage(boss, id) {
  const user = await find(boss, id);
  return deliver(user, 'Project Tracker test', 'Your messages are working.');
}

async function remove(boss, id) {
  const user = await find(boss, id);
  const has = async (query) => (await query.limit(1)).length > 0;
  const used =
    (await has(
      db
        .select({ id: t.assignments.id })
        .from(t.assignments)
        .where(or(eq(t.assignments.employeeId, id), eq(t.assignments.bossId, id))),
    )) ||
    (await has(
      db
        .select({ id: t.workMeetings.id })
        .from(t.workMeetings)
        .where(
          or(
            eq(t.workMeetings.organiserId, id),
            sql`${id}::uuid = any(${t.workMeetings.attendeeIds})`,
          ),
        ),
    )) ||
    (await has(
      db
        .select({ id: t.projectMembers.id })
        .from(t.projectMembers)
        .where(eq(t.projectMembers.userId, id)),
    ));
  // Nothing ever tied to them: erase the account completely.
  if (isWaiting(user) && !used) {
    await db.delete(t.users).where(eq(t.users.id, user.id));
    return;
  }
  // Otherwise keep their name on what they signed and did, but close the
  // account: no sign-in, no messages, and the email can be used again.
  await db.transaction(async (tx) => {
    await tx
      .update(t.users)
      .set({
        deletedAt: clock.now(),
        email: `removed-${user.id}@removed.test`,
        passwordHash: await unusableHash(),
        invite: null,
        mustChangePassword: false,
        phone: '',
        whatsappOptIn: false,
        canAssignWork: false,
        canCreateProjects: false,
        sessionVersion: sql`${t.users.sessionVersion} + 1`,
        updatedAt: clock.now(),
      })
      .where(eq(t.users.id, user.id));
    // They are no longer invited to meetings.
    await tx
      .update(t.workMeetings)
      .set({ attendeeIds: sql`array_remove(${t.workMeetings.attendeeIds}, ${id}::uuid)` })
      .where(sql`${id}::uuid = any(${t.workMeetings.attendeeIds})`);
  });
}

/** Uses an invite once, atomically, and sets the employee's own password. */
async function acceptInvite(token, password) {
  const user = first(
    await db
      .update(t.users)
      .set({
        passwordHash: await bcrypt.hash(password, 12),
        invite: null,
        mustChangePassword: false,
        sessionVersion: sql`${t.users.sessionVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          sql`${t.users.invite}->>'tokenHash' = ${hashToken(token)}`,
          sql`(${t.users.invite}->>'expiresAt')::timestamptz > ${clock.now()}`,
        ),
      )
      .returning(),
  );
  if (!user) {
    throw new HttpError(
      400,
      'This link was already used or has expired. Ask for a new one.',
    );
  }
  return user;
}

module.exports = {
  addSchema,
  editSchema,
  passwordSchema,
  setTemporaryPassword,
  list,
  add,
  edit,
  reinvite,
  testMessage,
  remove,
  acceptInvite,
};
