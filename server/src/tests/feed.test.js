const { createApp } = require('../app');
const { asc, eq } = require('drizzle-orm');
const { db, t } = require('../db');
const clock = require('../services/clock');
const { useDb, makeProject, makeUser, patch } = require('./helpers');

useDb();
const app = createApp();

async function setup() {
  const ctx = await makeProject(app);
  return ctx;
}
const feed = async (user, url) =>
  (await user.agent.get(`${url}/feed`).expect(200)).body.items;

describe('project feed', () => {
  it('lets the team chat and shows outsiders nothing', async () => {
    const { lead, approver, url } = await setup();
    const outsider = await makeUser(app, 'outsider');
    await approver.agent.post(`${url}/messages`).send({ text: 'Hello' }).expect(201);
    await outsider.agent.post(`${url}/messages`).send({ text: 'x' }).expect(403);
    await outsider.agent.get(`${url}/feed`).expect(403);
    await lead.agent.post(`${url}/messages`).send({ text: '   ' }).expect(400);
    const messages = (await feed(lead, url)).filter((i) => i.type === 'message');
    expect(messages.map((m) => [m.actor.name, m.text])).toEqual([['approver', 'Hello']]);
  });

  it('gives the team a PDF summary of the updates, and outsiders nothing', async () => {
    const { lead, approver, url } = await setup();
    const outsider = await makeUser(app, 'outsider');
    await approver.agent.post(`${url}/messages`).send({ text: 'The rig is ready' });
    await lead.agent
      .get(`${url}/updates-summary`)
      .expect(200)
      .expect('Content-Type', /pdf/)
      .expect('Content-Disposition', /updates-summary-.*\.pdf/);
    await outsider.agent.get(`${url}/updates-summary`).expect(403);
  });

  it('lets only a boss on the project call a team meeting', async () => {
    const { lead, member, approver, url } = await setup();
    await patch(t.users, eq(t.users.id, lead.id), { canAssignWork: true });
    const outsider = await makeUser(app, 'outsider');
    const body = {
      link: 'meet.example.com/abc',
      startsAt: new Date(clock.now().getTime() + 3600 * 1000).toISOString(),
      timezone: 'UTC',
      repeat: 'weekly',
    };
    await outsider.agent.post(`${url}/team-meeting`).send(body).expect(403);
    await approver.agent.post(`${url}/team-meeting`).send(body).expect(403);
    await member.agent.post(`${url}/team-meeting`).send(body).expect(403);
    await lead.agent.post(`${url}/team-meeting`).send(body).expect(201);
    const { meetings } = (await approver.agent.get('/api/meetings').expect(200)).body;
    expect(meetings).toHaveLength(1);
    expect(meetings[0].title).toMatch(/team meeting$/);
  });

  it('shows the start, task assignment and completion', async () => {
    const { lead, member, url } = await setup();
    await member.agent
      .post(`${url}/workplace/updates`)
      .send({ text: 'Drafted the MOU' })
      .expect(201);
    clock.advanceDays(0.05);
    const created = await lead.agent
      .post(`${url}/actions`)
      .send({ title: 'Mount camera', assigneeId: member.id, dueDate: '2098-01-01' })
      .expect(201);
    clock.advanceDays(0.1);
    await member.agent
      .patch(`${url}/actions/${created.body.actionItem._id}`)
      .send({ status: 'done' })
      .expect(200);
    const items = await feed(lead, url);
    expect(items.find((i) => i.type === 'workupdate')).toMatchObject({
      text: 'Drafted the MOU',
      actor: { name: member.name },
      link: { tab: 'workplace' },
    });
    expect(items.filter((i) => i.text === 'started the project')).toHaveLength(1);
    const assigned = items.find((i) => i.type === 'assigned');
    expect(assigned).toMatchObject({
      task: 'Mount camera',
      assignee: 'member',
      actor: { name: 'lead' },
    });
    expect(items.at(-1)).toMatchObject({ type: 'done', actor: { name: 'member' } });
  });

  it('mentions a draft report only to the lead', async () => {
    const { lead, member, approver, url, id } = await setup();
    const [meeting] = await db
      .select()
      .from(t.meetings)
      .orderBy(asc(t.meetings.scheduledAt));
    await db
      .insert(t.meetingReports)
      .values({ projectId: id, meetingId: meeting.id, status: 'draft' });
    const reports = async (user) =>
      (await feed(user, url)).filter((i) => i.type === 'report');
    expect(await reports(lead)).toHaveLength(1);
    expect(await reports(member)).toHaveLength(0);
    expect(await reports(approver)).toHaveLength(0);
  });
});
