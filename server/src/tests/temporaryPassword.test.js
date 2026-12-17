const request = require('supertest');
const { createApp } = require('../app');
const { eq } = require('drizzle-orm');
const { db, t } = require('../db');
const { useDb } = require('./helpers');

useDb();

const app = createApp();
const TEMP = 'temporary-1234';
const OWN = 'my-own-secret-99';

async function bossAgent() {
  const agent = request.agent(app);
  const body = { name: 'Boss', email: 'boss@example.test', password: 'boss-password' };
  await agent.post('/api/auth/register').send(body).expect(201);
  await db
    .update(t.users)
    .set({ canAssignWork: true })
    .where(eq(t.users.email, body.email));
  return agent;
}
const add = (boss, extra = { password: TEMP }) =>
  boss.post('/api/employees').send({
    name: 'New Person',
    email: 'new@example.test',
    phone: '',
    whatsappOptIn: false,
    team: 'python',
    designation: 'Intern',
    ...extra,
  });
const signIn = async (password) => {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/login')
    .send({ email: 'new@example.test', password });
  return { agent, res };
};

describe('temporary password from the boss', () => {
  it('opens nothing until the employee chooses their own', async () => {
    const boss = await bossAgent();
    const added = await add(boss).expect(201);
    expect(added.body.employee).toMatchObject({ waiting: true, temporary: true });
    expect(JSON.stringify(added.body)).not.toContain(TEMP);

    const first = await signIn(TEMP);
    expect(first.res.body.user.mustChangePassword).toBe(true);
    await first.agent.get('/api/auth/me').expect(200);
    for (const path of ['/api/assignments', '/api/meetings', '/api/projects']) {
      await first.agent.get(path).expect(403);
    }
    await first.agent.get('/api/auth/me/contact').expect(403);

    const change = (current, password) =>
      first.agent.post('/api/auth/password').send({ current, password });
    await change('wrong-password', OWN).expect(400);
    await change(TEMP, TEMP).expect(400);
    await change(TEMP, OWN).expect(200);
    await first.agent.get('/api/assignments').expect(200);
    expect((await signIn(TEMP)).res.status).toBe(401);
    expect((await signIn(OWN)).res.status).toBe(200);
  });

  it('lets the admin reset a password the partner chose', async () => {
    const boss = await bossAgent();
    const { id } = (await add(boss)).body.employee;
    const { agent } = await signIn(TEMP);
    await agent
      .post('/api/auth/password')
      .send({ current: TEMP, password: OWN })
      .expect(200);
    const reset = await boss
      .post(`/api/employees/${id}/temporary-password`)
      .send({ password: 'boss-resets-it' })
      .expect(200);
    expect(reset.body.employee).toMatchObject({ waiting: true, temporary: true });
    // Signed out, the old password is dead, and the new one is temporary.
    await agent.get('/api/auth/me').expect(401);
    expect((await signIn(OWN)).res.status).toBe(401);
    const again = await signIn('boss-resets-it');
    expect(again.res.status).toBe(200);
    expect(again.res.body.user.mustChangePassword).toBe(true);
    // A reset link works the same way.
    await boss.post(`/api/employees/${id}/invite`).expect(200);
    expect((await signIn('boss-resets-it')).res.status).toBe(401);
  });

  it('signs out anyone using an earlier password', async () => {
    const boss = await bossAgent();
    const { id } = (await add(boss)).body.employee;
    const old = await signIn(TEMP);
    await boss
      .post(`/api/employees/${id}/temporary-password`)
      .send({ password: 'second-temporary' })
      .expect(200);
    await old.agent.get('/api/auth/me').expect(401);
    expect((await signIn(TEMP)).res.status).toBe(401);
    // Two sessions share the temporary one; changing it ends the other.
    const mine = await signIn('second-temporary');
    const other = await signIn('second-temporary');
    await mine.agent
      .post('/api/auth/password')
      .send({ current: 'second-temporary', password: OWN })
      .expect(200);
    await other.agent.get('/api/auth/me').expect(401);
    await mine.agent.get('/api/auth/me').expect(200);
  });

  it('is optional, can replace a link, and only the boss sets it', async () => {
    const boss = await bossAgent();
    await add(boss, { password: 'short' }).expect(400);
    const added = await add(boss, {}).expect(201);
    const { id } = added.body.employee;
    expect(added.body.employee).toMatchObject({ waiting: true, temporary: false });
    const token = added.body.invitation.link.split('#')[1];
    await boss
      .post(`/api/employees/${id}/temporary-password`)
      .send({ password: TEMP })
      .expect(200);
    await request(app)
      .post('/api/auth/accept-invite')
      .send({ token, password: OWN })
      .expect(400);
    const { agent, res } = await signIn(TEMP);
    expect(res.status).toBe(200);
    await agent
      .post(`/api/employees/${id}/temporary-password`)
      .send({ password: 'anything-here' })
      .expect(403);
  });
});
