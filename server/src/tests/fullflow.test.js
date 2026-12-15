// End to end through the HTTP API: create, sign, meet, report, minutes, export.
const request = require('supertest');
const { createApp } = require('../app');
const mailer = require('../services/mailer');
const llmClient = require('../services/llmClient');
const offline = require('../services/offlineLlm');
const { runJobs } = require('../jobs');
const { DAY_MS } = require('../services/dates');
const clock = require('../services/clock');
const { t } = require('../db');
const { useDb, makeProject, makeUser, total } = require('./helpers');

useDb();
const app = createApp();
afterEach(() => jest.restoreAllMocks());

const pdfBuffer = (agent, url) =>
  agent
    .get(url)
    .buffer(true)
    .parse((res, done) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });

it('runs the full project flow', async () => {
  const send = jest.spyOn(mailer, 'send');
  jest.spyOn(llmClient, 'complete').mockImplementation(async ({ prompt }) => ({
    text: offline.write(prompt),
    model: 'mock-model',
  }));

  const { lead, member, approver, url, signAll } = await makeProject(app);

  // Signature reminders go out once, even if the job re-runs.
  await runJobs();
  await runJobs();
  expect(send).toHaveBeenCalledTimes(3);

  await signAll();
  await pdfBuffer(approver.agent, `${url}/pdf`)
    .expect(200)
    .expect('Content-Type', /pdf/)
    .expect((res) => expect(res.body.subarray(0, 4).toString()).toBe('%PDF'));

  const { meetings } = (await lead.agent.get(`${url}/meetings`)).body;
  const first = meetings[0];
  const meetingUrl = `${url}/meetings/${first._id}`;
  await lead.agent.patch(meetingUrl).send({ scribeId: member.id }).expect(200);
  await member.agent
    .put(`${meetingUrl}/checkins/${member.id}`)
    .send({ done: 'API', blocked: 'Waiting on keys', next: 'UI' })
    .expect(200);

  // Minutes cannot be filed before the meeting.
  await member.agent.post(`${meetingUrl}/minutes`).send({ content: 'early' }).expect(409);

  // 20 hours before: reminders and the draft report, each exactly once.
  clock.set(new Date(new Date(first.scheduledAt).getTime() - (20 * DAY_MS) / 24));
  await runJobs();
  const reminders = await total(t.reminderLogs);
  const emails = send.mock.calls.length;
  await runJobs();
  expect(await total(t.reminderLogs)).toBe(reminders);
  expect(send).toHaveBeenCalledTimes(emails);
  expect(await total(t.meetingReports)).toBe(1);
  await approver.agent.get(`${meetingUrl}/report`).expect(404);
  await lead.agent.post(`${meetingUrl}/report/publish`).expect(200);
  await approver.agent.get(`${meetingUrl}/report`).expect(200);

  // Meeting happens; only the scribe or lead writes minutes, once.
  clock.set(new Date(new Date(first.scheduledAt).getTime() + DAY_MS / 24));
  const minutes = {
    content: 'Discussed keys',
    decisions: ['Escalate'],
    actionItems: [{ title: 'Get keys', assigneeId: member.id, dueDate: '2098-01-01' }],
  };
  await approver.agent.post(`${meetingUrl}/minutes`).send(minutes).expect(403);
  const results = await Promise.all([
    member.agent.post(`${meetingUrl}/minutes`).send(minutes),
    lead.agent.post(`${meetingUrl}/minutes`).send(minutes),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);

  // Locked: no edit route, corrections are appended and the original stays.
  await lead.agent.put(`${meetingUrl}/minutes`).send(minutes).expect(404);
  await approver.agent
    .post(`${meetingUrl}/minutes/addenda`)
    .send({ text: 'x' })
    .expect(403);
  await lead.agent
    .post(`${meetingUrl}/minutes/addenda`)
    .send({ text: 'Correction' })
    .expect(201);
  const stored = (await approver.agent.get(`${meetingUrl}/minutes`)).body.minutes;
  expect(stored.content).toBe('Discussed keys');
  expect(stored.addenda.map((a) => a.text)).toEqual(['Correction']);

  // The new action item feeds the next meeting.
  const second = (await lead.agent.get(`${url}/meetings/${meetings[1]._id}`)).body;
  expect(second.actionItems.map((i) => i.title)).toEqual(['Get keys']);

  await pdfBuffer(approver.agent, `${meetingUrl}/pdf`).expect(200);

  const log = (await lead.agent.get(`${url}/audit`)).body.entries.map((e) => e.action);
  expect(log).toEqual(
    expect.arrayContaining([
      'signature.sign',
      'project.lock',
      'report.publish',
      'minutes.lock',
      'minutes.addendum',
    ]),
  );
  await member.agent.get(`${url}/audit`).expect(403);
});

describe('hardening', () => {
  it('sets security headers and rejects unsafe keys and foreign origins', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['content-security-policy']).toBeDefined();
    await request(app)
      .post('/api/auth/login')
      .send({ email: 'a@x.test', password: 'p', $where: '1' })
      .expect(400);
    await request(app)
      .post('/api/auth/logout')
      .set('Origin', 'https://evil.example')
      .expect(403);
  });

  it('rate limits repeated logins', async () => {
    const limited = createApp({ rateLimits: true });
    await makeUser(app, 'someone');
    let last;
    for (let i = 0; i < 21; i += 1) {
      last = await request(limited)
        .post('/api/auth/login')
        .send({ email: 'someone@example.test', password: 'wrong' });
    }
    expect(last.status).toBe(429);
  });
});
