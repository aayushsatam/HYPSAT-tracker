const { createApp } = require('../app');
const { useDb, makeProject, makeUser } = require('./helpers');

useDb();
const app = createApp();

describe('workplace', () => {
  it('lets each person write in their own section and everyone remark', async () => {
    const { lead, member, approver, url } = await makeProject(app);
    const posted = await member.agent
      .post(`${url}/workplace/updates`)
      .send({ text: 'Finished the MOU draft' })
      .expect(201);
    const updateId = posted.body.update._id;
    const mine = `${url}/workplace/updates/${updateId}`;

    // Only the author edits or deletes.
    await lead.agent.patch(mine).send({ text: 'x' }).expect(403);
    await approver.agent.delete(mine).expect(403);
    await member.agent
      .patch(mine)
      .send({ text: 'Finished the MOU draft v2' })
      .expect(200);

    // Anyone on the project remarks; only on their own remarks can they delete.
    const remark = await lead.agent
      .post(`${mine}/remarks`)
      .send({ text: 'Looks good' })
      .expect(201);
    await approver.agent.post(`${mine}/remarks`).send({ text: 'Agreed' }).expect(201);
    await member.agent.delete(`${mine}/remarks/${remark.body.remark._id}`).expect(403);

    const all = (await approver.agent.get(`${url}/workplace`).expect(200)).body.updates;
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      text: 'Finished the MOU draft v2',
      userName: member.name,
    });
    expect(all[0].editedAt).toBeTruthy();
    expect(all[0].remarks.map((r) => r.text)).toEqual(['Looks good', 'Agreed']);

    await lead.agent.delete(`${mine}/remarks/${remark.body.remark._id}`).expect(204);
    await member.agent.delete(mine).expect(204);
    expect((await lead.agent.get(`${url}/workplace`)).body.updates).toHaveLength(0);
  });

  it('lets the admin write their own update too', async () => {
    const { lead, member, url } = await makeProject(app);
    const posted = await lead.agent
      .post(`${url}/workplace/updates`)
      .send({ text: 'Sent the MOU to legal' })
      .expect(201);
    await member.agent
      .post(`${url}/workplace/updates/${posted.body.update._id}/remarks`)
      .send({ text: 'Thanks' })
      .expect(201);
  });

  it('keeps outsiders out and rejects empty text', async () => {
    const { member, url } = await makeProject(app);
    const outsider = await makeUser(app, 'outsider');
    await outsider.agent.get(`${url}/workplace`).expect(403);
    await outsider.agent
      .post(`${url}/workplace/updates`)
      .send({ text: 'hi' })
      .expect(403);
    await member.agent.post(`${url}/workplace/updates`).send({ text: '  ' }).expect(400);
  });
});
