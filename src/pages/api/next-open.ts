import type { APIRoute } from 'astro';
import { availability, getService } from '../../lib/booking';
import { dbConfigured } from '../../lib/db';
import { json } from '../../lib/http';
import { fmtDay, fmtTime, studioDate } from '../../lib/time';

export const prerender = false;

export const GET: APIRoute = async () => {
  if (!dbConfigured()) return json({}, 404);
  const service = await getService('assessment');
  if (!service) return json({}, 404);
  const days = await availability(service, studioDate(new Date()), 21);
  const first = days.find((d) => d.times.length)?.times[0];
  if (!first) return json({});
  const d = new Date(first);
  const today = studioDate(new Date()) === studioDate(d);
  return json({ at: first, label: `${today ? 'today' : fmtDay(d)} at ${fmtTime(d)}` });
};
