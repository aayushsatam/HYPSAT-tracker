'use client';

import { InfoTip } from '@/components/info-tip';
import { useRouter } from 'next/navigation';
import { Field, Form } from '@/components/shared';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { api } from '@/lib/api';

export default function Invite() {
  const router = useRouter();

  async function save({ password, again }) {
    if (password !== again) throw new Error('The two passwords are different.');
    const token = window.location.hash.slice(1);
    if (!token) throw new Error('This link is incomplete. Open the full link.');
    await api('/auth/accept-invite', {
      method: 'POST',
      body: { token, password },
      portal: 'employee',
    });
    router.replace('/employee');
  }

  return (
    <main className="mx-auto max-w-md px-4 py-12">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Set your password
            <InfoTip>
              Choose a password only you know. Do not share it, not even with your admin:
              your signature depends on it.
            </InfoTip>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Form onSubmit={save} submitLabel="Save and sign in">
            <Field
              label="New password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              hint="At least 8 characters"
              required
            />
            <Field
              label="Type it again"
              name="again"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </Form>
        </CardContent>
      </Card>
    </main>
  );
}
