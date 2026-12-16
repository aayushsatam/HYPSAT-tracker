const { Router } = require('express');
const { z } = require('zod');
const { and, asc, desc, eq, inArray } = require('drizzle-orm');
const { db, t, first, withId, withIds } = require('../db');
const { requireProjectRole } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');
const { findProject } = require('../services/projectStore');
const users = require('../services/users');
const clock = require('../services/clock');
const { canView } = require('./projects');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });

const ROLES = ['lead', 'member', 'approver'];
const writer = requireProjectRole(ROLES);
// The admin may remark on any project they can see, even without a seat on it.
const remarker = requireProjectRole(ROLES, { adminCanView: true });
const textSchema = z.strictObject({ text: z.string().trim().min(1).max(3000) });

async function assertOpen(projectId) {
  const project = await findProject(projectId);
  if (project.status === 'completed') {
    throw new HttpError(409, 'This project is finished');
  }
}

/** The update, if it is on this project. */
async function updateOf(req) {
  const id = parse(objectId, req.params.updateId);
  const found = first(
    await db
      .select()
      .from(t.workUpdates)
      .where(
        and(eq(t.workUpdates.id, id), eq(t.workUpdates.projectId, req.params.projectId)),
      ),
  );
  if (!found) throw new HttpError(404, 'Update not found');
  return found;
}

const nameOf = (names, id) => names.get(String(id)) ?? 'Someone';

router.get('/workplace', canView, async (req, res) => {
  const updates = withIds(
    await db
      .select()
      .from(t.workUpdates)
      .where(eq(t.workUpdates.projectId, req.params.projectId))
      .orderBy(desc(t.workUpdates.createdAt))
      .limit(500),
  );
  const remarks = updates.length
    ? withIds(
        await db
          .select()
          .from(t.workRemarks)
          .where(
            inArray(
              t.workRemarks.updateId,
              updates.map((u) => u.id),
            ),
          )
          .orderBy(asc(t.workRemarks.createdAt)),
      )
    : [];
  const names = await users.namesOf([
    ...updates.map((u) => u.userId),
    ...remarks.map((r) => r.userId),
  ]);
  res.json({
    updates: updates.map((u) => ({
      _id: u.id,
      userId: String(u.userId),
      userName: nameOf(names, u.userId),
      text: u.text,
      createdAt: u.createdAt,
      editedAt: u.editedAt,
      remarks: remarks
        .filter((r) => r.updateId === u.id)
        .map((r) => ({
          _id: r.id,
          userId: String(r.userId),
          userName: nameOf(names, r.userId),
          text: r.text,
          createdAt: r.createdAt,
        })),
    })),
  });
});

router.post('/workplace/updates', writer, async (req, res) => {
  await assertOpen(req.params.projectId);
  const { text } = parse(textSchema, req.body);
  const [saved] = await db
    .insert(t.workUpdates)
    .values({
      projectId: req.params.projectId,
      userId: req.user.id,
      text,
      createdAt: clock.now(),
    })
    .returning();
  res.status(201).json({ update: withId(saved) });
});

router.patch('/workplace/updates/:updateId', writer, async (req, res) => {
  await assertOpen(req.params.projectId);
  const found = await updateOf(req);
  if (String(found.userId) !== String(req.user.id)) {
    throw new HttpError(403, 'Only the author can change an update');
  }
  const { text } = parse(textSchema, req.body);
  const [saved] = await db
    .update(t.workUpdates)
    .set({ text, editedAt: clock.now() })
    .where(eq(t.workUpdates.id, found.id))
    .returning();
  res.json({ update: withId(saved) });
});

router.delete('/workplace/updates/:updateId', writer, async (req, res) => {
  await assertOpen(req.params.projectId);
  const found = await updateOf(req);
  if (String(found.userId) !== String(req.user.id)) {
    throw new HttpError(403, 'Only the author can delete an update');
  }
  await db.delete(t.workUpdates).where(eq(t.workUpdates.id, found.id));
  res.status(204).end();
});

router.post('/workplace/updates/:updateId/remarks', remarker, async (req, res) => {
  await assertOpen(req.params.projectId);
  const found = await updateOf(req);
  const { text } = parse(textSchema, req.body);
  const [saved] = await db
    .insert(t.workRemarks)
    .values({
      updateId: found.id,
      userId: req.user.id,
      text,
      createdAt: clock.now(),
    })
    .returning();
  res.status(201).json({ remark: withId(saved) });
});

router.delete(
  '/workplace/updates/:updateId/remarks/:remarkId',
  remarker,
  async (req, res) => {
    await assertOpen(req.params.projectId);
    const found = await updateOf(req);
    const remarkId = parse(objectId, req.params.remarkId);
    const remark = first(
      await db
        .select()
        .from(t.workRemarks)
        .where(and(eq(t.workRemarks.id, remarkId), eq(t.workRemarks.updateId, found.id))),
    );
    if (!remark) throw new HttpError(404, 'Remark not found');
    if (String(remark.userId) !== String(req.user.id)) {
      throw new HttpError(403, 'Only the author can delete a remark');
    }
    await db.delete(t.workRemarks).where(eq(t.workRemarks.id, remark.id));
    res.status(204).end();
  },
);

module.exports = router;
