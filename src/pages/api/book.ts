import type { APIRoute } from 'astro';
import { BookingError, createBooking } from '../../lib/booking';
import { dbConfigured } from '../../lib/db';
import { json } from '../../lib/http';
import { notifyStudio, sendConfirmation } from '../../lib/notify';
import { cleanText, isEmail, normalizePhone } from '../../lib/validate';
import { cleanTouch } from '../../lib/clients';
import { allow, clientIp } from '../../lib/rate';
import { stripeConfigured } from '../../lib/stripe';

export const prerender = false;

export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!dbConfigured()) return json({ error: 'Online booking is not set up yet. Please call the studio.' }, 503);
  let body: any;
  try { body = await request.json(); } catch { return json({ error: 'Bad request' }, 400); }
  if (body.company) return json({ ok: true, token: null }); // honeypot: pretend success
  if (!(await allow('book:' + clientIp(request, clientAddress), 12, 60))) return json({ error: 'Too many attempts. Please call the studio to book.' }, 429);

  const name = cleanText(body.name, 80);
  const phone = normalizePhone(body.phone);
  const email = cleanText(body.email, 200).toLowerCase();
  const start = new Date(String(body.start ?? ''));
  const errors: Record<string, string> = {};
  if (name.length < 2) errors.name = 'Please enter your name.';
  if (!phone) errors.phone = 'Please enter a 10-digit US mobile number.';
  if (email && !isEmail(email)) errors.email = 'That email doesn\'t look right.';
  if (Number.isNaN(start.getTime())) errors.start = 'Please pick a time.';
  if (Object.keys(errors).length) return json({ error: 'Please check the highlighted fields.', fields: errors }, 422);

  try {
    const r = await createBooking({
      serviceId: String(body.service ?? ''), start, name, phone: phone!, email: email || null,
      smsConsent: body.smsConsent === true, marketingConsent: body.marketingConsent === true, payType: 'auto',
      goal: cleanText(body.goal, 300), source: 'web', touch: cleanTouch(body.touch),
      language: body.language === 'es' ? 'es' : 'en',
    });
    const info = {
      appointmentId: r.appointment.id, clientId: r.client.id, clientName: r.client.name, phone: r.client.phone, email: r.client.email,
      serviceName: r.service.name, start: new Date(r.appointment.starts_at), durationMin: r.service.duration_min, manageToken: r.appointment.manage_token,
    };
    const smsOk = !!r.client.sms_consent_at && !r.client.sms_opted_out_at;
    await Promise.allSettled([sendConfirmation(info, smsOk), notifyStudio(info, 'booked')]);
    const payOnline = r.appointment.pay_type === 'single' && stripeConfigured();
    return json({ ok: true, token: r.appointment.manage_token, payOnline });
  } catch (e) {
    if (e instanceof BookingError) return json({ error: e.message, code: e.code }, 409);
    console.error(e);
    return json({ error: 'Something went wrong. Please call the studio.' }, 500);
  }
};
