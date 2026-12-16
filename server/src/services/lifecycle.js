const { and, eq, sql } = require('drizzle-orm');
const { db, t, first } = require('../db');
const meetings = require('./meetings');

/**
 * Follow-up work once a project starts. Safe to run repeatedly: the cron job
 * calls it again to repair a crash between locking and this step.
 */
async function onActivated(projectId) {
  const project = first(
    await db.select().from(t.projects).where(eq(t.projects.id, projectId)),
  );
  if (!project || project.status !== 'active') return;
  const { revision, documentHash, signingSnapshot, activatedAt } = project;
  const entry = {
    revision,
    documentHash,
    snapshot: signingSnapshot,
    lockedAt: activatedAt,
  };
  // Only if this revision is not recorded yet.
  await db
    .update(t.projects)
    .set({
      signedVersions: sql`${t.projects.signedVersions} || ${JSON.stringify([entry])}::jsonb`,
    })
    .where(
      and(
        eq(t.projects.id, projectId),
        sql`not exists (
          select 1 from jsonb_array_elements(${t.projects.signedVersions}) v
          where (v->>'revision')::int = ${revision}
        )`,
      ),
    );
  await meetings.generateMeetings(project);
}

/** Pauses the old schedule; the project's next version builds a new one. */
async function onAmended(project) {
  await meetings.supersedeFuture(project.id, project.revision);
}

async function reconcileActive() {
  const active = await db
    .select({ id: t.projects.id })
    .from(t.projects)
    .where(eq(t.projects.status, 'active'));
  for (const { id } of active) await onActivated(id);
}

module.exports = { onActivated, onAmended, reconcileActive };
