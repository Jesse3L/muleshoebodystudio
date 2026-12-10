import type { APIRoute } from 'astro';
import { dbConfigured } from '../../../lib/db';
import { json } from '../../../lib/http';
import { runDueReminders } from '../../../lib/reminders';
import { runFollowups } from '../../../lib/outreach';

export const prerender = false;

// Called by Vercel Cron (see vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET`.
export const GET: APIRoute = async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401);
  if (!dbConfigured()) return json({ skipped: 'no database' });
  const reminders = await runDueReminders();
  let followups: unknown;
  try { followups = await runFollowups(); } catch (e) { console.error('follow-ups', e); followups = { error: true }; }
  return json({ reminders, followups });
};
