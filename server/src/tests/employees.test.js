const request = require('supertest');
const { createApp } = require('../app');
const config = require('../config');
const { t } = require('../db');
const mailer = require('../services/mailer');
const clock = require('../services/clock');
const { useDb, makeUser, byId } = require('./helpers');

useDb();
const app = createApp();
const original = { ...config };
const originalFirst = process.env.FIRST_USER_IS_BOSS;
afterEach(() => {
  jest.restoreAllMocks();
  Object.assign(config, original);
  process.env.FIRST_USER_IS_BOSS = originalFirst ?? '';
});

const API = '/api/employees';
const person = {
  name: 'Ravi',
  email: 'Ravi@company.com',
  phone: '+919999999999',
  whatsappOptIn: true,
  team: 'aiml',
  designation: 'Engineer',
};
const tokenIn = (link) => link.split('#')[1];

async function setup() {
  const boss = await makeUser(app, 'boss', { canAssignWork: true });
  const staff = await makeUser(app, 'staff');
  const otherBoss = await makeUser(app, 'otherboss', { canAssignWork: true });
  const added = await boss.agent.post(API).send(person).expect(201);
  return { boss, staff, otherBoss, added: added.body, id: added.body.employee.id };
}

const accept = (token, password = 'my-own-password') =>
  request(app).post('/api/auth/accept-invite').send({ token, password });
const login = (password) =>
  request(app).post('/api/auth/login').send({ email: 'ravi@company.com', password });

describe('employees', () => {
  it('only bosses manage them, each their own', async () => {
    const { boss, staff, otherBoss, id } = await setup();
    await staff.agent.get(API).expect(403);
    await staff.agent.post(API).send(person).expect(403);
    expect((await otherBoss.agent.get(API)).body.employees).toEqual([]);
    await otherBoss.agent.delete(`${API}/${id}`).expect(404);
    expect((await boss.agent.get(API)).body.employees).toMatchObject([
      { name: 'Ravi', email: 'ravi@company.com', waiting: true },
    ]);
    await boss.agent.post(API).send(person).expect(409);
    await boss.agent
      .post(API)
      .send({ ...person, email: 'x@company.com', phone: '999' })
      .expect(400);
  });

  it('needs a designation, and any team given must be a known one', async () => {
    const { boss, id } = await setup();
    const next = { ...person, email: 'x@company.com' };
    // A team is no longer asked for when registering.
    const { team: _team, ...noTeam } = next;
    await boss.agent.post(API).send(noTeam).expect(201);
    next.email = 'y@company.com';
    await boss.agent
      .post(API)
      .send({ ...next, team: 'sales' })
      .expect(400);
    await boss.agent
      .post(API)
      .send({ ...next, designation: '  ' })
      .expect(400);

    const { email: _email, ...details } = person;
    await boss.agent
      .patch(`${API}/${id}`)
      .send({ ...details, team: 'hydrogen_cell', designation: 'Team lead' })
      .expect(200);
    expect((await boss.agent.get(API)).body.employees).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ team: 'hydrogen_cell', designation: 'Team lead' }),
      ]),
    );
  });

  it('lets only the employee set the password, once', async () => {
    const { boss, added, id } = await setup();
    const token = tokenIn(added.invitation.link);
    const stored = JSON.stringify(await byId(t.users, id));
    expect(stored).not.toContain(token);
    const results = await Promise.all([accept(token), accept(token)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    await login('my-own-password').expect(200);
    // The boss can still send a fresh link, which ends the old password.
    await boss.agent.post(`${API}/${id}/invite`).expect(200);
    await login('my-own-password').expect(401);
  });

  it('deletes someone who signed in: closes the account, keeps the row', async () => {
    const { boss, added, id } = await setup();
    await accept(tokenIn(added.invitation.link));
    await login('my-own-password').expect(200);
    await boss.agent.delete(`${API}/${id}`).expect(204);
    // Gone from the list and unable to sign in, with the same email free again.
    const list = await boss.agent.get(API).expect(200);
    expect(list.body.employees.some((e) => e.id === id)).toBe(false);
    await login('my-own-password').expect(401);
    const row = await byId(t.users, id);
    expect(row.deletedAt).not.toBeNull();
    expect(row.email).not.toBe('ravi@company.com');
  });

  it('expires old links and replaces them with new ones', async () => {
    const { boss, added, id } = await setup();
    const old = tokenIn(added.invitation.link);
    clock.advanceDays(4);
    await accept(old).expect(400);
    const again = await boss.agent.post(`${API}/${id}/invite`).expect(200);
    await accept(old).expect(400);
    await accept(tokenIn(again.body.invitation.link)).expect(200);
  });

  it('hides the link from the boss when it was delivered', async () => {
    config.SMTP_HOST = 'smtp.example.com';
    const send = jest.spyOn(mailer, 'send').mockResolvedValue();
    const { added } = await setup();
    expect(added.invitation).toEqual({ sent: ['email'], failed: [], link: null });
    expect(send.mock.calls[0][0].to).toBe('ravi@company.com');
    expect(send.mock.calls[0][0].text).toContain('/invite#');
  });

  it('uses the saved details, and respects a refusal of WhatsApp', async () => {
    const { boss, added } = await setup();
    const people = (await boss.agent.get('/api/assignments/people')).body.people;
    expect(people.map((p) => p.email)).toContain('ravi@company.com');
    const agent = request.agent(app);
    await agent
      .post('/api/auth/accept-invite')
      .send({ token: tokenIn(added.invitation.link), password: 'my-own-password' })
      .expect(200);
    const { contact } = (await agent.get('/api/auth/me/contact')).body;
    expect(contact).toEqual({ phone: '+919999999999', whatsappOptIn: true });
    await agent
      .put('/api/auth/me/contact')
      .send({ phone: contact.phone, whatsappOptIn: false })
      .expect(200);
    const { name, phone, team, designation } = person;
    await boss.agent
      .patch(`${API}/${added.employee.id}`)
      .send({ name, phone, team, designation, whatsappOptIn: true })
      .expect(409);
  });

  it('can remove someone who never signed in', async () => {
    const { boss, id } = await setup();
    await boss.agent.delete(`${API}/${id}`).expect(204);
    expect(await byId(t.users, id)).toBeNull();
  });

  it('in saved mode, makes only the very first account the boss', async () => {
    process.env.FIRST_USER_IS_BOSS = '1';
    const first = await makeUser(app, 'first');
    const second = await makeUser(app, 'second');
    expect((await byId(t.users, first.id)).canAssignWork).toBe(true);
    expect((await byId(t.users, second.id)).canAssignWork).toBe(false);
  });
});
