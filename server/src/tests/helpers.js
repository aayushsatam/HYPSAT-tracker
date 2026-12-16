const request = require('supertest');
const { getTableName, eq, sql, count } = require('drizzle-orm');
const { connectDb, disconnectDb, db, t, withIds } = require('../db');
const clock = require('../services/clock');

const TABLES = Object.values(t).map((table) => `"${getTableName(table)}"`);

/** An in-process Postgres per test file; emptied after every test. */
function useDb() {
  beforeAll(async () => {
    await connectDb('pglite:memory');
  }, 120000);
  afterEach(async () => {
    clock.reset();
    await db.execute(sql.raw(`truncate table ${TABLES.join(', ')} cascade`));
  });
  afterAll(async () => {
    await disconnectDb();
  });
}

/** Small readers for tests that look at the database directly. */
const rows = async (table, where) => withIds(await db.select().from(table).where(where));
const one = async (table, where) => (await rows(table, where))[0] ?? null;
const total = async (table, where) =>
  (await db.select({ n: count() }).from(table).where(where))[0].n;
const byId = (table, id) => one(table, eq(table.id, id));
const patch = (table, where, values) => db.update(table).set(values).where(where);

/** Registers a user and returns a cookie-keeping agent for them. */
async function makeUser(app, name, extra = {}) {
  const agent = request.agent(app);
  const email = `${name}@example.test`;
  const res = await agent
    .post('/api/auth/register')
    .send({ name, email, password: 'password123' });
  if (res.status !== 201) throw new Error(JSON.stringify(res.body));
  const id = res.body.user.id;
  if (Object.keys(extra).length) await patch(t.users, eq(t.users.id, id), extra);
  return { agent, id, email, name };
}

/** A started project with a lead, a member and an approver. */
async function makeProject(app, overrides = {}) {
  const lead = await makeUser(app, 'lead', { canCreateProjects: true });
  const member = await makeUser(app, 'member');
  const approver = await makeUser(app, 'approver');
  const created = await lead.agent
    .post('/api/projects')
    .send({ title: 'T', description: 'D', deadline: '2099-01-01', ...overrides })
    .expect(201);
  const id = created.body.project._id;
  const url = `/api/projects/${id}`;
  for (const [user, projectRole] of [
    [member, 'member'],
    [approver, 'approver'],
  ]) {
    await lead.agent
      .post(`${url}/members`)
      .send({ email: user.email, projectRole, mustSign: true })
      .expect(201);
  }
  const res = await lead.agent.post(`${url}/start`).expect(200);
  return { lead, member, approver, id, url, project: res.body.project };
}

module.exports = { useDb, makeUser, makeProject, rows, one, total, byId, patch };
