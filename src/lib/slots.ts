// Pure availability math, no database. Tested in tests/slots.test.ts.
import { studioInstant, toMinutes, weekday } from './time';

export const SPOTS = [1, 2] as const;
export const SLOT_STEP_MIN = 15;

export interface Hours { opens: string | null; closes: string | null }
export interface Busy { spot: number; start: Date; end: Date }
export interface ServiceRule { duration_min: number; spots: number }

/** Which spots are free for the whole of [start, end). */
export function freeSpots(busy: Busy[], start: Date, end: Date): number[] {
  return SPOTS.filter((spot) => !busy.some((b) => b.spot === spot && b.start < end && b.end > start));
}

/** Pick the spots a new visit would take, or null if it doesn't fit. */
export function pickSpots(busy: Busy[], start: Date, end: Date, needed: number): number[] | null {
  const free = freeSpots(busy, start, end);
  return free.length >= needed ? free.slice(0, needed) : null;
}

/**
 * Open start times on one studio day for a service.
 * @param now        current instant, used to enforce minimum notice
 * @param noticeMin  minimum minutes between now and the start
 */
export function daySlots(opts: {
  date: string; hours: Hours | undefined; closed: boolean; service: ServiceRule; busy: Busy[];
  now: Date; noticeMin?: number; step?: number;
}): Date[] {
  const { date, hours, closed, service, busy, now } = opts;
  const step = opts.step ?? SLOT_STEP_MIN;
  const notice = opts.noticeMin ?? 60;
  if (closed || !hours?.opens || !hours?.closes) return [];
  const open = toMinutes(hours.opens), close = toMinutes(hours.closes);
  const earliest = now.getTime() + notice * 60_000;
  const out: Date[] = [];
  for (let m = open; m + service.duration_min <= close; m += step) {
    const start = studioInstant(date, m);
    if (start.getTime() < earliest) continue;
    const end = new Date(start.getTime() + service.duration_min * 60_000);
    if (pickSpots(busy, start, end, service.spots)) out.push(start);
  }
  return out;
}

export function isOpenWeekday(hoursByDay: Record<number, Hours>, date: string) {
  const h = hoursByDay[weekday(date)];
  return !!(h?.opens && h?.closes);
}
