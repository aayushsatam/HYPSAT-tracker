const { createApp } = require('../app');
const { asc, eq, ne } = require('drizzle-orm');
const { db, t, withIds } = require('../db');
const { weeklyDates, sweepMissed } = require('../services/meetings');
const { onActivated } = require('../services/lifecycle');
const { carryOver } = require('../services/actions');
const { localDate, DAY_MS } = require('../services/dates');
const clock = require('../services/clock');
const { useDb, makeProject, total, byId } = require('./helpers');

useDb();
const app = createApp();
const signed = new Date('2026-01-05T10:00:00Z'); // a Monday
const days = (list) => list.map((d) => localDate(d, 'UTC'));

describe('weeklyDates', () => {
  it('stops before a mid-week deadline', () => {
    expect(days(weeklyDates(signed, '2026-01-22', 'UTC'))).toEqual([
      '2026-01-12',
      '2026-01-19',
    ]);
  });
  it('includes a meeting on the deadline day', () => {
    expect(days(weeklyDates(signed, '2026-01-19', 'UTC'))).toHaveLength(2);
  });
  it('creates none when the deadline is under 7 days away', () => {
    expect(weeklyDates(signed, '2026-01-11', 'UTC')).toEqual([]);
  });
  it('compares dates in the project time zone', () => {
    const late = new Date('2026-01-05T20:00:00Z'); // already Jan 6 in Kolkata
    expect(weeklyDates(late, '2026-01-12', 'UTC')).toHaveLength(1);
    expect(weeklyDates(late, '2026-01-12', 'Asia/Kolkata')).toHaveLength(0);
  });
});

async function activeProject() {
  clock.set(signed);
  const ctx = await makeProject(app, { deadline: '2026-02-02' });
  await ctx.signAll();
  const meetings = withIds(
    await db.select().from(t.meetings).orderBy(asc(t.meetings.scheduledAt)),
  );
  return { ...ctx, meetings };
}

describe('meetings', () => {
  it('are generated on the last signature, once', async () => {
    const { meetings, id } = await activeProject();
    expect(meetings.map((m) => m.weekNumber)).toEqual([1, 2, 3, 4]);
    await onActivated(id);
    expect(await total(t.meetings)).toBe(4);
  });

  it('only the lead reschedules or cancels', async () => {
    const { lead, member, url, meetings } = await activeProject();
    const path = `${url}/meetings/${meetings[0]._id}`;
    await member.agent.patch(path).send({ status: 'cancelled' }).expect(403);
    await lead.agent
      .patch(path)
      .send({ scheduledAt: '2027-01-01T00:00:00Z' })
      .expect(400);
    await lead.agent.patch(path).send({ status: 'cancelled' }).expect(200);
    await lead.agent.patch(path).send({ status: 'cancelled' }).expect(409);
  });

  it('the missed sweep is idempotent', async () => {
    await activeProject();
    clock.advanceDays(10); // week 1 was 3 days ago
    expect(await sweepMissed()).toBe(1);
    const byWeek = async () =>
      withIds(await db.select().from(t.meetings).orderBy(asc(t.meetings.weekNumber)));
    const before = await byWeek();
    expect(await sweepMissed()).toBe(0);
    expect(await byWeek()).toEqual(before);
    expect(before[0].status).toBe('missed');
  });

  it('an amendment keeps past meetings and rebuilds future ones', async () => {
    const { lead, url, signAll } = await activeProject();
    clock.advanceDays(8);
    await lead.agent
      .post(`${url}/amend`)
      .send({ changes: { deadline: '2026-02-10' } })
      .expect(200);
    expect(await total(t.meetings, eq(t.meetings.status, 'superseded'))).toBe(3);
    await signAll();
    const live = await db
      .select()
      .from(t.meetings)
      .where(ne(t.meetings.status, 'superseded'))
      .orderBy(asc(t.meetings.scheduledAt));
    // Re-signed Jan 13: Jan 20, 27, Feb 3, 10 follow the kept week 1.
    expect(live.map((m) => m.weekNumber)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe('check-ins and action items', () => {
  it('only the member can submit their own check-in', async () => {
    const { lead, member, approver, url, meetings } = await activeProject();
    const base = `${url}/meetings/${meetings[0]._id}/checkins`;
    await lead.agent.put(`${base}/${member.id}`).send({ done: 'x' }).expect(403);
    await approver.agent.put(`${base}/${approver.id}`).send({ done: 'x' }).expect(403);
    await member.agent.put(`${base}/${member.id}`).send({}).expect(400);
    await member.agent.put(`${base}/${member.id}`).send({ done: 'x' }).expect(200);
    await member.agent.put(`${base}/${member.id}`).send({ done: 'y' }).expect(200);
    const res = await lead.agent.get(`${url}/meetings/${meetings[0]._id}`);
    expect(res.body.checkins.map((c) => c.done)).toEqual(['y']);
  });

  it('carries unfinished items to the next meeting, and only those', async () => {
    const { lead, member, url, meetings, id } = await activeProject();
    const add = async (title) =>
      (
        await lead.agent
          .post(`${url}/actions`)
          .send({ title, assigneeId: member.id, dueDate: '2026-01-10' })
          .expect(201)
      ).body.actionItem;
    const open = await add('open');
    const finished = await add('finished');
    await member.agent
      .patch(`${url}/actions/${finished._id}`)
      .send({ status: 'done' })
      .expect(200);
    clock.set(new Date(meetings[0].scheduledAt.getTime() + 3 * DAY_MS));
    await sweepMissed();
    await carryOver(id);
    const moved = await byId(t.actionItems, open._id);
    expect(String(moved.meetingId)).toBe(String(meetings[1]._id));
    expect(String(moved.carriedFromMeetingId)).toBe(String(meetings[0]._id));
    expect(moved.meetingIds).toHaveLength(2);
    const kept = await byId(t.actionItems, finished._id);
    expect(String(kept.meetingId)).toBe(String(meetings[0]._id));
  });
});
