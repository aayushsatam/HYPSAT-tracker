'use client';

import { useCallback } from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';
import { toast } from 'sonner';
import { occurrences } from '@/lib/meetings';

const HOUR = 3600 * 1000;

// Each meeting gets one relevant word and a colour. Known topics keep their own
// colour; any other word gets a steady colour of its own, so the same topic
// always looks the same.
const KINDS = [
  ['Standup', 'standup', /stand ?-?up|scrum|daily/i],
  ['Review', 'review', /review|retro|feedback|appraisal|audit/i],
  ['Planning', 'planning', /plan|roadmap|sprint|kick ?-?off|brainstorm|strategy/i],
  ['Client', 'client', /client|customer|vendor|pitch|demo|interview/i],
  ['Training', 'training', /train|workshop|session|onboard|learn/i],
];
const FILLER = new Set(
  'a an and the of on in to for with at by my our your new quick short long weekly daily monthly meeting meet call catch up chat talk discussion session about regarding re sync check'.split(
    ' ',
  ),
);
const PALETTE = 6;

const cap = (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
const hash = (text) =>
  [...text].reduce((sum, ch) => (sum * 31 + ch.charCodeAt(0)) >>> 0, 7);

/** { label, cls }: the one word shown on the calendar, and its colour class. */
export function kindOf(meeting) {
  const hit = KINDS.find(([, , pattern]) => pattern.test(meeting.title));
  if (hit) return { label: hit[0], cls: `cat-${hit[1]}` };
  // The first word of the title that says something: not "meeting", "with"…
  // and not the name of someone invited, since the people are in the details.
  const people = new Set(
    [meeting.organiserName, ...meeting.attendees.map((a) => a.name)]
      .filter(Boolean)
      .flatMap((name) => name.toLowerCase().split(/\s+/)),
  );
  const word = meeting.title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .find((w) => w.length > 2 && !FILLER.has(w) && !people.has(w));
  if (word) return { label: cap(word), cls: `cat-h${hash(word) % PALETTE}` };
  // Nothing in the title: name the person for a 1:1, or call it a team meeting.
  if (meeting.attendees.length === 1) {
    return { label: meeting.attendees[0].name.split(/\s+/)[0], cls: 'cat-one' };
  }
  return { label: 'Team', cls: 'cat-team' };
}

/**
 * The meetings as a month, week and day calendar. Click a meeting to open it, drag one you organise to move it.
 */
export function MeetingCalendar({ meetings, apiRef, freshId, onOpen, onDay, onMove }) {
  const source = useCallback(
    ({ start, end }, success) => {
      // Cancelled meetings are left off; they are listed when a day is opened.
      const all = meetings
        .filter((m) => m.status !== 'cancelled')
        .flatMap((m) =>
          occurrences(m, start.getTime(), end.getTime()).map((t) => ({
            id: `${m._id}@${t}`,
            title: m.title,
            start: new Date(t),
            end: new Date(t + HOUR),
            editable: m.mine,
            classNames: [kindOf(m).cls, m._id === freshId && 'buddy-fresh'].filter(
              Boolean,
            ),
            extendedProps: { meetingId: m._id, at: t, label: kindOf(m).label },
          })),
        );
      // A month square has room for two: the latest two of that day. Clicking
      // the day lists all of them.
      if ((apiRef.current?.getApi().view.type ?? 'dayGridMonth') !== 'dayGridMonth') {
        success(all);
        return;
      }
      const byDay = new Map();
      for (const event of all.sort((x, y) => x.start - y.start)) {
        const day = event.start.toDateString();
        byDay.set(day, [...(byDay.get(day) ?? []), event].slice(-2));
      }
      success([...byDay.values()].flat());
    },
    [meetings, freshId, apiRef],
  );

  return (
    <FullCalendar
      ref={apiRef}
      plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
      initialView="dayGridMonth"
      headerToolbar={{
        left: 'prev,next today',
        center: 'title',
        right: 'dayGridMonth,timeGridWeek,timeGridDay,listMonth',
      }}
      buttonText={{
        today: 'Today',
        month: 'Month',
        week: 'Week',
        day: 'Day',
        listMonth: 'Agenda',
      }}
      noEventsContent="No meetings this month"
      eventDisplay="block"
      fixedWeekCount={false}
      dayHeaderFormat={{ weekday: 'short' }}
      views={{
        dayGridMonth: { dayMaxEvents: false },
        listMonth: {
          listDayFormat: { weekday: 'long', day: 'numeric', month: 'long' },
          listDaySideFormat: false,
        },
      }}
      height="100%"
      firstDay={1}
      nowIndicator
      // Everything fits on screen: rows stretch to fill the height, and the
      // day and week views show 6 AM to 10 PM instead of scrolling through the night.
      expandRows
      slotMinTime="06:00:00"
      slotMaxTime="22:00:00"
      slotDuration="01:00:00"
      snapDuration="00:30:00"
      allDaySlot={false}
      eventDurationEditable={false}
      eventTimeFormat={{ hour: 'numeric', minute: '2-digit', meridiem: 'short' }}
      slotLabelFormat={{ hour: 'numeric', minute: '2-digit', meridiem: 'short' }}
      events={source}
      eventContent={(arg) =>
        arg.view.type.startsWith('list') ? (
          <span>{arg.event.title}</span>
        ) : (
          <span className="cal-chip">
            {arg.timeText && <span className="cal-time">{arg.timeText}</span>}
            <span className="cal-label">{arg.event.extendedProps.label}</span>
          </span>
        )
      }
      // The full name is one hover away, since the chip only has room for a word.
      eventDidMount={({ el, event }) => {
        el.title = `${event.title}\n${event.start.toLocaleString(undefined, {
          weekday: 'long',
          day: 'numeric',
          month: 'long',
          hour: 'numeric',
          minute: '2-digit',
        })}`;
      }}
      eventClick={({ event }) =>
        onOpen(event.extendedProps.meetingId, event.extendedProps.at)
      }
      dateClick={(info) => info.view.type === 'dayGridMonth' && onDay(info.dateStr)}
      eventDrop={async (change) => {
        const { event } = change;
        try {
          await onMove(
            event.extendedProps.meetingId,
            event.extendedProps.at,
            event.start,
          );
        } catch (err) {
          change.revert();
          toast.error('Could not move it', { description: err.message });
        }
      }}
    />
  );
}
