const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../app');
const { t } = require('../db');
const clock = require('../services/clock');
const { syncRecords } = require('../services/recordsFolder');
const { workDocument, taskSheetDocument } = require('../services/workDocument');
const { useDb, makeUser, byId } = require('./helpers');

useDb();
const app = createApp();
const API = '/api/assignments';

async function setup() {
  clock.set('2026-03-02T09:00:00Z');
  const boss = await makeUser(app, 'boss', { canAssignWork: true });
  const employee = await makeUser(app, 'employee');
  const other = await makeUser(app, 'other');
  const res = await boss.agent
    .post(API)
    .send({
      title: 'Vibration test',
      doneMeans: 'Results uploaded',
      neededBy: '2026-03-06',
      employeeId: employee.id,
      timezone: 'UTC',
    })
    .expect(201);
  const url = `${API}/${res.body.assignment._id}`;
  const get = async () => (await boss.agent.get(url).expect(200)).body.assignment;
  const sign = async (extra = {}) =>
    employee.agent.post(`${url}/sign`).send({
      termsHash: (await get()).termsHash,
      signatureType: 'typed',
      signature: 'Employee Name',
      agreed: true,
      ...extra,
    });
  const revise = (neededBy, title = 'Vibration test') =>
    boss.agent
      .post(`${url}/revise`)
      .send({ title, doneMeans: 'Results uploaded', neededBy });
  return { boss, employee, other, url, get, sign, revise };
}

describe('assigning work', () => {
  it('needs permission, and only the two people can see the record', async () => {
    const { boss, employee, other, url } = await setup();
    await employee.agent.post(API).send({}).expect(403);
    await employee.agent.get(`${API}/people`).expect(403);
    await other.agent.get(url).expect(404);
    await other.agent.get(`${url}/pdf`).expect(404);
    expect((await other.agent.get(API)).body.assignments).toEqual([]);
    await boss.agent.get(url).expect(200);
    await employee.agent.get(url).expect(200);
  });

  it('refuses a screen that shows a different user from the signed-in one', async () => {
    const { boss, employee, url, get, sign } = await setup();
    await sign();
    // A tab still showing the boss, while the cookie now belongs to the employee.
    const res = await employee.agent
      .post(`${url}/submit`)
      .set('X-Screen-User', boss.id)
      .send({ note: 'Done' })
      .expect(409);
    expect(res.body.details).toEqual({ reason: 'user_changed' });
    await employee.agent.get(url).set('X-Screen-User', boss.id).expect(409);
    expect((await get()).status).toBe('in_progress');
    await employee.agent.get(url).set('X-Screen-User', employee.id).expect(200);
    // And the boss can never submit, whatever the screen says.
    await boss.agent.post(`${url}/submit`).send({ note: 'Done' }).expect(403);
  });

  it('needs a finish date from the boss', async () => {
    const { boss, employee } = await setup();
    const body = {
      title: 'No date',
      doneMeans: 'x',
      employeeId: employee.id,
      timezone: 'UTC',
    };
    await boss.agent.post(API).send(body).expect(400);
    await boss.agent
      .post(API)
      .send({ ...body, neededBy: '2026-03-01' })
      .expect(400); // in the past
  });

  it('starts the work when the employee signs, with nothing to approve', async () => {
    const { boss, employee, url, get, sign } = await setup();
    await boss.agent.post(`${url}/sign`).send({}).expect(403);
    expect((await sign({ agreed: false })).status).toBe(400);
    expect((await sign({ dueDate: '2026-04-01' })).status).toBe(400); // not theirs
    expect((await sign({ termsHash: 'a'.repeat(64) })).status).toBe(409);
    const results = await Promise.all([sign(), sign()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const record = await get();
    expect(record).toMatchObject({ status: 'in_progress', activeVersion: 1 });
    expect(record.agreements).toHaveLength(1);
    expect(record.agreements[0]).toMatchObject({
      dueDate: '2026-03-06',
      signature: 'Employee Name',
    });
    expect(record.agreements[0]).not.toHaveProperty('ip');
    expect((await byId(t.assignments, record._id)).agreements[0].ip).toBeTruthy();
    await boss.agent.post(`${url}/decision`).send({}).expect(404);
    await employee.agent.put(url).send({}).expect(404);
    await boss.agent.delete(url).expect(404);
  });

  it('needs a new signature when the boss changes the date', async () => {
    const { get, sign, revise } = await setup();
    await sign();
    const oldHash = (await get()).termsHash;
    await revise('2026-03-10').expect(200);
    expect(await get()).toMatchObject({
      status: 'awaiting_estimate',
      activeVersion: null,
    });
    expect((await sign({ termsHash: oldHash })).status).toBe(409);
    expect((await sign()).status).toBe(200);
    const record = await get();
    expect(record.agreements.map((g) => g.dueDate)).toEqual(['2026-03-06', '2026-03-10']);
  });

  it('cannot be signed after the date has passed', async () => {
    const { sign, revise } = await setup();
    clock.set('2026-04-01T09:00:00Z');
    expect((await sign()).status).toBe(409);
    await revise('2026-04-10').expect(200);
    expect((await sign()).status).toBe(200);
  });

  it('keeps updates, which only the employee can add while working', async () => {
    const { boss, employee, url, get, sign } = await setup();
    const add = (who, text) => who.agent.post(`${url}/updates`).send({ text });
    await add(employee, 'too early').expect(409);
    await sign();
    await add(boss, 'not mine').expect(403);
    await add(employee, '  ').expect(400);
    await add(employee, 'Rig is built').expect(200);
    await add(employee, 'First run done').expect(200);
    expect((await get()).updates.map((u) => u.text)).toEqual([
      'Rig is built',
      'First run done',
    ]);
    await employee.agent.post(`${url}/submit`).send({ note: 'Done' }).expect(200);
    await add(employee, 'too late').expect(409);
  });

  it('flags lateness only after the whole agreed day, and records notices', async () => {
    const { boss, employee, url, get, sign } = await setup();
    await sign();
    const notice = { message: 'This is late' };
    clock.set('2026-03-06T23:00:00Z');
    expect((await get()).overdue).toBe(false);
    await boss.agent.post(`${url}/late-notice`).send(notice).expect(409);
    clock.set('2026-03-07T01:00:00Z');
    expect((await get()).overdue).toBe(true);
    await employee.agent.post(`${url}/late-notice`).send(notice).expect(403);
    const sent = await boss.agent.post(`${url}/late-notice`).send(notice).expect(200);
    const replyUrl = `${url}/notices/${sent.body.assignment.notices[0]._id}/reply`;
    await boss.agent.post(replyUrl).send({ reply: 'x' }).expect(403);
    await employee.agent.post(replyUrl).send({ reply: 'Part was late' }).expect(200);
    await employee.agent.post(replyUrl).send({ reply: 'again' }).expect(409);
    await employee.agent.post(`${url}/submit`).send({ note: 'Done' }).expect(200);
    const record = await get();
    expect(record).toMatchObject({ submittedLate: true, overdue: false });
    expect(record.notices[0].reply).toBe('Part was late');
  });

  it('does not count review time, and keeps the date when sent back', async () => {
    const { boss, employee, url, get, sign } = await setup();
    await sign();
    clock.set('2026-03-05T10:00:00Z');
    await employee.agent.post(`${url}/submit`).send({ note: 'Done' }).expect(200);
    clock.set('2026-03-20T10:00:00Z');
    expect((await get()).submittedLate).toBe(false);
    await boss.agent.post(`${url}/review`).send({ approve: false }).expect(400);
    await boss.agent
      .post(`${url}/review`)
      .send({ approve: false, comment: 'Results missing' })
      .expect(200);
    expect(await get()).toMatchObject({ status: 'in_progress', overdue: true });
  });

  it('puts date, updates, status and signature in the PDFs', async () => {
    const { boss, employee, other, url, get, sign } = await setup();
    await sign();
    await employee.agent
      .post(`${url}/updates`)
      .send({ text: 'Rig is built' })
      .expect(200);
    const record = await get();
    const words = (blocks) =>
      blocks.map(([, value]) => (typeof value === 'string' ? value : '')).join('\n');
    for (const blocks of [
      workDocument(record, clock.now()),
      taskSheetDocument([record], clock.now()),
    ]) {
      const text = words(blocks);
      expect(text).toContain('Finish date: 6 March 2026');
      expect(text).toContain('Date signed: 2 March 2026');
      expect(text).toContain('Rig is built');
      expect(text).toContain('In progress');
      expect(blocks.some(([kind]) => kind === 'signature')).toBe(true);
    }
    await boss.agent
      .get(`${url}/pdf`)
      .expect(200)
      .expect('Content-Disposition', /work-signed-2026-03-02\.pdf/);
    for (const who of [boss, employee]) {
      await who.agent
        .get(`${API}/sheet`)
        .expect(200)
        .expect('Content-Disposition', /task-sheet-2026-03-02\.pdf/);
    }
    await boss.agent.get(`${API}/sheet?employeeId=${employee.id}`).expect(200);
    // Others get nothing, even when they name the employee.
    await other.agent.get(`${API}/sheet?employeeId=${employee.id}`).expect(404);
  });

  it('saves copies for each employee in the records folder', async () => {
    const { sign } = await setup();
    await sign();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'records-'));
    const seen = new Map();
    expect(await syncRecords(folder, seen)).toBe(2);
    expect(await syncRecords(folder, seen)).toBe(0); // nothing changed
    const [person] = fs.readdirSync(folder);
    const files = fs.readdirSync(path.join(folder, person)).sort();
    expect(files[0]).toMatch(/^Signed - Vibration test .*\.pdf$/);
    expect(files[1]).toBe('Task sheet 2026-03-02.pdf');
    for (const f of files) {
      const bytes = fs.readFileSync(path.join(folder, person, f));
      expect(bytes.subarray(0, 4).toString()).toBe('%PDF');
    }
    fs.rmSync(folder, { recursive: true, force: true });
  });
});
