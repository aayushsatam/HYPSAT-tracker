'use client';

import { useState } from 'react';
import { Plus, UserMinus, X } from 'lucide-react';
import { Avatar } from '@/components/avatar';
import { Confirm, Field, Form, Status, useAction } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';
import { CHOOSABLE_ROLES, ROLES, teamLine } from '@/lib/labels';

const RESIGN = 'This changes a signed project, so everyone must sign again.';

export function Team({ project, members, isLead, onChange }) {
  const base = `/projects/${project._id}`;
  const action = useAction();
  const [adding, setAdding] = useState(false);
  const isDraft = project.status === 'draft';
  const editable = isLead && project.status !== 'completed';

  // Drafts change members directly; after that it is an amendment.
  const remove = (member) =>
    action.run(async () => {
      if (isDraft) {
        await api(`${base}/members/${member.userId}`, { method: 'DELETE' });
      } else {
        await api(`${base}/amend`, {
          method: 'POST',
          body: { removeMemberIds: [member.userId] },
        });
      }
      await onChange();
    }, `${member.name} removed`);

  async function add({ email, projectRole, mustSign }) {
    const member = { email, projectRole, mustSign: mustSign === 'on' };
    if (isDraft) await api(`${base}/members`, { method: 'POST', body: member });
    else {
      await api(`${base}/amend`, { method: 'POST', body: { upsertMembers: [member] } });
    }
    await onChange();
    setAdding(false);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>People on this project</CardTitle>
        {editable && (
          <CardAction>
            <Button
              variant={adding ? 'outline' : 'default'}
              size="sm"
              onClick={() => setAdding((v) => !v)}
            >
              {adding ? <X /> : <Plus />} {adding ? 'Close' : 'Add person'}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {editable && adding && (
          <div className="rounded-2xl border border-brand-4/30 bg-surface-2 p-4 animate-in duration-300 fade-in slide-in-from-top-2">
            <h3 className="mb-3 text-base font-semibold">Add someone</h3>
            <Form
              onSubmit={add}
              submitLabel={isDraft ? 'Add person' : 'Add and ask everyone to sign again'}
              success="Person added"
              reset
            >
              <Field
                label="Their email"
                name="email"
                type="email"
                hint="They need to have created an account already."
                required
              />
              <Field
                label="Role"
                name="projectRole"
                defaultValue="member"
                options={CHOOSABLE_ROLES.map((value) => [
                  value,
                  `${ROLES[value].label}: ${ROLES[value].help}`,
                ])}
              />
              <label className="flex items-center gap-2.5 text-sm">
                <Checkbox name="mustSign" /> This person must sign the project
              </label>
            </Form>
          </div>
        )}

        <ul className="space-y-2.5">
          {members.map((m) => {
            const button = (
              <Button
                variant="ghost"
                size="sm"
                disabled={action.busy}
                onClick={isDraft ? () => remove(m) : undefined}
                className="text-brand-6 hover:text-foreground"
              >
                <UserMinus /> Remove
              </Button>
            );
            return (
              <li
                key={m.userId}
                className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2 transition-colors hover:border-brand-4/30 hover:bg-surface-3"
              >
                <Avatar name={m.name} className="size-9" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-[15px] font-semibold">{m.name}</p>
                    <Status
                      label={ROLES[m.projectRole].label}
                      tone={m.projectRole === 'lead' ? 'info' : 'neutral'}
                    />
                    {m.mustSign && <Status label="Must sign" tone="warn" />}
                  </div>
                  {teamLine(m) && (
                    <p className="truncate text-xs font-semibold text-brand-5">
                      {teamLine(m)}
                    </p>
                  )}
                </div>
                {editable &&
                  (isDraft ? (
                    button
                  ) : (
                    <Confirm
                      trigger={button}
                      title={`Remove ${m.name}?`}
                      description={RESIGN}
                      confirmLabel="Remove"
                      onConfirm={() => remove(m)}
                    />
                  ))}
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
