'use client';

import { InfoTip } from '@/components/info-tip';
import { useState } from 'react';
import Link from '@/components/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Download, Pencil } from 'lucide-react';
import {
  Confirm,
  Field,
  Form,
  Loading,
  Status,
  useAction,
  useLoad,
} from '@/components/shared';
import { SignForm, TermsFields, readTerms } from '@/components/work-forms';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, fileUrl } from '@/lib/api';
import { formatDateTime, formatDay } from '@/lib/labels';
import { cn } from '@/lib/utils';
import {
  DIFFICULTY,
  POINT_RESULT,
  STEPS,
  agreementOf,
  canSign,
  needsSignature,
  myAction,
  stepOf,
  today,
  waitingText,
  workStatus,
} from '@/lib/work';

function Signature({ record }) {
  if (record.signatureType === 'typed') {
    return <p className="font-serif text-2xl italic">{record.signature}</p>;
  }
  return (
    // A stored data URL, so no image optimisation is needed.
    // The ink is black on a clear background, so it sits on white in both themes.
    <img
      src={record.signature}
      alt="Drawn signature"
      className="h-16 max-w-full rounded-lg border border-line bg-white object-contain px-3 py-1"
    />
  );
}

function Promise_({ record, name, heading, children }) {
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-semibold">{heading}</p>
      <dl className="grid gap-1">
        {[
          ['Finish by', formatDay(record.dueDate)],
          ['Hours', record.hours],
          ['Task', record.terms.title],
          ['Done means', record.terms.doneMeans],
          ['Details', record.terms.details],
          ['Partner note', record.note],
        ]
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="inline text-muted-foreground">{label}: </dt>
              <dd className="inline whitespace-pre-wrap">{value}</dd>
            </div>
          ))}
      </dl>
      <Signature record={record} />
      <p className="text-muted-foreground">
        Signed by {name}, {formatDateTime(record.signedAt)}
      </p>
      {children}
      <details className="text-xs text-muted-foreground">
        <summary className="cursor-pointer">Fingerprint (SHA-256)</summary>
        <p className="break-all">{record.hash}</p>
      </details>
    </div>
  );
}

/** The one thing to do now, set apart from the reading. */
function ActionCard({ title, description, children }) {
  return (
    <section className="animate-in space-y-3 rounded-xl border border-primary/50 bg-surface-2 p-4 duration-500 fade-in slide-in-from-bottom-3">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        {title}
        {description && <InfoTip>{description}</InfoTip>}
      </h2>
      {children}
    </section>
  );
}

/** Only the forms this person can use right now. */
function NextActions({ work, post }) {
  const { status, myRole, notices } = work;

  if (myRole === 'employee') {
    const waiting = notices.filter((n) => !n.repliedAt);
    return (
      <>
        {waiting.map((n) => (
          <ActionCard key={n._id} title="Late notice from your admin">
            <p className="rounded-lg bg-hover ring-1 ring-brand-6/20 p-3 text-sm text-brand-6">
              {n.message}
            </p>
            <Form
              onSubmit={(body) => post(`notices/${n._id}/reply`, body)}
              submitLabel="I have seen this: send my reply"
              success="Reply saved"
            >
              <Field label="Your reply" name="reply" multiline rows={3} required />
            </Form>
          </ActionCard>
        ))}
        {needsSignature(work) &&
          (canSign(work) ? (
            <ActionCard
              title={`Sign: finish by ${formatDay(work.neededBy)}`}
              description="Read the task below, then sign. Work starts when you sign."
            >
              <SignForm work={work} onSend={(body) => post('sign', body)} />
            </ActionCard>
          ) : (
            <ActionCard
              title="You cannot sign yet"
              description="Ask your admin to set a new finish date."
            />
          ))}
        {status === 'in_progress' && (
          <>
            <ActionCard
              title="Add a work update"
              description="What have you done so far? Your admin sees it on the task sheet."
            >
              <Form
                onSubmit={(body) => post('updates', body)}
                submitLabel="Add update"
                success="Update added"
                reset
              >
                <Field label="Update" name="text" multiline rows={3} required />
              </Form>
            </ActionCard>
            <ActionCard
              title="Finished?"
              description="Say what you did. The submit time is recorded."
            >
              <Form
                onSubmit={(body) => post('submit', body)}
                submitLabel="Submit work"
                success="Work submitted"
              >
                <Field label="What did you complete?" name="note" multiline required />
              </Form>
            </ActionCard>
          </>
        )}
      </>
    );
  }

  if (myRole !== 'boss') return null;

  return (
    <>
      {status === 'submitted' && (
        <ActionCard title="Review the finished work">
          <p className="rounded-lg bg-surface-2 p-3 text-sm">
            {work.events.findLast((e) => e.text.startsWith('submitted'))?.comment}
          </p>
          <Button onClick={() => post('review', { approve: true })}>
            Approve the work
          </Button>
          <div className="border-t pt-3">
            <Form
              onSubmit={({ comment }) => post('review', { approve: false, comment })}
              submitLabel="Send it back"
            >
              <Field label="What is missing?" name="comment" multiline required />
            </Form>
          </div>
        </ActionCard>
      )}
      {(work.overdue || work.submittedLate) &&
        !notices.some((n) => n.dueDate === agreementOf(work).dueDate) && (
          <ActionCard
            title="This work is late"
            description={`The signed date was ${formatDay(agreementOf(work).dueDate)}.`}
          >
            <Form
              onSubmit={(body) => post('late-notice', body)}
              submitLabel="Send late notice"
              success="Notice sent"
              reset
            >
              <Field
                label="Message to the partner"
                name="message"
                multiline
                defaultValue={`You agreed to finish "${work.title}" by ${formatDay(
                  agreementOf(work).dueDate,
                )}. It is late. Please explain.`}
                required
              />
            </Form>
          </ActionCard>
        )}
    </>
  );
}

function SignedDocument({ work, url }) {
  const { agreements, activeVersion, employeeName } = work;
  if (!agreements.length) {
    return <p className="text-muted-foreground">{employeeName} has not signed yet.</p>;
  }
  return (
    <div className="space-y-3">
      <Button asChild size="sm">
        <a href={fileUrl(`${url}/pdf`)}>
          <Download /> Download PDF
        </a>
      </Button>
      {agreements.toReversed().map((g) => (
        <Promise_
          key={g.version}
          record={g}
          name={employeeName}
          heading={g.version === activeVersion ? 'In force' : 'Replaced (kept on record)'}
        />
      ))}
    </div>
  );
}

function Updates({ work }) {
  if (!work.updates?.length) {
    return <p className="text-muted-foreground">No updates yet.</p>;
  }
  return (
    <ul className="space-y-2">
      {work.updates.toReversed().map((u) => (
        <li key={u.at} className="rounded-lg border border-line p-3">
          <p className="whitespace-pre-wrap">{u.text}</p>
          <p className="text-xs text-muted-foreground">{formatDateTime(u.at)}</p>
        </li>
      ))}
    </ul>
  );
}

function Notices({ work }) {
  return (
    <ul className="space-y-2">
      {work.notices.map((n) => (
        <li key={n._id} className="space-y-2 rounded-lg border border-line p-3">
          <p>{n.message}</p>
          <p className="text-xs text-muted-foreground">
            {work.bossName}, {formatDateTime(n.sentAt)}
          </p>
          <p className="rounded-lg bg-surface-2 p-2">
            {n.repliedAt ? `${work.employeeName}: ${n.reply}` : 'No reply yet.'}
          </p>
        </li>
      ))}
    </ul>
  );
}

/** Everything that happened, newest first. */
function History({ work }) {
  return (
    <ol className="stagger ml-1 space-y-4 border-l-2 border-line pl-4">
      {work.events.toReversed().map((e, i) => (
        <li key={work.events.length - i} className="relative">
          <span className="absolute top-1.5 -left-[22px] size-2.5 rounded-full bg-primary" />
          <p>
            <strong>{e.byName}</strong> {e.text}
          </p>
          {e.comment && <p className="text-foreground/90">“{e.comment}”</p>}
          <p className="text-xs text-muted-foreground">{formatDateTime(e.at)}</p>
        </li>
      ))}
    </ol>
  );
}

/** Change or cancel, kept out of the way in the title bar. */
function BossTools({ work, post }) {
  const [editing, setEditing] = useState(false);
  const action = useAction();
  if (work.myRole !== 'boss' || ['completed', 'cancelled'].includes(work.status)) {
    return null;
  }
  return (
    <div className="ml-auto flex gap-2">
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            <Pencil /> Change
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Change the task</DialogTitle>
            <DialogDescription>
              The partner must sign again. The old signature stays on record.
            </DialogDescription>
          </DialogHeader>
          <Form
            onSubmit={async (form) => {
              await post('revise', readTerms(form));
              setEditing(false);
            }}
            submitLabel="Save and ask for a new signature"
          >
            <TermsFields values={work} />
          </Form>
        </DialogContent>
      </Dialog>
      <Confirm
        trigger={
          <Button variant="destructive" size="sm" disabled={action.busy}>
            Cancel work
          </Button>
        }
        title="Cancel this work?"
        description="It cannot be reopened. The record is kept."
        confirmLabel="Cancel work"
        onConfirm={() =>
          action.run(
            () => post('cancel', { reason: 'Cancelled by the admin' }),
            'Cancelled',
          )
        }
      />
    </div>
  );
}

/** Where the work stands: a line that fills up step by step. */
function Progress({ current }) {
  return (
    <ol className="grid shrink-0 grid-cols-4 gap-2">
      {STEPS.map((step, i) => (
        <li key={step} aria-current={i === current ? 'step' : undefined}>
          <span className="block h-1.5 overflow-hidden rounded-full bg-surface-3">
            {i <= current && (
              <span
                className={cn(
                  'block h-full animate-in rounded-full bg-primary fill-mode-both duration-700 slide-in-from-left-full',
                  i === current && 'animate-pulse opacity-60',
                )}
                style={i < current ? { animationDelay: `${i * 180}ms` } : undefined}
              />
            )}
          </span>
          <span
            className={cn(
              'mt-1 block text-sm',
              i === current ? 'font-semibold' : 'text-muted-foreground',
            )}
          >
            {step}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Fact({ label, value, note, strong }) {
  return (
    <div
      className={cn(
        'rounded-xl border px-4 py-3 transition-transform duration-200 hover:-translate-y-0.5',
        strong ? 'border-primary bg-primary/10' : 'border-line bg-surface',
      )}
    >
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg leading-snug font-semibold">{value}</p>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

function daysLeft(date) {
  const days = Math.round((new Date(date) - new Date(today())) / 86_400_000);
  if (days === 0) return 'Today';
  const count = `${Math.abs(days)} ${Math.abs(days) === 1 ? 'day' : 'days'}`;
  return days > 0 ? `${count} left` : `${count} ago`;
}

function Facts({ work }) {
  const next = myAction(work);
  const closed = ['completed', 'cancelled'].includes(work.status);
  const signed = agreementOf(work);
  return (
    <div className="stagger grid shrink-0 grid-cols-2 gap-3 xl:grid-cols-4">
      <Fact
        label={next ? 'Your turn' : 'Right now'}
        value={next ?? (closed ? 'Closed' : waitingText(work).replace(/\.$/, ''))}
        strong={Boolean(next)}
      />
      <Fact
        label="Finish by"
        value={work.neededBy ? formatDay(work.neededBy) : 'Not set'}
        note={work.neededBy && !closed ? daysLeft(work.neededBy) : null}
      />
      <Fact
        label="Signature"
        value={signed ? 'Signed' : 'Not signed'}
        note={signed ? formatDateTime(signed.signedAt) : null}
      />
      {work.points ? (
        <Fact
          label="Points"
          value={work.points.total}
          note={`${DIFFICULTY[work.difficulty]}, ${POINT_RESULT[work.points.result].label.toLowerCase()}`}
        />
      ) : (
        <Fact label="Difficulty" value={DIFFICULTY[work.difficulty]} />
      )}
    </div>
  );
}

const PANEL = 'rounded-2xl border border-line bg-surface p-5';
const SCROLL = 'min-h-0 flex-1 overflow-y-auto pr-1';

export default function WorkRecord() {
  const { id } = useParams();
  const url = `/assignments/${id}`;
  const { data, error, reload } = useLoad(() => api(url), [url]);
  const action = useAction();
  if (!data) {
    return (
      <div className="p-[24px]">
        <Loading error={error} />
      </div>
    );
  }
  const work = data.assignment;

  const post = async (path, body) => {
    await api(`${url}/${path}`, { method: 'POST', body });
    await reload();
  };
  // For plain buttons: shows a failure as a message.
  const postSafely = (path, body) =>
    path === 'review' && body.approve
      ? action.run(() => post(path, body), 'Approved')
      : post(path, body);

  return (
    // One screen on a desktop: only the two panels scroll, and only if they must.
    <div className="flex min-h-full flex-col gap-4 p-[24px] lg:h-full lg:min-h-0">
      <header className="flex shrink-0 animate-in flex-wrap items-center gap-3 duration-500 fade-in slide-in-from-top-2">
        <Button asChild variant="outline" size="icon-sm">
          <Link href="/" aria-label="All work">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="text-2xl font-bold tracking-tight">{work.title}</h1>
        <Status {...workStatus(work)} />
        <p className="text-sm text-muted-foreground">
          {work.bossName} → {work.employeeName}
        </p>
        <BossTools work={work} post={post} />
      </header>

      {work.status !== 'cancelled' && <Progress current={stepOf(work.status)} />}
      <Facts work={work} />

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[3fr_2fr] lg:grid-rows-1">
        <section
          className={cn(
            PANEL,
            'flex min-h-0 animate-in flex-col duration-500 fade-in slide-in-from-left-4',
          )}
        >
          <div className={cn(SCROLL, 'space-y-4')}>
            <div>
              <h2 className="flex items-center gap-2 text-sm text-muted-foreground">
                Done means
                <InfoTip>Dates use {work.timezone} time.</InfoTip>
              </h2>
              <p className="text-lg whitespace-pre-wrap">{work.doneMeans}</p>
            </div>
            {work.details && (
              <div>
                <h2 className="text-sm text-muted-foreground">Details</h2>
                <p className="whitespace-pre-wrap">{work.details}</p>
              </div>
            )}
            <NextActions key={work.rev} work={work} post={postSafely} />
          </div>
        </section>

        <Tabs
          defaultValue="history"
          className={cn(
            PANEL,
            'min-h-0 animate-in duration-500 fade-in slide-in-from-right-4',
          )}
        >
          <TabsList className="shrink-0">
            <TabsTrigger value="history">History</TabsTrigger>
            <TabsTrigger value="signed">Signature</TabsTrigger>
            {work.agreements.length > 0 && (
              <TabsTrigger value="updates">Updates</TabsTrigger>
            )}
            {work.notices.length > 0 && (
              <TabsTrigger value="notices">Late notices</TabsTrigger>
            )}
          </TabsList>
          <TabsContent value="history" className={SCROLL}>
            <History work={work} />
          </TabsContent>
          <TabsContent value="signed" className={SCROLL}>
            <SignedDocument work={work} url={url} />
          </TabsContent>
          <TabsContent value="updates" className={SCROLL}>
            <Updates work={work} />
          </TabsContent>
          <TabsContent value="notices" className={SCROLL}>
            <Notices work={work} />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
