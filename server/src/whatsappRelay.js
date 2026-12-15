// Run on the computer with OpenWA: npm run relay (or start-whatsapp.cmd).
// It takes WhatsApp messages queued by the ONLINE app and sends them through your
// local OpenWA. Who may receive them is decided in the Boss section: only people
// with WhatsApp ticked. The database login is asked once, then kept encrypted.
// `npm run relay -- --forget` removes the saved login.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
// This process delivers to OpenWA itself; signing in is not involved.
process.env.WHATSAPP_MODE = 'direct';
process.env.JWT_SECRET ||= 'unused-by-this-script-'.repeat(2);

const { connectDb, disconnectDb } = require('./db');
const whatsapp = require('./services/whatsapp');
const { processOne } = require('./services/relay');
const { beat } = require('./services/relayStatus');
const saved = require('./services/relaySecret');
const { syncRecords } = require('./services/recordsFolder');
const { db } = require('./db');

const PAUSE_MS = 5000; // also keeps the sending rate low
const RETRY_CONNECT_MS = 10_000;
const FIRST_TRIES = 12;
const FILES_EVERY_MS = 60_000;
const RECORDS_DIR =
  process.env.RECORDS_DIR || path.join(os.homedir(), 'Desktop', 'Travoinspire_records');
// The storage limit of a free Supabase project.
const FREE_LIMIT_MB = 500;

async function printSize() {
  const { rows } = await db.execute(
    'select pg_database_size(current_database()) as bytes',
  );
  const mb = (bytes) => (bytes / 1024 / 1024).toFixed(2);
  const line =
    `Online database size: ${mb(Number(rows[0].bytes))} MB. ` +
    `(A free Supabase project allows ${FREE_LIMIT_MB} MB.)`;
  console.log(line);
  fs.mkdirSync(RECORDS_DIR, { recursive: true });
  fs.writeFileSync(
    path.join(RECORDS_DIR, 'database-size.txt'),
    `${new Date().toLocaleString()}
${line}
`,
  );
}

function ask(question, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    if (hidden) {
      let shown = false;
      rl._writeToOutput = (text) => {
        if (!shown) rl.output.write(text);
        shown = true;
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const connect = ({ url }) => connectDb(url);
const wrongLogin = (err) => /password|authentication/i.test(err.message);

async function askLogin() {
  console.log('First time only: the address of your ONLINE database (Supabase).');
  console.log('Supabase > Connect > Session pooler. It starts with postgresql://');
  const fromEnv = process.env.DATABASE_URL;
  const url = fromEnv || (await ask('Database address (hidden): ', { hidden: true }));
  return { url };
}

/** Connects with the saved login, asking only when there is none. */
async function signIn() {
  const remembered = saved.load();
  const login = remembered ?? (await askLogin());
  console.log('Connecting...');
  for (let attempt = 1; ; attempt += 1) {
    try {
      await connect(login);
      break;
    } catch (err) {
      await disconnectDb().catch(() => {});
      if (wrongLogin(err)) {
        if (remembered) {
          saved.forget();
          console.log('The saved login no longer works. Start again to enter it.');
        }
        throw err;
      }
      // Dropped or missing internet. A saved login keeps trying for as long as
      // it takes; a newly typed one stops, in case the address is wrong.
      if (!remembered && attempt >= FIRST_TRIES) {
        throw new Error(
          `Still cannot reach the database (${err.message}). Try another network, such as a phone hotspot, and check that the Supabase project is not paused.`,
        );
      }
      console.log(`Connection dropped (${err.message}). Trying again in 10 seconds...`);
      await wait(RETRY_CONNECT_MS);
    }
  }
  if (!remembered && saved.save(login)) {
    console.log('Login saved on this computer (encrypted). You will not be asked again.');
  }
}

async function main() {
  if (process.argv.includes('--forget')) {
    saved.forget();
    console.log('Saved login removed.');
    return;
  }
  if (!whatsapp.isConfigured()) {
    throw new Error('Fill in the three WHATSAPP_ settings in server/.env first.');
  }
  await signIn();
  console.log(
    'RELAY RUNNING. Keep this window open (you may minimise it). Ctrl+C stops it.\n' +
      'Messages go only to people with WhatsApp ticked in the Boss section.',
  );
  await printSize().catch(() => console.log('Could not read the database size.'));
  console.log(`PDF copies are saved in: ${RECORDS_DIR}`);
  const seen = new Map();
  let filesAt = 0;
  let wasReady = null;
  for (;;) {
    try {
      const ready = await whatsapp.sessionReady();
      if (ready !== wasReady) {
        console.log(
          ready
            ? 'WhatsApp is connected.'
            : 'WhatsApp is NOT connected: start Docker Desktop and check OpenWA. Messages are waiting.',
        );
        wasReady = ready;
      }
      await beat(ready);
      // While WhatsApp is down, leave messages waiting instead of failing them.
      const result = ready ? await processOne() : null;
      if (result) {
        const why = result.error ? ` (${result.error})` : '';
        const time = new Date().toLocaleTimeString();
        console.log(`${time}  number ${result.to}: ${result.status}${why}`);
      }
    } catch (err) {
      console.log(`Connection problem, trying again: ${err.name}`);
    }
    if (Date.now() - filesAt >= FILES_EVERY_MS) {
      filesAt = Date.now();
      try {
        const count = await syncRecords(RECORDS_DIR, seen);
        if (count) console.log(`Saved ${count} PDF file(s) in the records folder.`);
      } catch (err) {
        // For example a PDF left open in a viewer: tried again next minute.
        console.log(`Could not save the PDF copies: ${err.code ?? err.name}`);
      }
    }
    await wait(PAUSE_MS);
  }
}

main().catch(async (err) => {
  console.error(
    wrongLogin(err) ? 'The database username or password is wrong.' : err.message,
  );
  await disconnectDb();
  process.exitCode = 1;
});
