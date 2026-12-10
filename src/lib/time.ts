// Studio-local time helpers. The studio runs on America/Chicago; servers run on UTC.
export const TZ = 'America/Chicago';

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** Wall-clock parts of an instant in studio time. */
export function localParts(d: Date) {
  const p: Record<string, number> = {};
  for (const x of partsFmt.formatToParts(d)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  return { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute, second: p.second };
}

/** Offset (ms) of studio time from UTC at an instant. */
function offsetAt(ms: number) {
  const p = localParts(new Date(ms));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** The instant when the studio's clock reads the given date ("YYYY-MM-DD") and minutes after midnight. */
export function studioInstant(date: string, minutes: number): Date {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let utc = guess - offsetAt(guess);
  const second = guess - offsetAt(utc);
  if (second !== utc) utc = second;
  return new Date(utc);
}

/** "YYYY-MM-DD" of an instant in studio time. */
export function studioDate(d: Date): string {
  const p = localParts(d);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** Day of week (0=Sunday) for a "YYYY-MM-DD" date. */
export function weekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** "08:30" or "08:30:00" -> 510 */
export function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function isDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'));
}

export function fmtTime(d: Date, lang: 'en' | 'es' = 'en') {
  return d.toLocaleTimeString(lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
}

export function fmtDay(d: Date, lang: 'en' | 'es' = 'en') {
  return d.toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', { timeZone: TZ, weekday: 'long', month: 'long', day: 'numeric' });
}

export function fmtDayShort(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
}
