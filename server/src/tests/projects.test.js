const { createApp } = require('../app');
const { eq } = require('drizzle-orm');
const { t } = require('../db');
const { withProjectLock } = require('../services/projectLock');
const { useDb, makeUser, patch } = require('./helpers');

useDb();
const app = createApp();
const draft = { title: 'T', description: 'D', deadline: '2099-01-01' };

async function setup() {
  const lead = await makeUser(app, 'lead', { canCreateProjects: true });
  const member = await makeUser(app, 'member');
  const res = await lead.agent.post('/api/projects').send(draft).expect(201);
  const url = `/api/projects/${res.body.project._id}`;
  await lead.agent
    .post(`${url}/members`)
    .send({ email: member.email, projectRole: 'member', mustSign: true })
    .expect(201);
  return { lead, member, url, id: res.body.project._id };
}

describe('projects', () => {
  it('only admins or permitted users create projects', async () => {
    const plain = await makeUser(app, 'plain');
    const admin = await makeUser(app, 'root', { globalRole: 'admin' });
    await plain.agent.post('/api/projects').send(draft).expect(403);
    await admin.agent.post('/api/projects').send(draft).expect(201);
  });

  it('only the lead edits; outsiders see nothing; admin is read-only', async () => {
    const { lead, member, url } = await setup();
    const outsider = await makeUser(app, 'outsider');
    const admin = await makeUser(app, 'root', { globalRole: 'admin' });
    await member.agent.patch(url).send({ title: 'x' }).expect(403);
    await outsider.agent.get(url).expect(403);
    await admin.agent.get(url).expect(200);
    await admin.agent.patch(url).send({ title: 'x' }).expect(403);
    await lead.agent.patch(url).send({ title: 'New' }).expect(200);
    expect((await outsider.agent.get('/api/projects')).body.projects).toHaveLength(0);
  });

  it('rejects edits outside draft and status injection', async () => {
    const { lead, member, url, id } = await setup();
    await lead.agent.patch(url).send({ status: 'active' }).expect(400);
    for (const status of ['pending_signatures', 'active', 'completed']) {
      await patch(t.projects, eq(t.projects.id, id), { status });
      await lead.agent.patch(url).send({ title: 'x' }).expect(409);
      await lead.agent.delete(url).expect(409);
      await lead.agent.delete(`${url}/members/${member.id}`).expect(409);
    }
  });

  it('keeps at least one lead and has no viewer role', async () => {
    const { lead, member, url } = await setup();
    await lead.agent.delete(`${url}/members/${lead.id}`).expect(409);
    await lead.agent
      .patch(`${url}/members/${member.id}`)
      .send({ projectRole: 'viewer', mustSign: false })
      .expect(400);
  });

  it('the content lock admits one writer at a time', async () => {
    const { id } = await setup();
    await withProjectLock(id, ['draft'], async () => {
      await expect(withProjectLock(id, ['draft'], () => {})).rejects.toThrow(/changed/);
    });
    await expect(withProjectLock(id, ['draft'], () => 1)).resolves.toBe(1);
  });
});
