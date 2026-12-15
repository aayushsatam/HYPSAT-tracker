# Build Plan — Role-Based Project Tracking App

Build this phase by phase, in order, in this terminal/session. After each phase:
run the tests, summarize what was built and any decisions made, and STOP for
review before starting the next phase. Do not jump ahead.

Paste the "Master prompt" section into Claude Code first (or keep this file as
CLAUDE.md-equivalent context). Then feed one "Phase N" block at a time.

---

## Master prompt (paste first)

```
You are building a role-based project tracking app. Read this fully, then wait
for my phase instructions. Build ONE phase at a time. After each phase: run
the tests, summarize what you built and any decisions you made, and stop for
my review. Do not start the next phase on your own.

## Product
1. A Lead creates a project with a title, description and final deadline.
2. Required people sign it. When all have signed, the project locks and the
   signed version is saved.
3. Weekly meetings start 7 days after the last signature and repeat every 7
   days until the deadline.
4. Before each meeting, members submit a check-in. An LLM generates a
   progress report from structured data. The Lead reviews and publishes it,
   and the Boss/Approver reads it in the meeting.
5. After each meeting, written minutes are submitted and locked.

## Stack
- Backend: Node.js, Express, MongoDB with Mongoose, JWT auth (httpOnly
  cookie), zod for validation, node-cron, pdfkit, nodemailer
- Frontend: React with Vite, React Router, Tailwind, signature_pad
- LLM: Anthropic Claude. Provider is configured by env vars (LLM_API_KEY,
  LLM_MODEL, default LLM_MODEL=claude-sonnet-5). Wrap it behind a single
  `llmClient.js` so the provider/model can be swapped without touching
  callers.
- Tests: Jest + Supertest for backend. Use mongodb-memory-server.

## Roles
Global: admin, user. Per-project (ProjectMember.projectRole): lead, member,
approver, viewer.
- Only admin/lead create projects. Only lead edits a project, and only in
  draft.
- lead, member and approver can sign if mustSign is true.
- Only lead schedules meetings and generates/publishes reports.
- Members submit their own check-ins. Only the assigned scribe or lead
  submits minutes.
- Everyone on the project can view published reports. Viewers are
  read-only.

## Rules that must never be broken
- ALL authorization is enforced in backend middleware (`requireAuth`,
  `requireGlobalRole`, `requireProjectRole`). The frontend only hides UI.
- Never expose the LLM key to the frontend. LLM calls happen in the backend
  only.
- Signed content is immutable. Changes require an amendment that
  invalidates old signatures and is re-signed.
- Compute all numbers (completion %, days left, overdue count) in plain
  code. The LLM only writes narrative from provided data.
- LLM output must be JSON validated against a zod schema before saving. On
  invalid output, retry by re-sending the prompt WITH the validation error
  appended, max 2 retries total.
- A report is invisible to the Boss/Approver until the lead publishes it.
- Secrets live in .env, never committed. Provide .env.example.
- Any state transition that depends on counting or checking related
  documents (e.g. "is this the last signature", "has this meeting already
  been marked missed") must be done with an atomic Mongoose operation
  (findOneAndUpdate with a guard condition) or a transaction — never
  "read count, then decide, then write" as separate steps.
- Cron jobs (missed-meeting sweep, pre-meeting report generation) must be
  idempotent: re-running them against already-processed records must be a
  no-op, not a duplicate side effect.

## Folder structure
/server (src/models, routes, controllers, middleware, services, jobs, tests)
/client (src/pages, components, api, context)

Confirm you understand, list any ambiguities as questions, and wait.
```

---

## Phase 0: Scaffold
```
Phase 0: Set up the monorepo with /server and /client, ESLint/Prettier,
.env.example, Mongo connection, health route, Jest setup, and a README with
run instructions. Done when: `npm test` passes and both apps start.
```

## Phase 1: Auth and RBAC core
```
Phase 1: Implement User model, register/login/logout/me, password hashing,
JWT in httpOnly cookie, and the middleware requireAuth / requireGlobalRole /
requireProjectRole. Add a seed script for one admin. Basic React login page
and protected routes. Tests: unauthorized, wrong role, and correct role
cases for each middleware. Done when: role tests pass.
```

## Phase 2: Projects and members
```
Phase 2: Project and ProjectMember models. Project status machine: draft ->
pending_signatures -> active -> completed. CRUD for projects, add/remove
members with projectRole and mustSign. Editing is only allowed in draft.
React pages: project list, create form, project detail with a members
panel. Tests: permissions and invalid status transitions.
```

## Phase 3: Signatures and locking
```
Phase 3: Lead requests sign-off, which sets status to pending_signatures and
computes a SHA-256 hash of the canonical description+deadline+member list.
Signature model stores userId, signature (drawn image or typed name),
signedAt, IP, documentHash. Each required signer signs once. When the last
signature lands, status becomes active and content locks — use an atomic
findOneAndUpdate guarded on remaining-signer count, not a read-then-write.
Any edit or amendment invalidates signatures and returns the project to
pending_signatures. Add a signing UI with signature_pad. Tests: hash
mismatch, double signing, concurrent last-signature race, lock after final
signature, amendment flow.
```

## Phase 4: Meeting scheduler
```
Phase 4: Meeting model. On the final signature, generate weekly meetings
starting signedAt + 7 days until the deadline (store weekNumber). Lead can
reschedule or cancel. node-cron job marks past meetings with no minutes as
`missed`, idempotently (safe to re-run). Meetings calendar/list UI. Tests:
date generation edge cases (deadline mid-week, deadline < 7 days after
signing), cron re-run does not double-process.
```

## Phase 5: Check-ins and action items
```
Phase 5: WeeklyCheckin (done, blocked, next) per member per meeting, and
ActionItem (assignee, dueDate, status: not_started/in_progress/blocked/done,
carriedFromMeetingId). Unfinished action items carry over to the next
meeting automatically. Check-in form and action item board UI. Tests: only
the member can submit their own check-in, and carry-over works.
```

## Phase 6: Metrics aggregation
```
Phase 6: Write a pure function service `buildReportInput(meetingId)` that
returns structured JSON: project info, days left, items done/total, overdue
items, members who missed check-ins, last week's items, this week's
check-ins. No LLM here. Unit test it thoroughly with fixtures.
```

## Phase 7: LLM progress report
```
Phase 7: MeetingReport model (generatedJson, model, promptVersion, status
draft/published, editedBy). Service that sends buildReportInput() to the LLM
via llmClient.js with a strict system prompt: use only provided data, write
"no update submitted" for missing data, return JSON only. Schema: summary,
status (on_track/at_risk/off_track), achievements[], blockers[], risks[],
memberHighlights[], suggestedAgenda[]. Validate with zod; on failure, retry
by re-sending the prompt with the validation error appended, max 2 retries
total. Cron generates a draft 24h before each meeting (idempotent — skip if
a draft already exists for that meeting), and the lead can also trigger it
manually. Lead can edit the draft, then publish. Approvers see only
published reports. UI: report view with a "Source data" toggle. Tests: mock
the LLM, test invalid JSON retry, and test that approvers cannot see
drafts.
```

## Phase 8: Minutes
```
Phase 8: MeetingMinutes (content, decisions, actionItems, writtenBy,
submittedAt, locked). Only the assigned scribe or lead submits. After
submission it is locked, and corrections are made through addenda that keep
the original. New action items from minutes feed Phase 5. Tests for lock
and addendum.
```

## Phase 9: Export, notifications, hardening
```
Phase 9: Generate a PDF of the signed project (signatures, timestamps, hash)
and a PDF of each published report + minutes. Email reminders via
nodemailer for pending signatures, upcoming meetings and missing check-ins.
Add rate limiting, helmet, input sanitization, and an audit log of key
actions (sign, publish, lock). Final README and a full-flow integration
test.
```

---

## Running notes
- Commit after every phase so a bad phase can be rolled back without losing
  earlier work.
- If a phase is too big, say "split this phase into two and do the first
  half." Phases 3 and 7 carry the most risk (concurrency, LLM contract).
- Use plan mode for Phases 3 and 7 before writing code.
- LLM provider defaults to Anthropic Claude (claude-sonnet-5). Change
  LLM_MODEL in .env.example if a different provider/model is wanted —
  llmClient.js should be the only place that needs to change.
