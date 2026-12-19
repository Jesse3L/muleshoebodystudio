// Email (Resend) and text (Twilio). With no keys set, messages are logged and skipped,
// so the site works in preview before the accounts exist.
import { q } from './db';
import { site } from '../site';
import { fmtDay, fmtTime } from './time';

const env = (k: string) => process.env[k] ?? '';
export const siteUrl = () => (env('SITE_URL') || site.url).replace(/\/$/, '');

export function emailConfigured() { return !!(env('RESEND_API_KEY') && env('EMAIL_FROM')); }
/**
 * Sending uses a Twilio API key (TWILIO_API_KEY_SID + TWILIO_API_KEY_SECRET, Twilio's recommendation) or, if none,
 * the Auth Token. Placeholder values (e.g. "paste-here") count as not set up, so nothing tries to send.
 */
function twilioLogin(): [string, string] | null {
  const keySid = env('TWILIO_API_KEY_SID'), keySecret = env('TWILIO_API_KEY_SECRET');
  if (/^SK[0-9a-f]{32}$/i.test(keySid) && keySecret.length >= 32) return [keySid, keySecret];
  if (env('TWILIO_AUTH_TOKEN').length >= 32 && /^[0-9a-f]{32}$/i.test(env('TWILIO_AUTH_TOKEN'))) return [env('TWILIO_ACCOUNT_SID'), env('TWILIO_AUTH_TOKEN')];
  return null;
}
export function smsConfigured() {
  const sid = env('TWILIO_ACCOUNT_SID'), svc = env('TWILIO_MESSAGING_SERVICE_SID'), from = env('TWILIO_FROM');
  return /^AC[0-9a-f]{32}$/i.test(sid) && !!twilioLogin() && (/^MG[0-9a-f]{32}$/i.test(svc) || /^\+1\d{10}$/.test(from));
}

interface Ctx { appointmentId?: string; clientId?: string; kind: string }

async function log(ctx: Ctx, channel: string, recipient: string, status: string, providerId?: string, error?: string, body?: string) {
  await q(
    `insert into message_log (appointment_id, client_id, channel, kind, recipient, status, provider_id, error, body)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [ctx.appointmentId ?? null, ctx.clientId ?? null, channel, ctx.kind, recipient, status, providerId ?? null, error ?? null, body ?? null],
  ).catch(() => {});
}

export async function sendEmail(to: string, subject: string, html: string, text: string, ctx: Ctx, attachments?: { filename: string; content: string }[]) {
  if (!emailConfigured()) { await log(ctx, 'email', to, 'skipped', undefined, 'email not configured'); return { ok: false, skipped: true }; }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('RESEND_API_KEY')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env('EMAIL_FROM'), to: [to], subject, html, text, reply_to: env('EMAIL_REPLY_TO') || undefined, attachments }),
  });
  const body: any = await r.json().catch(() => ({}));
  if (!r.ok) { await log(ctx, 'email', to, 'failed', undefined, JSON.stringify(body).slice(0, 500)); throw new Error('email failed: ' + r.status); }
  await log(ctx, 'email', to, 'sent', body.id);
  return { ok: true };
}

export async function sendSms(to: string, body: string, ctx: Ctx) {
  if (!smsConfigured()) { await log(ctx, 'sms', to, 'skipped', undefined, 'sms not configured', body); return { ok: false, skipped: true }; }
  const form = new URLSearchParams({ To: to, Body: body });
  // A real From number wins: the studio's number shares a Messaging Service with another business,
  // so sending through the service could pick the wrong number. The service is only used when no From is set.
  if (/^\+1\d{10}$/.test(env('TWILIO_FROM'))) form.set('From', env('TWILIO_FROM'));
  else form.set('MessagingServiceSid', env('TWILIO_MESSAGING_SERVICE_SID'));
  const sid = env('TWILIO_ACCOUNT_SID');
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(twilioLogin()!.join(':')).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  const res: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    await log(ctx, 'sms', to, 'failed', undefined, JSON.stringify(res).slice(0, 500), body);
    // 21610: the person replied STOP. Remember it so we stop trying.
    if (res?.code === 21610) await q('update clients set sms_opted_out_at = now() where phone = $1', [to]).catch(() => {});
    throw new Error('sms failed: ' + r.status);
  }
  await log(ctx, 'sms', to, 'sent', res.sid, undefined, body);
  return { ok: true };
}

// ---------- content ----------

export interface VisitInfo {
  appointmentId: string; clientId: string; clientName: string; phone: string; email: string | null;
  serviceName: string; start: Date; durationMin: number; manageToken: string; language?: 'en' | 'es';
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
export const first = (n: string) => n.trim().split(/\s+/)[0];

function when(v: VisitInfo) { return `${fmtDay(v.start, v.language)} at ${fmtTime(v.start, v.language)}`; }
function manageUrl(v: VisitInfo) { return `${siteUrl()}/visit/${v.manageToken}`; }

export function shell(title: string, bodyHtml: string, footerHtml = '') {
  return `<!doctype html><html><body style="margin:0;background:#f7eef1;font-family:Helvetica,Arial,sans-serif;color:#22111b">
<div style="max-width:560px;margin:0 auto;padding:28px 18px">
<div style="background:#1a0a16;border-radius:18px 18px 0 0;padding:22px 26px;color:#fbecef">
<img src="${siteUrl()}/brand/emblem-email.png" width="132" height="80" alt="Muleshoe Body Studio" style="display:block;border:0;width:132px;height:auto">
<div style="font-size:24px;font-weight:800;margin-top:14px">${esc(title)}</div></div>
<div style="height:4px;background:linear-gradient(90deg,#1a0a16,#e0262f,#ff8a6a)"></div>
<div style="background:#fff;border-radius:0 0 18px 18px;padding:24px 26px;font-size:16px;line-height:1.55">${bodyHtml}
<p style="margin:24px 0 0;font-size:14px;color:#6d5662">${esc(site.street)}, ${esc(site.city)}, ${esc(site.region)} ${esc(site.zip)} · ${esc(site.phone)}</p>${footerHtml}</div></div></body></html>`;
}

function visitBlock(v: VisitInfo) {
  return `<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:16px">
<tr><td style="padding:6px 0;color:#6d5662">When</td><td style="padding:6px 0;text-align:right;font-weight:700">${esc(when(v))}</td></tr>
<tr><td style="padding:6px 0;color:#6d5662">Visit</td><td style="padding:6px 0;text-align:right">${esc(v.serviceName)}</td></tr>
<tr><td style="padding:6px 0;color:#6d5662">Where</td><td style="padding:6px 0;text-align:right"><a href="${site.mapsUrl}" style="color:#d41f2b">${esc(site.street)}</a></td></tr></table>`;
}

export function button(href: string, label: string) {
  return `<a href="${href}" style="display:inline-block;background:#e0262f;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:999px">${esc(label)}</a>`;
}

export function ics(v: VisitInfo) {
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = new Date(v.start.getTime() + v.durationMin * 60_000);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Muleshoe Body Studio//Booking//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    `UID:${v.appointmentId}@muleshoebodystudio.com`, `SEQUENCE:${Math.floor(Date.now() / 1000)}`, `DTSTAMP:${f(new Date())}`, `DTSTART:${f(v.start)}`, `DTEND:${f(end)}`,
    `SUMMARY:${v.serviceName} - Muleshoe Body Studio`,
    `LOCATION:${site.street}\\, ${site.city}\\, ${site.region} ${site.zip}`,
    `DESCRIPTION:Change or cancel: ${manageUrl(v)}`, 'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}

export async function sendConfirmation(v: VisitInfo, sms: boolean, variant: 'booked' | 'moved' = 'booked') {
  const moved = variant === 'moved';
  const ctx = { appointmentId: v.appointmentId, clientId: v.clientId, kind: moved ? 'rescheduled' : 'confirmation' };
  const jobs: Promise<unknown>[] = [];
  if (v.email) {
    const html = shell(moved ? 'Your visit has a new time' : "You're booked", `<p>Hi ${esc(first(v.clientName))}, ${moved ? 'your visit is now:' : 'we have you down for:'}</p>${visitBlock(v)}
<p>Wear comfortable clothes and drink plenty of water the day of your visit. The calendar file is attached${moved ? '; it replaces the old one' : ''}.</p>
<p style="margin:20px 0">${button(manageUrl(v), 'View, move or cancel your visit')}</p>`);
    const text = `Hi ${first(v.clientName)}, ${moved ? 'your visit has a new time' : "you're booked"} at Muleshoe Body Studio: ${v.serviceName}, ${when(v)}. ${site.street}, ${site.city}. View, move or cancel: ${manageUrl(v)}`;
    jobs.push(sendEmail(v.email, `${moved ? 'New time' : "You're booked"}: ${when(v)}`, html, text, ctx,
      [{ filename: 'muleshoe-body-studio.ics', content: Buffer.from(ics(v)).toString('base64') }]));
  }
  if (sms) {
    jobs.push(sendSms(v.phone, `Muleshoe Body Studio: ${moved ? 'your visit is moved to' : "you're booked for"} ${when(v)}. ${site.street}. Change or cancel: ${manageUrl(v)} Reply STOP to opt out.`, ctx));
  }
  const r = await Promise.allSettled(jobs);
  return r.every((x) => x.status === 'fulfilled');
}

/** Tells the client their visit is cancelled, with a link to book again. */
export async function sendCancellation(v: VisitInfo, sms: boolean) {
  const ctx = { appointmentId: v.appointmentId, clientId: v.clientId, kind: 'cancelled' };
  const book = siteUrl() + '/book';
  const jobs: Promise<unknown>[] = [];
  if (v.email) {
    jobs.push(sendEmail(v.email, `Cancelled: ${when(v)}`, shell('Your visit is cancelled', `<p>Hi ${esc(first(v.clientName))}, this visit is cancelled:</p>${visitBlock(v)}
<p>No fee. When you're ready, pick a new time online or call ${esc(site.phone)}.</p><p style="margin:20px 0">${button(book, 'Book a new time')}</p>`),
      `Hi ${first(v.clientName)}, your ${v.serviceName} on ${when(v)} is cancelled. No fee. Book a new time: ${book}`, ctx));
  }
  if (sms) jobs.push(sendSms(v.phone, `Muleshoe Body Studio: your visit on ${when(v)} is cancelled. Book a new time anytime: ${book}`, ctx));
  await Promise.allSettled(jobs);
}

export function reminderContent(kind: string, v: VisitInfo) {
  const w = when(v);
  switch (kind) {
    case 'reminder_48h_email':
    case 'reminder_24h_email':
      return {
        subject: kind === 'reminder_48h_email' ? `See you ${fmtDay(v.start)}` : `Tomorrow at ${fmtTime(v.start)}`,
        html: shell('Your visit is coming up', `<p>Hi ${esc(first(v.clientName))}, a quick reminder:</p>${visitBlock(v)}
<p><b>Before you come:</b> drink plenty of water today and tomorrow, wear comfortable clothes, and skip lotion on the areas we're treating.</p>
<p style="margin:20px 0">${button(manageUrl(v), 'View, move or cancel your visit')}</p>`),
        text: `Reminder: ${v.serviceName} at Muleshoe Body Studio, ${w}. Drink plenty of water and wear comfortable clothes. Change or cancel: ${manageUrl(v)}`,
      };
    case 'reminder_24h_sms':
      return { text: `Muleshoe Body Studio: see you tomorrow, ${w}. Drink plenty of water today! Need to change it? ${manageUrl(v)}` };
    case 'reminder_2h_sms':
      return { text: `Muleshoe Body Studio: your visit is today at ${fmtTime(v.start)}. ${site.street}. See you soon!` };
    default:
      throw new Error('unknown reminder ' + kind);
  }
}

export async function notifyStudio(v: VisitInfo, verb: 'booked' | 'cancelled' | 'moved', extraHtml = '') {
  const to = env('STUDIO_NOTIFY_EMAIL');
  if (!to) return;
  const label = { booked: 'New booking', cancelled: 'Cancelled', moved: 'Moved' }[verb];
  const subject = `${label}: ${v.clientName}, ${when(v)}`;
  const html = shell({ booked: 'New booking', cancelled: 'Visit cancelled', moved: 'Visit moved' }[verb], `${verb === 'moved' ? '<p>New time:</p>' : ''}${visitBlock(v)}<p>${esc(v.clientName)} · ${esc(v.phone)}${v.email ? ' · ' + esc(v.email) : ''}</p>${extraHtml}
<p>${button(siteUrl() + '/studio', 'Open the studio dashboard')}</p>`);
  await sendEmail(to, subject, html, subject, { appointmentId: v.appointmentId, kind: `studio_${verb}` }).catch(() => {});
}

// ---------- payments ----------

const dollars = (c: number) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0 });

export interface PayInfo { clientId: string; clientName: string; phone: string; email: string | null; planName: string; amountCents: number; kind: string; payToken: string }
export const payUrl = (token: string) => `${siteUrl()}/pay/${token}`;

/** Sends a "here's your secure payment link" message. Texts only go to people who agreed to texts. */
export async function sendPayLink(p: PayInfo, opts: { sms: boolean; email: boolean }) {
  const ctx = { clientId: p.clientId, kind: 'pay_link' };
  const price = p.kind === 'subscription' ? `${dollars(p.amountCents)}/month` : dollars(p.amountCents);
  const jobs: Promise<unknown>[] = [];
  if (opts.email && p.email) {
    const html = shell('Your secure payment link', `<p>Hi ${esc(first(p.clientName))}, here's the link to pay for your <b>${esc(p.planName)}</b> (${price}).</p>
<p>You can pay by card, or choose Affirm or Klarna at checkout to pay over time where available.</p>
<p style="margin:20px 0">${button(payUrl(p.payToken), 'Pay securely')}</p><p style="font-size:14px;color:#6d5662">Payments are processed by Stripe. We never see your card number.</p>`);
    jobs.push(sendEmail(p.email, `Your payment link: ${p.planName}`, html, `Pay for your ${p.planName} (${price}): ${payUrl(p.payToken)}`, ctx));
  }
  if (opts.sms) jobs.push(sendSms(p.phone, `Muleshoe Body Studio: here's your secure link to pay for your ${p.planName} (${price}): ${payUrl(p.payToken)}`, ctx));
  const r = await Promise.allSettled(jobs);
  return { sent: r.filter((x) => x.status === 'fulfilled').length, tried: jobs.length };
}

export async function sendPurchaseConfirmation(p: Omit<PayInfo, 'payToken'> & { sessions: number | null; sessionsPerMonth: number | null }) {
  const ctx = { clientId: p.clientId, kind: 'purchase' };
  const studioTo = env('STUDIO_NOTIFY_EMAIL');
  const what = p.kind === 'package' ? `${p.sessions} sessions are ready for you to book.`
    : p.kind === 'subscription' ? `Your membership is active${p.sessionsPerMonth ? ` and includes ${p.sessionsPerMonth} sessions a month` : ''}. It renews monthly until you cancel.`
    : 'Your session is paid.';
  const jobs: Promise<unknown>[] = [];
  if (p.email) {
    const html = shell('Payment received', `<p>Thank you, ${esc(first(p.clientName))}. We received your payment for the <b>${esc(p.planName)}</b>.</p><p>${esc(what)}</p>
<p style="margin:20px 0">${button(siteUrl() + '/book', 'Book your next session')}</p><p style="font-size:14px;color:#6d5662">Stripe emails your receipt separately.</p>`);
    jobs.push(sendEmail(p.email, `Payment received: ${p.planName}`, html, `Thank you! We received your payment for the ${p.planName}. ${what} Book: ${siteUrl()}/book`, ctx));
  }
  if (studioTo) {
    const subject = `Paid: ${p.clientName}, ${p.planName} (${dollars(p.amountCents)}${p.kind === 'subscription' ? '/mo' : ''})`;
    jobs.push(sendEmail(studioTo, subject, shell('New payment', `<p>${esc(subject)}</p><p>${button(siteUrl() + '/studio/clients/' + p.clientId, 'Open client')}</p>`), subject, { clientId: p.clientId, kind: 'studio_paid' }));
  }
  await Promise.allSettled(jobs);
}
