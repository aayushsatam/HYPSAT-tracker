'use client';

import { InfoTip } from '@/components/info-tip';
import { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  Bell,
  CalendarDays,
  CalendarPlus,
  FileText,
  Pencil,
  Repeat,
  Trash2,
  UserRound,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useBuddy } from '@/components/buddy';
import { MyMeetings } from '@/components/my-meetings';
import { MeetingCalendar, kindOf } from '@/components/meeting-calendar';
import { DEFAULT_REMINDERS, occurrences, reminderList } from '@/lib/meetings';
import { Confirm, Field, Form, Loading, useAction, useLoad } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatDateTime } from '@/lib/labels';
import { cn } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useWorkspace } from '@/lib/workspace';

/** The value a date-and-time box needs, in this computer's time. */
function toLocalInput(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return new Date(date - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function MeetingForm({ meeting, onSaved }) {
  const { data, error } = useLoad(
    () =>
      Promise.all([api('/assignments/people'), api('/meetings/options')]).then(
        ([people, options]) => ({ ...people, ...options }),
      ),
    [],
  );
  const [zoomChoice, setZoomChoice] = useState(null);
  const [attendees, setAttendees] = useState(
    () => meeting?.attendees.map((a) => a.id) ?? [],
  );
  if (!data) return <Loading error={error} />;
  // Ticked by default for new meetings once Zoom is connected.
  const autoZoom = !meeting && data.zoomEnabled && (zoomChoice ?? true);
  const added = attendees
    .map((id) => data.people.find((p) => p.id === id))
    .filter(Boolean);
  const notAdded = data.people.filter((p) => !attendees.includes(p.id));

  async function save(form) {
    if (!attendees.length) throw new Error('Choose at least one person.');
    await api(meeting ? `/meetings/${meeting._id}` : '/meetings', {
      method: meeting ? 'PUT' : 'POST',
      body: {
        title: form.title,
        ...(autoZoom ? { createZoom: true } : { link: form.link.trim() }),
        notes: form.notes,
        startsAt: new Date(form.startsAt).toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        repeat: form.repeat,
        until: form.repeat === 'none' ? null : form.until || null,
        attendeeIds: attendees,
      },
    });
    onSaved();
  }

  const linkField = meeting?.zoomMeetingId ? (
    <>
      <p className="self-end pb-2 text-sm">Created in Zoom; its link stays.</p>
      <input type="hidden" name="link" value={meeting.link} />
    </>
  ) : autoZoom ? (
    <p className="self-end pb-2 text-sm">A Zoom meeting will be created for you.</p>
  ) : (
    <Field
      label="Meeting link"
      name="link"
      placeholder="Paste the link"
      defaultValue={meeting?.link}
      required
    />
  );

  return (
    <Form
      onSubmit={save}
      submitLabel={meeting ? 'Save and tell everyone' : 'Schedule and invite'}
      success="Meeting saved"
    >
      <div className="grid items-start gap-4 md:grid-cols-3">
        <Field label="Meeting name" name="title" defaultValue={meeting?.title} required />
        <Field
          label="First date and time"
          name="startsAt"
          type="datetime-local"
          defaultValue={toLocalInput(meeting?.nextAt)}
          required
        />
        <Field
          label="Last day (optional)"
          name="until"
          type="date"
          defaultValue={meeting?.until ?? ''}
        />
      </div>
      <div className="grid items-start gap-4 md:grid-cols-3">
        {linkField}
        <Field
          label="Repeat"
          name="repeat"
          defaultValue={meeting?.repeat ?? 'none'}
          options={[
            ['none', 'Only once'],
            ['daily', 'Every day'],
            ['weekly', 'Every week'],
          ]}
        />
        <Field
          label="Notes (optional)"
          name="notes"
          multiline
          rows={1}
          defaultValue={meeting?.notes}
        />
      </div>
      {!meeting && data.zoomEnabled && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={autoZoom}
            onCheckedChange={(value) => setZoomChoice(value === true)}
          />
          Create the Zoom meeting for me
        </label>
      )}
      <div className="space-y-2">
        <p className="text-sm font-medium">Who should attend?</p>
        {added.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {added.map((p) => (
              <li
                key={p.id}
                className="flex items-center gap-1.5 rounded-full bg-primary py-1 pr-1.5 pl-3 text-sm font-medium text-primary-foreground"
              >
                {p.name}
                <button
                  type="button"
                  aria-label={`Remove ${p.name}`}
                  onClick={() => setAttendees(attendees.filter((id) => id !== p.id))}
                  className="grid size-5 place-items-center rounded-full bg-white/20 transition hover:bg-white/35"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <Select
          value=""
          onValueChange={(id) => setAttendees([...attendees, id])}
          disabled={!notAdded.length}
        >
          <SelectTrigger className="w-full md:max-w-sm">
            <SelectValue
              placeholder={notAdded.length ? 'Add a person' : 'Everyone is added'}
            />
          </SelectTrigger>
          <SelectContent>
            {notAdded.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name} ({p.email})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Form>
  );
}

const REPEAT = { daily: 'Repeats every day', weekly: 'Repeats every week' };
const longDay = (value) =>
  new Date(value).toLocaleDateString(undefined, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
const clock = (value) =>
  new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** One line of the details: an icon and plain text. */
function Row({ icon: Icon, children }) {
  return (
    <p className="flex items-start gap-3 text-[0.9375rem] leading-snug">
      <Icon className="mt-0.5 size-4.5 shrink-0 text-primary" />
      <span>{children}</span>
    </p>
  );
}

/** Every meeting on one day, cancelled ones included, soonest first. */
function DayList({ date, meetings, onOpen }) {
  const from = new Date(`${date}T00:00`).getTime();
  const rows = meetings
    .flatMap((m) =>
      occurrences(m, from, from + 24 * 3600 * 1000).map((at) => ({ m, at })),
    )
    .sort((a, b) => a.at - b.at);
  return (
    <div className="min-w-0 space-y-4">
      <div className="pr-8">
        <DialogTitle className="font-heading text-2xl leading-tight font-extrabold">
          {longDay(from)}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          {rows.length === 0
            ? 'No meetings'
            : `${rows.length} meeting${rows.length === 1 ? '' : 's'}`}
        </DialogDescription>
      </div>
      <ul className="max-h-[22rem] min-w-0 divide-y divide-line overflow-x-hidden overflow-y-auto">
        {rows.map(({ m, at }) => {
          const cancelled = m.status === 'cancelled';
          return (
            <li key={`${m._id}@${at}`} className="min-w-0">
              <button
                type="button"
                onClick={() => onOpen(m._id, at)}
                className={cn(
                  'flex w-full min-w-0 items-center gap-3 rounded-lg px-1 py-3 text-left transition hover:bg-surface-2',
                  kindOf(m).cls,
                )}
              >
                <span className="w-[4.5rem] shrink-0 pl-1 text-sm font-bold tabular-nums">
                  {clock(at)}
                </span>
                <span
                  className="h-8 w-1 shrink-0 rounded-full"
                  style={{ background: cancelled ? 'var(--edge)' : 'var(--cat)' }}
                />
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate font-semibold',
                    cancelled && 'text-muted-foreground line-through',
                  )}
                >
                  {m.title}
                </span>
                {cancelled && (
                  <span className="pr-1 text-xs font-bold tracking-wider text-muted-foreground uppercase">
                    Cancelled
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One meeting's details; the organiser can change or cancel it from here. */
function MeetingDetails({ meeting, at, onChange, onDone }) {
  const action = useAction();
  const cancelled = meeting.status === 'cancelled';
  return (
    <div className="space-y-5">
      <div className="pr-8">
        {cancelled && (
          <p className="mb-1 text-xs font-bold tracking-wider text-muted-foreground uppercase">
            Cancelled
          </p>
        )}
        <DialogTitle
          className={cn(
            'font-heading text-2xl leading-tight font-extrabold',
            cancelled && 'text-muted-foreground line-through',
          )}
        >
          {meeting.title}
        </DialogTitle>
        <DialogDescription className="sr-only">Meeting details</DialogDescription>
      </div>

      <div className="space-y-3">
        <Row icon={CalendarDays}>
          <strong>{longDay(at)}</strong>
          <span className="text-muted-foreground"> · {clock(at)}</span>
        </Row>
        {REPEAT[meeting.repeat] && <Row icon={Repeat}>{REPEAT[meeting.repeat]}</Row>}
        <Row icon={Users}>{meeting.attendees.map((a) => a.name).join(', ')}</Row>
        <Row icon={UserRound}>
          <span className="text-muted-foreground">Organised by</span>{' '}
          {meeting.organiserName}
        </Row>
        <Row icon={Bell}>
          Reminders {reminderList(meeting.reminderOffsets ?? DEFAULT_REMINDERS)} before
        </Row>
        {meeting.notes && (
          <Row icon={FileText}>
            <span className="whitespace-pre-wrap">{meeting.notes}</span>
          </Row>
        )}
      </div>

      {!cancelled && meeting.link && (
        <Button asChild size="lg" className="h-11 w-full text-base">
          <a href={meeting.link} target="_blank" rel="noopener noreferrer">
            <Video /> Join meeting
          </a>
        </Button>
      )}
      {meeting.mine && !cancelled && (
        <div className="flex items-center gap-1 border-t border-line pt-3">
          <Button variant="ghost" size="sm" onClick={onChange}>
            <Pencil /> Change
          </Button>
          <Confirm
            trigger={
              <Button variant="ghost" size="sm" disabled={action.busy}>
                <Trash2 /> Cancel meeting
              </Button>
            }
            title="Cancel this meeting?"
            description="This cancels all its future dates and tells everyone. It does not cancel the meeting inside Zoom, Meet or Teams."
            confirmLabel="Cancel meeting"
            onConfirm={async () => {
              await action.run(
                () => api(`/meetings/${meeting._id}/cancel`, { method: 'POST' }),
                'Meeting cancelled',
              );
              onDone();
            }}
          />
        </div>
      )}
    </div>
  );
}

function MeetingsAdmin() {
  const { user } = useAuth();
  const { meetings } = useWorkspace();
  const buddy = useBuddy();
  const calendar = useRef(null);
  // null, { kind: 'new' }, { kind: 'view', id, at } or { kind: 'edit', id }
  const [panel, setPanel] = useState(null);
  const [fresh, setFresh] = useState(null); // a meeting Buddy just scheduled
  const canSchedule = user.globalRole === 'admin' || user.canAssignWork;
  const shown = panel?.id && meetings.find((m) => m._id === panel.id);

  useEffect(() => {
    const look = () => {
      let id = null;
      try {
        id = sessionStorage.getItem('buddy-new');
      } catch {
        return;
      }
      if (id) setFresh(id);
    };
    look();
    window.addEventListener('buddy-scheduled', look);
    return () => window.removeEventListener('buddy-scheduled', look);
  }, []);
  // Show the month of the new meeting, let it glow, then let it settle.
  useEffect(() => {
    const meeting = fresh && meetings.find((m) => m._id === fresh);
    if (!meeting) return undefined;
    calendar.current?.getApi().gotoDate(new Date(meeting.nextAt ?? meeting.startsAt));
    const timer = setTimeout(() => {
      setFresh(null);
      try {
        sessionStorage.removeItem('buddy-new');
      } catch {
        // Nothing to clear.
      }
    }, 5000);
    return () => clearTimeout(timer);
  }, [fresh, meetings]);

  /** Drag-and-drop: the whole series shifts by however far this one moved. */
  async function move(id, from, to) {
    const m = meetings.find((x) => x._id === id);
    const startsAt = new Date(new Date(m.startsAt).getTime() + (to.getTime() - from));
    await api(`/meetings/${id}`, {
      method: 'PUT',
      body: {
        title: m.title,
        ...(m.link ? { link: m.link } : { noLink: true }),
        notes: m.notes ?? '',
        startsAt: startsAt.toISOString(),
        timezone: m.timezone,
        repeat: m.repeat,
        until: m.until ?? null,
        attendeeIds: m.attendees.map((a) => a.id),
      },
    });
    toast.success('Meeting moved', { description: formatDateTime(to) });
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
            <Video className="size-7" />
          </span>
          <div>
            <h1 className="font-heading flex items-center gap-2 text-4xl leading-none font-extrabold tracking-tight">
              Meetings
              <InfoTip>
                Click a meeting to open it, and drag one you organise to move it.
                Reminders go to everyone invited, and the organiser, 24 hours and 1 hour
                before.
              </InfoTip>
            </h1>
            <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
          </div>
        </div>
        {canSchedule && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="lg"
              variant="ghost"
              className="buddy-btn h-12 gap-2 rounded-xl px-6 text-base font-semibold"
              onClick={() => buddy?.open()}
            >
              <AudioLines className="size-5 text-primary" />
              Schedule with Buddy
            </Button>
            <Button
              size="lg"
              className="h-12 px-6 text-base"
              onClick={() => setPanel({ kind: 'new' })}
            >
              <CalendarPlus />
              Schedule manually
            </Button>
          </div>
        )}
      </div>

      <div className="meeting-calendar h-[calc(100dvh-11.25rem)] min-h-[30rem] rounded-2xl border border-line bg-surface p-4">
        <MeetingCalendar
          meetings={meetings}
          apiRef={calendar}
          freshId={fresh}
          onOpen={(id, at) => setPanel({ kind: 'view', id, at })}
          onDay={(date) => {
            // An empty day has nothing to show, so it does nothing.
            const from = new Date(`${date}T00:00`).getTime();
            if (meetings.some((m) => occurrences(m, from, from + 86_400_000).length)) {
              setPanel({ kind: 'day', date });
            }
          }}
          onMove={move}
        />
      </div>

      <Dialog open={Boolean(panel)} onOpenChange={(open) => !open && setPanel(null)}>
        <DialogContent
          className={
            panel?.kind === 'view' || panel?.kind === 'day'
              ? 'sm:max-w-md'
              : 'sm:max-w-4xl'
          }
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          {panel?.kind === 'new' && (
            <>
              <DialogTitle className="font-heading text-2xl font-extrabold">
                Schedule a meeting
              </DialogTitle>
              <DialogDescription className="sr-only">
                Fill in the details, then schedule and invite.
              </DialogDescription>
              <MeetingForm onSaved={() => setPanel(null)} />
            </>
          )}
          {panel?.kind === 'edit' && shown && (
            <>
              <DialogTitle className="font-heading text-2xl font-extrabold">
                Change meeting
              </DialogTitle>
              <DialogDescription className="sr-only">
                Change the details, then save.
              </DialogDescription>
              <MeetingForm meeting={shown} onSaved={() => setPanel(null)} />
            </>
          )}
          {panel?.kind === 'day' && (
            <DayList
              date={panel.date}
              meetings={meetings}
              onOpen={(id, at) => setPanel({ kind: 'view', id, at })}
            />
          )}
          {panel?.kind === 'view' && shown && (
            <MeetingDetails
              meeting={shown}
              at={panel.at}
              onChange={() => setPanel({ kind: 'edit', id: panel.id })}
              onDone={() => setPanel(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Admins get the calendar; everyone else sees the meetings they are invited to. */
export default function Meetings() {
  const { user } = useAuth();
  const allowed = user.globalRole === 'admin' || Boolean(user.canAssignWork);
  return allowed ? <MeetingsAdmin /> : <MyMeetings />;
}
