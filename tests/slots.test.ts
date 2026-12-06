import { describe, expect, it } from 'vitest';
import { daySlots, pickSpots } from '../src/lib/slots';
import { studioDate, studioInstant, weekday, addDays } from '../src/lib/time';

const hours = { opens: '08:00', closes: '17:00' };
const past = new Date('2020-01-01T00:00:00Z');
const at = (date: string, hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return studioInstant(date, h * 60 + m); };

describe('studio time', () => {
  it('converts Chicago wall time to UTC across daylight saving', () => {
    expect(studioInstant('2026-12-07', 8 * 60).toISOString()).toBe('2026-12-07T14:00:00.000Z'); // CST
    expect(studioInstant('2026-07-06', 8 * 60).toISOString()).toBe('2026-07-06T13:00:00.000Z'); // CDT
    expect(studioInstant('2026-03-09', 8 * 60).toISOString()).toBe('2026-03-09T13:00:00.000Z'); // day after DST starts
  });
  it('knows weekdays and dates', () => {
    expect(weekday('2026-12-07')).toBe(1);
    expect(studioDate(new Date('2026-12-08T03:00:00Z'))).toBe('2026-12-07');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('machine spots', () => {
  const d = '2026-12-07';
  it('lets two half-machine visits share a time', () => {
    const busy = [{ spot: 1, start: at(d, '09:00'), end: at(d, '09:30') }];
    expect(pickSpots(busy, at(d, '09:00'), at(d, '09:30'), 1)).toEqual([2]);
  });
  it('blocks a full-body visit when half the machine is taken', () => {
    const busy = [{ spot: 1, start: at(d, '09:00'), end: at(d, '09:30') }];
    expect(pickSpots(busy, at(d, '09:15'), at(d, '09:45'), 2)).toBeNull();
  });
  it('blocks everything during a full-body visit', () => {
    const busy = [1, 2].map((spot) => ({ spot, start: at(d, '10:00'), end: at(d, '10:30') }));
    expect(pickSpots(busy, at(d, '10:00'), at(d, '10:30'), 1)).toBeNull();
    expect(pickSpots(busy, at(d, '10:30'), at(d, '11:00'), 2)).toEqual([1, 2]);
  });
});

describe('day slots', () => {
  const d = '2026-12-07';
  it('offers 15-minute starts that end by closing', () => {
    const s = daySlots({ date: d, hours, closed: false, service: { duration_min: 30, spots: 1 }, busy: [], now: past });
    expect(s.length).toBe(35); // 8:00 .. 16:30
    expect(s.at(-1)!.toISOString()).toBe(at(d, '16:30').toISOString());
  });
  it('returns nothing on closed days', () => {
    expect(daySlots({ date: d, hours, closed: true, service: { duration_min: 30, spots: 1 }, busy: [], now: past })).toEqual([]);
    expect(daySlots({ date: d, hours: { opens: null, closes: null }, closed: false, service: { duration_min: 30, spots: 1 }, busy: [], now: past })).toEqual([]);
  });
  it('respects minimum notice', () => {
    const now = at(d, '12:00');
    const s = daySlots({ date: d, hours, closed: false, service: { duration_min: 30, spots: 1 }, busy: [], now, noticeMin: 60 });
    expect(s[0].toISOString()).toBe(at(d, '13:00').toISOString());
  });
});
