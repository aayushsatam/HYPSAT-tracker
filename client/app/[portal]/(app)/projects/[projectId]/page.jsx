'use client';

import { Suspense, useState } from 'react';
import { usePortalRouter } from '@/components/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  CalendarDays,
  Check,
  Download,
  FileDown,
  Flag,
  Hash,
  Info,
  Workflow,
  MessagesSquare,
  Pencil,
  X,
} from 'lucide-react';
import { Feed } from '@/components/feed';
import { Facts, InfoPill, Roadmap } from '@/components/project-overview';
import { ProjectSetup } from '@/components/project-setup';
import {
  Confirm,
  ErrorNote,
  Field,
  Form,
  Loading,
  useAction,
  useLoad,
} from '@/components/shared';
import { Team } from '@/components/team';
import { Workplace } from '@/components/workplace';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, fileUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDay } from '@/lib/labels';

const TAB_STYLE =
  'group/tab gap-2 rounded-full px-5 text-sm transition-all duration-300 hover:bg-hover data-active:text-primary-foreground data-active:shadow-lg data-active:shadow-primary/40 data-active:ring-0 dark:data-active:text-primary-foreground';

function Brief({ project, isLead, onChange }) {
  const base = `/projects/${project._id}`;
  const [editing, setEditing] = useState(false);
  const isDraft = project.status === 'draft';

  async function save(form) {
    const changes = Object.fromEntries(
      Object.entries(form).filter(([key, value]) => value !== project[key]),
    );
    if (isDraft) await api(base, { method: 'PATCH', body: changes });
    else await api(`${base}/amend`, { method: 'POST', body: { changes } });
    setEditing(false);
    await onChange();
  }

  return (
    <Card className="h-full min-h-0 gap-0 overflow-hidden py-0">
      <div className="relative shrink-0 overflow-hidden bg-linear-to-br from-brand-2 via-brand-3 to-brand-4 p-6 text-white">
        <Hash
          aria-hidden
          className="pointer-events-none absolute -top-4 -right-2 size-40 rotate-12 text-white/10"
        />
        <div className="relative flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold tracking-widest text-white/70 uppercase">
              Project brief
            </p>
            <h2 className="font-heading mt-1 text-3xl leading-tight font-extrabold tracking-tight">
              {project.title}
            </h2>
            <div className="mt-3 flex flex-wrap gap-2 text-[13px] font-medium">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/25 backdrop-blur">
                <CalendarDays className="size-3.5" /> Due {formatDay(project.deadline)}
              </span>
              {project.status === 'completed' && (
                <span className="rounded-full bg-white/15 px-3 py-1 ring-1 ring-white/25">
                  Finished
                </span>
              )}
            </div>
          </div>
          {isLead && project.status !== 'completed' && (
            <Button
              size="sm"
              onClick={() => setEditing(!editing)}
              className="bg-white/15 text-white ring-1 ring-white/30 backdrop-blur hover:bg-white/25"
            >
              {!editing && <Pencil />}
              {editing ? 'Cancel' : 'Edit'}
            </Button>
          )}
        </div>
      </div>
      <CardContent className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6">
        {editing ? (
          <Form onSubmit={save} submitLabel="Save changes" success="Saved">
            {!isDraft && (
              <p className="rounded-xl bg-brand-3/10 p-3 text-sm text-brand-6 ring-1 ring-brand-4/25">
                The change is recorded in the project updates, and the future weekly
                meetings are planned again.
              </p>
            )}
            <Field
              label="Project name"
              name="title"
              defaultValue={project.title}
              required
            />
            <Field
              label="What is the project about?"
              name="description"
              multiline
              rows={8}
              defaultValue={project.description}
              required
            />
            <Field
              label="Final deadline"
              name="deadline"
              type="date"
              defaultValue={project.deadline}
              required
            />
          </Form>
        ) : (
          <>
            <div className="rounded-2xl border-l-4 border-brand-4 bg-surface-2 px-5 py-4">
              <p className="text-base leading-8 whitespace-pre-wrap text-foreground">
                {project.description}
              </p>
            </div>
            {project.signedVersions.length > 0 && (
              <Button asChild variant="outline">
                <a href={fileUrl(`${base}/pdf`)}>
                  <Download /> Project copy (PDF)
                </a>
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Channel() {
  const { projectId } = useParams();
  const requested = useSearchParams().get('tab');
  const router = usePortalRouter();
  const { user } = useAuth();
  const base = `/projects/${projectId}`;
  const { data, error, reload } = useLoad(async () => {
    const [detail, meetings] = await Promise.all([api(base), api(`${base}/meetings`)]);
    return { ...detail, ...meetings };
  }, [base]);
  const action = useAction();

  if (!data) {
    return (
      <div className="p-6">
        <Loading error={error} />
      </div>
    );
  }
  const { project, members, myRole, meetings } = data;
  const { status } = project;
  const isLead = myRole === 'lead';
  const isActive = status === 'active';
  const hasMeetings = project.signedVersions.length > 0;

  const defaultTab = status === 'draft' ? 'about' : 'updates';
  const allowed = ['updates', 'about', 'workplace'];
  const tab = allowed.includes(requested) ? requested : defaultTab;
  const setTab = (value) => router.replace(`${base}?tab=${value}`, { scroll: false });

  const post = (path, success) =>
    action.run(async () => {
      await api(`${base}/${path}`, { method: 'POST' });
      await reload();
    }, success);

  // A draft is a set-up job: lead it step by step instead of showing a dashboard.
  if (status === 'draft' && isLead) {
    return (
      <ProjectSetup
        project={project}
        members={members}
        onChange={reload}
        onSend={() => post('start', 'Project started')}
        busy={action.busy}
      />
    );
  }

  return (
    <Tabs value={tab} onValueChange={setTab} className="flex h-full flex-col gap-0">
      <header className="space-y-4 border-b border-line bg-surface/70 px-6 pt-5 pb-4">
        <div className="flex items-center gap-4">
          <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
            <Hash className="size-7" />
          </span>
          <div className="flex min-w-0 flex-1 items-center gap-x-4">
            <h1 className="font-heading min-w-0 truncate text-3xl leading-none font-extrabold tracking-tight">
              {project.title}
            </h1>
            {status === 'active' && (
              <span
                title="Active"
                aria-label="Active"
                className="grid size-8 place-items-center rounded-full bg-emerald-500 text-white shadow-md shadow-emerald-500/30"
              >
                <Check className="size-5" strokeWidth={3} />
              </span>
            )}
            {status === 'completed' && (
              <span
                title="Closed"
                aria-label="Closed"
                className="grid size-8 place-items-center rounded-full bg-red-500 text-white shadow-md shadow-red-500/30"
              >
                <X className="size-5" strokeWidth={3} />
              </span>
            )}
            <InfoPill icon={CalendarDays} className="hidden shrink-0 xl:inline-flex">
              Due {formatDay(project.deadline)}
            </InfoPill>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <Button asChild size="sm" variant="outline">
              <a href={fileUrl(`${base}/updates-summary`)}>
                <FileDown /> Summary
              </a>
            </Button>
            {isLead && isActive && (
              <Confirm
                trigger={
                  <Button
                    size="sm"
                    disabled={action.busy}
                    className="bg-red-600 text-white hover:bg-red-700"
                  >
                    <Flag /> Mark project finished
                  </Button>
                }
                title="Mark this project finished?"
                description="Future meetings are removed. This cannot be undone."
                confirmLabel="Finish project"
                onConfirm={() => post('complete', 'Project finished')}
              />
            )}
          </div>
          <TabsList className="project-tabs h-12 shrink-0 gap-1 rounded-full border-ocean-cyan/25 bg-surface-2/80 p-1 shadow-inner shadow-black/10 backdrop-blur">
            {[
              ['updates', 'Updates', MessagesSquare],
              ['workplace', 'Workplace', Workflow],
              ['about', 'About', Info],
            ].map(([value, label, Icon, count]) => (
              <TabsTrigger key={value} value={value} className={TAB_STYLE}>
                <Icon className="size-4" />
                {label}
                {count > 0 && (
                  <span className="grid min-w-5 place-items-center rounded-full bg-foreground/10 px-1.5 text-[11px] leading-5 font-bold group-data-active/tab:bg-white/25">
                    {count}
                  </span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <ErrorNote error={error} />
      </header>

      <TabsContent value="updates" className="min-h-0 flex-1">
        <Feed projectId={projectId} canPost={Boolean(myRole)} />
      </TabsContent>
      <TabsContent value="workplace" className="min-h-0 flex-1 px-6 py-5">
        <Workplace
          project={project}
          members={members}
          canRemark={Boolean(myRole) || user.globalRole === 'admin'}
          done={status === 'completed'}
        />
      </TabsContent>
      <TabsContent value="about" className="min-h-0 flex-1 overflow-hidden px-6 py-5">
        <div className="stagger mx-auto flex h-full w-full max-w-[1500px] flex-col gap-5">
          <Roadmap status={status} />
          <Facts
            project={project}
            members={members}
            meetings={meetings}
            hasMeetings={hasMeetings}
          />
          <div className="grid min-h-0 flex-1 gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
            <Brief project={project} isLead={isLead} onChange={reload} />
            <Team
              project={project}
              members={members}
              isLead={isLead}
              onChange={reload}
              className="h-full min-h-0"
            />
          </div>
        </div>
      </TabsContent>
    </Tabs>
  );
}

export default function ProjectPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Channel />
    </Suspense>
  );
}
