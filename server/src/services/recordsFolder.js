// Keeps copies of the signed documents and task sheets in a folder on the
// computer that runs the relay: one sub-folder per employee.
const fs = require('node:fs');
const path = require('node:path');
const { and, asc, eq, ne } = require('drizzle-orm');
const { db, t, withIds } = require('../db');
const users = require('./users');
const { workDocument, taskSheetDocument, onSheet } = require('./workDocument');
const { lateness } = require('./assignments');
const { writeBlocks } = require('./pdf');
const clock = require('./clock');

const safe = (value) =>
  value
    .replace(/[^\p{L}\p{N} _()-]+/gu, ' ')
    .trim()
    .slice(0, 60) || 'unnamed';
const tail = (id) => String(id).slice(-6);

/**
 * Rewrites the files of employees whose work changed. `seen` remembers what was
 * already written. Returns the number of files written.
 */
async function syncRecords(folder, seen) {
  const notCancelled = ne(t.assignments.status, 'cancelled');
  const stamps = new Map();
  const all = await db
    .select({
      id: t.assignments.id,
      employeeId: t.assignments.employeeId,
      updatedAt: t.assignments.updatedAt,
    })
    .from(t.assignments)
    .where(notCancelled);
  for (const a of all) {
    const key = String(a.employeeId);
    stamps.set(key, `${stamps.get(key) ?? ''}${a.id}@${+a.updatedAt};`);
  }
  let written = 0;
  for (const [employeeId, stamp] of stamps) {
    if (seen.get(employeeId) === stamp) continue;
    const found = withIds(
      await db
        .select()
        .from(t.assignments)
        .where(and(notCancelled, eq(t.assignments.employeeId, employeeId)))
        .orderBy(asc(t.assignments.createdAt)),
    );
    const names = await users.namesOf(found.flatMap((a) => [a.bossId, a.employeeId]));
    const records = found.map((a) => ({
      ...a,
      ...lateness(a),
      bossName: names.get(String(a.bossId)),
      employeeName: names.get(String(a.employeeId)),
    }));
    const who = path.join(
      folder,
      `${safe(records[0].employeeName ?? 'unknown')} (${tail(employeeId)})`,
    );
    fs.mkdirSync(who, { recursive: true });
    const now = clock.now();
    for (const r of records.filter((x) => x.agreements.length || x.proposal)) {
      const name = `Signed - ${safe(r.title)} (${tail(r._id)}).pdf`;
      await writeBlocks(path.join(who, name), workDocument(r, now));
      written += 1;
    }
    const current = onSheet(records);
    if (current.length) {
      // One sheet per day with changes, so earlier meetings keep theirs.
      const name = `Task sheet ${now.toLocaleDateString('en-CA')}.pdf`;
      await writeBlocks(path.join(who, name), taskSheetDocument(current, now));
      written += 1;
    }
    seen.set(employeeId, stamp);
  }
  return written;
}

module.exports = { syncRecords };
