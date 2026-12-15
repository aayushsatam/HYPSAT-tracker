// Creates one admin: ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run seed -w server
const bcrypt = require('bcryptjs');
const config = require('./config');
const { db, t, connectDb, disconnectDb } = require('./db');

async function main() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME = 'Admin' } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters)');
  }
  await connectDb(config.DATABASE_URL);
  const created = await db
    .insert(t.users)
    .values({
      email: ADMIN_EMAIL.toLowerCase(),
      name: ADMIN_NAME,
      passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 12),
      globalRole: 'admin',
    })
    .onConflictDoNothing()
    .returning({ id: t.users.id });
  console.log(created.length ? 'Admin created' : 'User already exists; unchanged');
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(disconnectDb);
