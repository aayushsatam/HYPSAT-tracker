# Put the app online with Vercel (to show your boss)

This publishes a **demo with sample data** on a public address. Do not enter real
employee details until the "Before real use" list in `DEMO.md` is done.

## Quick way

Do part 1 below (create the Supabase database), then run this **in your own
terminal** and answer its questions:

```powershell
npm run deploy:vercel
```

It signs you in to Vercel, links the project, adds sample data, saves the
settings and publishes. Parts 2 and 3 are the same steps by hand.

## What works online, and what does not

| Works                                              | Does not work (or not yet)                                                                          |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Boss and employee sections, both signed in at once | **WhatsApp through OpenWA**: it runs on your computer, which Vercel cannot reach                    |
| Assigning work, signing, approval, late notices    | **On-time meeting reminders**: Vercel runs scheduled jobs on a timer you configure, once a day here |
| Signed PDF download, appraisal points              | AI report text (the demo uses a template)                                                           |
| Meetings with a pasted link and Join button        | Real email and Zoom, until you add their settings in Vercel                                         |

## 1. Create an online database (Supabase)

Vercel cannot use the database on your computer.

1. Sign up at <https://supabase.com> and create a project. Keep the database
   password you choose.
2. **Connect → Session pooler:** copy the connection string and put your password
   in place of `[YOUR-PASSWORD]`. Symbols such as `@` or `#` must be percent-encoded.
   It looks like
   `postgresql://postgres.PROJECT:PASSWORD@aws-1-REGION.pooler.supabase.com:5432/postgres`
3. Put it in `server/.env` as `DATABASE_URL=` and create the tables once:
   `npm run db:migrate -w server`

This string is a secret. Do not paste it into chats or commit it.

## 2. Add the sample data

In PowerShell, in the project folder (the values stay in this window only):

```powershell
$env:DATABASE_URL = Read-Host "Paste the Supabase connection string"
$env:DEMO_PASSWORD = Read-Host "Choose a demo password (12+ characters)"
npm run seed:online
Remove-Item Env:DATABASE_URL, Env:DEMO_PASSWORD
```

It refuses to run on a database that already has accounts, and it never sends
messages. Sample accounts: `boss@demo.test` (Boss section) and
`member@demo.test` (Employee section), both with your demo password.

## 3. Deploy

```powershell
npx vercel login
npx vercel link
```

In the Vercel dashboard open the new project, then **Settings**:

- **General → Root Directory:** `client`, and keep **Include source files
  outside of the Root Directory** turned on (the API is in `server/`).
- **Framework Preset:** Next.js.
- **Environment Variables** (Production):

| Name            | Value                                                                              |
| --------------- | ---------------------------------------------------------------------------------- |
| `DATABASE_URL`  | the Supabase connection string                                                     |
| `JWT_SECRET`    | a new random value, 32+ characters (see below)                                     |
| `CRON_SECRET`   | another random value, 32+ characters                                               |
| `CLIENT_ORIGIN` | your site address, for example `https://your-app.vercel.app` (no slash at the end) |
| `LLM_OFFLINE`   | `1` (template report text, no AI account needed)                                   |

To make a random value:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Then deploy:

```powershell
npx vercel --prod
```

`.vercelignore` keeps `server/.env` and your saved local data from being
uploaded. Do not remove those lines.

If sign-in says **Cross-origin request refused**, `CLIENT_ORIGIN` does not
exactly match the address in the browser. Fix it and deploy again. Preview
addresses differ from the production one, so use the production address.

## 4. Show your boss

- Home page: choose **Boss section** or **Employee section**.
- `https://your-app.vercel.app/boss` and `/employee` can be open in two tabs of
  the same browser. Each keeps its own sign-in.
- Suggested order: boss assigns work → employee signs → boss approves → boss
  downloads the PDF → employee submits → boss approves → open **Points**.

Anyone who knows the demo password can sign in, so share it only with people who
should see the demo, and delete the project or database afterwards. Public
sign-up is off on Vercel (`ALLOW_SIGNUP` is not set).

## Later, for real use

- **WhatsApp:** host OpenWA on an always-on server with HTTPS, or use Meta's
  official WhatsApp Cloud API.
- **Reminders:** call `/api/cron` every 5 minutes with the header
  `Authorization: Bearer <CRON_SECRET>`, from a scheduler you trust or a plan
  that allows frequent Vercel cron jobs. Check your plan's current limits.
- An always-on server host may suit this app better than Vercel.

## WhatsApp from the online app (relay)

Vercel cannot reach OpenWA on your computer, so the online app **queues**
messages in the database and a relay on your computer sends them. Your computer
only makes outgoing connections; nothing on it is opened to the internet.

1. In Vercel set `WHATSAPP_MODE` to `relay` and publish again. The OpenWA address,
   key and session ID stay only in `server/.env` on your computer.
2. Start Docker Desktop and OpenWA, check the session is `ready`.
3. Double-click `start-whatsapp.cmd` and keep the window open. The first time it
   asks for the online database address, username and password. Windows then
   keeps them encrypted for your account, outside this folder. To remove them:
   `npm run relay -- --forget`.

**Who gets messages** is decided in the Boss section: only people with WhatsApp
ticked, checked again at the moment of sending. Anyone who can sign in as a boss
can therefore send messages from your WhatsApp number, so protect that password.

The Boss section's Employees page shows whether the laptop is connected and what
happened to recent messages. Messages wait while the laptop or WhatsApp is off,
and are dropped after 6 hours. "Sent" means OpenWA accepted the message; it does
not prove it arrived. Supabase allows connections from your computer by default.

While it runs, the same window also keeps PDF copies in `DesktopTravoinspire_records`
(one folder per employee: signed documents and a dated task sheet) and writes the
online database size to `database-size.txt` there. These files contain names and
signatures, so keep the folder private.
