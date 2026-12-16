'use client';

import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crown,
  MessageSquareText,
  Workflow,
  Pencil,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Avatar } from '@/components/avatar';
import { Confirm, Loading, useAction, useLoad } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { ROLES, formatDateTime, teamLine } from '@/lib/labels';
import { cn } from '@/lib/utils';

/* ------------------------------------------------------------ the flowchart */

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * One person on the chart: a card joined to the trunk by a short branch. `rowPx`
 * is how tall its row is, so the card grows with the space it is given.
 */
function Node({ member, row, col, rowPx, selected, count, mine, admin, onPick }) {
  const left = col === 1;
  const height = clamp(rowPx - 10, 34, 96);
  const text = clamp(height * 0.26, 12, 17);
  const roomy = height >= 52;
  return (
    <div
      style={{ gridRow: row, gridColumn: col }}
      className={cn('relative flex min-h-0 items-center', left ? 'pr-5' : 'pl-5')}
    >
      {/* the branch: a short line that ends in a dot on the card */}
      <span
        aria-hidden
        className={cn(
          'absolute top-1/2 h-0.5 w-5 -translate-y-1/2 transition-colors duration-300',
          left
            ? 'right-0 bg-linear-to-r from-brand-4/20 to-brand-4/70'
            : 'left-0 bg-linear-to-l from-brand-4/20 to-brand-4/70',
          selected && 'from-primary/40 to-primary',
        )}
      />
      <button
        type="button"
        onClick={onPick}
        aria-pressed={selected}
        title={`${count} update${count === 1 ? '' : 's'}`}
        style={{ minHeight: height, fontSize: text }}
        className={cn(
          'group relative flex w-full min-w-0 items-center gap-2 overflow-hidden rounded-2xl border px-3 py-1.5 text-left transition-all duration-300 hover:-translate-y-px',
          selected
            ? 'border-transparent bg-linear-to-br from-brand-2 via-brand-3 to-brand-4 text-white shadow-lg shadow-primary/40'
            : 'border-line bg-surface shadow-sm shadow-black/10 hover:border-brand-4/60 hover:shadow-md',
        )}
      >
        {/* a coloured edge on the side that faces the trunk */}
        <span
          aria-hidden
          className={cn(
            'absolute inset-y-0 w-1 transition-colors duration-300',
            left ? 'right-0' : 'left-0',
            selected ? 'bg-white/50' : 'bg-brand-4/60 group-hover:bg-primary',
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-start gap-1 leading-tight font-bold break-words">
            {member.name}
            {admin && (
              <Crown
                aria-label="Admin"
                className={cn(
                  'mt-0.5 size-3.5 shrink-0',
                  selected
                    ? 'fill-amber-300 text-amber-300'
                    : 'fill-amber-400 text-amber-500',
                )}
              />
            )}
          </span>
          {roomy && (
            <span
              className={cn(
                'mt-0.5 block text-[0.78em] leading-tight font-medium',
                selected ? 'text-white/80' : 'text-brand-6',
              )}
            >
              {mine ? 'You · ' : ''}
              {count} update{count === 1 ? '' : 's'}
            </span>
          )}
        </span>
        <span
          className={cn(
            'grid min-w-6 shrink-0 place-items-center rounded-full px-1.5 text-xs leading-6 font-bold',
            selected
              ? 'bg-white/25 text-white'
              : count
                ? 'bg-primary text-primary-foreground'
                : 'bg-hover text-brand-6 ring-1 ring-edge',
          )}
        >
          {count}
        </span>
      </button>
    </div>
  );
}

/**
 * The chart always fills its box and never scrolls. A small team gets one person
 * per row, zig-zagging down the trunk, so the cards grow into the space; a big
 * team puts two on a row.
 */
function Flowchart({ project, partners, counts, selected, onPick, meId, adminIds }) {
  const area = useRef(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(() => setHeight(el.clientHeight));
    watch.observe(el);
    setHeight(el.clientHeight);
    return () => watch.disconnect();
  }, [partners.length]);

  const zigzag = partners.length <= 8;
  const rows = zigzag ? partners.length : Math.ceil(partners.length / 2);
  const rowPx = rows ? height / rows : 0;

  return (
    <div className="relative flex h-80 min-h-0 flex-col overflow-hidden rounded-3xl border border-line bg-surface p-3 shadow-md shadow-black/10 lg:h-auto">
      {/* a faint dotted grid, like a whiteboard */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60 [background-image:radial-gradient(var(--line)_1px,transparent_1px)] [background-size:16px_16px]"
      />
      {/* the project at the top */}
      <div className="relative mx-auto flex w-fit max-w-full shrink-0 items-center gap-2.5 rounded-xl bg-linear-to-br from-brand-2 via-brand-3 to-brand-4 px-3.5 py-2.5 text-white shadow-lg shadow-primary/30">
        <Workflow className="size-4 shrink-0" />
        <span className="min-w-0">
          <span className="block truncate text-sm leading-tight font-bold">
            {project.title}
          </span>
          <span className="block text-[11px] leading-tight text-white/75">
            {partners.length} {partners.length === 1 ? 'person' : 'people'}
          </span>
        </span>
      </div>

      {partners.length === 0 ? (
        <p className="relative mt-6 text-center text-sm text-brand-6">
          No one is on this project yet.
        </p>
      ) : (
        <div ref={area} className="relative mt-2 min-h-0 flex-1">
          <div
            className="absolute inset-0 grid"
            style={{
              gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))`,
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
            }}
          >
            {/* the trunk, with a dot where each card joins it */}
            <span
              aria-hidden
              className="absolute top-0 bottom-0 left-1/2 w-1 -translate-x-1/2 rounded-full bg-linear-to-b from-brand-3 via-brand-4/60 to-brand-4/10 shadow-[0_0_12px] shadow-primary/30"
            />
            {partners.map((m, i) => {
              const row = zigzag ? i + 1 : Math.floor(i / 2) + 1;
              const col = i % 2 === 0 ? 1 : 2;
              const picked = selected === m.userId;
              return (
                <Fragment key={m.userId}>
                  <span
                    aria-hidden
                    style={{
                      top: `${((row - 0.5) / rows) * 100}%`,
                    }}
                    className={cn(
                      'absolute left-1/2 z-10 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-surface transition-all duration-300',
                      picked
                        ? 'scale-150 bg-primary shadow-[0_0_0_4px] shadow-primary/25'
                        : 'bg-brand-4',
                    )}
                  />
                  <Node
                    member={m}
                    row={row}
                    col={col}
                    rowPx={rowPx}
                    selected={picked}
                    count={counts.get(m.userId) ?? 0}
                    mine={m.userId === meId}
                    admin={adminIds.has(m.userId)}
                    onPick={() => onPick(m.userId)}
                  />
                </Fragment>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- remarks */

function Remarks({ update, base, adminIds, meId, canRemark, onChange }) {
  const action = useAction();
  const [text, setText] = useState('');
  const path = `${base}/workplace/updates/${update._id}/remarks`;

  const send = () =>
    action.run(async () => {
      await api(path, { method: 'POST', body: { text } });
      setText('');
      await onChange();
    });

  return (
    <div className="mt-4 space-y-2.5 border-t border-line pt-3">
      {update.remarks.map((r) => (
        <div key={r._id} className="group flex items-start gap-2.5">
          <Avatar name={r.userName} className="size-7 rounded-full text-[11px]" />
          <div className="min-w-0 flex-1 rounded-2xl rounded-tl-md bg-surface-2 px-3.5 py-2">
            <p className="flex flex-wrap items-center gap-x-2 text-xs">
              <span className="font-bold">{r.userName}</span>
              {adminIds.has(r.userId) && (
                <span className="rounded-full bg-primary px-2 py-px text-[10px] font-bold text-primary-foreground">
                  Admin
                </span>
              )}
              <time className="text-brand-6">{formatDateTime(r.createdAt)}</time>
            </p>
            <p className="mt-0.5 text-sm leading-6 whitespace-pre-wrap">{r.text}</p>
          </div>
          {r.userId === meId && (
            <button
              type="button"
              aria-label="Delete remark"
              title="Delete remark"
              disabled={action.busy}
              onClick={() =>
                action.run(async () => {
                  await api(`${path}/${r._id}`, { method: 'DELETE' });
                  await onChange();
                })
              }
              className="mt-2 grid size-7 shrink-0 place-items-center rounded-full text-brand-6 opacity-0 transition hover:bg-hover hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      ))}
      {canRemark && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) send();
          }}
          className="flex items-center gap-2"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={3000}
            placeholder="Add a remark…"
            aria-label="Add a remark"
            className="h-10 min-w-0 flex-1 rounded-full border border-line bg-surface-2 px-4 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/25"
          />
          <Button
            type="submit"
            size="icon"
            disabled={!text.trim() || action.busy}
            aria-label="Send remark"
            className="size-10 rounded-full"
          >
            <Send />
          </Button>
        </form>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- updates */

function UpdateCard({ update, base, own, adminIds, meId, canRemark, onChange }) {
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(update.text);
  const path = `${base}/workplace/updates/${update._id}`;

  return (
    <article className="rounded-2xl border border-line bg-surface p-4 shadow-md shadow-black/10 transition-colors hover:border-brand-4/40">
      <header className="mb-2 flex items-center gap-2 text-xs text-brand-6">
        <time className="font-semibold">{formatDateTime(update.createdAt)}</time>
        {update.editedAt && <span>· edited</span>}
        {own && !editing && (
          <span className="ml-auto flex gap-1">
            <button
              type="button"
              aria-label="Edit update"
              title="Edit"
              onClick={() => {
                setText(update.text);
                setEditing(true);
              }}
              className="grid size-7 place-items-center rounded-full transition hover:bg-hover hover:text-foreground"
            >
              <Pencil className="size-3.5" />
            </button>
            <Confirm
              trigger={
                <button
                  type="button"
                  aria-label="Delete update"
                  title="Delete"
                  className="grid size-7 place-items-center rounded-full transition hover:bg-hover hover:text-foreground"
                >
                  <Trash2 className="size-3.5" />
                </button>
              }
              title="Delete this update?"
              description="The update and the remarks under it are removed."
              confirmLabel="Delete"
              onConfirm={() =>
                action.run(async () => {
                  await api(path, { method: 'DELETE' });
                  await onChange();
                }, 'Update deleted')
              }
            />
          </span>
        )}
      </header>

      {editing ? (
        <div className="space-y-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            maxLength={3000}
            aria-label="Edit your update"
            className="w-full resize-y rounded-2xl border border-line bg-surface-2 p-3 text-sm leading-6 outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={!text.trim() || action.busy}
              onClick={() =>
                action.run(async () => {
                  await api(path, { method: 'PATCH', body: { text } });
                  setEditing(false);
                  await onChange();
                }, 'Update saved')
              }
            >
              <Check /> Save
            </Button>
            <Button size="sm" variant="outline" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-[15px] leading-7 whitespace-pre-wrap">{update.text}</p>
      )}

      <Remarks
        update={update}
        base={base}
        adminIds={adminIds}
        meId={meId}
        canRemark={canRemark}
        onChange={onChange}
      />
    </article>
  );
}

function Composer({ base, onChange }) {
  const action = useAction();
  const [text, setText] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        action.run(async () => {
          await api(`${base}/workplace/updates`, { method: 'POST', body: { text } });
          setText('');
          await onChange();
        }, 'Update shared');
      }}
      className="rounded-2xl border border-primary/30 bg-linear-to-br from-primary/10 to-transparent p-4"
    >
      <label
        htmlFor="new-update"
        className="mb-2 flex items-center gap-2 text-sm font-bold"
      >
        <Sparkles className="size-4 text-primary" /> What did you get done?
      </label>
      <textarea
        id="new-update"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={3000}
        placeholder="Write your update…"
        className="w-full resize-y rounded-2xl border border-line bg-surface p-3 text-sm leading-6 outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
      />
      <div className="mt-2 flex justify-end">
        <Button type="submit" disabled={!text.trim() || action.busy}>
          <Send /> Share update
        </Button>
      </div>
    </form>
  );
}

/* ----------------------------------------------------------------- the tab */

export function Workplace({ project, members, canRemark, done }) {
  const { user } = useAuth();
  const base = `/projects/${project._id}`;
  const { data, error, reload } = useLoad(() => api(`${base}/workplace`), [base]);
  const [picked, setPicked] = useState(null);
  const keys = useRef(new Map());

  const adminIds = useMemo(
    () => new Set(members.filter((m) => m.projectRole === 'lead').map((m) => m.userId)),
    [members],
  );
  // Everyone on the project, in a random order that stays the same while this
  // page is open.
  const partners = useMemo(() => {
    for (const m of members) {
      if (!keys.current.has(m.userId)) keys.current.set(m.userId, Math.random());
    }
    return [...members].sort(
      (a, b) => keys.current.get(a.userId) - keys.current.get(b.userId),
    );
  }, [members]);

  if (!data) return <Loading error={error} />;

  const counts = new Map();
  for (const u of data.updates) counts.set(u.userId, (counts.get(u.userId) ?? 0) + 1);

  const selectedId =
    partners.find((m) => m.userId === picked)?.userId ??
    partners.find((m) => m.userId === user.id)?.userId ??
    partners[0]?.userId;
  const person = partners.find((m) => m.userId === selectedId);
  const updates = data.updates.filter((u) => u.userId === selectedId);
  const own = person?.userId === user.id;

  return (
    <div className="mx-auto grid h-full min-h-0 w-full max-w-[1500px] gap-5 lg:grid-cols-[minmax(300px,340px)_minmax(0,1fr)]">
      <Flowchart
        project={project}
        adminIds={adminIds}
        partners={partners}
        counts={counts}
        selected={selectedId}
        onPick={setPicked}
        meId={user.id}
      />

      <section className="flex min-h-0 flex-col overflow-hidden rounded-3xl border border-line bg-surface-2/60 shadow-md shadow-black/10">
        {person ? (
          <>
            <header className="flex shrink-0 items-center gap-4 border-b border-line bg-surface px-5 py-4">
              <Avatar name={person.name} className="size-14 rounded-full text-lg" />
              <div className="min-w-0 flex-1">
                <h2 className="font-heading truncate text-2xl leading-tight font-extrabold">
                  {person.name}
                </h2>
                <p className="truncate text-sm text-brand-6">
                  {adminIds.has(person.userId)
                    ? 'Admin'
                    : teamLine(person) || ROLES[person.projectRole]?.label}
                </p>
              </div>
              <span className="flex items-center gap-1.5 rounded-full bg-primary/10 px-3.5 py-1.5 text-sm font-bold text-brand-5">
                <MessageSquareText className="size-4" />
                {updates.length} update{updates.length === 1 ? '' : 's'}
              </span>
            </header>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              {own && !done && <Composer base={base} onChange={reload} />}
              {updates.length === 0 && (
                <p className="rounded-2xl border border-dashed border-edge p-10 text-center text-brand-6">
                  {own
                    ? 'You have not shared an update yet.'
                    : `${person.name} has not shared an update yet.`}
                </p>
              )}
              {updates.map((u) => (
                <UpdateCard
                  key={u._id}
                  update={u}
                  base={base}
                  own={own && !done}
                  adminIds={adminIds}
                  meId={user.id}
                  canRemark={canRemark && !done}
                  onChange={reload}
                />
              ))}
            </div>
          </>
        ) : (
          <p className="m-auto p-10 text-center text-brand-6">
            Add people to this project to start the workplace.
          </p>
        )}
      </section>
    </div>
  );
}
