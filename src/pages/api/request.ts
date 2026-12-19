import type { APIRoute } from 'astro';
import { dbConfigured } from '../../lib/db';
import { json } from '../../lib/http';
import { acknowledgeRequest, notifyStudioOfRequest, saveRequest, SERVICE_IDS, TIME_OF_DAY, type NewRequest } from '../../lib/requests';
import { cleanTouch } from '../../lib/clients';
import { allow, clientIp } from '../../lib/rate';
import { cleanText, isEmail, normalizePhone } from '../../lib/validate';
import { isDate, studioDate } from '../../lib/time';
import { site } from '../../site';

export const prerender = false;

// Two uses:
//  kind "time_request": the "none of these times work" form on /book. Saved, studio told, person acknowledged.
//  kind "unfinished":   sent quietly (sendBeacon) when someone leaves /book after typing a name and mobile number.
export const POST: APIRoute = async ({ request, clientAddress }) => {
  let body: any;
  try { body = JSON.parse(await request.text()); } catch { return json({ error: 'Bad request' }, 400); }
  if (body.company) return json({ ok: true }); // honeypot
  const kind = body.kind === 'unfinished' ? 'unfinished' : 'time_request';

  const name = cleanText(body.name, 80);
  const phone = normalizePhone(body.phone);
  const email = cleanText(body.email, 200).toLowerCase();
  const errors: Record<string, string> = {};
  if (name.length < 2) errors.name = 'Please enter your name.';
  if (!phone) errors.phone = 'Please enter a 10-digit US mobile number.';
  if (email && !isEmail(email)) errors.email = 'That email doesn\'t look right.';
  if (Object.keys(errors).length) {
    return kind === 'unfinished' ? new Response(null, { status: 204 }) : json({ error: 'Please check the highlighted fields.', fields: errors }, 422);
  }
  const pd = cleanText(body.preferredDate, 10);
  const preferredDate = isDate(pd) && pd >= studioDate(new Date()) ? pd : null;
  const preferredTime = String(body.preferredTime ?? '') in TIME_OF_DAY ? String(body.preferredTime) : 'any';
  const r: NewRequest = {
    kind, name, phone: phone!, email: email && isEmail(email) ? email : null,
    serviceId: SERVICE_IDS.has(body.service) ? body.service : null,
    preferredDate, preferredTime, note: cleanText(body.note, 300) || cleanText(body.goal, 300),
    smsConsent: body.smsConsent === true, touch: cleanTouch(body.touch),
  };

  if (!dbConfigured()) {
    if (kind === 'unfinished') return new Response(null, { status: 204 });
    const told = await notifyStudioOfRequest(r).catch(() => false);
    if (told) await acknowledgeRequest(r).catch(() => {});
    return told ? json({ ok: true }) : json({ error: `We couldn't send that. Please call ${site.phone}.` }, 503);
  }

  try {
    if (!(await allow('req:' + clientIp(request, clientAddress), 10, 60))) {
      return kind === 'unfinished' ? new Response(null, { status: 204 }) : json({ error: `Too many tries. Please call ${site.phone}.` }, 429);
    }
    const saved = await saveRequest(r);
    if (kind === 'unfinished' || !saved) return new Response(null, { status: 204 });
    await Promise.allSettled([notifyStudioOfRequest({ ...r, id: saved.id }), acknowledgeRequest(r)]);
    return json({ ok: true });
  } catch (e) {
    console.error('request', e);
    if (kind === 'unfinished') return new Response(null, { status: 204 });
    // Database trouble: the studio still hears about it by email.
    const told = await notifyStudioOfRequest(r).catch(() => false);
    if (told) await acknowledgeRequest(r).catch(() => {});
    return told ? json({ ok: true }) : json({ error: `Something went wrong. Please call ${site.phone}.` }, 500);
  }
};
