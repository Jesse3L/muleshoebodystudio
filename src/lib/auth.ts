import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { q } from './db';

export const COOKIE = 'mbs_staff';
const DAYS = 14;

export interface Staff { id: string; email: string; name: string; role: 'owner' | 'manager' | 'staff' }

export function hashPassword(pw: string) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 64).toString('hex')}`;
}

export function verifyPassword(pw: string, stored: string) {
  const [alg, saltHex, hashHex] = stored.split('$');
  if (alg !== 'scrypt' || !saltHex || !hashHex) return false;
  const a = scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  const b = Buffer.from(hashHex, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

const sha = (t: string) => createHash('sha256').update(t).digest('hex');

export async function login(email: string, password: string, cookies: AstroCookies, secure: boolean) {
  const row = (await q<any>(`select * from staff where email = lower($1) and active`, [email]))[0];
  // same work whether or not the account exists
  const ok = verifyPassword(password, row?.password_hash ?? 'scrypt$00$00') && !!row;
  if (!ok) return null;
  const token = randomBytes(32).toString('hex');
  await q(`insert into staff_sessions (token_hash, staff_id, expires_at) values ($1,$2, now() + interval '${DAYS} days')`, [sha(token), row.id]);
  cookies.set(COOKIE, token, { httpOnly: true, secure, sameSite: 'lax', path: '/', maxAge: DAYS * 86400 });
  return row as Staff;
}

export async function currentStaff(cookies: AstroCookies): Promise<Staff | null> {
  const token = cookies.get(COOKIE)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return (await q<Staff>(
    `select s.id, s.email, s.name, s.role from staff_sessions x join staff s on s.id = x.staff_id
     where x.token_hash = $1 and x.expires_at > now() and s.active`, [sha(token)],
  ))[0] ?? null;
}

export async function logout(cookies: AstroCookies) {
  const token = cookies.get(COOKIE)?.value;
  if (token) await q(`delete from staff_sessions where token_hash = $1`, [sha(token)]).catch(() => {});
  cookies.delete(COOKIE, { path: '/' });
}

export const can = {
  setup: (s: Staff) => s.role === 'owner' || s.role === 'manager',
  staff: (s: Staff) => s.role === 'owner',
};
