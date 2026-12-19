import type { APIRoute } from 'astro';
import { availability, findByToken, getService, BOOKING_WINDOW_DAYS } from '../../lib/booking';
import { dbConfigured } from '../../lib/db';
import { json } from '../../lib/http';
import { addDays, isDate, studioDate } from '../../lib/time';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  if (!dbConfigured()) return json({ error: 'Online booking is not set up yet.' }, 503);
  const service = await getService(url.searchParams.get('service') ?? '');
  if (!service || !service.public) return json({ error: 'Unknown service' }, 400);
  const today = studioDate(new Date());
  let from = url.searchParams.get('from') ?? today;
  if (!isDate(from) || from < today) from = today;
  const last = addDays(today, BOOKING_WINDOW_DAYS);
  const days = Math.min(Math.max(1, Number(url.searchParams.get('days') ?? 14) || 14), 31);
  if (from > last) return json({ service: service.id, days: [] });
  // When moving an existing visit (?visit=<manage token>), its own time doesn't count as taken.
  const visit = url.searchParams.get('visit');
  const own = visit ? await findByToken(visit) : null;
  const out = (await availability(service, from, days, { excludeAppointment: own?.service_id === service.id ? own.id : undefined })).filter((d) => d.date <= last);
  return json({ service: service.id, duration: service.duration_min, days: out });
};
