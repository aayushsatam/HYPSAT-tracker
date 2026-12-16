const { createApp } = require('../app');
const { useDb, makeProject } = require('./helpers');

useDb();
const app = createApp();

// Everything a partner's screens ask for must work for a member and an approver.
describe('partner side', () => {
  it.each(['member', 'approver'])('a %s can load and use the project', async (who) => {
    const ctx = await makeProject(app);
    const me = ctx[who];
    const { url } = ctx;

    // The sidebar, the Work page and the reminders.
    const projects = (await me.agent.get('/api/projects').expect(200)).body.projects;
    expect(projects.map((p) => p._id)).toContain(ctx.id);
    await me.agent.get('/api/assignments').expect(200);
    await me.agent.get('/api/meetings').expect(200);

    // The project page.
    const detail = (await me.agent.get(url).expect(200)).body;
    expect(detail.myRole).toBe(who);
    await me.agent.get(`${url}/meetings`).expect(200);
    await me.agent.get(`${url}/feed`).expect(200);
    await me.agent.get(`${url}/updates-summary`).expect(200);
    await me.agent.get(`${url}/pdf`).expect(200);

    // Workplace: write their own update, remark on the admin's, read everything.
    const mine = await me.agent
      .post(`${url}/workplace/updates`)
      .send({ text: `${who} update` })
      .expect(201);
    const admins = await ctx.lead.agent
      .post(`${url}/workplace/updates`)
      .send({ text: 'admin update' })
      .expect(201);
    await me.agent
      .post(`${url}/workplace/updates/${admins.body.update._id}/remarks`)
      .send({ text: 'noted' })
      .expect(201);
    await ctx.lead.agent
      .post(`${url}/workplace/updates/${mine.body.update._id}/remarks`)
      .send({ text: 'thanks' })
      .expect(201);
    const all = (await me.agent.get(`${url}/workplace`).expect(200)).body.updates;
    expect(all).toHaveLength(2);

    // The updates chat shows the workplace update.
    const feed = (await me.agent.get(`${url}/feed`)).body.items;
    expect(feed.filter((i) => i.type === 'workupdate')).toHaveLength(2);

    // They cannot change the admin's section, nor admin-only things.
    await me.agent
      .patch(`${url}/workplace/updates/${admins.body.update._id}`)
      .send({ text: 'hacked' })
      .expect(403);
    await me.agent.post(`${url}/start`).expect(403);
    await me.agent
      .post(`${url}/amend`)
      .send({ changes: { title: 'x' } })
      .expect(403);
  });
});
