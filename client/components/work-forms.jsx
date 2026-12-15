'use client';

import { useRef, useState } from 'react';
import { Field, Form } from '@/components/shared';
import { DrawArea } from '@/components/signing';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/lib/auth';
import { formatDay } from '@/lib/labels';
import { DIFFICULTY, today } from '@/lib/work';

const POINTS = { easy: 10, medium: 20, hard: 30 };

/** What the admin writes about a piece of work. */
export function TermsFields({ values = {} }) {
  return (
    <>
      <Field label="Task" name="title" defaultValue={values.title} required />
      <Field
        label="Details (optional)"
        name="details"
        multiline
        rows={3}
        defaultValue={values.details}
      />
      <Field
        label="What counts as done?"
        name="doneMeans"
        multiline
        rows={2}
        hint="Be exact. This is what the work is checked against."
        defaultValue={values.doneMeans}
        required
      />
      <Field
        label="How hard is it?"
        name="difficulty"
        defaultValue={values.difficulty ?? 'medium'}
        options={Object.entries(DIFFICULTY).map(([key, label]) => [
          key,
          `${label} (${POINTS[key]} points)`,
        ])}
        hint="Decides the appraisal points. The partner signs it too."
      />
      <Field
        label="Finish date (deadline)"
        name="neededBy"
        type="date"
        min={today()}
        hint="The date agreed in the meeting. The partner signs it."
        required
        defaultValue={values.neededBy ?? ''}
      />
    </>
  );
}

export const readTerms = (form) => ({
  title: form.title,
  details: form.details,
  doneMeans: form.doneMeans,
  difficulty: form.difficulty,
  neededBy: form.neededBy,
});

/** The partner's signature. Signing starts the work. */
export function SignForm({ work, onSend }) {
  const { user } = useAuth();
  const [type, setType] = useState('typed');
  const [agreed, setAgreed] = useState(false);
  const pad = useRef(null);

  async function submit(form) {
    if (type === 'drawn' && pad.current.isEmpty()) {
      throw new Error('Draw your signature first.');
    }
    if (!agreed) throw new Error('Tick the box to confirm your promise.');
    await onSend({
      note: form.note,
      termsHash: work.termsHash,
      signatureType: type,
      signature: type === 'drawn' ? pad.current.toDataURL('image/png') : form.name,
      agreed: true,
    });
  }

  return (
    <Form onSubmit={submit} submitLabel="Sign" success="Signed">
      <Field
        label="Note (optional)"
        name="note"
        multiline
        rows={2}
        hint="Raise problems now. This is saved with your signature."
      />
      <label className="flex items-start gap-2 rounded-lg bg-brand-3/10 ring-1 ring-brand-4/25 p-3 text-sm">
        <Checkbox
          checked={agreed}
          onCheckedChange={(value) => setAgreed(value === true)}
        />
        <span>
          <strong>My promise:</strong> I, {user.name}, will finish &quot;{work.title}
          &quot; by {formatDay(work.neededBy)}. I understand this is saved with my
          signature.
        </span>
      </label>
      <Tabs value={type} onValueChange={setType}>
        <TabsList>
          <TabsTrigger value="typed">Type my name</TabsTrigger>
          <TabsTrigger value="drawn">Draw</TabsTrigger>
        </TabsList>
        <TabsContent value="typed">
          <Field label="Signature (your full name)" name="name" required />
        </TabsContent>
        <TabsContent value="drawn">
          <DrawArea padRef={pad} />
        </TabsContent>
      </Tabs>
    </Form>
  );
}
