'use client';

import { useMemo, useState } from 'react';
import Link from '@/components/link';
import {
  Bell,
  Briefcase,
  ChevronRight,
  CircleCheck,
  Hash,
  ListTodo,
  Radio,
} from 'lucide-react';
import { CountUp } from '@/components/count-up';
import { ErrorNote, Status, useLoad } from '@/components/shared';
import { api } from '@/lib/api';
import { PROJECT_STATUS, formatDateTime } from '@/lib/labels';
import { useWorkspace } from '@/lib/workspace';
import { cn } from '@/lib/utils';

const SHOWN_UPDATES = 3;
const isDone = (p) => p.status === 'completed';

const FILTERS = [
  ['needsYou', 'Needs you', Bell],
  ['active', 'Active', Radio],
  ['all', 'All projects', ListTodo],
  ['finished', 'Finished', CircleCheck],
];

/** The latest updates of every project, newest first, from each project's own feed. */
async function loadUpdates(projects) {
  const feeds = await Promise.all(
    projects.map((p) =>
      api(`/projects/${p._id}/feed`)
        .then((r) => [p._id, r.items])
        .catch(() => [p._id, []]),
    ),
  );
  return new Map(feeds.map(([id, items]) => [id, [...items].reverse()]));
}

function UpdateLine({ item }) {
  const who = item.actor?.name;
  return (
    <li className="flex items-baseline gap-2 text-sm">
      <span className="min-w-0 flex-1 truncate">
        {who && <span className="font-semibold">{who} </span>}
        <span className="text-brand-6">{item.text}</span>
      </span>
      <time className="shrink-0 text-xs text-brand-6" dateTime={item.at}>
        {formatDateTime(item.at)}
      </time>
    </li>
  );
}

function ProjectCard({ project, updates, todoCount }) {
  const status = PROJECT_STATUS[project.status] ?? PROJECT_STATUS.draft;
  const latest = updates.slice(0, SHOWN_UPDATES);
  return (
    <Link
      href={`/projects/${project._id}`}
      className="group flex items-start gap-4 rounded-2xl border border-line bg-surface p-4 pr-5 shadow-black/15 transition hover:-translate-y-0.5 hover:border-brand-4/50 hover:shadow-lg"
    >
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
        <Hash className="size-5" />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-base font-semibold">{project.title}</p>
          <Status {...status} />
          {todoCount > 0 && (
            <span className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
              {todoCount} to do
            </span>
          )}
        </div>
        {latest.length ? (
          <ul className="space-y-1">
            {latest.map((item) => (
              <UpdateLine key={item.id} item={item} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-brand-6">No updates yet.</p>
        )}
      </div>
      <ChevronRight className="mt-3 size-5 shrink-0 text-brand-6 transition-transform group-hover:translate-x-1" />
    </Link>
  );
}

export default function Work() {
  const { projects, todos, error } = useWorkspace();
  const [chosen, setChosen] = useState(null);
  const ids = projects.map((p) => p._id).join(',');
  // Reload the updates when the set of projects changes.
  const { data: updates } = useLoad(() => loadUpdates(projects), [ids]);

  const todosIn = (p) => todos.filter((t) => t.projectId === p._id).length;
  const tests = {
    needsYou: (p) => todosIn(p) > 0,
    active: (p) => p.status === 'active',
    all: () => true,
    finished: isDone,
  };
  const count = (key) => projects.filter(tests[key]).length;
  const filter = chosen ?? (count('needsYou') ? 'needsYou' : 'all');

  // Projects with the most recent update first; ones with none go last.
  const shown = useMemo(() => {
    const latestAt = (p) => updates?.get(p._id)?.[0]?.at ?? '';
    return projects
      .filter(tests[filter])
      .sort((a, b) => latestAt(b).localeCompare(latestAt(a)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, todos, updates, filter]);

  return (
    <>
      <div className="flex items-center gap-4">
        <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
          <Briefcase className="size-7" />
        </span>
        <div>
          <h1 className="font-heading text-4xl leading-none font-extrabold tracking-tight">
            Work
          </h1>
          <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
        </div>
      </div>
      <ErrorNote error={error} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {FILTERS.map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setChosen(key)}
            className={cn(
              'stat-tile flex items-center gap-3 rounded-full border border-line bg-surface py-2 pr-6 pl-2 text-left transition hover:-translate-y-0.5 hover:border-brand-4/50',
              filter === key &&
                'border-ocean-cyan/60 bg-ocean-cyan/[0.1] ring-1 ring-ocean-cyan/40',
            )}
          >
            <span
              className={cn(
                'grid size-9 shrink-0 place-items-center rounded-full',
                filter === key
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-brand-4/15 text-brand-5',
              )}
            >
              <Icon className="size-4.5" />
            </span>
            <span className="flex-1 text-sm font-medium text-brand-6">{label}</span>
            <span className="font-heading text-3xl leading-none font-bold">
              <CountUp value={count(key)} />
            </span>
          </button>
        ))}
      </div>

      <section className="space-y-3">
        {shown.length === 0 && (
          <p className="flex items-center justify-center gap-3 rounded-2xl border border-dashed border-edge bg-surface-2/60 p-10 text-base text-brand-6">
            <CircleCheck className="size-6 text-brand-5" /> Nothing here.
          </p>
        )}
        {shown.map((p) => (
          <ProjectCard
            key={p._id}
            project={p}
            updates={updates?.get(p._id) ?? []}
            todoCount={todosIn(p)}
          />
        ))}
      </section>
    </>
  );
}
