'use client';

import { CalendarPlus } from 'lucide-react';
import { Field, Form } from '@/components/shared';
import { api } from '@/lib/api';

/**
 * A meeting for this project's own team. The name and the people come from the
 * project, so only the time, link and repeat are asked.
 */
export function TeamMeeting({ projectId }) {
  async function save(form) {
    await api(`/projects/${projectId}/team-meeting`, {
      method: 'POST',
      body: {
        title: form.title.trim(),
        link: form.link.trim(),
        startsAt: new Date(form.startsAt).toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        repeat: form.repeat,
      },
    });
  }

  return (
    <section className="flex-1 space-y-4 rounded-2xl border border-line bg-surface p-5">
      <div className="flex items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
          <CalendarPlus className="size-5" />
        </span>
        <h2 className="text-lg font-bold">New team meeting</h2>
      </div>
      <Form
        onSubmit={save}
        submitLabel="Schedule and invite"
        success="Meeting scheduled"
        reset
      >
        <Field label="Meeting title" name="title" placeholder="Team meeting" />
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <Field label="Date and time" name="startsAt" type="datetime-local" required />
          <Field
            label="Repeat"
            name="repeat"
            defaultValue="none"
            options={[
              ['none', 'Only once'],
              ['daily', 'Every day'],
              ['weekly', 'Every week'],
            ]}
          />
        </div>
        <Field label="Meeting link" name="link" placeholder="Paste the link" required />
      </Form>
    </section>
  );
}
