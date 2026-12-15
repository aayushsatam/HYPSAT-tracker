// Works out what the signed-in person should do next, from the normal API. The
// server still enforces every permission; this only decides what to point at.
import { api, apiOrNull } from './api';
import { formatDateTime, hasStarted } from './labels';

const WEEK_MS = 7 * 24 * 3600 * 1000;

async function projectTodos(summary, user) {
  const base = `/projects/${summary._id}`;
  const { project, myRole } = await api(base);
  if (!myRole) return [];
  const todo = (text, action, href, detail = project.title) => ({
    projectId: summary._id,
    key: `${href}:${text}`,
    text,
    action,
    href,
    detail,
  });
  const isLead = myRole === 'lead';

  if (project.status === 'pending_signatures') {
    return project.pendingSignerIds.includes(user.id)
      ? [todo('Read and sign the project', 'Sign', `${base}?tab=about`)]
      : [];
  }
  if (project.status === 'draft') {
    return isLead
      ? [
          todo(
            'Finish the draft and send it for signing',
            'Open draft',
            `${base}?tab=about`,
          ),
        ]
      : [];
  }
  if (project.status !== 'active') return [];

  const { meetings } = await api(`${base}/meetings`);
  const list = [];
  for (const m of meetings) {
    const needsMinutes = hasStarted(m) && ['scheduled', 'missed'].includes(m.status);
    if (needsMinutes && (isLead || m.scribeId === user.id)) {
      list.push(
        todo(
          `Write the minutes for week ${m.weekNumber}`,
          'Write minutes',
          `${base}/meetings/${m._id}?tab=minutes`,
        ),
      );
    }
  }

  const next = meetings.find((m) => m.status === 'scheduled' && !hasStarted(m));
  if (!next || new Date(next.scheduledAt) - new Date() > WEEK_MS) return list;
  const path = `${base}/meetings/${next._id}`;
  const when = `${project.title} · meeting ${formatDateTime(next.scheduledAt)}`;

  if (isLead || myRole === 'member') {
    const { checkins } = await api(path);
    if (!checkins.some((c) => c.userId?._id === user.id)) {
      list.push(
        todo(
          `Send your check-in for week ${next.weekNumber}`,
          'Check in',
          `${path}?tab=checkins`,
          when,
        ),
      );
    }
  }
  const report = (await apiOrNull(`${path}/report`))?.report;
  if (isLead && report?.status === 'draft') {
    list.push(
      todo(
        `Review and publish the week ${next.weekNumber} report`,
        'Review',
        `${path}?tab=report`,
        when,
      ),
    );
  }
  if (myRole === 'approver' && report?.status === 'published') {
    list.push(
      todo(`Read the week ${next.weekNumber} report`, 'Read', `${path}?tab=report`, when),
    );
  }
  return list;
}

async function myTasksIn(project, user) {
  const { actionItems } = await api(`/projects/${project._id}/actions`);
  return actionItems
    .filter((t) => t.assigneeId?._id === user.id)
    .map((t) => ({ ...t, project }));
}

/** What the first screen needs: three requests, all at the same time. */
export async function loadCore() {
  const [{ projects }, { assignments }, { meetings }] = await Promise.all([
    api('/projects'),
    api('/assignments'),
    api('/meetings'),
  ]);
  return { projects, assignments, meetings };
}

/** Project to-dos and tasks. Many requests, so nothing waits for these. */
export async function loadProjectExtras(projects, user) {
  const [todos, tasks] = await Promise.all([
    Promise.all(projects.map((p) => projectTodos(p, user))),
    Promise.all(projects.map((p) => myTasksIn(p, user))),
  ]);
  return {
    todos: todos.flat(),
    tasks: tasks.flat().sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
  };
}
