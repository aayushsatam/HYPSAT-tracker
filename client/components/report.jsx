'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import {
  Confirm,
  Field,
  Form,
  Loading,
  Status,
  splitLines,
  useAction,
} from '@/components/shared';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { api, fileUrl } from '@/lib/api';
import { HEALTH } from '@/lib/labels';

const LISTS = [
  ['achievements', 'Done well'],
  ['blockers', 'Blocked'],
  ['risks', 'Risks'],
  ['suggestedAgenda', 'Talk about in the meeting'],
];

/** Headline numbers. They come from the source data computed by the server. */
function Numbers({ input }) {
  const totals = input.actionItemTotals;
  const stats = [
    [`${totals.done} of ${totals.total}`, 'tasks done'],
    [totals.overdueCount, 'overdue'],
    [input.daysLeft, 'days left'],
    [input.missedCheckins.length, 'check-ins missing'],
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map(([value, label]) => (
          <div key={label} className="rounded-2xl border border-line bg-surface-2 p-3">
            <p className="text-xl font-bold">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
          </div>
        ))}
      </div>
      <Progress value={totals.completionPercent} aria-label="Tasks completed" />
    </div>
  );
}

function Body({ content }) {
  return (
    <div className="space-y-4">
      <p className="leading-relaxed">{content.summary}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {LISTS.map(([key, label]) => (
          <div key={key} className="rounded-2xl border border-line bg-surface-2 p-3">
            <h3 className="mb-1 font-semibold">{label}</h3>
            {content[key].length ? (
              <ul className="list-disc space-y-1 pl-5 text-sm">
                {content[key].map((text, i) => (
                  <li key={i}>{text}</li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">Nothing listed</p>
            )}
          </div>
        ))}
      </div>
      <div>
        <h3 className="mb-1 font-semibold">Person by person</h3>
        <ul className="space-y-1 text-sm">
          {content.memberHighlights.map((h, i) => (
            <li key={i}>
              <strong>{h.member}:</strong> {h.highlight}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Editor({ content, onSave }) {
  return (
    <Form
      onSubmit={(form) =>
        onSave({
          ...content,
          summary: form.summary,
          status: form.status,
          ...Object.fromEntries(LISTS.map(([key]) => [key, splitLines(form[key])])),
        })
      }
      submitLabel="Save draft"
      success="Draft saved"
    >
      <Field
        label="Summary"
        name="summary"
        multiline
        rows={4}
        defaultValue={content.summary}
      />
      <Field
        label="Overall status"
        name="status"
        defaultValue={content.status}
        options={Object.entries(HEALTH).map(([value, h]) => [value, h.label])}
      />
      {LISTS.map(([key, label]) => (
        <Field
          key={key}
          label={`${label} (one per line)`}
          name={key}
          multiline
          rows={3}
          defaultValue={content[key].join('\n')}
        />
      ))}
    </Form>
  );
}

export function ReportPanel({ base, report, isLead, canGenerate, onChange }) {
  const url = `${base}/report`;
  const action = useAction();
  const [view, setView] = useState('report');

  const run = (path, success) =>
    action.run(async () => {
      await api(`${url}/${path}`, { method: 'POST' });
      setView('report');
      await onChange();
    }, success);

  if (report === undefined) return <Loading />;

  const generate = canGenerate && (
    <Button
      variant={report ? 'outline' : 'default'}
      disabled={action.busy}
      onClick={() => run('generate', 'Draft ready')}
    >
      {action.busy ? 'Working…' : report ? 'Write again' : 'Write draft now'}
    </Button>
  );

  if (!report) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>No report yet</CardTitle>
          <CardDescription>
            {isLead
              ? 'A draft is written automatically 24 hours before the meeting.'
              : 'You will see the report here once the admin publishes it.'}
          </CardDescription>
        </CardHeader>
        {isLead && <CardContent>{generate}</CardContent>}
      </Card>
    );
  }

  const isDraft = report.status === 'draft';
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Progress report
          <Status {...HEALTH[report.generatedJson.status]} />
          <Status
            label={isDraft ? 'Draft: only the admin can see it' : 'Published'}
            tone={isDraft ? 'warn' : 'good'}
          />
        </CardTitle>
        <CardDescription>
          Written by {report.model}
          {report.editedBy && ', then edited by the admin'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <Numbers input={report.inputJson} />
        {view === 'report' && <Body content={report.generatedJson} />}
        {view === 'source' && (
          <pre className="max-h-96 overflow-auto rounded-lg bg-surface-3 p-3 text-xs">
            {JSON.stringify(report.inputJson, null, 2)}
          </pre>
        )}
        {view === 'edit' && (
          <Editor
            content={report.generatedJson}
            onSave={async (body) => {
              await api(url, { method: 'PUT', body });
              setView('report');
              await onChange();
            }}
          />
        )}
        <div className="flex flex-wrap gap-2 border-t pt-4">
          {isLead && isDraft && (
            <>
              <Confirm
                trigger={<Button disabled={action.busy}>Publish report</Button>}
                title="Publish this report?"
                description="Everyone on the project will see it. It cannot be edited afterwards."
                confirmLabel="Publish"
                onConfirm={() => run('publish', 'Report published')}
              />
              <Button
                variant="outline"
                onClick={() => setView(view === 'edit' ? 'report' : 'edit')}
              >
                {view === 'edit' ? 'Stop editing' : 'Edit'}
              </Button>
              {generate}
            </>
          )}
          {!isDraft && (
            <Button asChild variant="outline">
              <a href={fileUrl(`${base}/pdf`)}>
                <Download /> Download PDF
              </a>
            </Button>
          )}
          <Button
            variant="ghost"
            onClick={() => setView(view === 'source' ? 'report' : 'source')}
          >
            {view === 'source' ? 'Back to report' : 'Show source data'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
