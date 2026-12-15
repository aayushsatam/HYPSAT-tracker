# Demo and decision guide

## Start

```sh
npm install     # first time only
npm run demo    # then open http://localhost:5173
```

No database, `.env`, API key or email account is needed. The data is temporary:
stop with Ctrl+C and run it again for a fresh start. The first run may download
Nothing extra is downloaded (the database runs inside the app). Ports 4000 and 5173
must be free.

**The report text in the demo is not AI.** A fixed template
(`offline-demo-template`) fills it in so you can try the workflow.

The sign-in page has one-click buttons for each demo person. To type it instead,
all accounts use the password `demo-password`.

## Two separate sections

Open <http://localhost:5173> and choose **Boss section** or **Employee
section** (`/boss` and `/employee`). Each has its own sign-in, so both can be
open in two tabs of the same browser. A private window is no longer needed.

## Assigned work (start here)

Sign in with the **Boss** and **Employee** buttons.

To have both signed in at once, use a normal window for one and a **private
(incognito) window** for the other. Tabs in the same window share one sign-in.

1. **Boss:** press _Assign work_, choose Mia, describe the task and what counts
   as done.
2. **Employee:** open it, pick your own finish date, tick your promise and sign.
   (Or press _I cannot accept this_ and say why.)
3. **Boss:** press _Approve_. The promise is now locked.
4. **Employee:** press _Submit work_. **Boss:** approve it or send it back.
5. **Late work:** the sample _Run the vibration test_ is overdue. The boss sends
   a late notice; the employee replies. Both stay in the history.
6. Press _Download signed document (PDF)_. It is available as soon as the employee
   signs, and shows the dates assigned, signed, promised and approved.

## Points, meetings and messages

- **Points:** the boss picks Easy, Medium or Hard when assigning. Open
  _Points_ to see totals by month, quarter, year or all time. The sample _Order
  spare propellers_ task already has points. Rules are in
  `server/src/services/points.js`.
- **Meetings:** as Boss, open _Meetings_, then _Schedule meeting_, and paste a
  Zoom, Meet or Teams link. Weekly is the default. The sample meeting uses a fake
  link. Reminders are due 24 hours and 1 hour before (checked every 5 minutes, so
  they only go while the server is running).
- **WhatsApp and email:** each person adds their own number and consent under
  _My details and password_. The demo never sends real messages; its terminal shows
  what would be sent. For real use, set `SMTP_*`, `WHATSAPP_API_URL` and
  `WHATSAPP_API_TOKEN` in `server/.env`, and adjust
  `server/src/services/whatsapp.js` to your provider's request format.
  How lateness works: work is late if it is not submitted by the end of the signed
  date, in the time zone of the boss who assigned it. The boss's review time does
  not count. Unsigned work is never called late. If the boss sends work back, the
  signed date stays. A new date or a changed task needs a new signature, and older
  promises stay on record.

Boss permission is separate from project roles. An admin grants it under
_Access_. A boss can choose any registered user as the employee, and only that
boss, that employee and admins can see the record.

Not included: email delivery without an SMTP server, automatic late notices, and
password re-entry at signing. A signature here shows what the signed-in account
did; ask an HR or legal expert before relying on it for discipline or disputes.

## Finding your way

It works like a team chat app:

- **Sidebar:** Home, My tasks and one `#channel` per project. A red number means
  something is waiting for you.
- **A project has four tabs:** _Updates_ (chat and everything that happened),
  _Tasks_, _Meetings_ and _About_ (agreement, signatures, team).
- **Assign task** (top right of an active project): what, who and by when.
- **How it works** explains the whole process on one page.

| Account            | Who they are                              |
| ------------------ | ----------------------------------------- |
| `boss@demo.test`   | Boss: assigns work and manages projects   |
| `member@demo.test` | Employee: estimates, signs, does the work |

The sign-in page has buttons for these two. An `admin@demo.test` account (same
password, type it in) only decides who is a boss, on the _Access_ page. There is
no viewer role.

## Projects walkthrough (optional)

1. **Boss:** open `# Survey drone payload`, send a message, then use _Assign
   task_.
2. **Employee:** open _Project tasks_ and change that task to _Done_.
3. **Employee:** in the drone project open _Meetings_, _Week 2_, _Report_. There
   is no report, because drafts are hidden.
4. **Boss:** on _Project to-dos_, press _Review_, then _Publish report_.
5. **Employee:** on _Project to-dos_, press _Sign_ for the flight log project. It
   locks and weekly meetings appear.
6. **Boss:** on that project's _About_ tab, press _Change signed text_. Everyone
   must sign again.

New minutes only open after a meeting's start time. To try that, the lead can
reschedule a meeting a few minutes ahead (the _Settings_ tab).

## What the work is

| Step     | What happens                                          | Main code (`server/src`)                 |
| -------- | ----------------------------------------------------- | ---------------------------------------- |
| Accounts | Login cookie, global and per-project roles            | `middleware/auth.js`                     |
| Projects | Draft → pending signatures → active → completed       | `services/projects.js`, `projectLock.js` |
| Signing  | SHA-256 of the content, locks on the last signature   | `services/signing.js`                    |
| Meetings | Weekly until the deadline, `missed` if no minutes     | `services/meetings.js`                   |
| Weekly   | Check-ins and tasks; open tasks carry over            | `services/actions.js`                    |
| Reports  | Code computes numbers, the LLM writes, lead publishes | `services/reportInput.js`, `reports.js`  |
| Minutes  | Locked on submit, corrected by addenda                | `services/minutes.js`                    |
| Extras   | PDFs, email reminders, rate limits, audit log         | `services/pdf.js`, `notifications.js`    |

The screens (Next.js and shadcn/ui) are in `client/app` and `client/components`.
The wording for statuses and roles is in `client/lib/labels.js`, and the Home
to-do list is in `client/lib/todos.js`.

The channel feed is built by `services/feed.js`; chat messages are in
`routes/feed.js`. Chat is basic: no editing, deleting, direct messages, file
uploads or mentions, and new messages appear within about 10 seconds.

## Decide: keep or change

These were chosen for you. The first seven were suggested defaults that you
accepted with "ok"; confirm they match how your team works.

| #   | Current behaviour                                                                                                   | Change it in                                 |
| --- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| 1   | Anyone can register. An admin grants project creation. The creator becomes lead and must sign.                      | `routes/auth.js`, `services/projects.js`     |
| 2   | Admins can view every project but cannot sign or edit unless they are members. They do not see drafts.              | `middleware/auth.js`                         |
| 3   | An amendment keeps past meetings, drops future ones and rebuilds them after re-signing. Signed versions are kept.   | `services/lifecycle.js`, `meetings.js`       |
| 4   | After sign-off, title, deadline and members change only by amendment. The Agreement and Team tabs do this.          | `services/signing.js`, `components/team.jsx` |
| 5   | The lead assigns a scribe per meeting.                                                                              | `routes/meetings.js`                         |
| 6   | One time zone per project. A meeting on the deadline day counts. A daylight-saving change can shift the local hour. | `services/meetings.js`                       |
| 7   | `missed` after 48 hours without minutes (late minutes are still accepted). The lead marks the project completed.    | `MISSED_AFTER_MS` in `services/meetings.js`  |

Other choices made while building:

| Current behaviour                                                                                       | Change it in                |
| ------------------------------------------------------------------------------------------------------- | --------------------------- |
| Meetings start at the time of day of the last signature.                                                | `weeklyDates`               |
| The draft report is made 24h ahead. Later check-ins need _Regenerate_, which replaces the lead's edits. | `services/reports.js`       |
| Meeting and check-in reminders go 48h ahead; signature reminders daily.                                 | `services/notifications.js` |
| All project members can read check-ins and tasks, even before the report is published.                  | `routes/meetings.js`        |
| The report editor covers summary, status and lists, not member highlights.                              | `components/report.jsx`     |
| The minutes form adds one new task at a time (the API accepts up to 50).                                | `components/minutes.jsx`    |
| Model is `claude-sonnet-5`, as in `build.md`. Set `LLM_MODEL` to change it.                             | `server/.env`               |
| The theme is light with a blue main colour.                                                             | `client/app/globals.css`    |

## Before real use

- [ ] Run with a real `LLM_API_KEY` and read several reports. Only a mock and
      the offline template have been tried. Schema checks cannot prove the text
      is true, so the lead's review matters.
- [ ] Set up real SMTP and send test reminders. No real email has been sent.
- [ ] Use a persistent PostgreSQL database (Supabase) with backups.
- [ ] Run the API and the Next.js app (`npm run build -w client`, then
      `npm run start -w client`) behind HTTPS. Set `API_URL` when building the
      client, `NODE_ENV=production` and `CLIENT_ORIGIN` for the API, and Express
      `trust proxy` (all browser requests reach the API through a proxy, so rate
      limits and signature IPs depend on it).
- [ ] Run one server instance, or move the rate limit store to a shared one.
- [ ] There is no password reset or email verification: anyone can register with
      any address.
- [ ] PDFs support Latin text only. Add a Unicode font for other scripts.
- [ ] Check with a lawyer whether drawn or typed signatures with a hash meet
      your legal needs.
- [ ] Review the development-dependency warnings from `npm audit`.
