// What the Boss section shows about WhatsApp delivery.
const { and, count, desc, eq, inArray } = require('drizzle-orm');
const { db, t, first } = require('../db');
const config = require('../config');

const ID = 'whatsapp';
const OFFLINE_AFTER_MS = 60 * 1000;

/** Called by the relay on every round. */
const beat = (whatsappReady) =>
  db
    .insert(t.relayStatus)
    .values({ id: ID, seenAt: new Date(), whatsappReady })
    .onConflictDoUpdate({
      target: t.relayStatus.id,
      set: { seenAt: new Date(), whatsappReady },
    });

/** `numbers`: only messages to these phones are counted and listed. */
async function summary(numbers) {
  if (config.WHATSAPP_MODE !== 'relay') return { relay: false };
  const none = !numbers.length;
  const [seen, waiting, recent] = await Promise.all([
    db.select().from(t.relayStatus).where(eq(t.relayStatus.id, ID)).then(first),
    none
      ? [{ n: 0 }]
      : db
          .select({ n: count() })
          .from(t.outboxMessages)
          .where(
            and(
              inArray(t.outboxMessages.to, numbers),
              inArray(t.outboxMessages.status, ['pending', 'sending']),
            ),
          ),
    none
      ? []
      : db
          .select({
            id: t.outboxMessages.id,
            to: t.outboxMessages.to,
            status: t.outboxMessages.status,
            createdAt: t.outboxMessages.createdAt,
          })
          .from(t.outboxMessages)
          .where(inArray(t.outboxMessages.to, numbers))
          .orderBy(desc(t.outboxMessages.createdAt))
          .limit(10),
  ]);
  const laptopOnline = Boolean(seen && Date.now() - seen.seenAt < OFFLINE_AFTER_MS);
  return {
    relay: true,
    laptopOnline,
    whatsappReady: laptopOnline && seen.whatsappReady,
    waiting: waiting[0].n,
    recent: recent.map((m) => ({
      id: String(m.id),
      to: m.to,
      status: m.status,
      createdAt: m.createdAt,
    })),
  };
}

module.exports = { beat, summary };
