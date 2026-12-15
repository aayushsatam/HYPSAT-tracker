'use client';

import { InfoTip } from '@/components/info-tip';
import { ChangePassword } from '@/components/change-password';
import { Field, Form, Loading, useLoad } from '@/components/shared';
import { Checkbox } from '@/components/ui/checkbox';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { teamName } from '@/lib/labels';

export default function Profile() {
  const { user } = useAuth();
  const { data, error, reload } = useLoad(() => api('/auth/me/contact'), []);
  if (!data) return <Loading error={error} />;

  return (
    <>
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight">
          My details and password
          <InfoTip>
            Emails go to {user.email}. Add your number to also get WhatsApp messages about
            meetings and work.
          </InfoTip>
        </h1>
        {(user.team || user.designation) && (
          <p className="mt-2 text-sm">
            Team: <strong>{teamName(user.team) || 'not set'}</strong> · Designation:{' '}
            <strong>{user.designation || 'not set'}</strong>
          </p>
        )}
      </div>
      <Form
        key={`${data.contact.phone}:${data.contact.whatsappOptIn}`}
        onSubmit={async (form) => {
          await api('/auth/me/contact', {
            method: 'PUT',
            body: {
              phone: form.phone.replace(/[\s-]/g, ''),
              whatsappOptIn: form.whatsappOptIn === 'on',
            },
          });
          await reload();
        }}
        submitLabel="Save"
        success="Saved"
      >
        <Field
          label="WhatsApp number"
          name="phone"
          type="tel"
          placeholder="+91 99999 99999"
          hint="Start with + and your country code. Your admin can also see it if they manage your details."
          defaultValue={data.contact.phone}
        />
        <label className="flex items-center gap-2 text-sm">
          <Checkbox name="whatsappOptIn" defaultChecked={data.contact.whatsappOptIn} />I
          agree to receive WhatsApp messages from this app
        </label>
      </Form>
      <h2 className="pt-4 text-lg font-bold">Change my password</h2>
      <ChangePassword />
    </>
  );
}
