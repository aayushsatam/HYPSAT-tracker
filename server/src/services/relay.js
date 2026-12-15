// Sends queued WhatsApp messages. Runs on the computer that has OpenWA, so
// nothing on that computer has to be reachable from the internet.
const { and, asc, eq, lt, lte, ne, sql } = require('drizzle-orm');
const { db, t, first } = require('../db');
const whatsapp = require('./whatsapp');

const MAX_ATTEMPTS = 3;
const RETRY_MS = 60 * 1000;
const EXPIRES_MS = 6 * 3600 * 1000; // an old reminder is worse than none
const STUCK_MS = 5 * 60 * 1000;

const digits = (value) => String(value).replace(/\D/g, '');

const finish = (id, status) =>
  db
    .update(t.outboxMessages)
    .set({ status, message: null, finishedAt: new Date() })
    .where(eq(t.outboxMessages.id, id));

/** Checked at sending time, so unticking WhatsApp stops waiting messages too. */
const hasAgreed = async (phone) =>
  (
    await db
      .select({ id: t.users.id })
      .from(t.users)
      .where(
        and(
          eq(t.users.phone, phone),
          eq(t.users.whatsappOptIn, true),
          ne(t.users.whatsappOptedOut, true),
        ),
      )
      .limit(1)
  ).length > 0;

/** Handles one waiting message. Returns what happened, or null if none is due. */
async function processOne(deliver = whatsapp.deliver) {
  const now = new Date();
  await db
    .update(t.outboxMessages)
    .set({ status: 'expired', message: null, finishedAt: now })
    .where(
      and(
        eq(t.outboxMessages.status, 'pending'),
        lt(t.outboxMessages.createdAt, new Date(now - EXPIRES_MS)),
      ),
    );
  // A relay that stopped mid-send may or may not have sent it. Do not send
  // again: a duplicate is worse than a missing message.
  await db
    .update(t.outboxMessages)
    .set({ status: 'failed', message: null, finishedAt: now })
    .where(
      and(
        eq(t.outboxMessages.status, 'sending'),
        lt(t.outboxMessages.claimedAt, new Date(now - STUCK_MS)),
      ),
    );
  // One atomic claim, so two relays can never send the same message.
  const next = db
    .select({ id: t.outboxMessages.id })
    .from(t.outboxMessages)
    .where(
      and(eq(t.outboxMessages.status, 'pending'), lte(t.outboxMessages.nextTryAt, now)),
    )
    .orderBy(asc(t.outboxMessages.createdAt))
    .limit(1)
    .for('update', { skipLocked: true });
  const job = first(
    await db
      .update(t.outboxMessages)
      .set({
        status: 'sending',
        claimedAt: now,
        attempts: sql`${t.outboxMessages.attempts} + 1`,
      })
      .where(eq(t.outboxMessages.id, next))
      .returning(),
  );
  if (!job) return null;
  const result = { to: `...${digits(job.to).slice(-4)}`, status: 'sent' };
  if (!(await hasAgreed(job.to))) {
    result.status = 'blocked';
    await finish(job.id, 'blocked');
    return result;
  }
  try {
    await deliver({ to: job.to, message: job.message });
    await finish(job.id, 'sent');
  } catch (err) {
    result.error = err.message;
    if (job.attempts >= MAX_ATTEMPTS) {
      result.status = 'failed';
      await finish(job.id, 'failed');
    } else {
      result.status = 'will retry';
      await db
        .update(t.outboxMessages)
        .set({ status: 'pending', nextTryAt: new Date(Date.now() + RETRY_MS) })
        .where(eq(t.outboxMessages.id, job.id));
    }
  }
  return result;
}

/** Old records disappear after a week (MongoDB did this by itself). */
async function cleanOutbox() {
  await db
    .delete(t.outboxMessages)
    .where(lt(t.outboxMessages.createdAt, new Date(Date.now() - 7 * 24 * 3600 * 1000)));
}

module.exports = { processOne, cleanOutbox };
