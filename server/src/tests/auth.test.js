const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { db, t } = require('../db');
const { createApp } = require('../app');
const auth = require('../middleware/auth');
const { errorHandler } = require('../services/http');
const { useDb, makeUser } = require('./helpers');

useDb();
const app = createApp();

// A tiny app that exposes each middleware on its own.
const probe = express();
probe.use(cookieParser());
const ok = (req, res) => res.json({ ok: true });
probe.get('/auth', auth.requireAuth, ok);
probe.get('/admin', auth.requireAuth, auth.requireGlobalRole('admin'), ok);
probe.get('/p/:projectId', auth.requireAuth, auth.requireProjectRole(['lead']), ok);
probe.get(
  '/v/:projectId',
  auth.requireAuth,
  auth.requireProjectRole(['lead'], { adminCanView: true }),
  ok,
);
probe.use(errorHandler);

const cookieFor = async (user) => {
  const res = await user.agent
    .post('/api/auth/login')
    .send({ email: user.email, password: 'password123' });
  return res.headers['set-cookie'];
};
const get = (url, cookie) =>
  request(probe)
    .get(url)
    .set('Cookie', cookie ?? []);

describe('auth routes', () => {
  it('registers, reads me, logs out; cookie is httpOnly', async () => {
    const agent = request.agent(app);
    const res = await agent
      .post('/api/auth/register')
      .send({ name: 'A', email: 'A@x.test', password: 'password123' });
    expect(res.status).toBe(201);
    expect(res.headers['set-cookie'][0]).toMatch(/HttpOnly/);
    expect(res.body.user).not.toHaveProperty('passwordHash');
    expect((await agent.get('/api/auth/me')).body.user.email).toBe('a@x.test');
    await agent.post('/api/auth/logout').expect(204);
    await agent.get('/api/auth/me').expect(401);
  });

  it('rejects a duplicate email, a wrong password and self-assigned roles', async () => {
    await makeUser(app, 'bob');
    const body = { name: 'b', email: 'bob@example.test', password: 'password123' };
    await request(app).post('/api/auth/register').send(body).expect(409);
    await request(app)
      .post('/api/auth/login')
      .send({ email: body.email, password: 'wrong-password' })
      .expect(401);
    await request(app)
      .post('/api/auth/register')
      .send({ ...body, email: 'c@x.test', globalRole: 'admin' })
      .expect(400);
  });

  it('rejects operator objects in place of strings', async () => {
    await request(app)
      .post('/api/auth/login')
      .send({ email: { $ne: null }, password: 'x' })
      .expect(400);
  });
});

describe('middleware', () => {
  it('requireAuth: unauthorized, forged and correct', async () => {
    const user = await makeUser(app, 'u');
    await get('/auth').expect(401);
    await get('/auth', ['token=forged']).expect(401);
    await get('/auth', await cookieFor(user)).expect(200);
  });

  it('requireGlobalRole: wrong and correct role', async () => {
    const user = await makeUser(app, 'u');
    const admin = await makeUser(app, 'root', { globalRole: 'admin' });
    await get('/admin').expect(401);
    await get('/admin', await cookieFor(user)).expect(403);
    await get('/admin', await cookieFor(admin)).expect(200);
  });

  it('requireProjectRole: outsider, wrong role, correct role, admin view', async () => {
    const lead = await makeUser(app, 'lead');
    const member = await makeUser(app, 'member');
    const outsider = await makeUser(app, 'outsider');
    const admin = await makeUser(app, 'root', { globalRole: 'admin' });
    const [{ id: projectId }] = await db
      .insert(t.projects)
      .values({
        title: 'T',
        description: 'D',
        deadline: '2099-01-01',
        createdBy: lead.id,
      })
      .returning({ id: t.projects.id });
    await db.insert(t.projectMembers).values([
      { projectId, userId: lead.id, projectRole: 'lead' },
      { projectId, userId: member.id, projectRole: 'member' },
    ]);
    const url = `/p/${projectId}`;
    await get(url).expect(401);
    await get(url, await cookieFor(outsider)).expect(403);
    await get(url, await cookieFor(member)).expect(403);
    await get(url, await cookieFor(lead)).expect(200);
    await get(url, await cookieFor(admin)).expect(403);
    await get(`/v/${projectId}`, await cookieFor(admin)).expect(200);
  });
});
