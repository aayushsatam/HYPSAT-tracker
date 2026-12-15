'use client';

import { Field, Form } from '@/components/shared';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

const QUESTIONS = [
  ['done', 'What did you finish?'],
  ['blocked', 'Is anything stopping you?'],
  ['next', 'What will you do next?'],
];

export function Checkins({ base, meeting, checkins, members, canSubmit, onChange }) {
  const { user } = useAuth();
  const byUser = new Map(checkins.map((c) => [c.userId?._id, c]));
  const mine = byUser.get(user.id);
  const expected = members.filter((m) => ['lead', 'member'].includes(m.projectRole));
  const open = meeting.status === 'scheduled';

  return (
    <div className="space-y-4">
      {canSubmit && open && (
        <Card className={mine ? '' : 'border-primary'}>
          <CardHeader>
            <CardTitle>{mine ? 'Your check-in (sent)' : 'Your check-in'}</CardTitle>
            <CardDescription>
              Fill in at least one box. You can change it later while the meeting is open.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Form
              // Remount when a saved check-in arrives so the fields show it.
              key={mine?.submittedAt ?? 'new'}
              onSubmit={async (body) => {
                await api(`${base}/checkins/${user.id}`, { method: 'PUT', body });
                await onChange();
              }}
              submitLabel={mine ? 'Update check-in' : 'Send check-in'}
              success="Check-in saved"
            >
              {QUESTIONS.map(([name, label]) => (
                <Field
                  key={name}
                  label={label}
                  name={name}
                  multiline
                  rows={2}
                  defaultValue={mine?.[name]}
                />
              ))}
            </Form>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Team check-ins</CardTitle>
          <CardDescription>
            {expected.filter((m) => byUser.has(m.userId)).length} of {expected.length}{' '}
            received
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {expected.map((m) => {
            const checkin = byUser.get(m.userId);
            return (
              <div
                key={m.userId}
                className="rounded-2xl border border-line bg-surface-2 p-3 text-sm"
              >
                <p className="font-semibold">{m.name}</p>
                {checkin ? (
                  <dl className="mt-1 space-y-1">
                    {QUESTIONS.map(([name, label]) => (
                      <div key={name}>
                        <dt className="inline text-muted-foreground">{label} </dt>
                        <dd className="inline">{checkin[name] || '—'}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-brand-6">Not received</p>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
