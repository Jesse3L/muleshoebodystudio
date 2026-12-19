// Booking requests: the safety net under online booking. Anyone who asks for a visit but doesn't
// end up with a confirmed booking lands here, and staff work the list until each one is booked or closed.
//   time_request  "none of these times work": they asked for a day and time of day
//   fallback      online booking failed on our side; we saved their chosen time instead of losing them
//   unfinished    they typed a name and mobile number on /book and left without pressing Book
import { dbConfigured, q } from './db';
import { button, emailConfigured, esc, first, sendEmail, sendSms, shell, siteUrl } from './notify';
import { site } from '../site';
import { fmtDayShort, fmtTime, studioDate, studioInstant, toMinutes, TZ } from './time';
import { prettyPhone } from './validate';

export type RequestKind = 'time_request' | 'fallback' | 'unfinished';
export const TIME_OF_DAY: Record<string, string> = {
  any: 'Any time', morning: 'Morning (8 to 11)', midday: 'Midday (11 to 2)', afternoon: 'Afternoon (2 to 5)',
};
/** Unfinished forms only show up for staff after this long, so people still on the page aren't called. */
export const UNFINISHED_GRACE_MIN = 30;

export interface NewRequest {
  kind: RequestKind; name: string; phone: string; email: string | null; serviceId: string | null;
  preferredDate: string | null; preferredTime: string; note: string; smsConsent: boolean; touch?: Record<string, string>;
}

export interface BookingRequest {
  id: string; kind: RequestKind; status: string; name: string; phone: string; email: string | null; service_id: string | null;
  service_name?: string | null; preferred_date: string | null; preferred_time: string; note: string; sms_consent: boolean;
  client_id: string | null; appointment_id: string | null; attempts: number; created_at: string; handled_at: string | null;
}

/** "Tue, Dec 22, morning" style label for what they asked for. */
export function preferenceLabel(r: { preferred_date: string | null; preferred_time: string }) {
  const day = r.preferred_date ? fmtDayShort(String(r.preferred_date).slice(0, 10)) : 'Any day';
  const t = r.preferred_time;
  if (/^\d{2}:\d{2}$/.test(t)) return `${day} at ${fmtTime(studioInstant(String(r.preferred_date).slice(0, 10), toMinutes(t)))}`;
  return `${day}, ${(TIME_OF_DAY[t] ?? TIME_OF_DAY.any).toLowerCase()}`;
}

/** Wall-clock "HH:MM" of an instant in studio time. */
export function studioHHMM(d: Date) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
}

/**
 * Saves a request. Returns the saved row, or null when it was deliberately not saved
 * (an unfinished form from someone who has since booked).
 */
export async function saveRequest(r: NewRequest): Promise<BookingRequest | null> {
  const client = (await q<any>('select id from clients where phone = $1', [r.phone]))[0];
  if (r.kind === 'unfinished') {
    // They booked (or asked for a time) after typing their number: nothing to chase.
    const done = (await q<any>(
      `select 1 from appointments a join clients c on c.id = a.client_id
       where c.phone = $1 and a.created_at > now() - interval '2 hours' and a.status <> 'cancelled'
       union all select 1 from booking_requests where phone = $1 and kind <> 'unfinished' and created_at > now() - interval '2 hours'`,
      [r.phone],
    )).length > 0;
    if (done) return null;
    // One open unfinished row per number: refresh it instead of stacking copies.
    const existing = (await q<BookingRequest>(
      `update booking_requests set name = $2, email = coalesce($3, email), service_id = coalesce($4, service_id),
         note = case when $5 <> '' then $5 else note end, updated_at = now()
       where id = (select id from booking_requests where phone = $1 and kind = 'unfinished' and status = 'open' order by created_at desc limit 1)
       returning *`, [r.phone, r.name, r.email, r.serviceId, r.note],
    ))[0];
    if (existing) return existing;
  } else {
    // A real request replaces any unfinished form from the same number.
    await q(`update booking_requests set status = 'closed', handled_at = now(), note = note || ' (followed by a request)', updated_at = now()
             where phone = $1 and kind = 'unfinished' and status = 'open'`, [r.phone]);
  }
  return (await q<BookingRequest>(
    `insert into booking_requests (kind, name, phone, email, service_id, preferred_date, preferred_time, note, sms_consent, client_id, touch, studio_nudged_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, case when $1 = 'unfinished' then null else now() end) returning *`,
    [r.kind, r.name, r.phone, r.email, r.serviceId, r.preferredDate, r.preferredTime || 'any', r.note, r.smsConsent, client?.id ?? null, r.touch ?? {}],
  ))[0];
}

/** Inside a booking transaction: any open request from this number is now answered. */
export async function markRequestsBooked(c: { query: (t: string, p?: unknown[]) => Promise<any> }, phone: string, appointmentId: string, staffId?: string | null) {
  await c.query(
    `update booking_requests set status = 'booked', appointment_id = $2, handled_by = $3, handled_at = now(), updated_at = now()
     where phone = $1 and status = 'open'`, [phone, appointmentId, staffId ?? null],
  );
}

export const SERVICE_IDS = new Set(['assessment', 'session', 'session-full']);
const serviceNames: Record<string, string> = { assessment: 'Free assessment & demo', session: 'Targeted session', 'session-full': 'Full-body session' };
const kindTitle: Record<RequestKind, string> = {
  time_request: 'Time request', fallback: 'Online booking failed: please confirm by phone', unfinished: 'Started booking, did not finish',
};

function requestBlock(r: Pick<BookingRequest, 'name' | 'phone' | 'email' | 'service_id' | 'preferred_date' | 'preferred_time' | 'note'>) {
  const row = (k: string, v: string) => `<tr><td style="padding:6px 0;color:#6d5662;vertical-align:top">${k}</td><td style="padding:6px 0;text-align:right">${v}</td></tr>`;
  return `<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:16px">
${row('Name', `<b>${esc(r.name || 'No name given')}</b>`)}
${row('Mobile', `<a href="tel:${esc(r.phone)}" style="color:#d41f2b">${esc(prettyPhone(r.phone))}</a>`)}
${r.email ? row('Email', esc(r.email)) : ''}
${row('Visit', esc(serviceNames[r.service_id ?? ''] ?? 'Not chosen'))}
${row('Wants', esc(preferenceLabel(r)))}
${r.note ? row('Note', esc(r.note)) : ''}</table>`;
}

/** Tells the studio right away about a time request or a failed booking. Works with no database. */
export async function notifyStudioOfRequest(r: NewRequest & { id?: string }) {
  const to = process.env.STUDIO_NOTIFY_EMAIL;
  const label = r.kind === 'fallback' ? 'Call to confirm' : 'Booking request';
  const subject = `${label}: ${r.name}, ${preferenceLabel({ preferred_date: r.preferredDate, preferred_time: r.preferredTime })}`;
  const jobs: Promise<unknown>[] = [];
  if (to) {
    const intro = r.kind === 'fallback'
      ? `<p>${esc(first(r.name))} tried to book online but the booking didn't go through on our side. They've been told you'll call or text to confirm. Their time may still be open: book it for them in the dashboard.</p>`
      : `<p>${esc(first(r.name))} couldn't find a time that works and asked for this one. Call or text them to set it up.</p>`;
    jobs.push(sendEmail(to, subject, shell(kindTitle[r.kind], `${intro}${requestBlock({ name: r.name, phone: r.phone, email: r.email, service_id: r.serviceId, preferred_date: r.preferredDate, preferred_time: r.preferredTime, note: r.note })}
<p>${button(siteUrl() + '/studio/requests', 'Open booking requests')}</p>`), subject, { kind: 'studio_request' }));
  }
  // Optional: a text to the studio's own phone (set STUDIO_NOTIFY_SMS once texting is live).
  const studioPhone = process.env.STUDIO_NOTIFY_SMS;
  if (studioPhone) jobs.push(sendSms(studioPhone, `${label}: ${r.name} ${prettyPhone(r.phone)}, wants ${preferenceLabel({ preferred_date: r.preferredDate, preferred_time: r.preferredTime })}. ${siteUrl()}/studio/requests`, { kind: 'studio_request' }));
  const out = await Promise.allSettled(jobs);
  // true only when a message really went out (with no keys set, sends are skipped)
  return out.some((x) => x.status === 'fulfilled' && (x.value as any)?.ok);
}

/** Lets the person know we have their request and what happens next. */
export async function acknowledgeRequest(r: NewRequest) {
  const want = preferenceLabel({ preferred_date: r.preferredDate, preferred_time: r.preferredTime });
  const next = `We'll call or text you during studio hours (${site.hours}) to set your time.`;
  const jobs: Promise<unknown>[] = [];
  if (r.email) {
    const title = r.kind === 'fallback' ? 'We have your request' : 'Got it, we\'ll find you a time';
    const lead = r.kind === 'fallback'
      ? `<p>Hi ${esc(first(r.name))}, online booking didn't finish on our end, so we saved your details and the time you picked instead. You don't need to do anything else.</p>`
      : `<p>Hi ${esc(first(r.name))}, thanks for letting us know when works for you.</p>`;
    jobs.push(sendEmail(r.email, r.kind === 'fallback' ? 'We have your visit request' : 'We got your booking request',
      shell(title, `${lead}<p><b>You asked for:</b> ${esc(want)}</p><p>${esc(next)} Need it sooner? Call ${esc(site.phone)}.</p>`),
      `Thanks, ${first(r.name)}. You asked for ${want}. ${next} Call ${site.phone} if you need it sooner.`, { kind: 'request_ack' }));
  }
  if (r.smsConsent) {
    jobs.push(sendSms(r.phone, `Muleshoe Body Studio: we got your request for ${want}. We'll call or text to set your time. Questions? ${site.phone}. Reply STOP to opt out.`, { kind: 'request_ack' }));
  }
  await Promise.allSettled(jobs);
}

/** Open requests staff should work, oldest first. Unfinished forms appear after a grace period. */
export async function openRequests(): Promise<BookingRequest[]> {
  return q<BookingRequest>(
    `select r.*, to_char(r.preferred_date,'YYYY-MM-DD') preferred_date, s.name service_name from booking_requests r left join services s on s.id = r.service_id
     where r.status = 'open' and (r.kind <> 'unfinished' or r.updated_at < now() - make_interval(mins => $1))
     order by case r.kind when 'fallback' then 0 when 'time_request' then 1 else 2 end, r.created_at`, [UNFINISHED_GRACE_MIN],
  );
}

export async function openRequestCount() {
  if (!dbConfigured()) return 0;
  return (await q<{ n: number }>(
    `select count(*)::int n from booking_requests where status = 'open' and (kind <> 'unfinished' or updated_at < now() - make_interval(mins => $1))`, [UNFINISHED_GRACE_MIN],
  ).catch(() => [{ n: 0 }]))[0].n;
}

/** Open time requests for one day: listed in the studio's cancellation email so the freed time can go to someone who wanted it. */
export async function requestsForDay(date: string) {
  return q<BookingRequest>(
    `select *, to_char(preferred_date,'YYYY-MM-DD') preferred_date from booking_requests
     where status = 'open' and kind in ('time_request','fallback') and (preferred_date = $1::date or preferred_date is null) order by created_at limit 5`, [date],
  );
}

/**
 * Cron: one digest email to the studio listing requests nobody has dealt with:
 * new unfinished forms, and any request still open a day after the last reminder.
 * At most one digest every 2 hours.
 */
export async function runRequestDigest(opts: { force?: boolean } = {}) {
  const to = process.env.STUDIO_NOTIFY_EMAIL;
  if (!to || !emailConfigured()) return { skipped: 'no studio email' };
  if (!opts.force) {
    const recent = (await q(`select 1 from message_log where kind = 'studio_request_digest' and status = 'sent' and created_at > now() - interval '2 hours' limit 1`)).length;
    if (recent) return { skipped: 'sent recently' };
  }
  const due = await q<BookingRequest>(
    `select r.*, to_char(r.preferred_date,'YYYY-MM-DD') preferred_date from booking_requests r
     where r.status = 'open' and (
       (r.studio_nudged_at is null and r.updated_at < now() - make_interval(mins => $1))
       or r.studio_nudged_at < now() - interval '20 hours')
     order by r.created_at limit 30`, [UNFINISHED_GRACE_MIN],
  );
  if (!due.length) return { sent: 0 };
  const items = due.map((r) => `<li style="margin:0 0 12px"><b>${esc(r.name || 'No name')}</b> · <a href="tel:${esc(r.phone)}" style="color:#d41f2b">${esc(prettyPhone(r.phone))}</a><br>
<span style="color:#6d5662">${esc(kindTitle[r.kind])} · ${esc(preferenceLabel(r))} · since ${esc(studioDate(new Date(r.created_at)))}${r.attempts ? ` · tried ${r.attempts}x` : ''}</span></li>`).join('');
  const subject = `${due.length} booking request${due.length === 1 ? '' : 's'} waiting for a call`;
  await sendEmail(to, subject, shell('Booking requests waiting', `<p>These people asked for a visit but aren't booked yet:</p><ul style="padding-left:18px">${items}</ul>
<p>${button(siteUrl() + '/studio/requests', 'Open booking requests')}</p>`), subject, { kind: 'studio_request_digest' });
  await q(`update booking_requests set studio_nudged_at = now() where id = any($1::uuid[])`, [due.map((r) => r.id)]);
  return { sent: due.length };
}
