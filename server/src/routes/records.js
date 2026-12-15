// Reports, minutes, PDF exports and the audit log.
const { Router } = require('express');
const { and, asc, eq, inArray } = require('drizzle-orm');
const { db, t, first, withId } = require('../db');
const { findProject } = require('../services/projectStore');
const users = require('../services/users');
const { requireProjectRole } = require('../middleware/auth');
const { HttpError, parse } = require('../services/http');
const reports = require('../services/reports');
const minutesService = require('../services/minutes');
const audit = require('../services/audit');
const pdf = require('../services/pdf');
const clock = require('../services/clock');
const { canView, leadOnly } = require('./projects');
const { loadMeeting } = require('./meetings');

// Mounted under /api/projects/:projectId (after requireAuth).
const router = Router({ mergeParams: true });
const writers = requireProjectRole(['lead', 'member', 'approver']);
const reportPath = '/meetings/:meetingId/report';

const presentReport = (r) => {
  const { claimToken, claimedAt, ...rest } = r;
  return { ...rest, _id: r.id };
};

const reportOf = async (meetingId, statuses) =>
  first(
    await db
      .select()
      .from(t.meetingReports)
      .where(
        and(
          eq(t.meetingReports.meetingId, meetingId),
          inArray(t.meetingReports.status, statuses),
        ),
      ),
  );

/** Drafts exist only for leads; everyone else sees published reports. */
const visibleReport = (req) =>
  reportOf(
    req.meeting.id,
    req.membership?.projectRole === 'lead' ? ['draft', 'published'] : ['published'],
  );

router.get(reportPath, canView, loadMeeting, async (req, res) => {
  const report = await visibleReport(req);
  if (!report) throw new HttpError(404, 'No report available');
  res.json({ report: presentReport(report) });
});

router.post(`${reportPath}/generate`, leadOnly, loadMeeting, async (req, res) => {
  const project = await findProject(req.params.projectId);
  if (
    project?.status !== 'active' ||
    ['cancelled', 'superseded'].includes(req.meeting.status)
  ) {
    throw new HttpError(409, 'Reports cannot be generated for this meeting');
  }
  let report;
  try {
    report = await reports.generateReport(req.meeting, { replaceDraft: true });
  } catch (err) {
    if (err instanceof HttpError) throw err;
    console.error('Report generation failed:', err.message);
    throw new HttpError(502, 'The language model request failed');
  }
  if (!report) {
    throw new HttpError(409, 'The report is published or already being generated');
  }
  res.status(201).json({ report: presentReport(report) });
});

router.put(reportPath, leadOnly, loadMeeting, async (req, res) => {
  const generatedJson = parse(reports.reportSchema, req.body);
  const report = first(
    await db
      .update(t.meetingReports)
      .set({ generatedJson, editedBy: req.user.id, updatedAt: new Date() })
      .where(
        and(
          eq(t.meetingReports.meetingId, req.meeting.id),
          eq(t.meetingReports.status, 'draft'),
        ),
      )
      .returning(),
  );
  if (!report) throw new HttpError(409, 'Only a draft can be edited');
  res.json({ report: presentReport(report) });
});

router.post(`${reportPath}/publish`, leadOnly, loadMeeting, async (req, res) => {
  const report = first(
    await db
      .update(t.meetingReports)
      .set({ status: 'published', publishedAt: clock.now(), updatedAt: new Date() })
      .where(
        and(
          eq(t.meetingReports.meetingId, req.meeting.id),
          eq(t.meetingReports.status, 'draft'),
        ),
      )
      .returning(),
  );
  if (!report) throw new HttpError(409, 'There is no draft to publish');
  await audit.record(req.user.id, 'report.publish', req.meeting.projectId, report.id);
  res.json({ report: presentReport(report) });
});

router.get('/meetings/:meetingId/minutes', canView, loadMeeting, async (req, res) => {
  const row = first(
    await db
      .select()
      .from(t.meetingMinutes)
      .where(eq(t.meetingMinutes.meetingId, req.meeting.id)),
  );
  if (!row) return res.json({ minutes: null });
  const names = await users.namesOf([
    row.writtenBy,
    ...row.addenda.map((a) => a.writtenBy),
  ]);
  const who = (id) => ({ _id: id, id, name: names.get(String(id)) });
  const items = row.actionItems.length
    ? await db
        .select({
          id: t.actionItems.id,
          title: t.actionItems.title,
          dueDate: t.actionItems.dueDate,
          status: t.actionItems.status,
        })
        .from(t.actionItems)
        .where(inArray(t.actionItems.id, row.actionItems))
    : [];
  res.json({
    minutes: {
      ...row,
      writtenBy: who(row.writtenBy),
      addenda: row.addenda.map((a) => ({ ...a, writtenBy: who(a.writtenBy) })),
      actionItems: items.map((i) => ({ ...i, _id: i.id })),
    },
  });
});

function assertWriter(req) {
  if (!minutesService.canWrite(req.meeting, req.membership)) {
    throw new HttpError(403, 'Only the assigned scribe or the boss can write minutes');
  }
}

router.post('/meetings/:meetingId/minutes', writers, loadMeeting, async (req, res) => {
  assertWriter(req);
  const input = parse(minutesService.minutesSchema, req.body);
  const project = await findProject(req.params.projectId);
  if (!project || project.status === 'completed') {
    throw new HttpError(409, 'The project is completed');
  }
  const minutes = await minutesService.submitMinutes(req.meeting, req.user, input);
  res.status(201).json({ minutes });
});

router.post(
  '/meetings/:meetingId/minutes/addenda',
  writers,
  loadMeeting,
  async (req, res) => {
    assertWriter(req);
    const { text } = parse(minutesService.addendumSchema, req.body);
    const minutes = await minutesService.addAddendum(req.meeting, req.user, text);
    res.status(201).json({ minutes });
  },
);

router.get('/pdf', canView, async (req, res) => {
  const project = await findProject(req.params.projectId);
  const version = project.signedVersions.at(-1);
  if (!version) throw new HttpError(404, 'No signed version yet');
  const signatures = (
    await db
      .select()
      .from(t.signatures)
      .where(
        and(
          eq(t.signatures.projectId, project.id),
          eq(t.signatures.revision, version.revision),
        ),
      )
      .orderBy(asc(t.signatures.signedAt))
  ).map(withId);
  const names = await users.namesOf(version.snapshot.members.map((m) => m.userId));
  pdf.signedProject(res, { version, signatures, names });
});

router.get('/meetings/:meetingId/pdf', canView, loadMeeting, async (req, res) => {
  const report = await reportOf(req.meeting.id, ['published']);
  if (!report) throw new HttpError(404, 'The report is not published');
  const minutes = first(
    await db
      .select()
      .from(t.meetingMinutes)
      .where(eq(t.meetingMinutes.meetingId, req.meeting.id)),
  );
  const names = await users.namesOf(minutes ? [minutes.writtenBy] : []);
  const project = await findProject(req.params.projectId);
  pdf.meetingRecord(res, {
    project,
    meeting: req.meeting,
    report: withId(report),
    minutes,
    names,
  });
});

router.get(
  '/audit',
  requireProjectRole(['lead'], { adminCanView: true }),
  async (req, res) => {
    const rows = await db
      .select({ entry: t.auditLogs, name: t.users.name })
      .from(t.auditLogs)
      .leftJoin(t.users, eq(t.users.id, t.auditLogs.actorId))
      .where(eq(t.auditLogs.projectId, req.params.projectId))
      .orderBy(asc(t.auditLogs.at));
    res.json({
      entries: rows.map(({ entry, name }) => ({
        ...withId(entry),
        actorId: entry.actorId ? { _id: entry.actorId, id: entry.actorId, name } : null,
      })),
    });
  },
);

module.exports = router;
