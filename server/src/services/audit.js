const { db, t } = require('../db');
const clock = require('./clock');

// A logging failure must not undo or fail the action that already happened.
async function record(actorId, action, projectId, targetId = null) {
  try {
    await db
      .insert(t.auditLogs)
      .values({ actorId, action, projectId, targetId, at: clock.now() });
  } catch (err) {
    console.error(`Audit write failed (${action}):`, err.message);
  }
}

module.exports = { record };
