/**
 * Applies SQL files in db/migrations in name order, once each.
 * Usage: DATABASE_URL=... npm run migrate
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// fileURLToPath, not URL.pathname: pathname gives "/d:/..." which breaks on Windows.
const dir = fileURLToPath(new URL('../../db/migrations/', import.meta.url));
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}

const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  await client.query(`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`);
  const done = new Set((await client.query('select name from schema_migrations')).rows.map((r) => r.name));
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    console.log(`applying ${f}`);
    await client.query('begin');
    await client.query(readFileSync(join(dir, f), 'utf8'));
    await client.query('insert into schema_migrations (name) values ($1)', [f]);
    await client.query('commit');
  }
  console.log('migrations up to date');
} catch (e) {
  await client.query('rollback').catch(() => {});
  console.error(e);
  process.exitCode = 1;
} finally {
  await client.end();
}
