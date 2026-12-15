const { randomUUID } = require('node:crypto');
const { and, eq, inArray, or, isNull, lt } = require('drizzle-orm');
const { db, t, first } = require('../db');
const { HttpError } = require('./http');
const { shape } = require('./projectStore');

const LOCK_MS = 30_000;

const unlocked = { lockToken: null, lockExpiresAt: null };

/**
 * Runs `fn(project)` while holding the project's content lock. Taking the lock
 * is one atomic update that also checks the status, so nothing can change the
 * status between the check and the work.
 */
async function withProjectLock(projectId, allowedStatuses, fn) {
  const token = randomUUID();
  const now = new Date(); // lock expiry uses real time
  const project = first(
    await db
      .update(t.projects)
      .set({ lockToken: token, lockExpiresAt: new Date(now.getTime() + LOCK_MS) })
      .where(
        and(
          eq(t.projects.id, projectId),
          inArray(t.projects.status, allowedStatuses),
          or(isNull(t.projects.lockToken), lt(t.projects.lockExpiresAt, now)),
        ),
      )
      .returning(),
  );
  if (!project) {
    const current = first(
      await db.select().from(t.projects).where(eq(t.projects.id, projectId)),
    );
    if (!current) throw new HttpError(404, 'Project not found');
    if (!allowedStatuses.includes(current.status)) {
      throw new HttpError(409, `Not allowed while the project is ${current.status}`);
    }
    throw new HttpError(409, 'Project is being changed; try again');
  }
  try {
    return await fn(shape(project));
  } finally {
    await db
      .update(t.projects)
      .set(unlocked)
      .where(and(eq(t.projects.id, projectId), eq(t.projects.lockToken, token)));
  }
}

module.exports = { withProjectLock };
