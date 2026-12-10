import type { APIRoute } from 'astro';
import { dbConfigured } from '../../../lib/db';
import { json } from '../../../lib/http';
import { runDueReminders } from '../../../lib/reminders';

export const prerender = false;

// Called by Vercel Cron (see vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET`.
export const GET: APIRoute = async ({ request }) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'unauthorized' }, 401);
  if (!dbConfigured()) return json({ skipped: 'no database' });
  return json(await runDueReminders());
};
