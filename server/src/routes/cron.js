// Runs the scheduled jobs on request, for hosting without a running server.
const { Router } = require('express');
const { timingSafeEqual } = require('node:crypto');
const config = require('../config');
const { runJobs } = require('../jobs');
const { HttpError } = require('../services/http');

const router = Router();

function authorised(header) {
  const expected = Buffer.from(`Bearer ${config.CRON_SECRET}`);
  const given = Buffer.from(header ?? '');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

router.get('/', async (req, res) => {
  // With no secret set, the endpoint does not exist.
  if (!config.CRON_SECRET) throw new HttpError(404, 'Not found');
  if (!authorised(req.get('authorization'))) throw new HttpError(401, 'Not allowed');
  await runJobs(); // every job is safe to run again
  res.json({ ok: true });
});

module.exports = router;
