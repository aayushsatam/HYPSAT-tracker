'use client';

import { InfoTip } from '@/components/info-tip';
import { useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  FileText,
  Hash,
  Plus,
  Rocket,
  Send,
  Trash2,
  UserMinus,
  Users,
} from 'lucide-react';
import Link, { usePortalRouter } from '@/components/link';
import { Avatar } from '@/components/avatar';
import { Confirm, ErrorNote, Field, Form, Status, useLoad } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { api } from '@/lib/api';
import { CHOOSABLE_ROLES, ROLES, formatDay, teamLine } from '@/lib/labels';
import { cn } from '@/lib/utils';

const STEPS = [
  { key: 'details', title: 'Project details', icon: FileText },
  { key: 'team', title: 'Team', icon: Users },
  { key: 'send', title: 'Review and send', icon: Rocket },
];

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The area under the steps. It fills the rest of the screen. */
function Panel({ icon: Icon, title, hint, children }) {
  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-xl border border-line bg-surface p-4">
      <div className="mb-3 flex items-center gap-2.5">
        <Icon className="size-5 text-brand-5" />
        <h2 className="text-lg font-bold tracking-tight">{title}</h2>
        {hint && <InfoTip>{hint}</InfoTip>}
      </div>
      {children}
    </section>
  );
}

/** Back and forward buttons, kept at the bottom of a step. */
const Actions = ({ children }) => (
  <div className="mt-auto flex items-center justify-between border-t border-line pt-3">
    {children}
  </div>
);

/* ------------------------------------------------------------ step 1 */
function DetailsStep({ project = {}, onSubmit, submitLabel }) {
  return (
    <Panel
      icon={FileText}
      title="Project details"
      hint="This is the text everyone will read and sign, so be clear."
    >
      <Form
        onSubmit={onSubmit}
        submitLabel={submitLabel}
        className="flex flex-1 flex-col gap-3"
        submitClassName="self-end"
      >
        <div className="grid flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <div className="space-y-4">
            <Field
              label="Project name"
              name="title"
              defaultValue={project.title}
              required
            />
            <Field
              label="Final deadline"
              name="deadline"
              type="date"
              min={today()}
              defaultValue={project.deadline}
              hint="Meetings happen every week until this date, so allow at least two weeks."
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="project-description">What is the project about?</Label>
            <Textarea
              id="project-description"
              name="description"
              defaultValue={project.description}
              required
              className="min-h-48 flex-1 resize-none"
            />
          </div>
        </div>
      </Form>
    </Panel>
  );
}

/* ------------------------------------------------------------ step 2 */
function TeamStep({ project, members, onChange, onBack, onNext }) {
  const base = `/projects/${project._id}`;
  const { data, error } = useLoad(() => api('/assignments/people'), []);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('member');
  const [mustSign, setMustSign] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  const inProject = new Set(members.map((m) => m.email));
  const available = (data?.people ?? []).filter((p) => !inProject.has(p.email));

  async function run(task, done) {
    setBusy(true);
    setProblem('');
    try {
      await task();
      await onChange();
      toast.success(done);
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(false);
    }
  }

  const add = () =>
    run(async () => {
      await api(`${base}/members`, {
        method: 'POST',
        body: { email, projectRole: role, mustSign },
      });
      setEmail('');
    }, 'Person added to the project');
  const remove = (m) =>
    run(
      () => api(`${base}/members/${m.userId}`, { method: 'DELETE' }),
      `${m.name} removed from the project`,
    );

  const signers = members.filter((m) => m.mustSign).length;

  return (
    <Panel
      icon={Users}
      title="Who is on this project?"
      hint="Pick people who already have an account. Everyone marked “must sign” has to sign before work starts."
    >
      <div className="mb-3 grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        {/* Add a person */}
        <div className="rounded-xl border border-line bg-surface-2 p-3">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold">
            Add a person
            <InfoTip label="What the role means">{ROLES[role].help}.</InfoTip>
          </p>
          <ErrorNote error={error || problem} />
          {data && available.length === 0 ? (
            <p className="text-[15px] text-brand-6">
              Everyone you have added is already here.{' '}
              <Link
                href="/employees"
                className="font-semibold text-brand-5 hover:underline"
              >
                Add more people in Partners
              </Link>
              .
            </p>
          ) : (
            <div className="grid gap-3">
              <Select value={email} onValueChange={setEmail}>
                <SelectTrigger className="w-full" aria-label="Person">
                  <SelectValue placeholder="Choose a person…" />
                </SelectTrigger>
                <SelectContent>
                  {available.map((p) => (
                    <SelectItem key={p.id} value={p.email}>
                      {p.name} · {teamLine(p) || 'No team yet'} ({p.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger className="w-full" aria-label="Role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHOOSABLE_ROLES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {ROLES[value].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <label className="flex items-center gap-2.5 text-[15px]">
                <Checkbox
                  checked={mustSign}
                  onCheckedChange={(v) => setMustSign(v === true)}
                />
                Must sign the project
              </label>
              <Button
                onClick={add}
                disabled={!email || busy}
                className="justify-self-end"
              >
                <Plus /> Add to project
              </Button>
            </div>
          )}
        </div>

        {/* Who is here */}
        <div className="flex min-h-0 flex-col">
          <p className="mb-2 text-sm font-semibold">On this project ({members.length})</p>
          <ul className="min-h-0 flex-1 space-y-1.5 overflow-y-auto pr-1">
            {members.map((m) => (
              <li
                key={m.userId}
                className="flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2 transition-colors hover:border-brand-4/40"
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
                  <p className="truncate text-sm text-brand-6">
                    {teamLine(m) && (
                      <span className="font-semibold text-brand-5">{teamLine(m)} · </span>
                    )}
                    {m.email}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => remove(m)}
                  aria-label={`Remove ${m.name}`}
                  className="text-brand-6 hover:text-foreground"
                >
                  <UserMinus /> Remove
                </Button>
              </li>
            ))}
          </ul>
          {signers === 0 && (
            <p className="mt-3 text-sm text-brand-6">
              At least one person must sign. Tick “Must sign” for someone.
            </p>
          )}
        </div>
      </div>
      <Actions>
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft /> Back
        </Button>
        <Button onClick={onNext}>
          Continue <ArrowRight />
        </Button>
      </Actions>
    </Panel>
  );
}

/* ------------------------------------------------------------ step 3 */
function SendStep({ project, members, checks, onBack, onSend, busy, goTo }) {
  // The "recommended" check never blocks sending.
  const ready = checks.filter((c) => !c.soft).every((c) => c.ok);
  const signers = members.filter((m) => m.mustSign);
  return (
    <Panel
      icon={Rocket}
      title="Review and send"
      hint="Check everything once. After you send it, any change means everyone signs again."
    >
      <div className="mb-3 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        <div className="grid flex-1 gap-3 md:grid-cols-2">
          <div className="rounded-2xl border border-line bg-surface-2 p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold tracking-wide text-brand-6 uppercase">
                Details
              </p>
              <button
                type="button"
                onClick={() => goTo(0)}
                className="text-sm font-semibold text-brand-5 hover:underline"
              >
                Edit
              </button>
            </div>
            <p className="text-lg font-bold">{project.title}</p>
            <p className="mt-1 line-clamp-4 text-[15px] leading-6 whitespace-pre-wrap text-brand-6">
              {project.description}
            </p>
            <p className="mt-3 flex items-center gap-2 text-sm font-medium text-brand-6">
              <CalendarDays className="size-4 text-brand-5" />
              Deadline {formatDay(project.deadline)}
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-surface-2 p-4">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold tracking-wide text-brand-6 uppercase">
                Team
              </p>
              <button
                type="button"
                onClick={() => goTo(1)}
                className="text-sm font-semibold text-brand-5 hover:underline"
              >
                Edit
              </button>
            </div>
            <ul className="space-y-2">
              {members.map((m) => (
                <li key={m.userId} className="flex items-center gap-2.5">
                  <Avatar name={m.name} className="size-8 text-xs" />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-medium">
                    {m.name}
                    {teamLine(m) && (
                      <span className="ml-2 text-sm text-brand-5">{teamLine(m)}</span>
                    )}
                  </span>
                  {m.mustSign && <Status label="Signs" tone="warn" />}
                </li>
              ))}
            </ul>
            <p className="mt-3 text-sm text-brand-6">
              {signers.length} {signers.length === 1 ? 'person has' : 'people have'} to
              sign.
            </p>
          </div>
        </div>

        {/* What happens next */}
        <ol className="grid gap-3 sm:grid-cols-3">
          {[
            ['1', 'Everyone signs', 'Each person marked “must sign” reads and signs.'],
            [
              '2',
              'The project locks',
              'After the last signature the text can no longer change quietly.',
            ],
            [
              '3',
              'Weekly work begins',
              'Meetings start 7 days later and run until the deadline.',
            ],
          ].map(([n, title, text]) => (
            <li key={n} className="rounded-2xl border border-line bg-surface-2 p-4">
              <span className="mb-2 grid size-7 place-items-center rounded-full bg-surface-3 text-sm font-bold text-ice-1">
                {n}
              </span>
              <p className="font-semibold">{title}</p>
              <p className="mt-0.5 text-sm text-brand-6">{text}</p>
            </li>
          ))}
        </ol>

        {/* Checklist */}
        <ul className="space-y-2">
          {checks.map((c) => (
            <li key={c.label} className="flex items-center gap-3 text-[15px]">
              <span
                className={cn(
                  'grid size-6 place-items-center rounded-full',
                  c.ok
                    ? 'bg-ocean-cyan text-primary-foreground'
                    : 'bg-hover text-brand-6 ring-1 ring-edge',
                )}
              >
                {c.ok ? (
                  <Check className="size-4" />
                ) : (
                  <span className="size-1.5 rounded-full bg-current" />
                )}
              </span>
              <span className={c.ok ? 'text-foreground' : 'text-brand-6'}>{c.label}</span>
            </li>
          ))}
        </ul>
      </div>
      <Actions>
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft /> Back
        </Button>
        <Confirm
          trigger={
            <Button disabled={!ready || busy}>
              <Send /> Send for signing
            </Button>
          }
          title="Send this project for signing?"
          description="Editing the draft stops here. Any later change means everyone signs again."
          confirmLabel="Send for signing"
          onConfirm={onSend}
        />
      </Actions>
    </Panel>
  );
}

/* ------------------------------------------------------------ the frame */
/** Without `setStep` the later steps are shown but cannot be opened yet. */
function SetupFrame({ title, action, step, setStep, done, children }) {
  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-[24px]">
      <header className="flex flex-wrap items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-ocean-cyan/15 ring-1 ring-ocean-cyan/30">
          <Hash className="size-5 text-brand-5" />
        </span>
        <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        <Status label="Draft" tone="neutral" />
        {action && <div className="ml-auto">{action}</div>}
      </header>

      {/* Steps, side by side, joined by a line that fills as you go. */}
      <nav
        aria-label="Setup steps"
        className="rounded-xl border border-line bg-surface p-1.5"
      >
        <ol className="flex items-center gap-1.5">
          {STEPS.map(({ key, title, icon: Icon }, i) => {
            const active = step === i;
            return (
              <li key={key} className="flex flex-1 items-center gap-1.5">
                {i > 0 && (
                  <span className="relative h-0.5 w-8 shrink-0 overflow-hidden rounded-full bg-edge max-md:hidden">
                    <span
                      className={cn(
                        'absolute inset-0 origin-left bg-ocean-cyan transition-transform duration-700 ease-out',
                        done[i - 1] ? 'scale-x-100' : 'scale-x-0',
                      )}
                    />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setStep?.(i)}
                  disabled={!setStep && !active}
                  aria-current={active ? 'step' : undefined}
                  className={cn(
                    'flex min-w-0 flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 transition-all duration-500',
                    active
                      ? 'bg-ocean-cyan/12 ring-1 ring-ocean-cyan/40'
                      : 'enabled:hover:bg-surface-3 disabled:opacity-60',
                  )}
                >
                  <span
                    className={cn(
                      'grid size-7 shrink-0 place-items-center rounded-full ring-1 transition-colors duration-500',
                      done[i] &&
                        !active &&
                        'bg-ocean-cyan text-primary-foreground ring-ocean-cyan',
                      active && 'bg-ocean-cyan/15 text-ice-1 ring-2 ring-ocean-cyan',
                      !done[i] && !active && 'bg-hover text-brand-6 ring-edge',
                    )}
                  >
                    {done[i] && !active ? (
                      <Check className="size-4 animate-in duration-500 zoom-in-50" />
                    ) : (
                      <Icon className="size-4" />
                    )}
                  </span>
                  <span className="truncate text-sm font-semibold max-sm:sr-only">
                    {title}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* The current step fades in and takes the rest of the screen. */}
      <div
        key={step}
        className="flex min-h-[24rem] flex-1 flex-col animate-in duration-500 fade-in slide-in-from-bottom-2"
      >
        {children}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ a new project */
/** Step 1 before anything is saved. The draft is created when it is submitted. */
export function NewProjectSetup() {
  const router = usePortalRouter();
  async function create(form) {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const { project } = await api('/projects', {
      method: 'POST',
      body: { ...form, timezone },
    });
    toast.success('Draft created', { description: project.title });
    router.push(`/projects/${project._id}?step=team`);
  }
  return (
    <SetupFrame title="New project" step={0} done={[false, false, false]}>
      <DetailsStep onSubmit={create} submitLabel="Save and continue" />
    </SetupFrame>
  );
}

/* ------------------------------------------------------------ a saved draft */
export function ProjectSetup({ project, members, onChange, onSend, busy }) {
  const router = usePortalRouter();
  // A project that was just created continues at step 2.
  const [step, setStep] = useState(() =>
    new URLSearchParams(window.location.search).get('step') === 'team' ? 1 : 0,
  );
  // How many steps have been gone through. A saved draft has been through step 1.
  const [passed, setPassed] = useState(1);

  const hasDeadline = project.deadline > today();
  const signers = members.filter((m) => m.mustSign).length;
  const others = members.filter((m) => m.projectRole !== 'lead').length;
  const checks = [
    {
      label: 'Name and description are written',
      ok: Boolean(project.title.trim() && project.description.trim()),
    },
    { label: 'The deadline is in the future', ok: hasDeadline },
    { label: 'At least one person must sign', ok: signers > 0 },
    {
      label: 'Someone besides you is on the team (recommended)',
      ok: others > 0,
      soft: true,
    },
  ].map((c) => ({ ...c }));
  const required = checks.filter((c) => !c.soft);
  const gate = [...required, ...checks.filter((c) => c.soft)];
  // A tick means you finished that step, not just that its data happens to be valid.
  // The last step is finished only by sending, which leaves this screen.
  const done = [
    passed >= 1 && required[0].ok && required[1].ok,
    passed >= 2 && required[2].ok,
    false,
  ];
  async function saveDetails(form) {
    const changes = Object.fromEntries(
      Object.entries(form).filter(([key, value]) => value !== project[key]),
    );
    if (Object.keys(changes).length) {
      await api(`/projects/${project._id}`, { method: 'PATCH', body: changes });
    }
    await onChange();
    toast.success('Details saved');
    setStep(1);
  }

  async function deleteDraft() {
    await api(`/projects/${project._id}`, { method: 'DELETE' });
    window.dispatchEvent(new Event('data-changed'));
    toast.success('Draft deleted', { description: project.title });
    router.replace('/');
  }

  return (
    <SetupFrame
      title={project.title}
      step={step}
      setStep={setStep}
      done={done}
      action={
        <Confirm
          trigger={
            <Button
              variant="ghost"
              size="sm"
              className="text-brand-6 hover:text-foreground"
            >
              <Trash2 /> Delete draft
            </Button>
          }
          title="Delete this draft?"
          description="The draft and its team list are removed. This cannot be undone."
          confirmLabel="Delete draft"
          onConfirm={deleteDraft}
        />
      }
    >
      {step === 0 && (
        <DetailsStep
          project={project}
          onSubmit={saveDetails}
          submitLabel="Save and continue"
        />
      )}
      {step === 1 && (
        <TeamStep
          project={project}
          members={members}
          onChange={onChange}
          onBack={() => setStep(0)}
          onNext={() => {
            setPassed(2);
            setStep(2);
          }}
        />
      )}
      {step === 2 && (
        <SendStep
          project={project}
          members={members}
          checks={gate}
          onBack={() => setStep(1)}
          onSend={onSend}
          busy={busy}
          goTo={setStep}
        />
      )}
    </SetupFrame>
  );
}
