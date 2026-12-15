const { Router } = require('express');
const { and, asc, eq } = require('drizzle-orm');
const { db, t } = require('../db');
const { findProject } = require('../services/projectStore');
const { requireProjectRole } = require('../middleware/auth');
const { parse } = require('../services/http');
const signing = require('../services/signing');
const audit = require('../services/audit');
const { present, canView, leadOnly } = require('./projects');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });

router.post('/request-signoff', leadOnly, async (req, res) => {
  const project = await signing.requestSignoff(req.params.projectId);
  await audit.record(req.user.id, 'project.request_signoff', project.id);
  res.json({ project: present(project) });
});

router.post('/amend', leadOnly, async (req, res) => {
  const input = parse(signing.amendSchema, req.body);
  const project = await signing.amend(req.params.projectId, input);
  await audit.record(req.user.id, 'project.amend', project.id);
  res.json({ project: present(project) });
});

router.get('/signatures', canView, async (req, res) => {
  const project = await findProject(req.params.projectId);
  const rows = await db
    .select({ signature: t.signatures, name: t.users.name })
    .from(t.signatures)
    .innerJoin(t.users, eq(t.users.id, t.signatures.userId))
    .where(
      and(
        eq(t.signatures.projectId, project.id),
        eq(t.signatures.revision, project.revision),
      ),
    )
    .orderBy(asc(t.signatures.signedAt));
  // The network address is kept as evidence but not sent to the browser.
  const signatures = rows.map(({ signature: { ip, ...s }, name }) => ({
    ...s,
    _id: s.id,
    userId: { _id: s.userId, id: s.userId, name },
  }));
  res.json({ signatures });
});

router.post(
  '/signatures',
  requireProjectRole(['lead', 'member', 'approver']),
  async (req, res) => {
    const input = parse(signing.signSchema, req.body);
    const project = await findProject(req.params.projectId);
    const updated = await signing.sign(project, req.user, input, req.ip);
    res.status(201).json({ project: present(updated) });
  },
);

module.exports = router;
