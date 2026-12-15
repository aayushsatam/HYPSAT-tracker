// Appraisal points. Computed from the signed record when the boss approves the
// finished work; nobody types them in. Change the numbers here.
const { localDate, daysBetween } = require('./dates');

const BASE = { easy: 10, medium: 20, hard: 30 };
const EARLY_PER_DAY = 2;
const EARLY_CAP = 0.5; // the early bonus is at most half the base
const LATE_SHARE = 0.5; // late work earns half the base

/**
 * "Early" is measured against the FIRST date approved for the same task
 * wording, so asking for a later date cannot create an early bonus.
 * "Late" uses the date in force.
 */
function calculatePoints({
  difficulty,
  agreements,
  activeVersion,
  submittedAt,
  timezone,
}) {
  const base = BASE[difficulty];
  const current = agreements.find((g) => g.version === activeVersion);
  const sameTask = (g) =>
    ['title', 'details', 'doneMeans', 'difficulty'].every(
      (key) => g.terms[key] === current.terms[key],
    );
  const first = agreements.find(sameTask);
  const submitted = localDate(submittedAt, timezone);
  if (submitted > current.dueDate) {
    const total = Math.round(base * LATE_SHARE);
    return { base, bonus: total - base, total, result: 'late', daysEarly: 0 };
  }
  const daysEarly = Math.max(0, daysBetween(submitted, first.dueDate));
  const bonus = Math.min(daysEarly * EARLY_PER_DAY, Math.round(base * EARLY_CAP));
  return {
    base,
    bonus,
    total: base + bonus,
    result: daysEarly ? 'early' : 'on_time',
    daysEarly,
  };
}

/** Totals per employee, highest first. */
function scoreboard(records) {
  const byEmployee = new Map();
  for (const r of records) {
    const id = String(r.employeeId);
    const row = byEmployee.get(id) ?? {
      employeeId: id,
      total: 0,
      completed: 0,
      early: 0,
      on_time: 0,
      late: 0,
      hard: 0,
      tasks: [],
    };
    row.total += r.points.total;
    row.completed += 1;
    row[r.points.result] += 1;
    if (r.difficulty === 'hard') row.hard += 1;
    row.tasks.push({
      id: String(r._id),
      title: r.title,
      difficulty: r.difficulty,
      points: r.points,
    });
    byEmployee.set(id, row);
  }
  return [...byEmployee.values()].sort((a, b) => b.total - a.total);
}

module.exports = { BASE, calculatePoints, scoreboard };
