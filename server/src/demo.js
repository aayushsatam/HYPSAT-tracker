// `npm run demo`: a throwaway database, sample data, API and web app.
// Nothing is saved, no email is sent and no external service is called.
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');

// `npm run app` (--keep) keeps its data, adds no samples and sends for real.
const KEEP = process.argv.includes('--keep');
const DATA = path.join(__dirname, '..', 'local-data');

/** Keeps one login secret on this computer, so restarts do not sign people out. */
function savedSecret() {
  const file = path.join(DATA, 'login-secret');
  fs.mkdirSync(DATA, { recursive: true });
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return fs.readFileSync(file, 'utf8').trim();
}
// Set before config is loaded, and override anything in server/.env.
Object.assign(process.env, {
  NODE_ENV: 'development',
  DATABASE_URL: 'pglite:memory', // the demo opens its own database below
  PORT: '4000',
  CLIENT_ORIGIN: 'http://localhost:5173',
  JWT_SECRET: KEEP ? savedSecret() : randomBytes(32).toString('hex'),
  API_URL: 'http://127.0.0.1:4000',
  NEXT_TELEMETRY_DISABLED: '1',
});

// By default nothing real is sent or created. `npm run demo:live` uses the email,
// WhatsApp and Zoom settings in server/.env.
const LIVE = KEEP || process.argv.includes('--live');
if (!LIVE) {
  for (const key of [
    'SMTP_HOST',
    'WHATSAPP_API_URL',
    'WHATSAPP_API_TOKEN',
    'WHATSAPP_SESSION_ID',
    'ZOOM_ACCOUNT_ID',
    'ZOOM_CLIENT_ID',
    'ZOOM_CLIENT_SECRET',
  ]) {
    process.env[key] = '';
  }
  // An empty string is not a valid mode; unset it so the default applies.
  delete process.env.WHATSAPP_MODE;
}

const bcrypt = require('bcryptjs');
const { connectDb, disconnectDb } = require('./db');
const { createApp } = require('./app');
const { startJobs, runJobs } = require('./jobs');
const { seedDemo, PASSWORD, ACCOUNTS } = require('./demoData');

// Demo reports use a template; saved mode uses a real model key if provided.
if (!KEEP) process.env.LLM_OFFLINE = '1';

// A throwaway Postgres that runs inside this process. Saved mode keeps it in a folder.
const databaseUrl = () => {
  if (!KEEP) return 'pglite:memory';
  const dbPath = path.join(DATA, 'db');
  fs.mkdirSync(dbPath, { recursive: true });
  return `pglite:${dbPath}`;
};

async function main() {
  console.log(KEEP ? 'Opening your saved data...' : 'Starting a temporary database...');
  if (KEEP) process.env.FIRST_USER_IS_BOSS = '1';
  await connectDb(databaseUrl());
  if (!KEEP) await seedDemo(await bcrypt.hash(PASSWORD, 12));
  await runJobs(); // drafts the report for tomorrow's meeting

  const server = createApp({ rateLimits: KEEP }).listen(4000, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  startJobs();

  const client = path.join(__dirname, '..', '..', 'client');
  const next = require.resolve('next/dist/bin/next', { paths: [client] });
  const web = spawn(process.execPath, [next, 'dev', '-H', 'localhost', '-p', '5173'], {
    cwd: client,
    stdio: 'inherit',
    // Lets the sign-in page offer one-click demo accounts.
    env: { ...process.env, NEXT_PUBLIC_DEMO_PASSWORD: KEEP ? '' : PASSWORD },
  });

  console.log('\nDemo ready: open http://localhost:5173');
  if (LIVE)
    console.log('LIVE MODE: real WhatsApp, email and Zoom if set in server/.env.');
  if (KEEP) {
    console.log('SAVED MODE: your data is kept in server/local-data.');
    console.log('The first account you create becomes the boss.');
  } else {
    console.log(`Password for every account: ${PASSWORD}`);
    for (const a of ACCOUNTS) console.log(`  ${a.email.padEnd(22)} ${a.about}`);
  }
  console.log(
    'The first visit to each page takes a few seconds to build.\nWalkthrough: DEMO.md. Press Ctrl+C to stop.\n',
  );

  let stopping = false;
  const stop = async (code = 0) => {
    if (stopping) return;
    stopping = true;
    web.kill();
    server.close();
    await disconnectDb();
    process.exit(code);
  };
  process.on('SIGINT', () => stop());
  process.on('SIGTERM', () => stop());
  web.on('exit', (code) => stop(code ?? 1));
}

main().catch((err) => {
  console.error('Demo failed:', err.message);
  process.exit(1);
});
