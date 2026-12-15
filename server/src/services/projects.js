const { z } = require('zod');
const { and, asc, eq, ne, count } = require('drizzle-orm');
const { db, t, first, withId, isUniqueViolation } = require('../db');
const users = require('./users');
const { HttpError, objectId } = require('./http');
const { isTimeZone, localDate } = require('./dates');
const clock = require('./clock');

const PROJECT_ROLES = ['lead', 'member', 'approver'];

const contentFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(20000),
  deadline: z.iso.date(),
  timezone: z.string().refine(isTimeZone, 'Unknown time zone'),
};
const createSchema = z.strictObject({
  ...contentFields,
  timezone: contentFields.timezone.default('UTC'),
});
const updateSchema = z.strictObject(contentFields).partial();

const memberSchema = z.strictObject({
  email: z.email().transform((v) => v.toLowerCase()),
  projectRole: z.enum(PROJECT_ROLES),
  mustSign: z.boolean().default(false),
});
const memberUpdateSchema = memberSchema.omit({ email: true });
const memberIdSchema = objectId;

function assertFutureDeadline({ deadline, timezone }) {
  if (deadline <= localDate(clock.now(), timezone)) {
    throw new HttpError(400, 'The deadline must be after today');
  }
}

async function createProject(user, input) {
  if (user.globalRole !== 'admin' && !user.canCreateProjects && !user.canAssignWork) {
    throw new HttpError(403, 'You are not allowed to create projects');
  }
  assertFutureDeadline(input);
  return db.transaction(async (tx) => {
    const [project] = await tx
      .insert(t.projects)
      .values({ ...input, createdBy: user.id })
      .returning();
    await tx.insert(t.projectMembers).values({
      projectId: project.id,
      userId: user.id,
      projectRole: 'lead',
      mustSign: true,
    });
    return withId(project);
  });
}

async function addMember(projectId, input) {
  const user = await users.findByEmail(input.email);
  if (!user) throw new HttpError(404, 'No registered user has that email');
  try {
    const [member] = await db
      .insert(t.projectMembers)
      .values({
        projectId,
        userId: user.id,
        projectRole: input.projectRole,
        mustSign: input.mustSign,
      })
      .returning();
    return withId(member);
  } catch (err) {
    if (isUniqueViolation(err)) throw new HttpError(409, 'Already a member');
    throw err;
  }
}

const findMember = async (projectId, userId) =>
  first(
    await db
      .select()
      .from(t.projectMembers)
      .where(
        and(
          eq(t.projectMembers.projectId, projectId),
          eq(t.projectMembers.userId, userId),
        ),
      ),
  );

/** A project must always keep at least one lead. Call under the project lock. */
async function assertKeepsALead(projectId, member, nextRole) {
  if (member.projectRole !== 'lead' || nextRole === 'lead') return;
  const [{ others }] = await db
    .select({ others: count() })
    .from(t.projectMembers)
    .where(
      and(
        eq(t.projectMembers.projectId, projectId),
        eq(t.projectMembers.projectRole, 'lead'),
        ne(t.projectMembers.id, member.id),
      ),
    );
  if (!others) throw new HttpError(409, 'A project needs at least one admin');
}

async function updateMember(projectId, userId, input) {
  const member = await findMember(projectId, userId);
  if (!member) throw new HttpError(404, 'Member not found');
  await assertKeepsALead(projectId, member, input.projectRole);
  const [saved] = await db
    .update(t.projectMembers)
    .set({ ...input, updatedAt: new Date() })
    .where(eq(t.projectMembers.id, member.id))
    .returning();
  return withId(saved);
}

async function removeMember(projectId, userId) {
  const member = await findMember(projectId, userId);
  if (!member) throw new HttpError(404, 'Member not found');
  await assertKeepsALead(projectId, member, null);
  await db.delete(t.projectMembers).where(eq(t.projectMembers.id, member.id));
}

async function listMembers(projectId) {
  const rows = await db
    .select({
      userId: t.projectMembers.userId,
      name: t.users.name,
      email: t.users.email,
      team: t.users.team,
      designation: t.users.designation,
      projectRole: t.projectMembers.projectRole,
      mustSign: t.projectMembers.mustSign,
    })
    .from(t.projectMembers)
    .innerJoin(t.users, eq(t.users.id, t.projectMembers.userId))
    .where(eq(t.projectMembers.projectId, projectId))
    .orderBy(asc(t.projectMembers.createdAt));
  return rows.map((m) => ({ ...m, userId: String(m.userId) }));
}

module.exports = {
  PROJECT_ROLES,
  findMember,
  createSchema,
  updateSchema,
  memberSchema,
  memberUpdateSchema,
  memberIdSchema,
  assertFutureDeadline,
  createProject,
  addMember,
  updateMember,
  removeMember,
  listMembers,
};
