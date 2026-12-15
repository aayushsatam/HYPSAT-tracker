'use client';

import { useEffect, useRef, useState } from 'react';
import SignaturePad from 'signature_pad';
import { ErrorNote, Field, Form, Status, useLoad } from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime } from '@/lib/labels';

export function DrawArea({ padRef }) {
  const canvas = useRef(null);
  useEffect(() => {
    // Match the drawing surface to its on-screen size so strokes follow the pointer.
    const element = canvas.current;
    element.width = element.offsetWidth || 500;
    element.height = element.offsetHeight || 160;
    const pad = new SignaturePad(element);
    padRef.current = pad;
    return () => pad.off();
  }, [padRef]);
  return (
    <div className="space-y-2">
      <canvas
        ref={canvas}
        width={500}
        height={160}
        aria-label="Draw your signature here"
        className="h-40 w-full max-w-[500px] touch-none rounded-lg border-2 border-dashed bg-white"
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => padRef.current.clear()}
      >
        Clear
      </Button>
    </div>
  );
}

export function SignCard({ project, onSigned }) {
  const [type, setType] = useState('drawn');
  const pad = useRef(null);

  async function submit({ name }) {
    if (type === 'drawn' && pad.current.isEmpty()) {
      throw new Error('Draw your signature first.');
    }
    await api(`/projects/${project._id}/signatures`, {
      method: 'POST',
      body: {
        type,
        signature: type === 'drawn' ? pad.current.toDataURL('image/png') : name,
        // The hash of the text on screen: the server rejects it if it changed.
        documentHash: project.documentHash,
      },
    });
    await onSigned();
  }

  return (
    <Card className="border-primary">
      <CardHeader>
        <CardTitle className="text-lg">Your signature is needed</CardTitle>
        <CardDescription>
          Read the project above first. Signing means you agree to it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Form onSubmit={submit} submitLabel="Sign project" success="Signed">
          <Tabs value={type} onValueChange={setType}>
            <TabsList>
              <TabsTrigger value="drawn">Draw</TabsTrigger>
              <TabsTrigger value="typed">Type my name</TabsTrigger>
            </TabsList>
            <TabsContent value="drawn">
              <DrawArea padRef={pad} />
            </TabsContent>
            <TabsContent value="typed">
              <Field label="Your full name" name="name" required />
            </TabsContent>
          </Tabs>
        </Form>
      </CardContent>
    </Card>
  );
}

export function SignatureList({ project, members }) {
  const { user } = useAuth();
  const { data, error } = useLoad(
    () => api(`/projects/${project._id}/signatures`),
    [project._id, project.revision, project.pendingSignerIds.length],
  );
  const signed = new Map(data?.signatures.map((s) => [s.userId?._id, s]));
  const required = members.filter((m) => m.mustSign);
  return (
    <Card>
      <CardHeader>
        <CardTitle>Who has signed</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <ErrorNote error={error} />
        {required.map((m) => {
          const signature = signed.get(m.userId);
          return (
            <div
              key={m.userId}
              className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-2 px-3 py-2"
            >
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-sm font-semibold">
                  {m.name}
                  {m.userId === user.id && (
                    <span className="ml-1.5 font-normal text-brand-6">(you)</span>
                  )}
                </span>
                {signature && (
                  <span className="block truncate text-xs text-brand-6">
                    {formatDateTime(signature.signedAt)}
                  </span>
                )}
              </span>
              <Status
                label={signature ? 'Signed' : 'Not yet'}
                tone={signature ? 'good' : 'warn'}
              />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
