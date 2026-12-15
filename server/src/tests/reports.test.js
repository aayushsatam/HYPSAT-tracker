const { createApp } = require('../app');
const { asc } = require('drizzle-orm');
const { db, t, withId } = require('../db');
const llmClient = require('../services/llmClient');
const reports = require('../services/reports');
const { DAY_MS } = require('../services/dates');
const clock = require('../services/clock');
const { useDb, makeProject, total, one } = require('./helpers');

useDb();
const app = createApp();

const good = {
  summary: 'ok',
  status: 'on_track',
  achievements: [],
  blockers: [],
  risks: [],
  memberHighlights: [{ member: 'member', highlight: 'no update submitted' }],
  suggestedAgenda: [],
};
const reply = (value) => ({
  text: typeof value === 'string' ? value : JSON.stringify(value),
  model: 'mock-model',
});

let complete;
beforeEach(() => {
  complete = jest.spyOn(llmClient, 'complete').mockResolvedValue(reply(good));
});
afterEach(() => jest.restoreAllMocks());

async function setup() {
  const ctx = await makeProject(app);
  await ctx.signAll();
  const meeting = withId(
    (await db.select().from(t.meetings).orderBy(asc(t.meetings.scheduledAt)))[0],
  );
  const path = `${ctx.url}/meetings/${meeting._id}/report`;
  return { ...ctx, meeting, path };
}

describe('LLM contract', () => {
  it('retries with the validation error appended, then succeeds', async () => {
    complete
      .mockResolvedValueOnce(reply('not json'))
      .mockResolvedValueOnce(reply({ ...good, status: 'great' }));
    const result = await reports.generateJson({ a: 1 });
    expect(result.data).toEqual(good);
    expect(complete).toHaveBeenCalledTimes(3);
    const prompts = complete.mock.calls.map(([call]) => call.prompt);
    expect(prompts[1]).toContain(prompts[0]);
    expect(prompts[1]).toContain('Not valid JSON');
    expect(prompts[2]).toContain('status');
    // Errors replace each other; they do not pile up.
    expect(prompts[2]).not.toContain('Not valid JSON');
  });

  it('gives up after two retries and saves nothing', async () => {
    complete.mockResolvedValue(reply('{}'));
    const { lead, path } = await setup();
    await lead.agent.post(`${path}/generate`).expect(502);
    expect(complete).toHaveBeenCalledTimes(3);
    expect(await total(t.meetingReports)).toBe(0);
  });

  it('a failed regeneration keeps the earlier draft', async () => {
    const { lead, path } = await setup();
    await lead.agent.post(`${path}/generate`).expect(201);
    complete.mockRejectedValue(new Error('network'));
    await lead.agent.post(`${path}/generate`).expect(502);
    const saved = await one(t.meetingReports);
    expect(saved.status).toBe('draft');
    expect(saved.generatedJson.summary).toBe('ok');
  });
});

describe('report workflow', () => {
  it('hides drafts from approvers and members until published', async () => {
    const { lead, approver, member, path } = await setup();
    await approver.agent.post(`${path}/generate`).expect(403);
    await lead.agent.post(`${path}/generate`).expect(201);
    for (const user of [approver, member]) {
      await user.agent.get(path).expect(404);
    }
    await approver.agent.get(path.replace(/report$/, 'pdf')).expect(404);
    await approver.agent.put(path).send(good).expect(403);
    await approver.agent.post(`${path}/publish`).expect(403);

    await lead.agent
      .put(path)
      .send({ ...good, summary: 'edited' })
      .expect(200);
    await lead.agent.post(`${path}/publish`).expect(200);
    const res = await approver.agent.get(path).expect(200);
    expect(res.body.report.generatedJson.summary).toBe('edited');
    expect(res.body.report.editedBy).toBe(lead.id);
    expect(res.body.report.inputJson.meeting.weekNumber).toBe(1);
    await lead.agent.put(path).send(good).expect(409);
    await lead.agent.post(`${path}/generate`).expect(409);
  });

  it('cron drafts once per meeting, only within 24 hours', async () => {
    const { meeting } = await setup();
    expect(await reports.generateDueReports()).toBe(0);
    clock.set(new Date(meeting.scheduledAt.getTime() - DAY_MS / 2));
    const runs = await Promise.all([
      reports.generateDueReports(),
      reports.generateDueReports(),
    ]);
    expect(runs[0] + runs[1]).toBe(1);
    expect(await reports.generateDueReports()).toBe(0);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(await total(t.meetingReports)).toBe(1);
  });
});
