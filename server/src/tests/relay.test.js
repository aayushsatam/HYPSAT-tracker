const config = require('../config');
const { eq, gt } = require('drizzle-orm');
const { db, t } = require('../db');
const whatsapp = require('../services/whatsapp');
const { processOne } = require('../services/relay');
const relayStatus = require('../services/relayStatus');
const { useDb, one, rows, total, patch } = require('./helpers');

useDb();
const original = { ...config };
afterEach(() => {
  jest.restoreAllMocks();
  Object.assign(config, original);
});

const queue = (to = '+919999999999', message = 'Hello') => whatsapp.send({ to, message });

const person = (phone, extra) =>
  db.insert(t.users).values({
    name: 'Test Person',
    email: `${phone.slice(1)}@example.test`,
    passwordHash: 'unused',
    phone,
    whatsappOptIn: true,
    ...extra,
  });

beforeEach(async () => {
  config.WHATSAPP_MODE = 'relay';
  await person('+919999999999');
});

describe('WhatsApp relay', () => {
  it('online, queues instead of calling the gateway', async () => {
    expect(whatsapp.isConfigured()).toBe(true);
    const direct = jest.spyOn(global, 'fetch');
    await queue();
    expect(direct).not.toHaveBeenCalled();
    expect(await total(t.outboxMessages, eq(t.outboxMessages.status, 'pending'))).toBe(1);
  });

  it('sends once, even with two relays, and then forgets the text', async () => {
    await queue();
    const deliver = jest.fn().mockResolvedValue();
    const results = await Promise.all([processOne(deliver), processOne(deliver)]);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(results.filter(Boolean)).toEqual([{ to: '...9999', status: 'sent' }]);
    const saved = await one(t.outboxMessages);
    expect(saved).toMatchObject({ status: 'sent', message: null });
  });

  it('sends only to people who have WhatsApp ticked', async () => {
    await person('+912222222222', { whatsappOptIn: false });
    await person('+913333333333', { whatsappOptedOut: true });
    const deliver = jest.fn();
    for (const number of ['+911111111111', '+912222222222', '+913333333333']) {
      await queue(number);
      expect((await processOne(deliver)).status).toBe('blocked');
    }
    expect(deliver).not.toHaveBeenCalled();
  });

  it('tells the boss whether the laptop is connected', async () => {
    await queue();
    const numbers = ['+919999999999'];
    expect(await relayStatus.summary(numbers)).toMatchObject({
      laptopOnline: false,
      whatsappReady: false,
      waiting: 1,
    });
    await relayStatus.beat(true);
    expect(await relayStatus.summary(numbers)).toMatchObject({
      laptopOnline: true,
      whatsappReady: true,
    });
    await patch(t.relayStatus, undefined, { seenAt: new Date(Date.now() - 120_000) });
    expect((await relayStatus.summary(numbers)).laptopOnline).toBe(false);
    expect((await relayStatus.summary(['+910000000000'])).recent).toEqual([]);
  });

  it('retries later, then gives up after three tries', async () => {
    await queue();
    const deliver = jest.fn().mockRejectedValue(new Error('gateway down'));
    for (const expected of ['will retry', 'will retry', 'failed']) {
      expect((await processOne(deliver)).status).toBe(expected);
      expect(await processOne(deliver)).toBeNull(); // not due yet
      await patch(t.outboxMessages, undefined, { nextTryAt: new Date(0) });
    }
    expect(deliver).toHaveBeenCalledTimes(3);
  });

  it('drops old messages and does not resend interrupted ones', async () => {
    await queue();
    await patch(t.outboxMessages, undefined, {
      createdAt: new Date(Date.now() - 7 * 3600e3),
    });
    await queue();
    await patch(
      t.outboxMessages,
      gt(t.outboxMessages.createdAt, new Date(Date.now() - 3600e3)),
      {
        status: 'sending',
        claimedAt: new Date(Date.now() - 10 * 60e3),
      },
    );
    const deliver = jest.fn();
    expect(await processOne(deliver)).toBeNull();
    expect(deliver).not.toHaveBeenCalled();
    const states = (await rows(t.outboxMessages)).map((m) => m.status).sort();
    expect(states).toEqual(['expired', 'failed']);
  });
});
