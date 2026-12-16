const { Router } = require('express');
const { parse } = require('../services/http');
const signing = require('../services/signing');
const audit = require('../services/audit');
const { present, leadOnly } = require('./projects');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });

router.post('/start', leadOnly, async (req, res) => {
  const project = await signing.start(req.params.projectId);
  await audit.record(req.user.id, 'project.start', project.id);
  res.json({ project: present(project) });
});

router.post('/amend', leadOnly, async (req, res) => {
  const input = parse(signing.amendSchema, req.body);
  const project = await signing.amend(req.params.projectId, input);
  await audit.record(req.user.id, 'project.amend', project.id);
  res.json({ project: present(project) });
});

module.exports = router;
