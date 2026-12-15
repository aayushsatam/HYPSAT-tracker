'use client';

import { InfoTip } from '@/components/info-tip';
import { usePortalRouter } from '@/components/link';
import { Field, Form, Loading, useLoad } from '@/components/shared';
import { TermsFields, readTerms } from '@/components/work-forms';
import { Card, CardContent } from '@/components/ui/card';
import { api } from '@/lib/api';

export default function AssignWork() {
  const router = usePortalRouter();
  const { data, error } = useLoad(() => api('/assignments/people'), []);
  if (!data) return <Loading error={error} />;

  async function create(form) {
    if (!form.employeeId) throw new Error('Choose a partner.');
    const { assignment } = await api('/assignments', {
      method: 'POST',
      body: {
        ...readTerms(form),
        employeeId: form.employeeId,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    });
    router.push(`/work/${assignment._id}`);
  }

  return (
    <>
      <div>
        <h1 className="flex items-center gap-2 text-3xl font-bold tracking-tight">
          Assign work
          <InfoTip>
            Set the finish date agreed in the meeting. The partner then signs.
          </InfoTip>
        </h1>
      </div>
      <Card>
        <CardContent>
          <Form onSubmit={create} submitLabel="Send to partner" success="Work sent">
            <Field
              label="Who will do it?"
              name="employeeId"
              options={data.people.map((p) => [p.id, `${p.name} (${p.email})`])}
            />
            <TermsFields />
          </Form>
        </CardContent>
      </Card>
    </>
  );
}
