// Plain-English view of an assignment for the person looking at it.
import { formatDay } from './labels';

export const DIFFICULTY = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
export const POINT_RESULT = {
  early: { label: 'Early', tone: 'good' },
  on_time: { label: 'On time', tone: 'info' },
  late: { label: 'Late', tone: 'bad' },
};

export const today = () => new Date().toLocaleDateString('en-CA');

export const agreementOf = (a) =>
  a.agreements.find((g) => g.version === a.activeVersion) ?? null;

export const isLate = (a) => a.overdue || a.submittedLate;

const unanswered = (a) => a.notices.some((n) => !n.repliedAt);

// "declined" and "awaiting_approval" exist only on older records.
const UNSIGNED = ['awaiting_estimate', 'declined', 'awaiting_approval'];
export const needsSignature = (a) => UNSIGNED.includes(a.status);
/** Signing is possible only while the finish date has not passed. */
export const canSign = (a) => Boolean(a.neededBy) && a.neededBy >= today();

/** What this person has to do now, or null if they are not the one to act. */
export function myAction(a) {
  if (a.myRole === 'employee') {
    if (unanswered(a)) return 'Reply to the late notice';
    if (needsSignature(a) && canSign(a)) return 'Read and sign the task';
    if (a.overdue) return 'Finish and submit the work, which is late';
  }
  if (a.myRole === 'boss') {
    if (needsSignature(a) && !canSign(a)) return 'Set a new finish date';
    if (a.status === 'submitted') return 'Review the finished work';
    const agreed = agreementOf(a)?.dueDate;
    if (a.overdue && !a.notices.some((n) => n.dueDate === agreed)) {
      return 'Send a late notice';
    }
  }
  return null;
}

export function workStatus(a) {
  if (a.overdue) return { label: 'Overdue', tone: 'bad' };
  if (a.status === 'submitted' && a.submittedLate) {
    return { label: 'Submitted late, waiting for review', tone: 'warn' };
  }
  if (a.status === 'completed') {
    return a.submittedLate
      ? { label: 'Completed late', tone: 'warn' }
      : { label: 'Completed on time', tone: 'good' };
  }
  if (needsSignature(a)) return { label: 'Waiting for signature', tone: 'warn' };
  return {
    in_progress: { label: 'In progress', tone: 'info' },
    submitted: { label: 'Waiting for review', tone: 'info' },
    cancelled: { label: 'Cancelled', tone: 'neutral' },
  }[a.status];
}

export function dateLine(a) {
  const agreed = agreementOf(a);
  if (agreed) {
    const signedOn = new Date(agreed.signedAt).toLocaleDateString(undefined, {
      dateStyle: 'medium',
    });
    return `Finish by ${formatDay(agreed.dueDate)} · signed ${signedOn}`;
  }
  return a.neededBy
    ? `Finish by ${formatDay(a.neededBy)} · not signed yet`
    : 'No finish date yet';
}

/** Who the work is waiting on, for someone with nothing to do. */
export function waitingText(a) {
  if (a.status === 'submitted') return `Waiting for ${a.bossName}.`;
  if (needsSignature(a) && !canSign(a)) {
    return `Waiting for ${a.bossName} to set a new finish date.`;
  }
  return `Waiting for ${a.employeeName}.`;
}

export const STEPS = ['Assigned', 'Signed', 'Submitted', 'Completed'];

export const stepOf = (status) =>
  ({
    awaiting_estimate: 1,
    declined: 1,
    awaiting_approval: 1,
    in_progress: 2,
    submitted: 3,
    completed: 4,
  })[status];
