'use client';

import { InfoTip } from '@/components/info-tip';
import { useState } from 'react';
import { Field, Form, Loading, splitLines, useLoad } from '@/components/shared';
import { assignable } from '@/components/tasks';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, hasStarted } from '@/lib/labels';

function Record({ minutes, canWrite, onAddendum }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Minutes (locked)</CardTitle>
        <CardDescription>
          Written by {minutes.writtenBy?.name} on {formatDateTime(minutes.submittedAt)}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="whitespace-pre-wrap">{minutes.content}</p>
        {minutes.decisions.length > 0 && (
          <div>
            <h3 className="font-semibold">Decisions</h3>
            <ul className="list-disc pl-5 text-sm">
              {minutes.decisions.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          </div>
        )}
        {minutes.addenda.map((a, i) => (
          <div key={i} className="border-l-4 border-brand-6/50 pl-3 text-sm">
            <p className="font-semibold">
              Correction by {a.writtenBy?.name}, {formatDateTime(a.at)}
            </p>
            <p>{a.text}</p>
          </div>
        ))}
        {canWrite && (
          <div className="border-t pt-4">
            <Form
              onSubmit={onAddendum}
              submitLabel="Add correction"
              success="Correction added"
              reset
            >
              <Field
                label="Something to correct?"
                name="text"
                multiline
                rows={2}
                hint="Your note is added below. The original never changes."
                required
              />
            </Form>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function Minutes({ base, meeting, canWrite, members, onChange }) {
  const { user } = useAuth();
  const url = `${base}/minutes`;
  const { data, error, reload } = useLoad(() => api(url), [url]);
  const [withTask, setWithTask] = useState(false);

  if (!data) return <Loading error={error} />;
  if (data.minutes) {
    return (
      <Record
        minutes={data.minutes}
        canWrite={canWrite}
        onAddendum={async (body) => {
          await api(`${url}/addenda`, { method: 'POST', body });
          await reload();
        }}
      />
    );
  }

  const started = hasStarted(meeting);
  const open = started && ['scheduled', 'missed'].includes(meeting.status);
  if (!open || !canWrite) {
    let reason = 'Only the note-taker (scribe) or the admin can write the minutes.';
    if (!started) reason = 'You can write minutes once the meeting has started.';
    else if (!open) reason = 'This meeting does not accept minutes.';
    return (
      <Card>
        <CardHeader>
          <CardTitle>No minutes yet</CardTitle>
          <CardDescription>{reason}</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  async function submit(form) {
    await api(url, {
      method: 'POST',
      body: {
        content: form.content,
        decisions: splitLines(form.decisions),
        actionItems: withTask
          ? [{ title: form.title, assigneeId: form.assigneeId, dueDate: form.dueDate }]
          : [],
      },
    });
    await reload();
    await onChange();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Write the minutes
          <InfoTip>Check carefully: after you submit, the minutes are locked.</InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <Form onSubmit={submit} submitLabel="Submit and lock" success="Minutes locked">
          <Field label="What happened?" name="content" multiline rows={5} required />
          <Field label="Decisions (one per line)" name="decisions" multiline rows={3} />
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={withTask}
              onCheckedChange={(checked) => setWithTask(checked === true)}
            />
            Add a new task from this meeting
          </label>
          {withTask && (
            <div className="space-y-4 rounded-2xl border border-line bg-surface-2 p-3">
              <Field label="What needs doing?" name="title" required />
              <Field
                label="Who will do it?"
                name="assigneeId"
                defaultValue={user.id}
                options={assignable(members)}
              />
              <Field label="Due date" name="dueDate" type="date" required />
            </div>
          )}
        </Form>
      </CardContent>
    </Card>
  );
}
