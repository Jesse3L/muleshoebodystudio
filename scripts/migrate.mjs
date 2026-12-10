// Applies db/migrations/*.sql in order. Usage: DATABASE_URL=... node scripts/migrate.mjs
import { readdirSync, readFileSync } from 'node:fs';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
const client = new pg.Client({ connectionString: url });
await client.connect();
const dir = new URL('../db/migrations/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const exists = await client.query(`select to_regclass('public.schema_migrations') as t`);
const done = new Set(exists.rows[0].t ? (await client.query('select name from schema_migrations')).rows.map((r) => r.name) : []);
for (const f of files) {
  if (done.has(f)) continue;
  const sql = readFileSync(new URL(f, dir), 'utf8');
  console.log('applying', f);
  await client.query('begin');
  try {
    await client.query(sql);
    await client.query('insert into schema_migrations (name) values ($1)', [f]);
    await client.query('commit');
  } catch (e) { await client.query('rollback'); console.error(e.message); process.exit(1); }
}
console.log('database is up to date');
await client.end();
