'use client';

import { Avatar } from '@/components/avatar';
import { InfoTip } from '@/components/info-tip';
import { useEffect, useState } from 'react';
import {
  Download,
  KeyRound,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  Plus,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Confirm,
  ErrorNote,
  Field,
  Form,
  Loading,
  Status,
  useAction,
  useLoad,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { api, fileUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

// Form fields sit side by side instead of one long column.
const FORM_GRID = 'grid items-start gap-x-4 gap-y-3 sm:grid-cols-2';

const readDetails = (form) => ({
  name: form.name,
  phone: form.phone.replace(/[\s-]/g, ''),
  whatsappOptIn: form.whatsappOptIn === 'on',
  designation: form.designation ?? '',
});

/** Name, designation, [email], phone, [password], WhatsApp consent: two per row. */
function DetailFields({ values = {}, email = null, password = null }) {
  return (
    <>
      <Field label="Name" name="name" defaultValue={values.name} required />
      <Field
        label="Designation"
        name="designation"
        placeholder="e.g. Hardware engineer"
        maxLength={60}
        defaultValue={values.designation}
        required
      />
      {email}
      <Field
        label="Phone (optional)"
        name="phone"
        type="tel"
        placeholder="+91 99999 99999"
        hint="Start with + and the country code."
        defaultValue={values.phone}
      />
      {password}
      <label className="flex items-start gap-2 rounded-xl border border-line bg-surface px-3 py-2.5 text-sm sm:mt-6">
        <Checkbox
          name="whatsappOptIn"
          defaultChecked={values.whatsappOptIn}
          disabled={values.whatsappOptedOut}
          className="mt-0.5"
        />
        <span>
          {values.whatsappOptedOut
            ? 'This person turned WhatsApp off.'
            : 'Agreed to receive WhatsApp messages (needs a phone number)'}
        </span>
      </label>
    </>
  );
}

const TemporaryPasswordField = ({ required }) => (
  <Field
    label={required ? 'Temporary password' : 'Temporary password (optional)'}
    name="password"
    type="text"
    autoComplete="off"
    minLength={8}
    required={required}
    hint={
      required
        ? 'At least 8 characters. They must change it at first sign-in.'
        : 'At least 8 characters, different for each person. Give it to them yourself; they must change it at first sign-in. Leave empty to send a set-password link instead.'
    }
  />
);

/** The invitation notice, with a button to close it once it has been read. */
function Invitation({ invitation, onClose }) {
  if (!invitation) return null;
  return (
    <div className="relative">
      <InvitationBody invitation={invitation} />
      <button
        type="button"
        aria-label="Close this message"
        title="Close"
        onClick={onClose}
        className="absolute top-2 right-2 grid size-7 place-items-center rounded-md text-brand-5 transition hover:bg-hover hover:text-foreground"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

/** What happened to the invitation, and the link only if nothing delivered it. */
function InvitationBody({ invitation }) {
  if (invitation.temporary) {
    return (
      <div className="space-y-1 rounded-lg bg-brand-5/10 ring-1 ring-brand-5/20 p-3 pr-11 text-sm text-brand-5">
        <p>
          <strong>Now give the partner these three things:</strong> the sign-in address,
          their email and the temporary password you typed. They will then choose their
          own password.
        </p>
        <p className="break-all">Address: {invitation.address}</p>
        <p className="break-all">Email: {invitation.email}</p>
        <p>
          {invitation.sent.length
            ? `The address and email were also accepted for sending by ${invitation.sent.join(' and ')}. The password was not sent.`
            : 'No message was sent.'}
        </p>
      </div>
    );
  }
  if (!invitation.link) {
    return (
      <p className="rounded-lg bg-brand-5/10 ring-1 ring-brand-5/20 p-3 pr-11 text-sm text-brand-5">
        The invitation was accepted for sending by {invitation.sent.join(' and ')}. Ask
        them to check that it arrived.
      </p>
    );
  }
  return (
    <div className="space-y-2 rounded-lg bg-brand-6/10 ring-1 ring-brand-6/20 p-3 pr-11 text-sm text-brand-6">
      <p>
        <strong>The invitation was not sent</strong>
        {invitation.failed.length
          ? ` (${invitation.failed.join(' and ')} failed)`
          : ' (no email or WhatsApp is available for this person)'}
        . Give this link to the partner only. It works once, for 72 hours, and sets their
        password.
      </p>
      <p className="rounded bg-surface-2 p-2 break-all">{invitation.link}</p>
      <Button
        size="sm"
        variant="outline"
        onClick={() =>
          navigator.clipboard
            .writeText(invitation.link)
            .then(() => toast.success('Link copied'))
        }
      >
        Copy link
      </Button>
    </div>
  );
}

const statusOf = (e) =>
  e.temporary ? 'Temporary password' : e.waiting ? 'Invite pending' : 'Active';

/** A partner card; clicking it opens details and actions. */
function EmployeeRow({ employee, onChange, onInvitation }) {
  const [open, setOpen] = useState(false);
  const [setting, setSetting] = useState(false);
  const [editing, setEditing] = useState(false);
  const action = useAction();
  const base = `/employees/${employee.id}`;

  const test = () =>
    action.run(async () => {
      const { sent, failed } = await api(`${base}/test-message`, { method: 'POST' });
      if (failed.length) throw new Error(`${failed.join(' and ')} failed.`);
      if (!sent.length) {
        throw new Error(
          'Nothing was sent: email or WhatsApp is not set up, or this person has not agreed to WhatsApp.',
        );
      }
      toast.success(`Accepted for sending by ${sent.join(' and ')}`);
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          className="group flex w-full flex-col gap-4 rounded-2xl border border-line bg-surface p-5 text-left shadow-sm transition duration-200 animate-in fade-in hover:-translate-y-0.5 hover:border-brand-4/60 hover:shadow-lg hover:shadow-primary/10 active:scale-[0.99]"
        >
          <span className="flex items-center gap-3.5">
            <Avatar name={employee.name} className="size-14 rounded-2xl text-xl" />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-lg font-bold">{employee.name}</span>
              <span className="mt-0.5 block truncate text-sm font-medium text-brand-5">
                {employee.designation || 'No designation'}
              </span>
            </span>
          </span>
          <span className="space-y-1.5 text-sm text-muted-foreground">
            <span className="flex items-center gap-2">
              <Mail className="size-4 shrink-0 text-brand-5" />
              <span className="truncate">{employee.email}</span>
            </span>
            <span className="flex items-center gap-2">
              <Phone className="size-4 shrink-0 text-brand-5" />
              <span className="truncate">{employee.phone || 'No phone added'}</span>
            </span>
          </span>
          <span className="flex items-center border-t border-line pt-3">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold',
                employee.waiting
                  ? 'bg-brand-6/10 text-brand-6'
                  : 'bg-primary/10 text-brand-5',
              )}
            >
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  employee.waiting ? 'bg-brand-6/60' : 'bg-primary',
                )}
              />
              {statusOf(employee)}
            </span>
          </span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader className="items-center gap-3 text-center">
          <Avatar name={employee.name} className="size-16 text-xl" />
          <DialogTitle className="text-xl font-bold">{employee.name}</DialogTitle>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {employee.designation && <Status label={employee.designation} tone="info" />}
            <Status
              label={statusOf(employee)}
              tone={employee.waiting ? 'warn' : 'good'}
            />
          </div>
        </DialogHeader>

        <dl className="divide-y divide-line rounded-xl border border-line bg-surface-2 text-sm">
          {[
            [Mail, 'Email', employee.email],
            [Phone, 'Phone', employee.phone || 'Not added'],
            [
              MessageCircle,
              'WhatsApp',
              employee.whatsappOptedOut
                ? 'Turned off by them'
                : employee.whatsappOptIn
                  ? 'On'
                  : 'Off',
            ],
          ].map(([Icon, label, value]) => (
            <div key={label} className="flex items-center gap-3 px-3.5 py-2.5">
              <Icon className="size-4 shrink-0 text-brand-5" />
              <dt className="w-20 shrink-0 text-muted-foreground">{label}</dt>
              <dd className="min-w-0 flex-1 truncate text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap justify-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setEditing(!editing)}>
            <Pencil /> {editing ? 'Close editing' : 'Edit details'}
          </Button>
          <Confirm
            trigger={
              <Button size="sm" variant="outline" disabled={action.busy}>
                <Send /> Test message
              </Button>
            }
            title={`Send a real test message to ${employee.name}?`}
            description="It goes by email and WhatsApp, where these are set up and agreed."
            confirmLabel="Send"
            onConfirm={test}
          />
          <Button size="sm" variant="outline" onClick={() => setSetting(!setting)}>
            <KeyRound /> {setting ? 'Close reset' : 'Reset password'}
          </Button>
          <Confirm
            trigger={
              <Button size="sm" variant="outline" disabled={action.busy}>
                <Mail /> {employee.waiting ? 'New invitation' : 'Send reset link'}
              </Button>
            }
            title={`Send ${employee.name} a new set-password link?`}
            description="Their current password stops working and they are signed out. They choose a new one from the link."
            confirmLabel="Send link"
            onConfirm={() =>
              action.run(async () => {
                const data = await api(`${base}/invite`, { method: 'POST' });
                setOpen(false);
                onInvitation(data.invitation);
                toast.success('Link created');
              })
            }
          />
          <Confirm
            trigger={
              <Button size="sm" variant="outline" disabled={action.busy}>
                <Trash2 /> Delete
              </Button>
            }
            title={`Delete ${employee.name}?`}
            description="They can no longer sign in and are taken off meetings. What they signed and did stays on record with their name. A partner with no history is erased completely."
            confirmLabel="Delete"
            onConfirm={() =>
              action.run(async () => {
                await api(base, { method: 'DELETE' });
                await onChange();
              }, 'Deleted')
            }
          />
        </div>

        {setting && (
          <Form
            onSubmit={async (form) => {
              await api(`${base}/temporary-password`, {
                method: 'POST',
                body: { password: form.password },
              });
              setSetting(false);
              await onChange();
            }}
            submitLabel="Reset password"
            success="Password reset. Give the new one to the partner; they choose their own at sign-in."
          >
            <p className="rounded-xl bg-brand-3/10 p-3 text-sm text-brand-6 ring-1 ring-brand-4/25">
              Their current password stops working and they are signed out. This one is
              temporary: they must choose their own at the next sign-in.
            </p>
            <TemporaryPasswordField required />
          </Form>
        )}
        {editing && (
          <Form
            onSubmit={async (form) => {
              await api(base, { method: 'PATCH', body: readDetails(form) });
              setOpen(false);
              await onChange();
            }}
            submitLabel="Save"
            success="Saved"
          >
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <DetailFields values={employee} />
            </div>
          </Form>
        )}
      </DialogContent>
    </Dialog>
  );
}

const MESSAGE_STATES = {
  pending: ['Waiting for the laptop', 'warn'],
  sending: ['Sending', 'warn'],
  sent: ['Sent', 'good'],
  failed: ['Failed', 'bad'],
  blocked: ['Not sent: WhatsApp is off', 'bad'],
  expired: ['Not sent: waited over 6 hours', 'bad'],
};

/** Online only: is the laptop that sends WhatsApp connected? */
function WhatsAppStatus() {
  const { data, reload } = useLoad(() => api('/employees/whatsapp'), []);
  useEffect(() => {
    const timer = setInterval(reload, 15_000);
    return () => clearInterval(timer);
  }, [reload]);
  if (!data?.relay) return null;
  const [label, tone] = !data.laptopOnline
    ? ['Laptop not connected', 'bad']
    : data.whatsappReady
      ? ['Ready to send', 'good']
      : ['Laptop connected, WhatsApp is not', 'warn'];

  return (
    <div className="space-y-2 rounded-lg border p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">WhatsApp</p>
        <Status label={label} tone={tone} />
      </div>
      <p className="text-muted-foreground">
        {data.whatsappReady
          ? 'Messages are sent from the laptop within a few seconds.'
          : 'On the laptop, start Docker Desktop and open start-whatsapp. Messages wait up to 6 hours.'}
        {data.waiting > 0 && ` Waiting now: ${data.waiting}.`}
      </p>
      {data.recent.length > 0 && (
        <details>
          <summary className="cursor-pointer">Latest messages</summary>
          <ul className="mt-2 space-y-1">
            {data.recent.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center gap-2">
                <span>
                  {m.name} · {new Date(m.createdAt).toLocaleString()}
                </span>
                <Status
                  label={MESSAGE_STATES[m.status][0]}
                  tone={MESSAGE_STATES[m.status][1]}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Partners as free-standing cards that wrap to fit the screen. */
function PartnerList({ employees, renderRow }) {
  if (employees.length === 0) {
    return (
      <div className="grid flex-1 place-items-center rounded-3xl border border-dashed border-edge p-10 text-center">
        <div className="space-y-2">
          <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-primary/10 text-brand-5">
            <Users className="size-7" />
          </span>
          <p className="text-lg font-bold">No partners yet</p>
          <p className="text-sm text-muted-foreground">
            Use “Add partner” to invite your first one.
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="stagger min-h-0 flex-1 overflow-y-auto pb-2">
      <p className="mb-3 text-sm font-semibold text-muted-foreground">
        {employees.length} {employees.length === 1 ? 'partner' : 'partners'}
      </p>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {employees.map(renderRow)}
      </div>
    </div>
  );
}

function Directory() {
  const { data, error, reload } = useLoad(() => api('/employees'), []);
  const [adding, setAdding] = useState(false);
  const [invitation, setInvitation] = useState(null);
  if (!data) return <Loading error={error} />;

  return (
    <div className="flex h-[calc(100dvh-104px)] flex-col gap-3 overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
            <Users className="size-7" />
          </span>
          <div>
            <h1 className="font-heading flex items-center gap-2 text-4xl leading-none font-extrabold tracking-tight">
              Partners
              <InfoTip>
                Their email and phone are used for work and meeting messages.
              </InfoTip>
            </h1>
            <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {data.employees.length > 0 && (
            <Button asChild size="lg" variant="outline" className="h-12 px-6 text-base">
              <a href={fileUrl('/employees/sheet')}>
                <Download /> Download partner sheet
              </a>
            </Button>
          )}
          <Button
            size="lg"
            className="h-12 px-6 text-base"
            onClick={() => {
              setAdding(!adding);
              setInvitation(null);
            }}
          >
            <Plus /> {adding ? 'Close' : 'Add partner'}
          </Button>
        </div>
      </div>
      <WhatsAppStatus />
      <Invitation invitation={invitation} onClose={() => setInvitation(null)} />
      {adding && (
        <div className="rounded-2xl border border-line bg-surface-2 p-4">
          <Form
            onSubmit={async (form) => {
              const result = await api('/employees', {
                method: 'POST',
                body: {
                  ...readDetails(form),
                  email: form.email.trim(),
                  ...(form.password && { password: form.password }),
                },
              });
              setInvitation(result.invitation);
              setAdding(false);
              await reload();
            }}
            submitLabel="Add partner"
            success="Partner added"
          >
            <div className={FORM_GRID}>
              <DetailFields
                email={<Field label="Contact email" name="email" type="email" required />}
                password={<TemporaryPasswordField required />}
              />
            </div>
          </Form>
        </div>
      )}
      <PartnerList
        employees={data.employees}
        renderRow={(e) => (
          <EmployeeRow
            key={`${e.id}:${e.name}:${e.phone}:${e.whatsappOptIn}:${e.team}:${e.designation}`}
            employee={e}
            onChange={reload}
            onInvitation={setInvitation}
          />
        )}
      />
    </div>
  );
}

export default function Employees() {
  const { user } = useAuth();
  if (user.globalRole !== 'admin' && !user.canAssignWork) {
    return <ErrorNote inline error="Only an admin can open this page." />;
  }
  return <Directory />;
}
