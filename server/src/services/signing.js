const { createHash } = require('node:crypto');
const { z } = require('zod');
const { and, eq, inArray } = require('drizzle-orm');
const { db, t, first } = require('../db');
const users = require('./users');
const { shape } = require('./projectStore');
const { HttpError, objectId } = require('./http');
const { withProjectLock } = require('./projectLock');
const projects = require('./projects');
const lifecycle = require('./lifecycle');
const clock = require('./clock');

const amendSchema = z.strictObject({
  changes: projects.updateSchema.default({}),
  upsertMembers: z.array(projects.memberSchema).max(100).default([]),
  removeMemberIds: z.array(objectId).max(100).default([]),
});

const contentOf = (p) => ({
  title: p.title,
  description: p.description,
  deadline: p.deadline,
  timezone: p.timezone,
});

/** Canonical form of everything a signature covers. Key order is fixed here. */
function buildSnapshot(content, members) {
  return {
    ...contentOf(content),
    members: members
      .map((m) => ({
        userId: String(m.userId),
        projectRole: m.projectRole,
        mustSign: m.mustSign,
      }))
      .sort((a, b) => a.userId.localeCompare(b.userId)),
  };
}

const hashSnapshot = (snapshot) =>
  createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');

/** Everything a revision of the project covers, recorded as it goes live. */
function liveState(project, snapshot) {
  return {
    status: 'active',
    revision: project.revision + 1,
    signingSnapshot: snapshot,
    documentHash: hashSnapshot(snapshot),
    pendingSignerIds: [],
    // The weekly meetings count from here, so a change starts them afresh.
    activatedAt: clock.now(),
  };
}

/** Writes the new state, only if we still hold the lock. */
async function commitState(project, update) {
  const saved = first(
    await db
      .update(t.projects)
      .set({ ...update, updatedAt: new Date() })
      .where(
        and(
          eq(t.projects.id, project.id),
          eq(t.projects.lockToken, project.contentLock.token),
        ),
      )
      .returning(),
  );
  if (!saved) throw new HttpError(409, 'Project is being changed; try again');
  return shape(saved);
}

const membersOf = async (projectId) =>
  db.select().from(t.projectMembers).where(eq(t.projectMembers.projectId, projectId));

/** Starts a draft: it goes live at once, with its meetings. */
function start(projectId) {
  return withProjectLock(projectId, ['draft'], async (project) => {
    projects.assertFutureDeadline(project);
    const members = await membersOf(projectId);
    if (!members.some((m) => m.projectRole === 'lead')) {
      throw new HttpError(409, 'A project needs at least one lead');
    }
    const snapshot = buildSnapshot(project, members);
    const saved = await commitState(project, liveState(project, snapshot));
    await lifecycle.onActivated(saved.id);
    return saved;
  });
}

/** Changes a running project. Its future meetings are planned again. */
function amend(projectId, input) {
  const { changes, upsertMembers, removeMemberIds } = input;
  return withProjectLock(projectId, ['active'], async (project) => {
    const content = { ...contentOf(project), ...changes };
    if (changes.deadline || changes.timezone) projects.assertFutureDeadline(content);

    // Plan and validate the whole member list before writing anything.
    const current = await membersOf(projectId);
    const planned = new Map(current.map((m) => [String(m.userId), m]));
    for (const id of removeMemberIds) {
      if (!planned.delete(id)) throw new HttpError(404, 'Member not found');
    }
    const upserts = [];
    for (const { email, projectRole, mustSign } of upsertMembers) {
      const user = await users.findByEmail(email);
      if (!user) throw new HttpError(404, `No registered user: ${email}`);
      const member = { userId: user.id, projectRole, mustSign };
      planned.set(String(user.id), member);
      upserts.push(member);
    }
    const members = [...planned.values()];
    if (!members.some((m) => m.projectRole === 'lead')) {
      throw new HttpError(409, 'A project needs at least one lead');
    }
    const snapshot = buildSnapshot(content, members);
    if (hashSnapshot(snapshot) === project.documentHash) {
      throw new HttpError(400, 'The amendment changes nothing');
    }

    const saved = await commitState(project, {
      ...content,
      ...liveState(project, snapshot),
    });
    if (removeMemberIds.length) {
      await db
        .delete(t.projectMembers)
        .where(
          and(
            eq(t.projectMembers.projectId, projectId),
            inArray(t.projectMembers.userId, removeMemberIds),
          ),
        );
    }
    for (const m of upserts) {
      await db
        .insert(t.projectMembers)
        .values({ projectId, ...m })
        .onConflictDoUpdate({
          target: [t.projectMembers.projectId, t.projectMembers.userId],
          set: {
            projectRole: m.projectRole,
            mustSign: m.mustSign,
            updatedAt: new Date(),
          },
        });
    }
    await lifecycle.onAmended(saved);
    await lifecycle.onActivated(saved.id);
    return saved;
  });
}

module.exports = {
  amendSchema,
  buildSnapshot,
  hashSnapshot,
  start,
  amend,
};
