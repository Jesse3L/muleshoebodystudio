import type { APIRoute } from 'astro';
import { BookingError, findByToken, rescheduleAppointment } from '../../lib/booking';
import { dbConfigured } from '../../lib/db';
import { json } from '../../lib/http';
import { notifyStudio, sendConfirmation } from '../../lib/notify';
import { allow, clientIp } from '../../lib/rate';
import { site } from '../../site';

export const prerender = false;

// The client's own visit page (/visit/[token]) calls this to move their visit to another open time.
export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!dbConfigured()) return json({ error: `Please call ${site.phone} to change your visit.` }, 503);
  let body: any;
  try { body = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }
  if (!(await allow('move:' + clientIp(request, clientAddress), 12, 60))) return json({ error: `Too many tries. Please call ${site.phone}.` }, 429);
  const appt = await findByToken(String(body.token ?? ''));
  if (!appt) return json({ error: 'We couldn\'t find that visit.' }, 404);
  try {
    const r = await rescheduleAppointment(appt.id, new Date(String(body.start ?? '')), { source: 'web' });
    const info = {
      appointmentId: appt.id, clientId: appt.client_id, clientName: appt.client_name, phone: appt.phone, email: appt.email,
      serviceName: appt.service_name, start: new Date(r.appointment.starts_at), durationMin: appt.duration_min, manageToken: appt.manage_token,
    };
    const smsOk = !!r.client.sms_consent_at && !r.client.sms_opted_out_at;
    await Promise.allSettled([sendConfirmation(info, smsOk, 'moved'), notifyStudio(info, 'moved')]);
    return json({ ok: true, start: r.appointment.starts_at });
  } catch (e) {
    if (e instanceof BookingError) return json({ error: e.message, code: e.code }, 409);
    console.error(e);
    return json({ error: `Something went wrong and your visit was not changed. Please call ${site.phone}.` }, 500);
  }
};
