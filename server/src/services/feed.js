// A project's timeline: chat messages plus what happened, built from the
// records themselves so there is no second copy to keep in step.
const { and, desc, eq, inArray } = require('drizzle-orm');
const { db, t, withIds } = require('../db');
const users = require('./users');

const LIMIT = 150;

const AUDIT_TEXT = {
  'project.start': 'started the project',
  'project.amend': 'changed the project',
  // Older projects were signed before they started.
  'project.request_signoff': 'sent the project for signing',
  'signature.sign': 'signed the project',
  'project.lock': 'added the last signature. The project is now active',
};

/** `isLead` decides whether draft reports are mentioned at all. */
async function buildFeed(projectId, { isLead }) {
  const latest = (table, column) =>
    db
      .select()
      .from(table)
      .where(eq(table.projectId, projectId))
      .orderBy(desc(column))
      .limit(LIMIT)
      .then(withIds);
  const [messages, workUpdates, audit, checkins, tasks, reports, minutes, meetings] =
    await Promise.all([
      latest(t.messages, t.messages.at),
      latest(t.workUpdates, t.workUpdates.createdAt),
      db
        .select()
        .from(t.auditLogs)
        .where(
          and(
            eq(t.auditLogs.projectId, projectId),
            inArray(t.auditLogs.action, Object.keys(AUDIT_TEXT)),
          ),
        )
        .orderBy(desc(t.auditLogs.at))
        .limit(LIMIT)
        .then(withIds),
      latest(t.weeklyCheckins, t.weeklyCheckins.submittedAt),
      latest(t.actionItems, t.actionItems.updatedAt),
      db
        .select()
        .from(t.meetingReports)
        .where(
          and(
            eq(t.meetingReports.projectId, projectId),
            inArray(
              t.meetingReports.status,
              isLead ? ['draft', 'published'] : ['published'],
            ),
          ),
        )
        .then(withIds),
      db
        .select()
        .from(t.meetingMinutes)
        .where(eq(t.meetingMinutes.projectId, projectId))
        .then(withIds),
      db
        .select()
        .from(t.meetings)
        .where(eq(t.meetings.projectId, projectId))
        .then(withIds),
    ]);
  const weeks = new Map(meetings.map((m) => [String(m._id), m.weekNumber]));
  const week = (id) => weeks.get(String(id));
  const items = [];
  const add = (id, type, at, actorId, text, extra = {}) => {
    if (at) items.push({ id, type, at, actorId, text, ...extra });
  };
  const toMeeting = (meetingId, tab) => ({ link: { meetingId: String(meetingId), tab } });

  for (const m of messages) add(`msg:${m._id}`, 'message', m.at, m.userId, m.text);
  for (const u of workUpdates) {
    add(`work:${u._id}`, 'workupdate', u.createdAt, u.userId, u.text, {
      link: { tab: 'workplace' },
    });
  }
  for (const a of audit) {
    add(`log:${a._id}`, 'event', a.at, a.actorId, AUDIT_TEXT[a.action]);
  }
  for (const c of checkins) {
    add(
      `checkin:${c._id}`,
      'checkin',
      c.submittedAt,
      c.userId,
      `sent a check-in for week ${week(c.meetingId)}`,
      {
        checkin: { done: c.done, blocked: c.blocked, next: c.next },
        ...toMeeting(c.meetingId, 'checkins'),
      },
    );
  }
  for (const t of tasks) {
    const extra = { assigneeId: t.assigneeId, task: t.title };
    add(`task:${t._id}`, 'assigned', t.assignedAt, t.createdBy, 'assigned a task', extra);
    if (t.status === 'done') {
      add(`done:${t._id}`, 'done', t.completedAt, t.assigneeId, 'finished a task', extra);
    }
  }
  for (const r of reports) {
    const published = r.status === 'published';
    add(
      `report:${r._id}`,
      'report',
      published ? r.publishedAt : r.updatedAt,
      null,
      published
        ? `The week ${week(r.meetingId)} report is published`
        : `A draft of the week ${week(r.meetingId)} report is waiting for review`,
      toMeeting(r.meetingId, 'report'),
    );
  }
  for (const m of minutes) {
    const link = toMeeting(m.meetingId, 'minutes');
    add(
      `minutes:${m._id}`,
      'minutes',
      m.submittedAt,
      m.writtenBy,
      `locked the minutes for week ${week(m.meetingId)}`,
      link,
    );
    m.addenda.forEach((a, i) =>
      add(
        `addendum:${m._id}:${i}`,
        'minutes',
        a.at,
        a.writtenBy,
        `added a correction to the week ${week(m.meetingId)} minutes`,
        link,
      ),
    );
  }

  const newest = items.sort((a, b) => new Date(a.at) - new Date(b.at)).slice(-LIMIT);
  const names = await users.namesOf(newest.flatMap((i) => [i.actorId, i.assigneeId]));
  return newest.map(({ actorId, assigneeId, ...item }) => ({
    ...item,
    actor: actorId ? { id: String(actorId), name: names.get(String(actorId)) } : null,
    ...(assigneeId && { assignee: names.get(String(assigneeId)) }),
  }));
}

module.exports = { buildFeed };
