const { createHash } = require('node:crypto');
const { z } = require('zod');
const { and, eq, inArray, sql } = require('drizzle-orm');
const { db, t, first, isUniqueViolation } = require('../db');
const users = require('./users');
const { shape } = require('./projectStore');
const { HttpError, objectId } = require('./http');
const { withProjectLock } = require('./projectLock');
const projects = require('./projects');
const lifecycle = require('./lifecycle');
const audit = require('./audit');
const clock = require('./clock');

const signSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('typed'),
    signature: z.string().trim().min(2).max(100),
    documentHash: z.string().length(64),
  }),
  z.strictObject({
    type: z.literal('drawn'),
    signature: z
      .string()
      .max(500_000)
      .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/, 'Must be a PNG image'),
    documentHash: z.string().length(64),
  }),
]);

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

function signingState(project, snapshot) {
  const signers = snapshot.members.filter((m) => m.mustSign).map((m) => m.userId);
  if (!signers.length) throw new HttpError(400, 'At least one member must sign');
  return {
    status: 'pending_signatures',
    revision: project.revision + 1,
    signingSnapshot: snapshot,
    documentHash: hashSnapshot(snapshot),
    pendingSignerIds: signers,
    activatedAt: null,
  };
}

/** Writes the new signing state, only if we still hold the lock. */
async function commitSigningState(project, update) {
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

function requestSignoff(projectId) {
  return withProjectLock(projectId, ['draft'], async (project) => {
    projects.assertFutureDeadline(project);
    const members = await membersOf(projectId);
    const snapshot = buildSnapshot(project, members);
    return commitSigningState(project, signingState(project, snapshot));
  });
}

/** Changes signed (or being signed) content. All old signatures stop counting. */
function amend(projectId, input) {
  const { changes, upsertMembers, removeMemberIds } = input;
  return withProjectLock(projectId, ['pending_signatures', 'active'], async (project) => {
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

    // Invalidate signatures first: if a later write fails, nothing stays signed.
    const saved = await commitSigningState(project, {
      ...content,
      ...signingState(project, snapshot),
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
    return saved;
  });
}

async function sign(project, user, input, ip) {
  if (project.status !== 'pending_signatures') {
    throw new HttpError(409, 'This project is not awaiting signatures');
  }
  if (input.documentHash !== project.documentHash) {
    throw new HttpError(409, 'The document changed. Reload and review it again.');
  }
  const userId = user.id;
  if (
    !project.signingSnapshot.members.some(
      (m) => m.userId === String(userId) && m.mustSign,
    )
  ) {
    throw new HttpError(403, 'You are not a required signer');
  }
  const { revision, documentHash } = project;
  let duplicate = false;
  try {
    await db.insert(t.signatures).values({
      projectId: project.id,
      revision,
      userId,
      type: input.type,
      signature: input.signature,
      signedAt: clock.now(),
      ip,
      documentHash,
    });
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    // Carry on: if an earlier attempt saved the signature but stopped before
    // the update below, this finishes it. Otherwise the guard rejects it.
    duplicate = true;
  }

  // One atomic step: remove this signer and, if none remain, lock the project.
  const remaining = sql`array_remove(${t.projects.pendingSignerIds}, ${userId}::uuid)`;
  const updated = first(
    await db
      .update(t.projects)
      .set({
        pendingSignerIds: remaining,
        status: sql`case when cardinality(${remaining}) = 0 then 'active' else 'pending_signatures' end`,
        activatedAt: sql`case when cardinality(${remaining}) = 0 then ${clock.now()}::timestamptz else null end`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(t.projects.id, project.id),
          eq(t.projects.status, 'pending_signatures'),
          eq(t.projects.revision, revision),
          eq(t.projects.documentHash, documentHash),
          sql`${userId}::uuid = any(${t.projects.pendingSignerIds})`,
        ),
      )
      .returning(),
  );
  if (!updated) {
    throw new HttpError(
      409,
      duplicate ? 'You have already signed' : 'The document changed. Reload it.',
    );
  }
  await audit.record(userId, 'signature.sign', project.id);
  if (updated.status === 'active') {
    await audit.record(userId, 'project.lock', project.id);
    await lifecycle.onActivated(updated.id);
  }
  return shape(updated);
}

module.exports = {
  signSchema,
  amendSchema,
  buildSnapshot,
  hashSnapshot,
  requestSignoff,
  amend,
  sign,
};
