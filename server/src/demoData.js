// Sample data, built through the same services the app uses. The clock is moved
// back so the project has a history, then returned to real time.
const { asc, eq } = require('drizzle-orm');
const { db, t, withId, withIds } = require('./db');
const { findProject } = require('./services/projectStore');
const work = require('./services/assignments');
const meetings = require('./services/workMeetings');
const projects = require('./services/projects');
const signing = require('./services/signing');
const actions = require('./services/actions');
const reports = require('./services/reports');
const { submitMinutes } = require('./services/minutes');
const { DAY_MS, localDate } = require('./services/dates');
const clock = require('./services/clock');

const PASSWORD = 'demo-password';
const ACCOUNTS = [
  { key: 'admin', name: 'Asha (admin)', about: 'grants project-creation rights' },
  { key: 'member', name: 'Mia (employee)', about: 'signs and does the work' },
  { key: 'boss', name: 'Ben (boss)', about: 'assigns work and manages everything' },
].map((a) => ({ ...a, email: `${a.key}@demo.test` }));

/** One piece of assigned work in each important state. */
async function seedWork(boss, employee) {
  const day = (offset) =>
    localDate(new Date(clock.now().getTime() + offset * DAY_MS), 'UTC');
  const assign = (title, doneMeans, due, difficulty = 'medium') =>
    work.create(boss, {
      title,
      difficulty,
      details: '',
      doneMeans,
      neededBy: due,
      employeeId: employee.id,
      timezone: 'UTC',
    });
  const sign = (a, note = '') =>
    work.sign(
      a,
      employee,
      { note, termsHash: work.termsHash(a), signatureType: 'typed', signature: 'Mia' },
      '127.0.0.1',
    );

  // Late: due two days ago and not submitted.
  const lateDue = day(-2);
  clock.advanceDays(-8);
  const late = await sign(
    await assign(
      'Run the vibration test',
      'Test done and results uploaded',
      lateDue,
      'hard',
    ),
  );
  await work.addUpdate(late, employee, { text: 'Test rig set up. First run done.' });
  clock.reset();

  // Finished on time.
  let done = await sign(
    await assign(
      'Order spare propellers',
      'Order placed and receipt shared',
      day(3),
      'easy',
    ),
  );
  done = await work.submit(done, employee, { note: 'Ordered. Receipt is shared.' });
  await work.review(done, boss, { approve: true, comment: 'Thanks' });

  // Waiting for the boss to review.
  const review = await sign(
    await assign('Write the flight test notes', 'Notes cover all three flights', day(2)),
  );
  await work.submit(review, employee, { note: 'Notes for all three flights added.' });

  // Running, with an update.
  const running = await sign(
    await assign('Calibrate the survey camera', 'Calibration file saved', day(5)),
    'I need the calibration board first.',
  );
  await work.addUpdate(running, employee, { text: 'Calibration board has arrived.' });

  await meetings.create(boss, {
    title: 'Weekly team meeting (sample link)',
    link: 'https://zoom.us/j/0000000000',
    notes: 'Replace this with your own Zoom link.',
    startsAt: new Date(clock.now().getTime() + 20 * 3600 * 1000).toISOString(),
    timezone: 'UTC',
    repeat: 'weekly',
    until: null,
    attendeeIds: [String(employee.id)],
  });

  // Not accepted yet: the employee's turn.
  await assign(
    'Prepare the battery safety checklist',
    'Checklist reviewed by the team',
    day(7),
  );
}

async function seedDemo(passwordHash) {
  const users = {};
  for (const a of ACCOUNTS) {
    const [row] = await db
      .insert(t.users)
      .values({
        name: a.name,
        email: a.email,
        passwordHash,
        globalRole: a.key === 'admin' ? 'admin' : 'user',
        canCreateProjects: a.key === 'boss',
        canAssignWork: a.key === 'boss',
        ...(a.key === 'member' && { team: 'hardware', designation: 'Engineer' }),
      })
      .returning();
    users[a.key] = withId(row);
  }
  const { member, boss } = users;
  const lead = boss; // the boss runs the projects too
  await db.update(t.users).set({ addedBy: boss.id }).where(eq(t.users.id, member.id));
  const day = (offset) =>
    localDate(new Date(clock.now().getTime() + offset * DAY_MS), 'UTC');
  const deadline = day(40);

  async function create(title, description) {
    const project = await projects.createProject(lead, {
      title,
      description,
      deadline,
      timezone: 'UTC',
    });
    await projects.addMember(project.id, {
      email: member.email,
      projectRole: 'member',
      mustSign: true,
    });
    return project;
  }
  async function signAs(id, user) {
    const project = await findProject(id);
    await signing.sign(
      project,
      user,
      { type: 'typed', signature: user.name, documentHash: project.documentHash },
      '127.0.0.1',
    );
  }

  // 1. A draft, ready to edit and send for sign-off.
  await create('Battery swap station', 'Design a field battery swap station.');

  // 2. Waiting on one signature: sign in as the employee to lock it.
  const pending = await create(
    'Flight log analyser',
    'Parse flight logs and flag unusual motor temperatures.',
  );
  await signing.requestSignoff(pending.id);
  await signAs(pending.id, lead); // the employee's signature is still needed

  // 3. Active for 13 days: week 1 is finished, week 2 is tomorrow.
  clock.advanceDays(-13);
  const active = await create(
    'Survey drone payload',
    'Integrate a mapping camera on the survey drone and complete field tests.',
  );
  await signing.requestSignoff(active.id);
  for (const user of [lead, member]) await signAs(active.id, user);
  const [week1, week2] = withIds(
    await db
      .select()
      .from(t.meetings)
      .where(eq(t.meetings.projectId, active.id))
      .orderBy(asc(t.meetings.scheduledAt)),
  );
  for (const w of [week1, week2]) {
    await db
      .update(t.meetings)
      .set({ scribeId: member.id })
      .where(eq(t.meetings.id, w.id));
  }

  const addTask = async (title, assignee, dueOffset, status) => {
    await db.insert(t.actionItems).values({
      projectId: active.id,
      title,
      assigneeId: assignee.id,
      dueDate: day(13 + dueOffset),
      status,
      createdBy: lead.id,
      assignedAt: clock.now(),
      completedAt: status === 'done' ? clock.now() : null,
      meetingId: week1.id,
      meetingIds: [week1.id],
    });
  };
  await addTask('Choose the camera mount', member, -7, 'done');
  await addTask('Run vibration bench test', member, -2, 'in_progress');
  await addTask('Book the test field', lead, 5, 'not_started');

  const checkin = (meeting, user, done, blocked, next) =>
    db.insert(t.weeklyCheckins).values({
      projectId: active.id,
      meetingId: meeting.id,
      userId: user.id,
      done,
      blocked,
      next,
      submittedAt: clock.now(),
    });

  const say = (user, text) =>
    db
      .insert(t.messages)
      .values({ projectId: active.id, userId: user.id, text, at: clock.now() });
  await say(lead, 'Welcome! I have added the first tasks. Check your list.');

  clock.advanceDays(6); // the day before week 1
  await checkin(week1, member, 'Mount chosen and ordered', '', 'Bench test');
  await checkin(week1, lead, 'Agreed the test plan', '', 'Book the field');
  await reports.generateReport(week1);
  await db
    .update(t.meetingReports)
    .set({ status: 'published', publishedAt: clock.now() })
    .where(eq(t.meetingReports.meetingId, week1.id));

  clock.advanceDays(1.1); // just after week 1
  await submitMinutes(week1, member, {
    content: 'Reviewed the mount choice. The bench test needs a damping plate.',
    decisions: ['Order a damping plate'],
    actionItems: [
      {
        title: 'Order damping plate',
        assigneeId: String(lead.id),
        dueDate: day(10),
      },
    ],
  });

  clock.reset();
  // Week 2 is tomorrow. Only the member has checked in, so the lead shows as
  // missing in the draft report.
  await checkin(
    week2,
    member,
    'Started the vibration test',
    'Waiting for the damping plate',
    'Finish the test',
  );
  await say(member, 'The vibration test has started. I need the damping plate.');
  await say(lead, 'I will chase the order today.');
  await actions.carryOver(active.id);
  await seedWork(boss, member);
}

module.exports = { seedDemo, PASSWORD, ACCOUNTS };
