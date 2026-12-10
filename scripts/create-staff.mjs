// Creates or resets a staff login.
// Usage: DATABASE_URL=... node scripts/create-staff.mjs email@example.com "Full Name" owner|manager|staff 'password'
import { scryptSync, randomBytes } from 'node:crypto';
import pg from 'pg';

const [email, name, role, password] = process.argv.slice(2);
if (!email || !name || !['owner', 'manager', 'staff'].includes(role) || !password || password.length < 10) {
  console.error('Usage: node scripts/create-staff.mjs email "Name" owner|manager|staff "password (10+ chars)"');
  process.exit(1);
}
const salt = randomBytes(16);
const hash = `scrypt$${salt.toString('hex')}$${scryptSync(password, salt, 64).toString('hex')}`;
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query(
  `insert into staff (email, name, role, password_hash) values (lower($1), $2, $3, $4)
   on conflict (email) do update set name = excluded.name, role = excluded.role, password_hash = excluded.password_hash, active = true`,
  [email, name, role, hash],
);
console.log(`Staff login ready for ${email} (${role}).`);
await client.end();
