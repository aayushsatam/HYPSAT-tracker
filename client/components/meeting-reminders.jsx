'use client';

import { useEffect, useRef } from 'react';
import { BellRing } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth';
import { DEFAULT_REMINDERS, nextStart, roughTime } from '@/lib/meetings';
import { chime, speak, unlockAudio } from '@/lib/voice';
import { useWorkspace } from '@/lib/workspace';

const CHECK_MS = 5000;
const SHOWN_MS = 25_000;

/** Pop-up at the bottom right, then a chime, then her voice saying how long is left. */
function announce(meeting, startsAt) {
  const left = roughTime(startsAt - Date.now());
  toast(meeting.title, {
    id: `meeting-reminder:${meeting._id}:${startsAt}`,
    description: `Starts in about ${left}`,
    duration: SHOWN_MS,
    className: 'meeting-reminder-toast',
    icon: <BellRing className="size-4 text-brand-5" />,
    action: meeting.link
      ? { label: 'Join', onClick: () => window.open(meeting.link, '_blank', 'noopener') }
      : undefined,
  });
  chime().then(() => speak(`${meeting.title} starts in about ${left}.`));
}

/**
 * Reminds the signed-in person of their meetings, on time, wherever they are in
 * the app: at a day and an hour before, and at any other times the meeting asks for.
 * Each reminder covers the stretch up to its time (the 60-minute one covers the
 * last hour), so opening the app late shows the one that matters now, once.
 */
export function MeetingReminders() {
  const { user } = useAuth();
  const { meetings } = useWorkspace();
  const latest = useRef(meetings);
  useEffect(() => {
    latest.current = meetings;
  }, [meetings]);

  useEffect(() => {
    const check = () => {
      const now = Date.now();
      for (const meeting of latest.current) {
        const startsAt = nextStart(meeting, now);
        if (!startsAt) continue;
        const away = (startsAt - now) / 60_000;
        const offsets = [...(meeting.reminderOffsets ?? DEFAULT_REMINDERS)].sort(
          (a, b) => a - b,
        );
        let smaller = 0;
        for (const offset of offsets) {
          const due = away <= offset && away > smaller;
          smaller = offset;
          if (!due) continue;
          const key = `meeting-reminded:${user.id}:${meeting._id}:${startsAt}:${offset}`;
          try {
            // Once per person per reminder, even with several tabs or a reload.
            if (localStorage.getItem(key)) continue;
            localStorage.setItem(key, String(now));
          } catch {
            // No storage: the reminder may repeat after a reload, which beats missing it.
          }
          announce(meeting, startsAt);
        }
      }
    };
    check();
    const timer = setInterval(check, CHECK_MS);
    const stopUnlock = unlockAudio();
    return () => {
      clearInterval(timer);
      stopUnlock();
    };
  }, [user.id]);

  return null;
}
