import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CHOOSABLE_ROLES, ROLES } from '@/lib/labels';

const STAGES = [
  [
    'Write the project',
    'The admin writes what will be done, sets a deadline and adds people.',
  ],
  [
    'Start the project',
    'The admin starts it. The team sees it in Work, and weekly meetings begin.',
  ],
  [
    'Weekly check-ins',
    'Before each meeting, members say what is done, blocked and next.',
  ],
  [
    'Progress report',
    'A draft is written 24 hours before the meeting. The admin checks it and publishes it.',
  ],
  [
    'Meeting and minutes',
    'The scribe or admin records what happened. Minutes are then locked.',
  ],
];

const WORK_STEPS = [
  'The admin assigns a task, says what counts as done and sets the finish date.',
  'The partner signs. The signature is saved and work starts.',
  'The partner adds updates. The task sheet PDF shows them for the next meeting.',
  'The partner submits the work. The admin approves it or sends it back.',
  'If it is late, the admin sends a notice and the partner replies. All of it is saved.',
];

export default function Help() {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Assigned work</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            {WORK_STEPS.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">A project from start to finish</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="space-y-4">
            {STAGES.map(([title, text], i) => (
              <li key={title} className="flex gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {i + 1}
                </span>
                <div>
                  <p className="font-medium">{title}</p>
                  <p className="text-sm text-muted-foreground">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-sm text-muted-foreground">
            Steps 3 to 5 repeat every week until the deadline. Changing a running project
            plans its future meetings again.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Who does what</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="space-y-2 text-sm">
            {CHOOSABLE_ROLES.map((key) => ROLES[key])
              .reverse()
              .map((role) => (
                <div key={role.label} className="flex gap-3">
                  <dt className="w-24 shrink-0 font-semibold">{role.label}</dt>
                  <dd>{role.help}</dd>
                </div>
              ))}
          </dl>
        </CardContent>
      </Card>
    </>
  );
}
