// Puts sample data into an EMPTY online database, for showing the app.
// DATABASE_URL and DEMO_PASSWORD must be set in the terminal first.
// It never sends messages or creates meetings in outside services.
const { DATABASE_URL, DEMO_PASSWORD } = process.env;
if (!DATABASE_URL || !DEMO_PASSWORD || DEMO_PASSWORD.length < 12) {
  console.error('Set DATABASE_URL, and a DEMO_PASSWORD of 12 or more characters.');
  process.exit(1);
}
// Set before the app loads, so server/.env cannot switch real sending on.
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
process.env.LLM_OFFLINE = '1';
process.env.JWT_SECRET ||= 'unused-by-this-script-'.repeat(2);

const bcrypt = require('bcryptjs');
const { connectDb, disconnectDb } = require('./db');
const { db, t } = require('./db');
const { seedDemo, ACCOUNTS } = require('./demoData');

async function main() {
  await connectDb(DATABASE_URL);
  if ((await db.select({ id: t.users.id }).from(t.users).limit(1)).length) {
    throw new Error('This database already has accounts. Nothing was changed.');
  }
  await seedDemo(await bcrypt.hash(DEMO_PASSWORD, 12));
  console.log('Sample data added. Sign in with your DEMO_PASSWORD:');
  for (const a of ACCOUNTS) console.log(`  ${a.email.padEnd(20)} ${a.about}`);
}

main()
  .catch((err) => {
    console.error(err.message);
    if (/password|authentication/i.test(err.message)) {
      console.error('=> The database password in DATABASE_URL is wrong.');
    } else if (/timeout|timed out|ENOTFOUND|ECONN/i.test(err.message)) {
      console.error(
        '=> Could not reach it: check the address and that the project is not paused.',
      );
    }
    process.exitCode = 1;
  })
  .finally(disconnectDb);
