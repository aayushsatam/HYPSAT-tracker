'use client';

import { Field, Form } from '@/components/shared';
import { api } from '@/lib/api';

export function ChangePassword({ currentLabel = 'Current password', onDone }) {
  return (
    <Form
      reset
      onSubmit={async (form) => {
        if (form.password !== form.again) {
          throw new Error('The two new passwords are not the same.');
        }
        await api('/auth/password', {
          method: 'POST',
          body: { current: form.current, password: form.password },
        });
        onDone?.();
      }}
      submitLabel="Change password"
      success="Password changed"
    >
      <Field
        label={currentLabel}
        name="current"
        type="password"
        autoComplete="current-password"
        required
      />
      <Field
        label="New password"
        name="password"
        type="password"
        autoComplete="new-password"
        hint="At least 8 characters. Do not share it with anyone."
        minLength={8}
        required
      />
      <Field
        label="New password again"
        name="again"
        type="password"
        autoComplete="new-password"
        minLength={8}
        required
      />
    </Form>
  );
}
