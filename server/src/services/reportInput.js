const { eq } = require('drizzle-orm');
const { db, t, withIds } = require('../db');
const { localDate, daysBetween } = require('./dates');
const clock = require('./clock');

const IGNORED = ['cancelled', 'superseded'];
const id = (value) => String(value);

/**
 * Pure: plain objects in, plain JSON out. Every number the report can mention
 * is computed here, never by the LLM.
 */
function computeReportInput({
  project,
  meeting,
  meetings,
  members,
  checkins,
  actionItems,
  now,
}) {
  const today = localDate(now, project.timezone);
  const previous = meetings
    .filter((m) => !IGNORED.includes(m.status) && m.scheduledAt < meeting.scheduledAt)
    .sort((a, b) => b.scheduledAt - a.scheduledAt)[0];
  const names = new Map(members.map((m) => [id(m.userId), m.name]));
  const nameOf = (userId) => names.get(id(userId)) ?? 'former member';
  const onMeeting = (item, m) => item.meetingIds.some((x) => id(x) === id(m._id));

  const describe = (item) => ({
    title: item.title,
    assignee: nameOf(item.assigneeId),
    dueDate: item.dueDate,
    status: item.status,
    carriedOver: Boolean(item.carriedFromMeetingId),
  });
  const sorted = [...actionItems].sort(
    (a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title),
  );
  const done = sorted.filter((i) => i.status === 'done').length;
  const total = sorted.length;
  const overdue = sorted.filter((i) => i.status !== 'done' && i.dueDate < today);
  const expected = members.filter((m) => ['lead', 'member'].includes(m.projectRole));
  const submitted = new Map(checkins.map((c) => [id(c.userId), c]));

  return {
    project: {
      title: project.title,
      description: project.description,
      deadline: project.deadline,
      status: project.status,
    },
    meeting: {
      weekNumber: meeting.weekNumber,
      date: localDate(meeting.scheduledAt, project.timezone),
    },
    generatedOn: today,
    // Negative once the deadline has passed.
    daysLeft: daysBetween(today, project.deadline),
    actionItemTotals: {
      done,
      total,
      completionPercent: total ? Math.round((done / total) * 100) : 0,
      overdueCount: overdue.length,
    },
    overdueItems: overdue.map((i) => ({
      ...describe(i),
      daysOverdue: daysBetween(i.dueDate, today),
    })),
    missedCheckins: expected
      .filter((m) => !submitted.has(id(m.userId)))
      .map((m) => m.name)
      .sort(),
    // Items that were on the previous meeting, with their status now.
    lastWeekItems: previous
      ? sorted.filter((i) => onMeeting(i, previous)).map(describe)
      : [],
    thisWeekItems: sorted.filter((i) => onMeeting(i, meeting)).map(describe),
    checkins: expected
      .filter((m) => submitted.has(id(m.userId)))
      .map((m) => {
        const c = submitted.get(id(m.userId));
        return { member: m.name, done: c.done, blocked: c.blocked, next: c.next };
      })
      .sort((a, b) => a.member.localeCompare(b.member)),
  };
}

async function buildReportInput(meetingId) {
  const [meetingRow] = await db
    .select()
    .from(t.meetings)
    .where(eq(t.meetings.id, meetingId));
  if (!meetingRow) throw new Error('Meeting not found');
  const meeting = { ...meetingRow, _id: meetingRow.id };
  const { projectId } = meeting;
  const [[project], meetings, memberRows, checkins, actionItems] = await Promise.all([
    db.select().from(t.projects).where(eq(t.projects.id, projectId)),
    db.select().from(t.meetings).where(eq(t.meetings.projectId, projectId)).then(withIds),
    db
      .select({
        userId: t.projectMembers.userId,
        name: t.users.name,
        projectRole: t.projectMembers.projectRole,
      })
      .from(t.projectMembers)
      .innerJoin(t.users, eq(t.users.id, t.projectMembers.userId))
      .where(eq(t.projectMembers.projectId, projectId)),
    db.select().from(t.weeklyCheckins).where(eq(t.weeklyCheckins.meetingId, meetingId)),
    db
      .select()
      .from(t.actionItems)
      .where(eq(t.actionItems.projectId, projectId))
      .then(withIds),
  ]);
  const members = memberRows;
  return computeReportInput({
    project,
    meeting,
    meetings,
    members,
    checkins,
    actionItems,
    now: clock.now(),
  });
}

module.exports = { computeReportInput, buildReportInput };
