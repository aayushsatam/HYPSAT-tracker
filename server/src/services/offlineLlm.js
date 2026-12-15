// A template stand-in used by the demo when there is no API key. It is NOT an
// LLM: it only rearranges the input so the report workflow can be tried.
const MODEL = 'offline-demo-template';

function write(prompt) {
  const data = JSON.parse(prompt.slice(prompt.indexOf('{'), prompt.lastIndexOf('}') + 1));
  const { actionItemTotals: totals, overdueItems, checkins, missedCheckins } = data;
  const blockers = checkins
    .filter((c) => c.blocked.trim())
    .map((c) => `${c.member}: ${c.blocked}`);
  let status = 'on_track';
  if (overdueItems.length || blockers.length) status = 'at_risk';
  if (data.daysLeft < 0) status = 'off_track';
  return JSON.stringify({
    summary:
      `[Offline demo text, not AI-written] Week ${data.meeting.weekNumber}: ` +
      `${totals.done} of ${totals.total} action items done ` +
      `(${totals.completionPercent}%), ${data.daysLeft} days left.`,
    status,
    achievements: checkins
      .filter((c) => c.done.trim())
      .map((c) => `${c.member}: ${c.done}`),
    blockers,
    risks: overdueItems.map((i) => `"${i.title}" is ${i.daysOverdue} day(s) overdue`),
    memberHighlights: [
      ...checkins.map((c) => ({
        member: c.member,
        highlight: c.next.trim() ? `Next: ${c.next}` : 'no update submitted',
      })),
      ...missedCheckins.map((member) => ({ member, highlight: 'no update submitted' })),
    ],
    suggestedAgenda: [
      ...blockers.map((b) => `Unblock — ${b}`),
      ...overdueItems.map((i) => `Review overdue item "${i.title}"`),
    ],
  });
}

module.exports = { MODEL, write };
