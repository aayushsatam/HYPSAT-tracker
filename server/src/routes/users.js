const { Router } = require('express');
const { z } = require('zod');
const { eq } = require('drizzle-orm');
const { db, t, first } = require('../db');
const users = require('../services/users');
const { requireAuth, requireGlobalRole } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');

const router = Router();
router.use(requireAuth, requireGlobalRole('admin'));

router.get('/', async (req, res) => {
  res.json({ users: (await users.listByName()).map(users.toPublic) });
});

router.patch('/:userId', async (req, res) => {
  const flags = z.strictObject({
    canCreateProjects: z.boolean().optional(),
    canAssignWork: z.boolean().optional(),
  });
  const update = parse(flags, req.body);
  const id = parse(objectId, req.params.userId);
  const user = first(
    await db
      .update(t.users)
      .set({ ...update, updatedAt: new Date() })
      .where(eq(t.users.id, id))
      .returning(),
  );
  if (!user) throw new HttpError(404, 'User not found');
  res.json({ user: users.toPublic(user) });
});

module.exports = router;
