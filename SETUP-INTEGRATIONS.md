# Connect WhatsApp, email and Zoom

All settings go in `server/.env` (already created, never committed). **Do not
share this file or paste keys into chats.** After changing it, restart the app.

## 1. WhatsApp (OpenWA)

> OpenWA is **unofficial**: it is not made or approved by WhatsApp. Your number
> can be restricted or banned. Use a spare number you can afford to lose, never
> your main personal or business number. For company use, consider Meta's
> official WhatsApp Cloud API instead.

OpenWA is in `Desktop\OpenWA` (release v0.32.1) and runs in Docker.

1. Start Docker Desktop, then in a terminal:
   ```powershell
   cd C:\Users\Miracle\Desktop\OpenWA
   docker compose -f docker-compose.dev.yml up -d
   ```
2. Show your OpenWA admin key (keep it private):
   ```powershell
   docker exec openwa-api cat /app/data/.api-key
   ```
3. Open <http://localhost:2785> and sign in with that key.
4. Create a session named `tracker`, start it, and scan the QR code with the
   **spare** phone: WhatsApp → Linked devices → Link a device. Wait until the
   session says `ready`.
5. Copy the session **ID** (not just its name) from the dashboard.
6. Recommended: in the dashboard, create a separate key with the **operator**
   role for this app, instead of using the admin key.
7. In `server/.env`:
   ```
   WHATSAPP_API_URL=http://127.0.0.1:2785
   WHATSAPP_API_TOKEN=<your operator key>
   WHATSAPP_SESSION_ID=<the session ID>
   ```
8. Test it (use your own number, with country code):
   ```powershell
   npm run send-test -- --whatsapp +91XXXXXXXXXX
   ```

To stop it: `docker compose -f docker-compose.dev.yml down` in the OpenWA folder.
To avoid bans, only message people who agreed, and keep volume low.

## 2. Email

Any SMTP service works. With Gmail:

1. Use a separate sending account if you can.
2. Turn on 2-Step Verification for it.
3. Create an **App password** at <https://myaccount.google.com/apppasswords>
   (your normal password will not work). Some work accounts disable this: ask
   your IT admin.
4. In `server/.env`:
   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_USER=yourname@gmail.com
   SMTP_PASS=<the 16-character app password, without spaces>
   MAIL_FROM=yourname@gmail.com
   ```
5. Test it: `npm run send-test -- --email yourname@gmail.com`

## 3. Zoom

Without this you can still paste any Zoom, Meet or Teams link. With it, a boss
can tick **Create the Zoom meeting for me**.

1. Sign in at <https://marketplace.zoom.us/>. Open **Developers** (or
   **Develop**), then **Build an app**, and choose **Server-to-Server OAuth
   app**. Your account needs permission to create one; on a company account, ask
   the Zoom admin.
2. Fill in the **Information** tab.
3. In **Scopes**, add permission to create, update and delete meetings:
   `meeting:write:meeting`, `meeting:update:meeting`, `meeting:delete:meeting`
   (choose the `:admin` versions if only those are offered).
4. **Activate** the app.
5. From **App credentials**, copy into `server/.env`:
   ```
   ZOOM_ACCOUNT_ID=
   ZOOM_CLIENT_ID=
   ZOOM_CLIENT_SECRET=
   ZOOM_USER=me
   ```
   If creating a meeting fails, set `ZOOM_USER` to the host's Zoom email.

Weekly meetings use one reusable Zoom link ("recurring, no fixed time"). This app
keeps the weekly time and sends reminders, so the meeting will not appear on a
fixed date in Zoom's own calendar. Check your Zoom plan's meeting time limit.
Every meeting is hosted by that one Zoom user, so overlapping meetings may not
work.

## 4. Run with real sending

```powershell
npm run demo         # safe: nothing real is sent or created
npm run demo:live    # uses your WhatsApp, email and Zoom settings
```

In live mode: the sample accounts end in `.test` and are never emailed. To
receive real messages, **create an account with your real email** on the sign-in
page, add your number under **My details and password**, then have the boss invite
that person. Live mode still uses a temporary database, so accounts and meetings
disappear on restart. **Zoom meetings created in live mode stay in your Zoom
account** unless you cancel them in the app first.

## 5. Add employees, and keep your data

```powershell
npm run app
```

Saved mode keeps accounts, work and meetings in `server/local-data`, adds no
sample data, and sends real messages using `server/.env`. Back up that folder
while the app is stopped. It holds personal data and a login secret: keep it
private.

1. The **first account you create becomes the boss** (and admin).
2. Open **Employees**, then **Add employee**: name, email, phone, and tick
   WhatsApp only if they agreed.
3. The employee gets a one-time link (72 hours) to set their own password. The
   boss sees the link only if nothing could deliver it.

**Limit:** the app runs only on this computer, so the link (`localhost`) opens
only here. Employees cannot use it from their own phone or laptop until the app
is hosted online with HTTPS.
