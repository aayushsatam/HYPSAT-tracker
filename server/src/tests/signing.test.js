const { createApp } = require('../app');
const { t, db } = require('../db');
const { useDb, makeProject, makeUser, total, byId } = require('./helpers');

useDb();
const app = createApp();

describe('signing', () => {
  it('computes a hash and waits for every required signer', async () => {
    const { project, sign, lead } = await makeProject(app);
    expect(project.status).toBe('pending_signatures');
    expect(project.documentHash).toMatch(/^[a-f\d]{64}$/);
    const res = await sign(lead);
    expect(res.status).toBe(201);
    expect(res.body.project.status).toBe('pending_signatures');
  });

  it('rejects a hash mismatch, and non-signers', async () => {
    const { sign, lead, url } = await makeProject(app);
    const outsider = await makeUser(app, 'outsider');
    expect((await sign(lead, { documentHash: 'a'.repeat(64) })).status).toBe(409);
    await outsider.agent.post(`${url}/signatures`).send({}).expect(403);
    expect(await total(t.signatures)).toBe(0);
  });

  it('rejects double signing, including simultaneous requests', async () => {
    const { sign, lead } = await makeProject(app);
    const results = await Promise.all([sign(lead), sign(lead)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await sign(lead)).status).toBe(409);
    expect(await total(t.signatures)).toBe(1);
  });

  it('finishes a signature that was saved without updating the project', async () => {
    const { sign, lead, id, project } = await makeProject(app);
    await db.insert(t.signatures).values({
      projectId: id,
      revision: project.revision,
      userId: lead.id,
      type: 'typed',
      signature: 'lead',
      signedAt: new Date(),
      documentHash: project.documentHash,
    });
    expect((await sign(lead)).status).toBe(201);
    expect((await byId(t.projects, id)).pendingSignerIds).toHaveLength(2);
  });

  it('activates exactly once when the last signatures arrive together', async () => {
    const { sign, lead, member, approver, id } = await makeProject(app);
    const results = await Promise.all([sign(lead), sign(member), sign(approver)]);
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    const saved = await byId(t.projects, id);
    expect(saved.status).toBe('active');
    expect(saved.pendingSignerIds).toHaveLength(0);
    expect(saved.activatedAt).toBeTruthy();
    expect(saved.signedVersions).toHaveLength(1);
  });

  it('locks content after the final signature', async () => {
    const { signAll, lead, url } = await makeProject(app);
    await signAll();
    await lead.agent.patch(url).send({ title: 'x' }).expect(409);
    await lead.agent.delete(url).expect(409);
    await lead.agent.post(`${url}/request-signoff`).expect(409);
  });

  it('an amendment invalidates signatures and keeps the signed version', async () => {
    const { signAll, sign, lead, member, url, id, project } = await makeProject(app);
    await signAll();
    await member.agent
      .post(`${url}/amend`)
      .send({ changes: { title: 'x' } })
      .expect(403);
    await lead.agent.post(`${url}/amend`).send({ changes: {} }).expect(400);
    const res = await lead.agent
      .post(`${url}/amend`)
      .send({ changes: { description: 'Changed scope' } })
      .expect(200);
    expect(res.body.project.status).toBe('pending_signatures');
    expect(res.body.project.documentHash).not.toBe(project.documentHash);
    expect(res.body.project.pendingSignerIds).toHaveLength(3);
    // A signer still looking at the old text cannot sign the new one.
    expect((await sign(lead, { documentHash: project.documentHash })).status).toBe(409);
    await signAll();
    const saved = await byId(t.projects, id);
    expect(saved.status).toBe('active');
    expect(saved.signedVersions.map((v) => v.snapshot.description)).toEqual([
      'D',
      'Changed scope',
    ]);
  });
});
