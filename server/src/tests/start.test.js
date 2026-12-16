const { createApp } = require('../app');
const { t } = require('../db');
const { useDb, makeProject, byId } = require('./helpers');

useDb();
const app = createApp();

describe('starting a project', () => {
  it('goes live at once, with a hash, a version and meetings', async () => {
    const { project, id } = await makeProject(app);
    expect(project.status).toBe('active');
    expect(project.documentHash).toMatch(/^[a-f\d]{64}$/);
    expect(project.pendingSignerIds).toHaveLength(0);
    const saved = await byId(t.projects, id);
    expect(saved.activatedAt).toBeTruthy();
    expect(saved.signedVersions).toHaveLength(1);
  });

  it('locks the draft: no second start, no plain edits', async () => {
    const { lead, url } = await makeProject(app);
    await lead.agent.patch(url).send({ title: 'x' }).expect(409);
    await lead.agent.delete(url).expect(409);
    await lead.agent.post(`${url}/start`).expect(409);
  });

  it('has no signing routes any more', async () => {
    const { lead, url } = await makeProject(app);
    await lead.agent.post(`${url}/signatures`).send({}).expect(404);
    await lead.agent.post(`${url}/request-signoff`).expect(404);
  });

  it('an amendment keeps the project active and records a new version', async () => {
    const { lead, member, url, id, project } = await makeProject(app);
    await member.agent
      .post(`${url}/amend`)
      .send({ changes: { title: 'x' } })
      .expect(403);
    await lead.agent.post(`${url}/amend`).send({ changes: {} }).expect(400);
    const res = await lead.agent
      .post(`${url}/amend`)
      .send({ changes: { description: 'Changed scope' } })
      .expect(200);
    expect(res.body.project.status).toBe('active');
    expect(res.body.project.documentHash).not.toBe(project.documentHash);
    const saved = await byId(t.projects, id);
    expect(saved.signedVersions.map((v) => v.snapshot.description)).toEqual([
      'D',
      'Changed scope',
    ]);
  });
});
