'use client';

import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { Field, Form } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export const assignable = (members) => members.map((m) => [m.userId, m.name]);

/** The "assign work" pop-up: what, who and by when. */
export function AssignTask({ projectId, members, onAssigned, variant = 'default' }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant={variant} size="sm">
          <UserPlus /> Assign task
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Assign a task</DialogTitle>
          <DialogDescription>
            It appears in that person&apos;s &quot;My tasks&quot; and on the next meeting.
          </DialogDescription>
        </DialogHeader>
        <Form
          onSubmit={async (body) => {
            await api(`/projects/${projectId}/actions`, { method: 'POST', body });
            setOpen(false);
            await onAssigned?.();
          }}
          submitLabel="Assign"
          success="Task assigned"
        >
          <Field label="What needs doing?" name="title" required />
          <Field
            label="Who will do it?"
            name="assigneeId"
            defaultValue={user.id}
            options={assignable(members)}
          />
          <Field label="Due date" name="dueDate" type="date" required />
        </Form>
      </DialogContent>
    </Dialog>
  );
}
