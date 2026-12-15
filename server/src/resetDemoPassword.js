// Sets a new password for the SAMPLE accounts in the online database:
//   npm run reset:demo-password
// Run it yourself. What you type is hidden and never saved to a file. Only the
// accounts ending in @demo.test are changed.
const readline = require('node:readline');

const DEMO_EMAILS = ['boss@demo.test', 'member@demo.test', 'admin@demo.test'];

// Signing in is not involved here, so the app's login secret is not required.
process.env.JWT_SECRET ||= 'unused-by-this-script-'.repeat(2);

const bcrypt = require('bcryptjs');
const { inArray, sql } = require('drizzle-orm');
const { db, t } = require('./db');
const { connectDb, disconnectDb } = require('./db');

/** Returns how many sample accounts were changed. */
async function resetDemoPasswords(password) {
  const passwordHash = await bcrypt.hash(password, 12);
  const changed = await db
    .update(t.users)
    .set({
      passwordHash,
      mustChangePassword: false,
      // Also signs out anyone using the old password.
      sessionVersion: sql`${t.users.sessionVersion} + 1`,
      updatedAt: new Date(),
    })
    .where(inArray(t.users.email, DEMO_EMAILS))
    .returning({ id: t.users.id });
  return changed.length;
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

async function main() {
  // The database address (with its password) comes from DATABASE_URL in
  // server/.env or the terminal, so it is never typed into this prompt.
  require('dotenv').config({
    path: require('node:path').join(__dirname, '..', '.env'),
    quiet: true,
  });
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL in server/.env first.');
  const password = await ask('NEW demo password, 12+ characters (hidden): ', {
    hidden: true,
  });
  if (password.length < 12) throw new Error('The demo password needs 12+ characters.');
  if (
    (await ask('Type the new demo password again (hidden): ', { hidden: true })) !==
    password
  ) {
    throw new Error('The two demo passwords are different. Nothing was changed.');
  }
  console.log('Connecting...');
  await connectDb(url);
  const changed = await resetDemoPasswords(password);
  if (!changed) throw new Error('No sample accounts were found. Nothing was changed.');
  console.log(`
Done: new password set for ${changed} sample accounts.`);
  console.log('  Boss:     https://your-site.vercel.app/boss      boss@demo.test');
  console.log(
    '  Employee: https://your-site.vercel.app/employee  member@demo.test',
  );
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error(
        /auth/i.test(err.message)
          ? 'The database password in DATABASE_URL is wrong.'
          : err.message,
      );
      process.exitCode = 1;
    })
    .finally(disconnectDb);
}

module.exports = { resetDemoPasswords };
