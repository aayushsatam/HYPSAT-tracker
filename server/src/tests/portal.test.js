const request = require('supertest');
const { createApp } = require('../app');
const config = require('../config');
const { eq } = require('drizzle-orm');
const { t } = require('../db');
const { useDb, makeUser, patch, total } = require('./helpers');

useDb();
const app = createApp();
const original = { ...config };
afterEach(() => {
  Object.assign(config, original);
  delete process.env.FIRST_USER_IS_BOSS;
});

const login = (agent, portal, user) =>
  agent
    .post('/api/auth/login')
    .set('X-Portal', portal)
    .send({ email: user.email, password: 'password123' });
const me = (agent, portal) => agent.get('/api/auth/me').set('X-Portal', portal);
const body = { name: 'x', email: 'x@x.test', password: 'password123' };
const register = (portal) =>
  request(app).post('/api/auth/register').set('X-Portal', portal).send(body);

describe('separate boss and employee sections', () => {
  async function setup() {
    const boss = await makeUser(app, 'boss', { canAssignWork: true });
    const employee = await makeUser(app, 'employee');
    return { boss, employee, browser: request.agent(app) };
  }

  it('keeps both signed in within one browser, without mixing them', async () => {
    const { boss, employee, browser } = await setup();
    await login(browser, 'boss', boss).expect(200);
    await login(browser, 'employee', employee).expect(200);
    expect((await me(browser, 'boss')).body.user.id).toBe(boss.id);
    expect((await me(browser, 'employee')).body.user.id).toBe(employee.id);
    // Signing out of one leaves the other signed in.
    await browser.post('/api/auth/logout').set('X-Portal', 'employee').expect(204);
    await me(browser, 'employee').expect(401);
    await me(browser, 'boss').expect(200);
    // Download links carry the section in the address.
    await browser.get('/api/auth/me?portal=boss').expect(200);
    await browser.get('/api/auth/me?portal=employee').expect(401);
  });

  it('refuses the wrong kind of account in each section', async () => {
    const { boss, employee, browser } = await setup();
    const refused = await login(browser, 'boss', employee).expect(403);
    expect(refused.headers['set-cookie']).toBeUndefined();
    await login(browser, 'employee', boss).expect(403);
    // Losing boss rights ends access to the boss section at once.
    await login(browser, 'boss', boss).expect(200);
    await patch(t.users, eq(t.users.id, boss.id), { canAssignWork: false });
    await me(browser, 'boss').expect(403);
  });

  it('does not let sign-up create a boss, or run when closed', async () => {
    await register('boss').expect(403);
    config.ALLOW_SIGNUP = false;
    await register('employee').expect(403);
    expect(await total(t.users)).toBe(0);
  });

  it('in saved mode, the first account must be created as the boss', async () => {
    process.env.FIRST_USER_IS_BOSS = '1';
    await register('employee').expect(403);
    await register('boss').expect(201);
  });

  it('runs scheduled jobs only with the secret', async () => {
    await request(app).get('/api/cron').expect(404);
    config.CRON_SECRET = 's'.repeat(32);
    await request(app).get('/api/cron').expect(401);
    await request(app)
      .get('/api/cron')
      .set('Authorization', `Bearer ${config.CRON_SECRET}`)
      .expect(200);
  });
});
