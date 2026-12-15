// Applies the SQL files in server/drizzle to the database in DATABASE_URL.
// Safe to run again: migrations that already ran are skipped.
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });
const { Pool } = require('pg');
const { drizzle } = require('drizzle-orm/node-postgres');
const { migrate } = require('drizzle-orm/node-postgres/migrator');

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL in server/.env');
  const pool = new Pool({
    connectionString: url,
    // Supabase requires TLS; its certificate chain is not in Node's store.
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false : { rejectUnauthorized: false },
    connectionTimeoutMillis: 20000,
  });
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: path.join(__dirname, '..', '..', 'drizzle'),
    });
    const { rows } = await pool.query(
      "select count(*)::int as n from information_schema.tables where table_schema = 'public'",
    );
    console.log(`Migrations applied. Tables in public schema: ${rows[0].n}`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exitCode = 1;
});
