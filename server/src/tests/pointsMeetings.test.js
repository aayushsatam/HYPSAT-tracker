const { createApp } = require('../app');
const mailer = require('../services/mailer');
const whatsapp = require('../services/whatsapp');
const { calculatePoints } = require('../services/points');
const { remindDueMeetings, nextOccurrence } = require('../services/workMeetings');
const clock = require('../services/clock');
const { useDb, makeUser } = require('./helpers');
const { eq } = require('drizzle-orm');
const { db, t } = require('../db');

useDb();
const app = createApp();
afterEach(() => jest.restoreAllMocks());

describe('appraisal points', () => {
  const terms = { title: 't', details: '', doneMeans: 'd', difficulty: 'hard' };
  const score = (submitted, dates = ['2026-03-10'], difficulty = 'hard') =>
    calculatePoints({
      difficulty,
      timezone: 'UTC',
      submittedAt: new Date(`${submitted}T12:00:00Z`),
      activeVersion: dates.length,
      agreements: dates.map((dueDate, i) => ({
        version: i + 1,
        dueDate,
        terms: { ...terms, difficulty },
      })),
    });

  it('rewards harder work', () => {
    expect(
      ['easy', 'medium', 'hard'].map((d) => score('2026-03-10', undefined, d).total),
    ).toEqual([10, 20, 30]);
  });

  it('adds 2 per day early, capped at half the base', () => {
    expect(score('2026-03-07')).toMatchObject({ total: 36, result: 'early' });
    expect(score('2026-02-01').total).toBe(45);
  });

  it('halves late work', () => {
    expect(score('2026-03-11')).toMatchObject({ total: 15, result: 'late' });
  });

  it('gives no early bonus for beating an extended date', () => {
    const result = score('2026-03-12', ['2026-03-10', '2026-03-30']);
    expect(result).toMatchObject({ total: 30, result: 'on_time' });
  });

  it('is awarded on approval and shown only to the right people', async () => {
    clock.set('2026-03-02T09:00:00Z');
    const boss = await makeUser(app, 'boss', { canAssignWork: true });
    const employee = await makeUser(app, 'employee');
    const otherBoss = await makeUser(app, 'otherboss', { canAssignWork: true });
    const created = await boss.agent
      .post('/api/assignments')
      .send({
        title: 'Hard job',
        doneMeans: 'Done',
        difficulty: 'hard',
        neededBy: '2026-03-06',
        employeeId: employee.id,
        timezone: 'UTC',
      })
      .expect(201);
    const url = `/api/assignments/${created.body.assignment._id}`;
    await employee.agent
      .post(`${url}/sign`)
      .send({
        termsHash: created.body.assignment.termsHash,
        signatureType: 'typed',
        signature: 'Employee',
        agreed: true,
      })
      .expect(200);
    clock.set('2026-03-04T09:00:00Z');
    const submitted = await employee.agent
      .post(`${url}/submit`)
      .send({ note: 'Done' })
      .expect(200);
    expect(submitted.body.assignment.points).toBeNull();
    const approved = await boss.agent
      .post(`${url}/review`)
      .send({ approve: true })
      .expect(200);
    expect(approved.body.assignment.points).toMatchObject({
      total: 34,
      result: 'early',
    });

    const board = async (user, query = '') =>
      (await user.agent.get(`/api/assignments/scores${query}`).expect(200)).body.scores;
    for (const user of [boss, employee]) {
      expect(await board(user)).toMatchObject([{ total: 34, completed: 1, hard: 1 }]);
    }
    expect(await board(otherBoss)).toEqual([]);
    const colleague = await makeUser(app, 'colleague');
    expect(await board(colleague)).toEqual([]);
    // Without the permission, a former boss no longer sees the employee's points.
    await db.update(t.users).set({ canAssignWork: false }).where(eq(t.users.id, boss.id));
    expect(await board(boss)).toEqual([]);
    await db.update(t.users).set({ canAssignWork: true }).where(eq(t.users.id, boss.id));
    expect(await board(boss, '?from=2026-04-01')).toEqual([]);
    expect(await board(boss, '?from=2026-03-01&to=2026-03-31')).toHaveLength(1);
  });
});

describe('meetings and messages', () => {
  async function setup() {
    clock.set('2026-03-02T09:00:00Z');
    const boss = await makeUser(app, 'boss', { canAssignWork: true });
    const employee = await makeUser(app, 'employee');
    const outsider = await makeUser(app, 'outsider');
    const email = jest.spyOn(mailer, 'send');
    const wa = jest.spyOn(whatsapp, 'send').mockResolvedValue();
    await employee.agent
      .put('/api/auth/me/contact')
      .send({ phone: '+919999999999', whatsappOptIn: true })
      .expect(200);
    const body = {
      title: 'Weekly sync',
      link: 'https://zoom.us/j/123',
      startsAt: '2026-03-04T10:00:00Z',
      timezone: 'UTC',
      repeat: 'weekly',
      attendeeIds: [employee.id],
    };
    return { boss, employee, outsider, email, wa, body };
  }

  it('lets only a boss schedule, and only with a real link', async () => {
    const { boss, employee, outsider, body } = await setup();
    await employee.agent.post('/api/meetings').send(body).expect(403);
    for (const link of ['javascript:alert(1)', 'data:text/html,hi', 'zoom']) {
      await boss.agent
        .post('/api/meetings')
        .send({ ...body, link })
        .expect(400);
    }
    const res = await boss.agent.post('/api/meetings').send(body).expect(201);
    const url = `/api/meetings/${res.body.meeting._id}`;
    expect((await employee.agent.get('/api/meetings')).body.meetings).toHaveLength(1);
    expect((await outsider.agent.get('/api/meetings')).body.meetings).toEqual([]);
    await outsider.agent.post(`${url}/cancel`).expect(404);
    await employee.agent.post(`${url}/cancel`).expect(403);
    await boss.agent.post(`${url}/cancel`).expect(200);
  });

  it('sends invitations by email, and WhatsApp only after opt-in', async () => {
    const { boss, email, wa, body } = await setup();
    await boss.agent.post('/api/meetings').send(body).expect(201);
    expect(email).toHaveBeenCalledTimes(2); // boss and employee
    expect(wa).toHaveBeenCalledTimes(1);
    expect(wa.mock.calls[0][0].message).toContain('https://zoom.us/j/123');
  });

  it('reminds boss and employee once per time, every week', async () => {
    const { boss, email, wa, body } = await setup();
    await boss.agent.post('/api/meetings').send(body).expect(201);
    email.mockClear();
    wa.mockClear();
    expect(await remindDueMeetings()).toBe(0);
    clock.set('2026-03-03T11:00:00Z');
    await Promise.all([remindDueMeetings(), remindDueMeetings()]);
    await remindDueMeetings();
    expect(email).toHaveBeenCalledTimes(2);
    expect(wa).toHaveBeenCalledTimes(1);
    clock.set('2026-03-04T09:30:00Z');
    expect(await remindDueMeetings()).toBe(3); // the one-hour reminder
    clock.set('2026-03-10T11:00:00Z');
    expect(await remindDueMeetings()).toBe(3); // next week
  });

  it('retries only the channel that failed', async () => {
    const { boss, email, wa, body } = await setup();
    await boss.agent.post('/api/meetings').send(body).expect(201);
    email.mockClear();
    wa.mockClear();
    wa.mockRejectedValueOnce(new Error('provider down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    clock.set('2026-03-03T11:00:00Z');
    expect(await remindDueMeetings()).toBe(2);
    expect(await remindDueMeetings()).toBe(1);
    expect(email).toHaveBeenCalledTimes(2);
    expect(wa).toHaveBeenCalledTimes(2);
  });

  it('checks the phone number', async () => {
    const { employee } = await setup();
    const save = (body) => employee.agent.put('/api/auth/me/contact').send(body);
    expect((await save({ phone: '99999', whatsappOptIn: false })).status).toBe(400);
    expect((await save({ phone: '', whatsappOptIn: true })).status).toBe(400);
    expect((await save({ phone: '', whatsappOptIn: false })).status).toBe(200);
  });

  it('stops after the last day', () => {
    const meeting = {
      status: 'active',
      repeat: 'weekly',
      timezone: 'UTC',
      startsAt: new Date('2026-03-04T10:00:00Z'),
      until: '2026-03-11',
    };
    expect(nextOccurrence(meeting, new Date('2026-03-05T00:00:00Z'))).toEqual(
      new Date('2026-03-11T10:00:00Z'),
    );
    expect(nextOccurrence(meeting, new Date('2026-03-12T00:00:00Z'))).toBeNull();
  });
});
