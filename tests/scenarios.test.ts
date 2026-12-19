// End-to-end booking scenarios against a real Postgres database.
// Run with: TEST_DATABASE_URL=postgres://... npm test   (the database is wiped; never point it at production)
// Each scenario is something a real visitor or staff member can do; together they prove that every
// path ends in a booking, or in a request the studio can see and call back.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

let db: typeof import('../src/lib/db');
let booking: typeof import('../src/lib/booking');
let requests: typeof import('../src/lib/requests');
let time: typeof import('../src/lib/time');
let bookApi: typeof import('../src/pages/api/book');
let requestApi: typeof import('../src/pages/api/request');
let moveApi: typeof import('../src/pages/api/reschedule');
let texting: typeof import('../src/lib/texting');

// beacon = true sends it the way the browser's sendBeacon does (text/plain)
const call = (mod: { POST: any }, body: unknown, beacon = false) =>
  mod.POST({ request: new Request('http://x/api', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': beacon ? 'text/plain' : 'application/json' } }), clientAddress: '127.0.0.' + Math.floor(Math.random() * 250) });

/** The first Monday at least 3 days out: always open, always inside the booking window. */
function openDay() {
  let d = time.addDays(time.studioDate(new Date()), 3);
  while (time.weekday(d) !== 1) d = time.addDays(d, 1);
  return d;
}
const at = (date: string, hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return time.studioInstant(date, h * 60 + m); };
const person = (n: number) => ({ name: `Test Person ${n}`, phone: `+1806555${String(1000 + n)}`, email: `t${n}@example.com` });
const book = (o: { service?: string; start: Date; n: number; source?: 'web' | 'studio'; payType?: 'auto' | 'single' }) =>
  booking.createBooking({ serviceId: o.service ?? 'session', start: o.start, ...person(o.n), smsConsent: true, goal: '', source: o.source ?? 'web', payType: o.payType });

run('booking scenarios', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    for (const k of ['RESEND_API_KEY', 'TWILIO_ACCOUNT_SID', 'STRIPE_SECRET_KEY', 'STUDIO_NOTIFY_EMAIL', 'STUDIO_NOTIFY_SMS']) delete process.env[k];
    db = await import('../src/lib/db');
    // fresh schema
    await db.q('drop schema public cascade; create schema public;');
    const dir = new URL('../db/migrations/', import.meta.url);
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) await db.q(readFileSync(new URL(f, dir), 'utf8'));
    booking = await import('../src/lib/booking');
    requests = await import('../src/lib/requests');
    time = await import('../src/lib/time');
    bookApi = await import('../src/pages/api/book');
    requestApi = await import('../src/pages/api/request');
    moveApi = await import('../src/pages/api/reschedule');
    texting = await import('../src/lib/texting');
  });
  beforeEach(async () => {
    await db.q(`truncate booking_requests, appointment_spots, scheduled_messages, message_log, payments, client_plans, appointments, clients, rate_hits, audit_log, outreach_log cascade`);
  });
  afterAll(async () => { await db.getPool().end(); });

  it('1. a visitor books an open time: visit, machine spot and reminders are all saved', async () => {
    const day = openDay();
    const res = await call(bookApi, { service: 'assessment', start: at(day, '09:00').toISOString(), ...person(1), smsConsent: true });
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.token).toMatch(/^[a-f0-9]{36}$/);
    const appt = (await db.q(`select * from appointments`))[0];
    expect(appt.status).toBe('booked');
    expect(appt.pay_type).toBe('free');
    expect((await db.q(`select * from appointment_spots`)).length).toBe(1);
    const kinds = (await db.q(`select kind from scheduled_messages order by kind`)).map((r) => r.kind);
    expect(kinds).toEqual(['reminder_24h_sms', 'reminder_2h_sms', 'reminder_48h_email']);
  });

  it('2. that time disappears for a full-body session but a second targeted client still fits', async () => {
    const day = openDay();
    await book({ start: at(day, '10:00'), n: 1 });
    const full = await booking.availability((await booking.getService('session-full'))!, day, 1);
    const targeted = await booking.availability((await booking.getService('session'))!, day, 1);
    expect(full[0].times).not.toContain(at(day, '10:00').toISOString());
    expect(targeted[0].times).toContain(at(day, '10:00').toISOString());
  });

  it('3. two people press Book on the last spot at the same moment: exactly one gets it', async () => {
    const day = openDay();
    await book({ start: at(day, '11:00'), n: 1 });
    const results = await Promise.allSettled([book({ start: at(day, '11:00'), n: 2 }), book({ start: at(day, '11:00'), n: 3 })]);
    expect(results.filter((r) => r.status === 'fulfilled').length).toBe(1);
    const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(lost.reason.code).toBe('slot_taken');
  });

  it('4. a taken time returns a clear "pick another" answer, not an error page', async () => {
    const day = openDay();
    await book({ service: 'session-full', start: at(day, '13:00'), n: 1 });
    const res = await call(bookApi, { service: 'session', start: at(day, '13:00').toISOString(), ...person(2) });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('slot_taken');
  });

  it('5. none of the times work: the request is saved for the studio and the form says so', async () => {
    const day = openDay();
    const res = await call(requestApi, { kind: 'time_request', service: 'assessment', ...person(4), preferredDate: day, preferredTime: 'afternoon', smsConsent: true });
    expect(res.status).toBe(200);
    const open = await requests.openRequests();
    expect(open.length).toBe(1);
    expect(open[0].kind).toBe('time_request');
    expect(requests.preferenceLabel(open[0])).toContain('afternoon');
  });

  it('6. a request with a bad phone number gets field errors back instead of disappearing', async () => {
    const res = await call(requestApi, { kind: 'time_request', name: 'A', phone: '123' });
    expect(res.status).toBe(422);
    const j = await res.json();
    expect(Object.keys(j.fields)).toEqual(['name', 'phone']);
  });

  it('7. booking fails on our side: details and chosen time are kept as a "call to confirm" request', async () => {
    const day = openDay();
    await db.q('alter table appointments rename to appointments_down');
    try {
      const res = await call(bookApi, { service: 'session', start: at(day, '14:00').toISOString(), ...person(5), smsConsent: true });
      expect(res.status).toBe(202);
      expect((await res.json()).requested).toBe(true);
    } finally {
      await db.q('alter table appointments_down rename to appointments');
    }
    const r = (await db.q(`select *, to_char(preferred_date,'YYYY-MM-DD') d from booking_requests`))[0];
    expect(r.kind).toBe('fallback');
    expect(r.d).toBe(day);
    expect(r.preferred_time).toBe('14:00');
  });

  it('8. someone leaves the form after typing their number: it shows for staff after the grace period, once', async () => {
    await call(requestApi, { kind: 'unfinished', ...person(6), service: 'assessment' }, true);
    await call(requestApi, { kind: 'unfinished', ...person(6), service: 'session' }, true);
    expect((await db.q(`select * from booking_requests`)).length).toBe(1);
    expect((await requests.openRequests()).length).toBe(0); // still inside the 30-minute grace period
    await db.q(`update booking_requests set updated_at = now() - interval '31 minutes'`);
    expect((await requests.openRequests()).length).toBe(1);
  });

  it('9. if they come back and book, their unfinished form and time request clear themselves', async () => {
    const day = openDay();
    await call(requestApi, { kind: 'unfinished', ...person(7) }, true);
    await call(requestApi, { kind: 'time_request', ...person(7), preferredTime: 'morning' });
    await book({ start: at(day, '08:00'), n: 7 });
    expect((await db.q(`select status from booking_requests where status = 'open'`)).length).toBe(0);
    expect((await db.q(`select * from booking_requests where status = 'booked'`)).length).toBe(1);
    // and a late beacon after booking is ignored
    await call(requestApi, { kind: 'unfinished', ...person(7) }, true);
    expect((await db.q(`select * from booking_requests where status = 'open'`)).length).toBe(0);
  });

  it('10. staff book someone from the requests list by phone', async () => {
    const day = openDay();
    await call(requestApi, { kind: 'time_request', ...person(8), preferredDate: day, preferredTime: 'morning' });
    const r = await book({ start: at(day, '09:30'), n: 8, source: 'studio' });
    const req = (await db.q(`select * from booking_requests`))[0];
    expect(req.status).toBe('booked');
    expect(req.appointment_id).toBe(r.appointment.id);
  });

  it('11. a client moves their own visit: time, spot and reminders move; plan and link stay', async () => {
    const day = openDay();
    const r = await book({ start: at(day, '15:00'), n: 9 });
    const res = await call(moveApi, { token: r.appointment.manage_token, start: at(day, '15:30').toISOString() });
    expect(res.status).toBe(200);
    const a = (await db.q(`select * from appointments where id = $1`, [r.appointment.id]))[0];
    expect(new Date(a.starts_at).toISOString()).toBe(at(day, '15:30').toISOString());
    expect(a.manage_token).toBe(r.appointment.manage_token);
    expect(a.reschedule_count).toBe(1);
    const spot = (await db.q(`select lower(during) s from appointment_spots where appointment_id = $1`, [a.id]))[0];
    expect(new Date(spot.s).toISOString()).toBe(at(day, '15:30').toISOString());
    const rem = (await db.q(`select send_at from scheduled_messages where appointment_id = $1 and kind = 'reminder_2h_sms' and status = 'pending'`, [a.id]))[0];
    expect(new Date(rem.send_at).getTime()).toBe(at(day, '15:30').getTime() - 2 * 3600_000);
  });

  it('12. a full-body client can shift by 15 minutes even though their own visit overlaps the new time', async () => {
    const day = openDay();
    const r = await book({ service: 'session-full', start: at(day, '10:00'), n: 10 });
    const out = await booking.rescheduleAppointment(r.appointment.id, at(day, '10:15'), { source: 'web' });
    expect(new Date(out.appointment.starts_at).toISOString()).toBe(at(day, '10:15').toISOString());
  });

  it('13. moving into a taken time is refused and the visit stays where it was', async () => {
    const day = openDay();
    const mine = await book({ start: at(day, '08:00'), n: 11 });
    await book({ service: 'session-full', start: at(day, '12:00'), n: 12 });
    await expect(booking.rescheduleAppointment(mine.appointment.id, at(day, '12:00'), { source: 'web' })).rejects.toMatchObject({ code: 'slot_taken' });
    const a = (await db.q(`select starts_at from appointments where id = $1`, [mine.appointment.id]))[0];
    expect(new Date(a.starts_at).toISOString()).toBe(at(day, '08:00').toISOString());
  });

  it('14. self-service moves are capped; after that the page asks them to call', async () => {
    const day = openDay();
    const r = await book({ start: at(day, '08:00'), n: 13 });
    for (const t of ['08:15', '08:30', '08:45']) await booking.rescheduleAppointment(r.appointment.id, at(day, t), { source: 'web' });
    await expect(booking.rescheduleAppointment(r.appointment.id, at(day, '09:00'), { source: 'web' })).rejects.toMatchObject({ code: 'too_many' });
    // staff can still move it
    await booking.rescheduleAppointment(r.appointment.id, at(day, '09:00'), { source: 'studio' });
  });

  it('15. a cancellation frees the time for the next person and lists who asked for that day', async () => {
    const day = openDay();
    const r = await book({ service: 'session-full', start: at(day, '16:00'), n: 14 });
    await call(requestApi, { kind: 'time_request', ...person(15), preferredDate: day, preferredTime: 'afternoon' });
    await booking.cancelAppointment(r.appointment.id, {});
    expect((await db.q(`select * from scheduled_messages where status = 'pending'`)).length).toBe(0);
    const waiting = await requests.requestsForDay(day);
    expect(waiting.map((w) => w.name)).toEqual(['Test Person 15']);
    await book({ service: 'session-full', start: at(day, '16:00'), n: 15 });
  });

  it('16. a plan client books: the visit draws from their plan, and the last session falls back to pay-per-visit', async () => {
    const day = openDay();
    const c = (await book({ start: at(day, '08:00'), n: 16 })).client;
    const plan = (await db.q(`insert into client_plans (client_id, offer_id, name, kind, sessions_total, amount_cents, status, paid_at)
      values ($1,'plan12','2-session test plan','package',2,1000,'active',now()) returning id`, [c.id]))[0];
    const second = await book({ start: at(day, '09:00'), n: 16 });
    const third = await book({ start: at(day, '10:00'), n: 16 });
    const fourth = await book({ start: at(day, '11:00'), n: 16 });
    expect(second.appointment.client_plan_id).toBe(plan.id);
    expect(third.appointment.client_plan_id).toBe(plan.id);
    expect(fourth.appointment.pay_type).toBe('single');
  });

  it('17. the studio gets one digest of requests nobody has called yet, not one per cron run', async () => {
    process.env.STUDIO_NOTIFY_EMAIL = 'studio@example.com';
    process.env.RESEND_API_KEY = 'test'; process.env.EMAIL_FROM = 'x@example.com';
    const realFetch = globalThis.fetch;
    let sent = 0;
    globalThis.fetch = (async () => { sent++; return new Response(JSON.stringify({ id: 'e1' }), { status: 200 }); }) as any;
    try {
      await call(requestApi, { kind: 'unfinished', ...person(17) }, true);
      await db.q(`update booking_requests set updated_at = now() - interval '40 minutes'`);
      const first = await requests.runRequestDigest();
      const again = await requests.runRequestDigest();
      expect(first).toEqual({ sent: 1 });
      expect(again).toEqual({ skipped: 'sent recently' });
      expect(sent).toBe(1);
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.STUDIO_NOTIFY_EMAIL; delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM;
    }
  });

  describe('staff texting', () => {
    let sent: { url: string; body: string }[] = [];
    const realFetch = globalThis.fetch;
    beforeEach(() => {
      sent = [];
      Object.assign(process.env, { TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32), TWILIO_API_KEY_SID: 'SK' + 'c'.repeat(32), TWILIO_API_KEY_SECRET: 's'.repeat(32), TWILIO_MESSAGING_SERVICE_SID: 'MG' + 'b'.repeat(32), RESEND_API_KEY: 'r', EMAIL_FROM: 'x@example.com' });
      globalThis.fetch = (async (url: any, init: any) => { sent.push({ url: String(url), body: String(init?.body ?? '') }); return new Response(JSON.stringify({ sid: 'SM1', id: 'e1' }), { status: 200 }); }) as any;
    });
    afterAll(() => { globalThis.fetch = realFetch; for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_API_KEY_SID', 'TWILIO_API_KEY_SECRET', 'TWILIO_MESSAGING_SERVICE_SID', 'RESEND_API_KEY', 'EMAIL_FROM']) delete process.env[k]; });
    const staffId = async () => (await db.q(`insert into staff (email, name, role, password_hash) values ('m'||gen_random_uuid()||'@x.com','Mindy','staff','x') returning id`))[0].id;

    it('18. Mindy texts a client who agreed to texts; it shows in their conversation with an opt-out line the first time only', async () => {
      const day = openDay();
      const c = (await book({ start: at(day, '09:00'), n: 18 })).client;
      const sid = await staffId();
      await db.q(`delete from message_log`);
      await texting.sendStaffText(c, 'See you Monday!', sid);
      await texting.sendStaffText(c, 'Running 5 min late?', sid);
      const convo = await texting.conversation(c.id);
      expect(convo.map((m: any) => m.body)).toEqual(['See you Monday! Reply STOP to opt out.', 'Running 5 min late?']);
      expect(sent.filter((x) => x.url.includes('twilio')).length).toBe(2);
      // placeholders count as not set up
      process.env.TWILIO_API_KEY_SID = 'paste-here';
      const notify = await import('../src/lib/notify');
      expect(notify.smsConfigured()).toBe(false);
      process.env.TWILIO_API_KEY_SID = 'SK' + 'c'.repeat(32);
      // studio number shares a Messaging Service with another business: a From number wins,
      // and a placeholder or missing service SID does not switch texting off
      process.env.TWILIO_MESSAGING_SERVICE_SID = 'paste-here';
      process.env.TWILIO_FROM = '+18062554200';
      expect(notify.smsConfigured()).toBe(true);
      await texting.sendStaffText(c, 'From check', sid);
      const last = sent.filter((x) => x.url.includes('twilio')).pop()!;
      expect(last.body).toContain('From=%2B18062554200');
      expect(last.body).not.toContain('MessagingServiceSid');
      delete process.env.TWILIO_MESSAGING_SERVICE_SID;
      expect(notify.smsConfigured()).toBe(true);
      delete process.env.TWILIO_FROM;
      process.env.TWILIO_MESSAGING_SERVICE_SID = 'MG' + 'b'.repeat(32);
    });

    it('19. no texts to someone without consent or who replied STOP', async () => {
      const sid = await staffId();
      const c = (await db.q(`insert into clients (name, phone) values ('No Consent','+18065559001') returning *`))[0];
      await expect(texting.sendStaffText(c, 'hi there', sid)).rejects.toThrow(/agreed to texts/);
      const s = (await db.q(`insert into clients (name, phone, sms_consent_at, sms_opted_out_at) values ('Stopped','+18065559002', now(), now()) returning *`))[0];
      await expect(texting.sendStaffText(s, 'hi there', sid)).rejects.toThrow(/STOP/);
      expect(sent.length).toBe(0);
    });

    it('20. review requests: text with follow-up consent, email otherwise, never twice in 90 days', async () => {
      const sid = await staffId();
      await expect(texting.requestReview({ id: 'x' } as any, sid)).rejects.toThrow(/review link/);
      await texting.saveReviewLinks({ google: 'https://g.page/r/test/review', facebook: '' });
      const t = (await db.q(`insert into clients (name, phone, sms_consent_at, marketing_consent_at) values ('Text Me','+18065559003', now(), now()) returning *`))[0];
      expect(await texting.requestReview(t, sid)).toMatch(/texted/);
      await expect(texting.requestReview(t, sid)).rejects.toThrow(/90 days/);
      const e = (await db.q(`insert into clients (name, phone, email, sms_consent_at) values ('Email Me','+18065559004','e@example.com', now()) returning *`))[0];
      expect(await texting.requestReview(e, sid)).toMatch(/emailed/);
      expect(sent.find((x) => x.url.includes('resend'))!.body).toContain('g.page/r/test/review');
    });
  });
});
