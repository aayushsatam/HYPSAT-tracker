// Creates (or upgrades) a boss account on the database in DATABASE_URL.
// Set BOSS_NAME, BOSS_EMAIL and BOSS_PASSWORD (12+ characters) in the terminal first.
const { DATABASE_URL, BOSS_NAME, BOSS_EMAIL, BOSS_PASSWORD } = process.env;
if (
  !DATABASE_URL ||
  !BOSS_NAME ||
  !BOSS_EMAIL ||
  !BOSS_PASSWORD ||
  BOSS_PASSWORD.length < 12
) {
  console.error(
    'Set DATABASE_URL, BOSS_NAME, BOSS_EMAIL and a BOSS_PASSWORD of 12+ characters.',
  );
  process.exit(1);
}
process.env.JWT_SECRET ||= 'unused-by-this-script-'.repeat(2);

const bcrypt = require('bcryptjs');
const { eq } = require('drizzle-orm');
const { connectDb, disconnectDb, db, t } = require('./db');

async function main() {
  await connectDb(DATABASE_URL);
  const email = BOSS_EMAIL.trim().toLowerCase();
  const boss = { globalRole: 'admin', canAssignWork: true, canCreateProjects: true };
  const [existing] = await db
    .select()
    .from(t.users)
    .where(eq(t.users.email, email))
    .limit(1);
  if (existing) {
    await db.update(t.users).set(boss).where(eq(t.users.id, existing.id));
    console.log(
      `${email} already existed: made it a boss. Its password was not changed.`,
    );
    return;
  }
  const passwordHash = await bcrypt.hash(BOSS_PASSWORD, 12);
  await db
    .insert(t.users)
    .values({ name: BOSS_NAME.trim(), email, passwordHash, ...boss });
  console.log(`Boss account created: ${email}. Sign in at the Boss section.`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(disconnectDb);
