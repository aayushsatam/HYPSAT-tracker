// The wording of the signed work document, kept apart from PDF drawing so it can
// be tested. It is available as soon as the employee signs.

const clock = require('./clock');
const { TEAMS: TEAM_KEYS } = require('./teams');

/** A calendar date (YYYY-MM-DD) as "8 December 2026". */
const day = (value) =>
  new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${value}T00:00:00Z`),
  );

/** A moment, shown in the record's time zone. */
const moment = (value, timeZone) =>
  `${new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone,
  }).format(new Date(value))} (${timeZone})`;

/** One signature. Older records also show the boss's approval. */
function signedBlocks(record, signed, title) {
  const at = (value) => moment(value, record.timezone);
  const blocks = [
    ['heading', title],
    ['strong', `Date signed: ${at(signed.signedAt)}`],
    ['strong', `Finish date: ${day(signed.dueDate)}`],
  ];
  if (signed.approvedAt) {
    blocks.push([
      'text',
      `Approved: ${at(signed.approvedAt)} by ${signed.approvedByName}`,
    ]);
  }
  blocks.push(
    ['text', `Task: ${signed.terms.title}`],
    ['text', `Done means: ${signed.terms.doneMeans}`],
    ['text', `Difficulty: ${signed.terms.difficulty}`],
  );
  if (signed.terms.details) blocks.push(['text', `Details: ${signed.terms.details}`]);
  if (signed.hours) blocks.push(['text', `Estimated effort: ${signed.hours} hours`]);
  if (signed.note) blocks.push(['text', `Employee note: ${signed.note}`]);
  blocks.push(
    [
      'text',
      `Promise: I, ${record.employeeName}, will finish "${signed.terms.title}" by ${day(signed.dueDate)}.`,
    ],
    ['signature', signed],
    ['text', `Signed by ${record.employeeName} on ${at(signed.signedAt)}`],
    ['text', `Fingerprint (SHA-256): ${signed.hash}`],
  );
  return blocks;
}

function updateBlocks(record) {
  const blocks = [['heading', 'Work updates']];
  if (!record.updates?.length) blocks.push(['text', 'No updates yet.']);
  for (const u of record.updates ?? []) {
    blocks.push(['text', `${moment(u.at, record.timezone)} - ${u.text}`]);
  }
  return blocks;
}

/** The status in words, worked out from the record. */
function statusWords(record) {
  if (record.status === 'in_progress') {
    return record.overdue ? 'OVERDUE, not finished' : 'In progress';
  }
  const late = record.submittedLate ? 'late' : 'on time';
  if (record.status === 'submitted') return `Submitted ${late}, waiting for review`;
  if (record.status === 'completed') return `Completed ${late}`;
  if (record.status === 'cancelled') return 'Cancelled';
  return 'Not signed yet';
}

const RECENT_DAYS = 14;

/** Open work, plus work completed recently (or since the date `from`). */
function onSheet(records, from, now = clock.now()) {
  const since = from
    ? new Date(`${from}T00:00:00Z`)
    : new Date(now.getTime() - RECENT_DAYS * 24 * 3600 * 1000);
  return records.filter(
    (r) =>
      r.status !== 'completed' || new Date(r.points?.awardedAt ?? r.updatedAt) >= since,
  );
}

/** One combined sheet: every task with its updates, date and signature. */
function taskSheetDocument(records, generatedAt) {
  const people = new Map();
  for (const r of records) {
    const key = String(r.employeeId);
    people.set(key, [...(people.get(key) ?? []), r]);
  }
  const blocks = [];
  for (const tasks of people.values()) {
    if (blocks.length) blocks.push(['page', '']);
    const count = (test) => tasks.filter(test).length;
    blocks.push(
      [
        'banner',
        {
          title: 'Task sheet',
          name: tasks[0].employeeName,
          created: `Created ${moment(generatedAt, tasks[0].timezone)}`,
        },
      ],
      [
        'stats',
        [
          [count((r) => !['completed', 'cancelled'].includes(r.status)), 'Open'],
          [count((r) => r.overdue), 'Overdue'],
          [count((r) => r.status === 'submitted'), 'Waiting for review'],
          [count((r) => r.status === 'completed'), 'Completed'],
        ],
      ],
    );
    tasks.forEach((r, i) => {
      const assigned = new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'long',
        timeZone: r.timezone,
      }).format(new Date(r.events[0].at));
      const updates = (r.updates ?? []).map(
        (u) => `• ${u.text}  (${moment(u.at, r.timezone)})`,
      );
      const signed = r.agreements.find((g) => g.version === r.activeVersion);
      blocks.push(
        ['taskStart', `${i + 1}. ${r.title}`],
        ['pill', statusWords(r), r.overdue ? 'strong' : 'soft'],
        ['row', r.neededBy ? day(r.neededBy) : 'Not set', 'Deadline'],
        ['row', `${r.bossName}, ${assigned}`, 'Assigned'],
        ['row', r.doneMeans, 'Done means'],
      );
      if (r.details) blocks.push(['row', r.details, 'Details']);
      const list = updates.join(String.fromCharCode(10)) || 'No updates yet.';
      blocks.push(['row', list, 'Updates']);
      if (['submitted', 'completed'].includes(r.status)) {
        const done = r.events.findLast((e) => e.text.startsWith('submitted'));
        if (done) blocks.push(['row', done.comment, 'Submitted as']);
      }
      if (signed) {
        blocks.push(
          [
            'row',
            `Date signed: ${moment(signed.signedAt, r.timezone)}\nFinish date: ${day(signed.dueDate)}`,
            'Signature',
          ],
          ['signature', signed],
          ['small', `Signed by ${r.employeeName}  •  SHA-256 ${signed.hash}`],
        );
      } else {
        blocks.push(['row', 'Not signed yet for the task as it stands.', 'Signature']);
      }
    });
  }
  return blocks;
}

/** A designed status sheet of the people a boss manages, grouped by team. */
function employeeSheetDocument(people, teams, generatedAt) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const stateOf = (e) =>
    e.temporary ? 'Temporary password' : e.waiting ? 'Invite pending' : 'Active';
  const blocks = [
    [
      'banner',
      {
        title: 'Employee sheet',
        name: `${people.length} ${people.length === 1 ? 'person' : 'people'}`,
        created: `Created ${moment(generatedAt, zone)}`,
      },
    ],
    [
      'stats',
      [
        [people.length, 'Employees'],
        [people.filter((e) => stateOf(e) === 'Active').length, 'Active'],
        [people.filter((e) => stateOf(e) !== 'Active').length, 'Not set up yet'],
        [new Set(people.map((e) => e.team).filter(Boolean)).size, 'Teams'],
      ],
    ],
  ];
  for (const [key, name] of teams) {
    const members = people.filter((e) =>
      key ? e.team === key : !TEAM_KEYS.includes(e.team),
    );
    blocks.push(['teamStart', name, members.length]);
    if (!members.length) blocks.push(['muted', 'Nobody yet']);
    for (const e of members) {
      blocks.push([
        'person',
        {
          name: e.name,
          designation: e.designation || 'No designation',
          email: e.email,
          phone: e.phone || 'No phone',
          whatsapp: e.whatsappOptedOut
            ? 'WhatsApp off'
            : e.whatsappOptIn
              ? 'WhatsApp on'
              : 'WhatsApp not agreed',
          state: stateOf(e),
        },
      ]);
    }
  }
  return blocks;
}

function workDocument(record, generatedAt) {
  const at = (value) => moment(value, record.timezone);
  const blocks = [
    ['title', 'Signed work document'],
    ['strong', record.title],
    ['text', `Assigned by: ${record.bossName}`],
    ['text', `Assigned to: ${record.employeeName}`],
    ['text', `Date assigned: ${at(record.events[0].at)}`],
    ['text', `Document created: ${at(generatedAt)}`],
    ['text', `Current status: ${statusWords(record)}`],
  ];

  const signatures = record.agreements.toReversed();
  for (const agreement of signatures) {
    const state = agreement.version === record.activeVersion ? 'in force' : 'replaced';
    blocks.push(
      ...signedBlocks(record, agreement, `Signature ${agreement.version} (${state})`),
    );
  }
  if (record.proposal) {
    blocks.push(...signedBlocks(record, record.proposal, 'Earlier signed estimate'));
  }
  if (!signatures.length && !record.proposal) {
    blocks.push(['heading', 'Signature'], ['text', 'The employee has not signed yet.']);
  }
  blocks.push(...updateBlocks(record));

  if (record.points) {
    const { total, base, bonus, result } = record.points;
    blocks.push(
      ['heading', 'Appraisal points'],
      [
        'strong',
        `${total} points (base ${base}, adjustment ${bonus}, ${result.replace('_', ' ')})`,
      ],
    );
  }

  blocks.push(['heading', 'History']);
  for (const e of record.events) {
    blocks.push(['text', `${at(e.at)} - ${e.byName} ${e.text}`]);
    if (e.comment) blocks.push(['text', `    "${e.comment}"`]);
  }
  return blocks;
}

module.exports = { workDocument, taskSheetDocument, employeeSheetDocument, onSheet };
