const { computeReportInput } = require('../services/reportInput');

const meeting = (n, day, status = 'scheduled') => ({
  _id: `m${n}`,
  weekNumber: n,
  scheduledAt: new Date(`2026-01-${day}T10:00:00Z`),
  status,
});
const item = (title, status, dueDate, meetingIds = [], extra = {}) => ({
  title,
  status,
  dueDate,
  meetingIds,
  assigneeId: 'u2',
  carriedFromMeetingId: null,
  ...extra,
});

function fixture(overrides = {}) {
  const meetings = [meeting(1, '12', 'completed'), meeting(2, '19')];
  return {
    project: {
      title: 'P',
      description: 'D',
      deadline: '2026-01-31',
      status: 'active',
      timezone: 'UTC',
    },
    meetings,
    meeting: meetings[1],
    members: [
      { userId: 'u1', name: 'Lee', projectRole: 'lead' },
      { userId: 'u2', name: 'Mia', projectRole: 'member' },
      { userId: 'u3', name: 'Ana', projectRole: 'approver' },
    ],
    checkins: [{ userId: 'u2', done: 'a', blocked: '', next: 'b' }],
    actionItems: [
      item('finished', 'done', '2026-01-10', ['m1']),
      item('late', 'blocked', '2026-01-15', ['m1', 'm2'], {
        carriedFromMeetingId: 'm1',
      }),
      item('due today', 'in_progress', '2026-01-18', ['m2']),
    ],
    now: new Date('2026-01-18T12:00:00Z'),
    ...overrides,
  };
}

describe('computeReportInput', () => {
  it('computes days left, totals and percent', () => {
    const out = computeReportInput(fixture());
    expect(out.daysLeft).toBe(13);
    expect(out.actionItemTotals).toEqual({
      done: 1,
      total: 3,
      completionPercent: 33,
      overdueCount: 1,
    });
  });

  it('treats items due today as not overdue', () => {
    const out = computeReportInput(fixture());
    expect(out.overdueItems).toEqual([
      expect.objectContaining({ title: 'late', daysOverdue: 3, carriedOver: true }),
    ]);
  });

  it('expects check-ins only from leads and members', () => {
    const out = computeReportInput(fixture());
    expect(out.missedCheckins).toEqual(['Lee']);
    expect(out.checkins).toEqual([{ member: 'Mia', done: 'a', blocked: '', next: 'b' }]);
  });

  it('splits last week from this week', () => {
    const out = computeReportInput(fixture());
    expect(out.lastWeekItems.map((i) => i.title)).toEqual(['finished', 'late']);
    expect(out.thisWeekItems.map((i) => i.title)).toEqual(['late', 'due today']);
  });

  it('skips cancelled meetings when finding last week', () => {
    const meetings = [
      meeting(1, '05', 'completed'),
      meeting(2, '12', 'cancelled'),
      meeting(3, '19'),
    ];
    const out = computeReportInput(
      fixture({
        meetings,
        meeting: meetings[2],
        actionItems: [item('old', 'done', '2026-01-04', ['m1'])],
      }),
    );
    expect(out.lastWeekItems.map((i) => i.title)).toEqual(['old']);
  });

  it('handles an empty first week and a passed deadline', () => {
    const only = meeting(1, '12');
    const out = computeReportInput(
      fixture({
        meetings: [only],
        meeting: only,
        actionItems: [],
        checkins: [],
        now: new Date('2026-02-02T00:00:00Z'),
      }),
    );
    expect(out.daysLeft).toBe(-2);
    expect(out.actionItemTotals.completionPercent).toBe(0);
    expect(out.lastWeekItems).toEqual([]);
    expect(out.missedCheckins).toEqual(['Lee', 'Mia']);
  });

  it('uses the project time zone for "today" and names former members', () => {
    const base = fixture();
    const out = computeReportInput({
      ...base,
      project: { ...base.project, timezone: 'Asia/Kolkata' },
      actionItems: [item('x', 'not_started', '2026-01-18', [], { assigneeId: 'gone' })],
      now: new Date('2026-01-18T20:00:00Z'),
    });
    expect(out.generatedOn).toBe('2026-01-19');
    expect(out.overdueItems[0].assignee).toBe('former member');
  });

  it('is pure: same input, same output, input untouched', () => {
    const input = fixture();
    const copy = structuredClone(input);
    expect(computeReportInput(input)).toEqual(computeReportInput(input));
    expect(input).toEqual(copy);
  });
});
