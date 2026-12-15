'use client';

import { Video } from 'lucide-react';
import { Status } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/labels';
import { cn } from '@/lib/utils';

export const isSoon = (meeting) =>
  Boolean(meeting.nextAt) && new Date(meeting.nextAt) - new Date() <= 24 * 3600 * 1000;

/** One meeting with its Join button; `children` adds organiser controls. */
export function MeetingCard({ meeting, children }) {
  const cancelled = meeting.status === 'cancelled';
  const soon = isSoon(meeting);
  return (
    <div
      className={cn(
        'space-y-2 rounded-lg border p-4',
        soon &&
          'border-brand-4/50 bg-brand-3/10 shadow-md shadow-black/15 ring-1 ring-line',
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">{meeting.title}</p>
        <span className="flex gap-2">
          {soon && <Status label="Reminder: within 24 hours" tone="warn" />}
          {meeting.repeat === 'weekly' && <Status label="Every week" tone="info" />}
          {meeting.repeat === 'daily' && <Status label="Every day" tone="info" />}
          {cancelled && <Status label="Cancelled" />}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">
        {meeting.nextAt
          ? `Next: ${formatDateTime(meeting.nextAt)}`
          : cancelled
            ? 'Will not take place'
            : 'This meeting is over'}
        {' · '}
        {meeting.organiserName} with {meeting.attendees.map((a) => a.name).join(', ')}
      </p>
      {meeting.notes && <p className="text-sm whitespace-pre-wrap">{meeting.notes}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {meeting.nextAt && meeting.link && (
          <Button asChild size="sm">
            <a href={meeting.link} target="_blank" rel="noopener noreferrer">
              <Video /> Join meeting
            </a>
          </Button>
        )}
        {children}
      </div>
    </div>
  );
}
