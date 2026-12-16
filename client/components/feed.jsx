'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Link from '@/components/link';
import {
  CircleCheck,
  ClipboardCheck,
  FileText,
  Lock,
  PenLine,
  SendHorizontal,
  UserPlus,
  Workflow,
} from 'lucide-react';
import { ErrorNote, Loading } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const REFRESH_MS = 10_000;
const ICONS = {
  event: PenLine,
  checkin: ClipboardCheck,
  assigned: UserPlus,
  done: CircleCheck,
  report: FileText,
  minutes: Lock,
};
const COLORS = [
  'bg-brand-2',
  'bg-brand-3',
  'bg-brand-4',
  'bg-brand-1 ring-1 ring-brand-4/50',
];

const time = (at) => new Date(at).toLocaleTimeString(undefined, { timeStyle: 'short' });
function dayLabel(at) {
  const day = new Date(at).toDateString();
  if (day === new Date().toDateString()) return 'Today';
  if (day === new Date(Date.now() - 864e5).toDateString()) return 'Yesterday';
  return new Date(at).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}

function Avatar({ name }) {
  const code = [...(name ?? '?')].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-lg font-bold text-white',
        COLORS[code % COLORS.length],
      )}
    >
      {(name ?? '?')[0].toUpperCase()}
    </span>
  );
}

function Open({ item, base }) {
  if (!item.link) return null;
  const { meetingId, tab } = item.link;
  const href = meetingId
    ? `${base}/meetings/${meetingId}?tab=${tab}`
    : `${base}?tab=${tab}`;
  const label = {
    report: 'Open report',
    minutes: 'Open minutes',
    checkins: 'Open meeting',
  }[tab];
  return (
    <Link href={href} className="text-sm font-medium text-brand-5 hover:underline">
      {label}
    </Link>
  );
}

function Message({ item }) {
  return (
    <li className="flex gap-3 py-2">
      <Avatar name={item.actor?.name} />
      <div className="min-w-0">
        <p className="text-sm">
          <strong>{item.actor?.name}</strong>{' '}
          <span className="text-muted-foreground">{time(item.at)}</span>
        </p>
        <p className="break-words whitespace-pre-wrap">{item.text}</p>
      </div>
    </li>
  );
}

/** A workplace update, shown like a chat message from the person who wrote it. */
function WorkMessage({ item, base }) {
  return (
    <li className="flex gap-3 py-2">
      <Avatar name={item.actor?.name} />
      <div className="min-w-0 flex-1">
        <p className="text-sm">
          <strong>{item.actor?.name}</strong>{' '}
          <span className="text-muted-foreground">{time(item.at)}</span>
        </p>
        <div className="mt-1 rounded-2xl rounded-tl-md border-l-4 border-primary bg-surface-2 px-3.5 py-2.5">
          <p className="mb-1 flex items-center gap-1.5 text-xs font-bold text-brand-5">
            <Workflow className="size-3.5" /> Workplace update
          </p>
          <p className="break-words whitespace-pre-wrap">{item.text}</p>
        </div>
        <Link
          href={`${base}?tab=workplace`}
          className="mt-1 inline-block text-sm font-medium text-brand-5 hover:underline"
        >
          Open in Workplace
        </Link>
      </div>
    </li>
  );
}

function Update({ item, base }) {
  const Icon = ICONS[item.type];
  return (
    <li className="flex gap-3 py-2">
      <span className="flex w-9 shrink-0 justify-center pt-0.5">
        <Icon className="size-5 text-muted-foreground" />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <p>
          {item.actor && <strong>{item.actor.name} </strong>}
          {item.text}
          {item.type === 'assigned' && (
            <>
              {' '}
              to <strong>{item.assignee}</strong>
            </>
          )}{' '}
          <span className="text-muted-foreground">{time(item.at)}</span>
        </p>
        {item.task && (
          <p className="mt-1 rounded-md border-l-4 border-primary bg-surface-2 px-3 py-1.5 font-medium">
            {item.task}
          </p>
        )}
        {item.checkin && (
          <dl className="mt-1 rounded-md border-l-4 border-edge bg-surface-2 px-3 py-1.5">
            {[
              ['Done', item.checkin.done],
              ['Blocked', item.checkin.blocked],
              ['Next', item.checkin.next],
            ]
              .filter(([, value]) => value)
              .map(([label, value]) => (
                <div key={label}>
                  <dt className="inline font-semibold">{label}: </dt>
                  <dd className="inline">{value}</dd>
                </div>
              ))}
          </dl>
        )}
        <Open item={item} base={base} />
      </div>
    </li>
  );
}

function Composer({ projectId, onSent }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`/projects/${projectId}/messages`, { method: 'POST', body: { text } });
      setText('');
      await onSent();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <ErrorNote error={error} />
      <div className="flex items-end gap-2">
        <Textarea
          aria-label="Message the team"
          placeholder="Message the team… (Enter to send)"
          rows={1}
          maxLength={2000}
          className="max-h-32 min-h-10"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <Button onClick={send} disabled={busy || !text.trim()}>
          <SendHorizontal /> Send
        </Button>
      </div>
    </div>
  );
}

export function Feed({ projectId, canPost }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const scroller = useRef(null);
  // Stay at the newest item unless the reader has scrolled up.
  const pinned = useRef(true);

  const load = useCallback(
    () =>
      api(`/projects/${projectId}/feed`)
        .then((data) => {
          setItems(data.items);
          setError('');
        })
        // Keep what is already on screen if one refresh fails.
        .catch((err) => setError(err.message)),
    [projectId],
  );

  useEffect(() => {
    load();
    const timer = setInterval(() => !document.hidden && load(), REFRESH_MS);
    window.addEventListener('data-changed', load);
    return () => {
      clearInterval(timer);
      window.removeEventListener('data-changed', load);
    };
  }, [load]);

  const newest = items?.at(-1)?.id;
  useEffect(() => {
    if (pinned.current && scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [newest]);

  let lastDay = '';
  return (
    <div className="flex h-full flex-col">
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto px-6 py-3"
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        {!items && <Loading error={error} />}
        {items?.length === 0 && (
          <p className="py-8 text-center text-muted-foreground">
            Nothing here yet. Messages and project updates will appear here.
          </p>
        )}
        <ul>
          {items?.map((item) => {
            const day = dayLabel(item.at);
            const divider = day !== lastDay;
            lastDay = day;
            const Row =
              item.type === 'message'
                ? Message
                : item.type === 'workupdate'
                  ? WorkMessage
                  : Update;
            return (
              <Fragment key={item.id}>
                {divider && (
                  <li className="my-3 flex items-center gap-3 text-xs font-semibold text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
                    {day}
                  </li>
                )}
                <Row item={item} base={`/projects/${projectId}`} />
              </Fragment>
            );
          })}
        </ul>
      </div>
      <div className="space-y-2 border-t px-6 py-3">
        {canPost ? (
          <>
            {items && error && <ErrorNote error={error} />}
            <Composer
              projectId={projectId}
              onSent={() => {
                pinned.current = true;
                return load();
              }}
            />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            You can read this channel but not post in it.
          </p>
        )}
      </div>
    </div>
  );
}
