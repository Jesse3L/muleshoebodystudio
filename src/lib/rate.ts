import { q } from './db';

/** True when `key` has made fewer than `max` hits in the last `minutes`. Records this hit. */
export async function allow(key: string, max: number, minutes: number) {
  const n = (await q<{ n: number }>(
    `with ins as (insert into rate_hits (key) values ($1))
     select count(*)::int n from rate_hits where key = $1 and at > now() - make_interval(mins => $2)`, [key, minutes],
  ))[0].n;
  if (Math.random() < 0.02) await q(`delete from rate_hits where at < now() - interval '1 day'`).catch(() => {});
  return n < max;
}

export function clientIp(request: Request, fallback?: string) {
  return request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? fallback ?? 'unknown';
}
