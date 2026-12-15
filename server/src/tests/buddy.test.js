const { createApp } = require('../app');
const { step, emptyDraft } = require('../services/buddy');
const { remindDueMeetings } = require('../services/workMeetings');
const { useDb, makeUser } = require('./helpers');

// Sunday 13 Dec 2026, 10:00.
const NOW = '2026-12-13T10:00';
const people = [
  { id: 'a', name: 'Rahul Sharma', email: 'rahul.s@x.test' },
  { id: 'b', name: 'Rahul Verma', email: 'rahul.v@x.test' },
  { id: 'c', name: 'Priya Nair', email: 'priya@x.test' },
];
const turn = (text, draft = emptyDraft(), zoomEnabled = false) =>
  step({ text, draft, people, now: NOW, zoomEnabled });

describe('Buddy', () => {
  it('schedules at once when it knows who and when, with no link or title asked', () => {
    const r = turn('Schedule a meeting with Priya tomorrow at 3 PM');
    expect(r.status).toBe('ready');
    expect(r.draft).toMatchObject({
      attendeeIds: ['c'],
      date: '2026-12-14',
      time: '15:00',
      title: 'Meeting with Priya Nair',
    });
    expect(r.reply).toMatch(/reminded 1 day and 1 hour before/);
    expect(
      turn('meeting with Priya tomorrow at 3 PM about sprint planning').draft.title,
    ).toBe('Sprint planning');
  });

  it('asks only for what is missing: who, then when', () => {
    let r = turn('set up a meeting');
    expect(r.reply).toMatch(/Who should attend/);
    r = turn('Priya', r.draft);
    expect(r.reply).toMatch(/When/);
    r = turn('friday at 4:30 pm', r.draft);
    expect(r.status).toBe('ready');
    expect(r.draft).toMatchObject({ date: '2026-12-18', time: '16:30' });
  });

  it('asks which person when a first name is shared', () => {
    let r = turn('meeting with Rahul tomorrow at 3pm');
    expect(r.reply).toMatch(/Which one/);
    r = turn('Verma', r.draft);
    expect(r.draft.attendeeIds).toEqual(['b']);
  });

  it('asks AM or PM when it is not clear, and listens to the answer', () => {
    let r = turn('meeting with Priya tomorrow at 9');
    expect(r.reply).toMatch(/morning or in the evening/);
    r = turn('in the evening', r.draft);
    expect(r.draft.time).toBe('21:00');
  });

  it('does not accept a time that has passed', () => {
    const r = turn('meeting with Priya today at 8 am');
    expect(r.draft.time).toBe('');
    expect(r.reply).toMatch(/passed/);
  });

  it('takes a time with no day as the next time it happens', () => {
    expect(turn('Priya at 5 pm', undefined, true).draft.date).toBe('2026-12-13');
    expect(turn('Priya at 9 am', undefined, true).draft.date).toBe('2026-12-14');
  });

  it('reads dates, repeats and everyone', () => {
    const r = turn(
      'weekly meeting with everyone on 25 dec at 11:00 am called Standup',
      undefined,
      true,
    );
    expect(r.draft).toMatchObject({
      date: '2026-12-25',
      time: '11:00',
      repeat: 'weekly',
      title: 'Standup',
    });
    expect(r.draft.attendeeIds).toEqual(['a', 'b', 'c']);
  });

  it('gives a friendly answer to things it cannot do, then goes back to the question', () => {
    expect(turn('what is the weather today').reply).toMatch(/meetings/);
    expect(turn('what is the weather today').status).toBe('asking');
    expect(turn('hello buddy').reply).toMatch(/I'm Buddy/);
    expect(turn('thanks').reply).toMatch(/welcome/);
    expect(turn('cancel my meeting with Priya').reply).toMatch(/can't change or cancel/);
    let r = turn('set up a meeting');
    r = turn('Zorro', r.draft);
    expect(r.reply).toMatch(/could not find anyone/);
    expect(r.reply).toMatch(/Who should attend/);
    r = turn('Priya', r.draft);
    r = turn('banana bread', r.draft);
    expect(r.reply).toMatch(/didn't get that/);
    expect(r.reply).toMatch(/When/);
  });

  it('adds custom reminders to the day-and-hour default, and "only" replaces them', () => {
    const r = turn(
      'meeting with Priya tomorrow at 3pm, remind everyone 15 minutes before',
    );
    expect(r.status).toBe('ready');
    expect(r.draft.reminderOffsets).toEqual([1440, 60, 15]);
    // "everyone" in a reminder request is not the guest list.
    expect(r.draft.attendeeIds).toEqual(['c']);
    expect(r.reply).toMatch(/1 day, 1 hour and 15 minutes before/);
    expect(
      turn(
        'meeting with Priya tomorrow at 3pm and remind them 2 hours and 10 minutes before',
      ).draft.reminderOffsets,
    ).toEqual([1440, 120, 60, 10]);
    expect(
      turn('meeting with Priya tomorrow at 3pm, only remind half an hour before').draft
        .reminderOffsets,
    ).toEqual([30]);
    expect(turn('meeting with Priya tomorrow at 3pm').draft.reminderOffsets).toEqual([
      1440, 60,
    ]);
  });

  it('lets the boss forget it', () => {
    const r = turn('meeting with Priya', undefined);
    expect(turn('never mind', r.draft).status).toBe('cancelled');
  });
});

describe('Buddy over HTTP', () => {
  useDb();
  const app = createApp();

  it('talks only to people who may schedule, and returns the next question', async () => {
    const boss = await makeUser(app, 'boss', { canAssignWork: true });
    const worker = await makeUser(app, 'worker');
    const body = { text: 'meeting with worker tomorrow at 3 pm', now: NOW };
    expect((await worker.agent.post('/api/meetings/buddy').send(body)).status).toBe(403);
    const res = await boss.agent.post('/api/meetings/buddy').send(body);
    expect(res.status).toBe(200);
    expect(res.body.draft).toMatchObject({ attendeeIds: [worker.id], time: '15:00' });
    expect(res.body.status).toBe('ready');
    expect(
      (await boss.agent.post('/api/meetings/buddy').send({ text: 'x', now: 'bad' }))
        .status,
    ).toBe(400);
  });

  it('creates a meeting with no link and reminds everyone, to join on time', async () => {
    const boss = await makeUser(app, 'boss', { canAssignWork: true });
    const worker = await makeUser(app, 'worker');
    const startsAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const res = await boss.agent.post('/api/meetings').send({
      title: 'Stand-up',
      noLink: true,
      startsAt,
      timezone: 'UTC',
      repeat: 'none',
      attendeeIds: [worker.id],
    });
    expect(res.status).toBe(201);
    expect(res.body.meeting.link).toBe('');
    const sent = await remindDueMeetings();
    // The boss and the worker each get the one-hour reminder.
    expect(sent).toBeGreaterThanOrEqual(2);
  });

  it('reminds at the custom time, once, and only the reminder that is due', async () => {
    const boss = await makeUser(app, 'boss', { canAssignWork: true });
    const worker = await makeUser(app, 'worker');
    const res = await boss.agent.post('/api/meetings').send({
      title: 'Quick sync',
      noLink: true,
      startsAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      timezone: 'UTC',
      repeat: 'none',
      attendeeIds: [worker.id],
      reminders: [1440, 60, 15],
    });
    expect(res.body.meeting.reminderOffsets).toEqual([1440, 60, 15]);
    // Ten minutes away: the 15-minute reminder, not the day or the hour one.
    expect(await remindDueMeetings()).toBe(2);
    expect(await remindDueMeetings()).toBe(0);
    // Changing the meeting without naming reminders keeps them.
    const moved = await boss.agent.put(`/api/meetings/${res.body.meeting._id}`).send({
      title: 'Quick sync',
      noLink: true,
      startsAt: new Date(Date.now() + 3 * 3600_000).toISOString(),
      timezone: 'UTC',
      repeat: 'none',
      attendeeIds: [worker.id],
    });
    expect(moved.body.meeting.reminderOffsets).toEqual([1440, 60, 15]);
  });
});
