'use client';

import { InfoTip } from '@/components/info-tip';
import { Suspense, useState } from 'react';
import Link from '@/components/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Checkins } from '@/components/checkins';
import { Minutes } from '@/components/minutes';
import { ReportPanel } from '@/components/report';
import {
  Confirm,
  Field,
  Form,
  Loading,
  NextStep,
  Status,
  Steps,
  useAction,
  useLoad,
} from '@/components/shared';
import { Tasks, assignable } from '@/components/tasks';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, apiOrNull } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, hasStarted, meetingStatus } from '@/lib/labels';

const STAGES = ['Check-ins', 'Report', 'Meeting', 'Minutes locked'];

function stageOf(meeting, report) {
  if (meeting.status === 'completed') return 4;
  if (hasStarted(meeting)) return 3;
  if (report?.status === 'published') return 2;
  return report ? 1 : 0;
}

function guidance(meeting, report, { isLead, canWrite, myRole, checkedIn }) {
  if (meeting.status === 'cancelled') return 'This meeting was cancelled.';
  if (meeting.status === 'completed') {
    return 'This meeting is finished. Its minutes are locked.';
  }
  if (hasStarted(meeting)) {
    return canWrite
      ? 'The meeting has started. Write the minutes in the Minutes tab.'
      : 'Waiting for the scribe or admin to write the minutes.';
  }
  if (['lead', 'member'].includes(myRole) && !checkedIn) {
    return 'Send your check-in before the meeting.';
  }
  if (report?.status === 'published') return 'The report is ready to read.';
  if (isLead && report) return 'Review the draft report, then publish it.';
  return 'Preparation is under way. The report appears once the admin publishes it.';
}

function Settings({ base, meeting, members, onChange }) {
  const action = useAction();
  const patch = async (body) => {
    await api(base, { method: 'PATCH', body });
    await onChange();
  };
  if (!['scheduled', 'missed'].includes(meeting.status)) {
    return <p className="text-sm">This meeting can no longer be changed.</p>;
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Meeting settings
          <InfoTip>Only the admin sees this.</InfoTip>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <Field
          label="Who writes the minutes? (scribe)"
          value={meeting.scribeId ?? 'none'}
          disabled={action.busy}
          onValueChange={(value) =>
            action.run(
              () => patch({ scribeId: value === 'none' ? null : value }),
              'Scribe saved',
            )
          }
          options={[
            ['none', 'No scribe (the admin writes them)'],
            ...assignable(members),
          ]}
        />
        {meeting.status === 'scheduled' && (
          <>
            <Form
              onSubmit={({ when }) =>
                patch({ scheduledAt: new Date(when).toISOString() })
              }
              submitLabel="Move meeting"
              success="Meeting moved"
            >
              <Field
                label="New date and time"
                name="when"
                type="datetime-local"
                required
              />
            </Form>
            <Confirm
              trigger={
                <Button variant="destructive" disabled={action.busy}>
                  Cancel this meeting
                </Button>
              }
              title="Cancel this meeting?"
              description="It cannot be restored. Unfinished tasks move to a later meeting."
              confirmLabel="Cancel meeting"
              onConfirm={() =>
                action.run(() => patch({ status: 'cancelled' }), 'Meeting cancelled')
              }
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

function MeetingView() {
  const { projectId, meetingId } = useParams();
  const requested = useSearchParams().get('tab');
  const { user } = useAuth();
  const projectPath = `/projects/${projectId}`;
  const base = `${projectPath}/meetings/${meetingId}`;
  const { data, error, reload } = useLoad(
    () =>
      Promise.all([api(projectPath), api(base), apiOrNull(`${base}/report`)]).then(
        ([p, m, r]) => ({ ...p, ...m, report: r?.report ?? null }),
      ),
    [base],
  );
  const [tab, setTab] = useState(requested);

  if (!data) return <Loading error={error} />;
  const { project, meeting, members, myRole, checkins, actionItems, report } = data;
  const isLead = myRole === 'lead';
  const canWrite = isLead || (myRole !== null && meeting.scribeId === user.id);
  const canCheckIn = ['lead', 'member'].includes(myRole) && project.status === 'active';
  const checkedIn = checkins.some((c) => c.userId?._id === user.id);

  let firstTab = report || !canCheckIn ? 'report' : 'checkins';
  if (hasStarted(meeting)) firstTab = 'minutes';

  return (
    <>
      <Link href={projectPath} className="text-sm text-brand-5 hover:underline">
        ← {project.title}
      </Link>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-bold tracking-tight">
            Week {meeting.weekNumber} meeting
          </h1>
          <Status {...meetingStatus(meeting)} />
        </div>
        <p className="text-sm text-muted-foreground">
          {formatDateTime(meeting.scheduledAt)}
        </p>
        {meeting.status !== 'cancelled' && (
          <Steps steps={STAGES} current={stageOf(meeting, report)} />
        )}
      </div>
      <NextStep>
        {guidance(meeting, report, { isLead, canWrite, myRole, checkedIn })}
      </NextStep>

      <Tabs value={tab ?? firstTab} onValueChange={setTab} className="space-y-3">
        <TabsList>
          <TabsTrigger value="checkins">Check-ins</TabsTrigger>
          <TabsTrigger value="report">Report</TabsTrigger>
          <TabsTrigger value="tasks">Tasks ({actionItems.length})</TabsTrigger>
          <TabsTrigger value="minutes">Minutes</TabsTrigger>
          {isLead && <TabsTrigger value="settings">Settings</TabsTrigger>}
        </TabsList>
        <TabsContent value="checkins">
          <Checkins
            base={base}
            meeting={meeting}
            checkins={checkins}
            members={members}
            canSubmit={canCheckIn}
            onChange={reload}
          />
        </TabsContent>
        <TabsContent value="report">
          <ReportPanel
            base={base}
            report={report}
            isLead={isLead}
            canGenerate={
              isLead &&
              project.status === 'active' &&
              ['scheduled', 'completed', 'missed'].includes(meeting.status)
            }
            onChange={reload}
          />
        </TabsContent>
        <TabsContent value="tasks">
          <Tasks
            projectId={projectId}
            items={actionItems}
            members={members}
            myRole={project.status === 'completed' ? null : myRole}
            onChange={reload}
          />
        </TabsContent>
        <TabsContent value="minutes">
          <Minutes
            base={base}
            meeting={meeting}
            members={members}
            canWrite={canWrite}
            onChange={reload}
          />
        </TabsContent>
        {isLead && (
          <TabsContent value="settings">
            <Settings base={base} meeting={meeting} members={members} onChange={reload} />
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}

export default function MeetingPage() {
  return (
    <Suspense fallback={<Loading />}>
      <MeetingView />
    </Suspense>
  );
}
