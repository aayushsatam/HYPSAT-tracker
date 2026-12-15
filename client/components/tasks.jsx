'use client';

import { InfoTip } from '@/components/info-tip';
import { AssignTask } from '@/components/assign-task';
import { TaskRow } from '@/components/task-row';
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/lib/auth';

export { assignable } from '@/components/assign-task';

/** Tasks on one meeting. */
export function Tasks({ projectId, items, members, myRole, onChange }) {
  const { user } = useAuth();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Tasks for this week
          <InfoTip>Unfinished tasks move to the next meeting automatically.</InfoTip>
        </CardTitle>
        {['lead', 'member'].includes(myRole) && (
          <CardAction>
            <AssignTask projectId={projectId} members={members} onAssigned={onChange} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        {items.length === 0 && <p className="text-sm">No tasks on this meeting.</p>}
        {items.map((task) => (
          <TaskRow
            key={task._id}
            task={task}
            projectId={projectId}
            canEdit={
              Boolean(myRole) && (myRole === 'lead' || task.assigneeId?._id === user.id)
            }
            onChange={onChange}
          />
        ))}
      </CardContent>
    </Card>
  );
}
