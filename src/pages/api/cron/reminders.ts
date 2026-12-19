import type { APIRoute } from 'astro';
import { dbConfigured } from '../../../lib/db';
import { json } from '../../../lib/http';
import { runDueReminders } from '../../../lib/reminders';
import { inSendWindow, runFollowups } from '../../../lib/outreach';
import { runRequestDigest } from '../../../lib/requests';

export const prerender = false;

// Called by Vercel Cron (see vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET`.
export const GET: APIRoute = async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401);
  if (!dbConfigured()) return json({ skipped: 'no database' });
  const reminders = await runDueReminders();
  let followups: unknown;
  try { followups = await runFollowups(); } catch (e) { console.error('follow-ups', e); followups = { error: true }; }
  // Booking requests nobody has called back yet: a digest to the studio, daytime only.
  let requests: unknown = { skipped: 'outside sending hours' };
  if (inSendWindow()) { try { requests = await runRequestDigest(); } catch (e) { console.error('request digest', e); requests = { error: true }; } }
  return json({ reminders, followups, requests });
};
