const { Router } = require('express');
const { desc, eq, inArray } = require('drizzle-orm');
const { db, t, withIds } = require('../db');
const { findProject } = require('../services/projectStore');
const { requireAuth, requireProjectRole } = require('../middleware/auth');
const { HttpError, parse } = require('../services/http');
const { withProjectLock } = require('../services/projectLock');
const service = require('../services/projects');

const router = Router();
router.use(requireAuth);

const ALL = service.PROJECT_ROLES;
const canView = requireProjectRole(ALL, { adminCanView: true });
const leadOnly = requireProjectRole(['lead']);

function present(project) {
  const {
    contentLock,
    lockToken,
    lockExpiresAt,
    signingSnapshot,
    signedVersions,
    ...rest
  } = project;
  return {
    ...rest,
    _id: project.id,
    signedVersions: signedVersions.map((v) => ({
      revision: v.revision,
      documentHash: v.documentHash,
      lockedAt: v.lockedAt,
    })),
  };
}

router.get('/', async (req, res) => {
  let query = db.select().from(t.projects);
  if (req.user.globalRole !== 'admin') {
    const mine = await db
      .select({ projectId: t.projectMembers.projectId })
      .from(t.projectMembers)
      .where(eq(t.projectMembers.userId, req.user.id));
    query = query.where(
      inArray(
        t.projects.id,
        mine.map((m) => m.projectId),
      ),
    );
    if (!mine.length) return res.json({ projects: [] });
  }
  const projects = withIds(await query.orderBy(desc(t.projects.createdAt)));
  res.json({ projects: projects.map(present) });
});

router.post('/', async (req, res) => {
  const input = parse(service.createSchema, req.body);
  const project = await service.createProject(req.user, input);
  res.status(201).json({ project: present(project) });
});

router.get('/:projectId', canView, async (req, res) => {
  const project = await findProject(req.params.projectId);
  if (!project) throw new HttpError(404, 'Project not found');
  res.json({
    project: present(project),
    members: await service.listMembers(project.id),
    myRole: req.membership?.projectRole ?? null,
  });
});

router.patch('/:projectId', leadOnly, async (req, res) => {
  const input = parse(service.updateSchema, req.body);
  const updated = await withProjectLock(
    req.params.projectId,
    ['draft'],
    async (project) => {
      const next = { ...project, ...input };
      if (input.deadline || input.timezone) service.assertFutureDeadline(next);
      if (!Object.keys(input).length) return project;
      const [saved] = await db
        .update(t.projects)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(t.projects.id, project.id))
        .returning();
      return saved;
    },
  );
  res.json({ project: present(updated) });
});

router.delete('/:projectId', leadOnly, async (req, res) => {
  const { projectId } = req.params;
  await withProjectLock(projectId, ['draft'], async (project) => {
    // A draft that was never signed is the only thing that can be deleted.
    // Its members go with it (cascade).
    await db.delete(t.projects).where(eq(t.projects.id, project.id));
  });
  res.status(204).end();
});

router.post('/:projectId/members', leadOnly, async (req, res) => {
  const input = parse(service.memberSchema, req.body);
  await withProjectLock(req.params.projectId, ['draft'], () =>
    service.addMember(req.params.projectId, input),
  );
  res.status(201).json({ members: await service.listMembers(req.params.projectId) });
});

router.patch('/:projectId/members/:userId', leadOnly, async (req, res) => {
  const input = parse(service.memberUpdateSchema, req.body);
  const userId = parse(service.memberIdSchema, req.params.userId);
  await withProjectLock(req.params.projectId, ['draft'], () =>
    service.updateMember(req.params.projectId, userId, input),
  );
  res.json({ members: await service.listMembers(req.params.projectId) });
});

router.delete('/:projectId/members/:userId', leadOnly, async (req, res) => {
  const userId = parse(service.memberIdSchema, req.params.userId);
  await withProjectLock(req.params.projectId, ['draft'], () =>
    service.removeMember(req.params.projectId, userId),
  );
  res.json({ members: await service.listMembers(req.params.projectId) });
});

module.exports = router;
module.exports.present = present;
module.exports.canView = canView;
module.exports.leadOnly = leadOnly;
