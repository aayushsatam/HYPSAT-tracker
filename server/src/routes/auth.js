const { Router } = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');
const config = require('../config');
const { and, eq, asc, sql } = require('drizzle-orm');
const { db, t, isUniqueViolation } = require('../db');
const users = require('../services/users');
const employees = require('../services/employees');
const {
  portalOf,
  cookieName,
  assertFitsPortal,
  requireAuth,
} = require('../middleware/auth');
const { HttpError, parse } = require('../services/http');

const router = Router();

// bcrypt only reads the first 72 bytes of a password.
const password = z.string().min(8).max(72);
const email = z.email().transform((v) => v.toLowerCase());
const registerSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  email,
  password,
});
const loginSchema = z.strictObject({ email, password: z.string().min(1).max(72) });

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: config.NODE_ENV === 'production',
  path: '/',
});

function startSession(res, user, portal) {
  const token = jwt.sign(
    { sub: String(user.id), v: user.sessionVersion },
    config.JWT_SECRET,
    {
      algorithm: 'HS256',
      expiresIn: config.JWT_EXPIRES_IN,
    },
  );
  res.cookie(cookieName(portal), token, {
    ...cookieOptions(),
    maxAge: 7 * 24 * 3600 * 1000,
  });
}

/** One atomic claim, so two sign-ups at once cannot both become the boss. */
async function claimFirstBoss(user) {
  const [oldest] = await db
    .select({ id: t.users.id })
    .from(t.users)
    .orderBy(asc(t.users.createdAt), asc(t.users.id))
    .limit(1);
  if (oldest.id !== user.id) return false;
  const claimed = await db
    .insert(t.reminderLogs)
    .values({ key: 'first-boss' })
    .onConflictDoNothing()
    .returning({ id: t.reminderLogs.id });
  return claimed.length > 0;
}

const anyUser = async () =>
  (await db.select({ id: t.users.id }).from(t.users).limit(1)).length > 0;

/** What the sign-in pages may offer. */
async function signupOptions() {
  const needsBoss = process.env.FIRST_USER_IS_BOSS === '1' && !(await anyUser());
  return { signup: config.ALLOW_SIGNUP, needsBoss };
}

router.get('/options', async (req, res) => res.json(await signupOptions()));

router.post('/register', async (req, res) => {
  if (!config.ALLOW_SIGNUP) {
    throw new HttpError(403, 'Sign-up is closed. Ask your boss to add you.');
  }
  // Checked before creating anything, so a refused sign-up leaves no account.
  const portal = portalOf(req);
  if (portal) {
    const { needsBoss } = await signupOptions();
    if (portal === 'boss' && !needsBoss) {
      throw new HttpError(403, 'Boss access is given by an admin, not by signing up.');
    }
    if (portal === 'employee' && needsBoss) {
      throw new HttpError(403, 'Create the boss account first, in the Boss section.');
    }
  }
  const { name, email: address, password: plain } = parse(registerSchema, req.body);
  const passwordHash = await bcrypt.hash(plain, 12);
  let user;
  try {
    [user] = await db
      .insert(t.users)
      .values({ name, email: address, passwordHash })
      .returning();
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, 'Email is already registered');
    throw err;
  }
  // Saved mode only (set by `npm run app`): the very first account is the boss.
  if (process.env.FIRST_USER_IS_BOSS === '1' && (await claimFirstBoss(user))) {
    [user] = await db
      .update(t.users)
      .set({ globalRole: 'admin', canAssignWork: true, canCreateProjects: true })
      .where(eq(t.users.id, user.id))
      .returning();
  }
  startSession(res, user, portalOf(req));
  res.status(201).json({ user: users.toPublic(user) });
});

router.post('/login', async (req, res) => {
  const input = parse(loginSchema, req.body);
  const user = await users.findWithHashByEmail(input.email);
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) {
    throw new HttpError(401, 'Wrong email or password');
  }
  assertFitsPortal(user, portalOf(req));
  startSession(res, user, portalOf(req));
  res.json({ user: users.toPublic(user) });
});

router.post('/logout', (req, res) => {
  res.clearCookie(cookieName(portalOf(req)), cookieOptions());
  res.status(204).end();
});

const changeSchema = z.strictObject({ current: z.string().min(1).max(72), password });

// Anyone may change their own password. The current one is always required.
router.post('/password', requireAuth, async (req, res) => {
  const input = parse(changeSchema, req.body);
  const { passwordHash } = await users.findWithHashById(req.user.id);
  if (!(await bcrypt.compare(input.current, passwordHash))) {
    throw new HttpError(400, 'The current password is wrong');
  }
  if (input.password === input.current) {
    throw new HttpError(400, 'Choose a different password');
  }
  // Only if nobody changed it in between.
  const [user] = await db
    .update(t.users)
    .set({
      passwordHash: await bcrypt.hash(input.password, 12),
      mustChangePassword: false,
      sessionVersion: sql`${t.users.sessionVersion} + 1`,
      updatedAt: new Date(),
    })
    .where(and(eq(t.users.id, req.user.id), eq(t.users.passwordHash, passwordHash)))
    .returning();
  if (!user) throw new HttpError(409, 'The password just changed. Sign in again.');
  startSession(res, user, portalOf(req));
  res.json({ user: users.toPublic(user) });
});

router.get('/me', requireAuth, (req, res) =>
  res.json({ user: users.toPublic(req.user) }),
);

const contactSchema = z
  .strictObject({
    // International format, e.g. +919999999999
    phone: z.union([
      z.literal(''),
      z.string().regex(/^\+[1-9]\d{7,14}$/, 'Use the form +919999999999'),
    ]),
    whatsappOptIn: z.boolean(),
  })
  .refine((c) => !c.whatsappOptIn || c.phone, 'Add your number to get WhatsApp messages');

const contactOf = (u) => ({ phone: u.phone, whatsappOptIn: u.whatsappOptIn });

// People manage only their own number; others never see it.
router.get('/me/contact', requireAuth, (req, res) => {
  res.json({ contact: contactOf(req.user) });
});

router.put('/me/contact', requireAuth, async (req, res) => {
  const input = parse(contactSchema, req.body);
  // Remember a personal refusal; a personal yes clears it.
  const update = { ...input, updatedAt: new Date() };
  if (input.whatsappOptIn) update.whatsappOptedOut = false;
  else if (req.user.whatsappOptIn) update.whatsappOptedOut = true;
  const [saved] = await db
    .update(t.users)
    .set(update)
    .where(eq(t.users.id, req.user.id))
    .returning();
  res.json({ contact: contactOf(saved) });
});

const inviteSchema = z.strictObject({ token: z.string().min(20).max(100), password });

router.post('/accept-invite', async (req, res) => {
  const input = parse(inviteSchema, req.body);
  const user = await employees.acceptInvite(input.token, input.password);
  startSession(res, user, portalOf(req));
  res.json({ user: users.toPublic(user) });
});

module.exports = router;
