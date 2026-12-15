const { Router } = require('express');
const { requireAuth } = require('../middleware/auth');
const { HttpError, parse, objectId } = require('../services/http');
const employees = require('../services/employees');
const relayStatus = require('../services/relayStatus');
const pdf = require('../services/pdf');
const { TEAMS, TEAM_NAMES } = require('../services/teams');

const router = Router();
router.use(requireAuth, (req, res, next) => {
  if (req.user.globalRole !== 'admin' && !req.user.canAssignWork) {
    throw new HttpError(403, 'Only a boss can manage employees');
  }
  next();
});

const idOf = (req) => parse(objectId, req.params.id);

router.get('/', async (req, res) => {
  res.json({ employees: await employees.list(req.user) });
});

// A designed PDF of everyone this person manages, grouped by team, with their status.
router.get('/sheet', async (req, res) => {
  const people = await employees.list(req.user);
  if (!people.length) throw new HttpError(404, 'There are no employees yet');
  pdf.employeeSheet(
    res,
    people,
    [
      ...TEAMS.map((key) => [key, TEAM_NAMES[key]]),
      // Older records without a team still belong on the sheet.
      ...(people.some((e) => !TEAMS.includes(e.team)) ? [[null, 'No team yet']] : []),
    ],
  );
});

router.get('/whatsapp', async (req, res) => {
  const list = await employees.list(req.user);
  const names = new Map(list.filter((e) => e.phone).map((e) => [e.phone, e.name]));
  const status = await relayStatus.summary([...names.keys()]);
  const recent = status.recent?.map(({ to, ...m }) => ({ ...m, name: names.get(to) }));
  res.json({ ...status, recent });
});

router.post('/', async (req, res) => {
  const input = parse(employees.addSchema, req.body);
  res.status(201).json(await employees.add(req.user, input));
});

router.patch('/:id', async (req, res) => {
  const input = parse(employees.editSchema, req.body);
  res.json({ employee: await employees.edit(req.user, idOf(req), input) });
});

router.post('/:id/invite', async (req, res) => {
  res.json({ invitation: await employees.reinvite(req.user, idOf(req)) });
});

router.post('/:id/temporary-password', async (req, res) => {
  const { password } = parse(employees.passwordSchema, req.body);
  res.json({
    employee: await employees.setTemporaryPassword(req.user, idOf(req), password),
  });
});

router.post('/:id/test-message', async (req, res) => {
  res.json(await employees.testMessage(req.user, idOf(req)));
});

router.delete('/:id', async (req, res) => {
  await employees.remove(req.user, idOf(req));
  res.status(204).end();
});

module.exports = router;
