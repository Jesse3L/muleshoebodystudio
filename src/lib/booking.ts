import { q, tx } from './db';
import { daySlots, pickSpots, type Busy, type Hours } from './slots';
import { addDays, studioDate, studioInstant, weekday, isDate } from './time';
import { planForVisit, settlePlan } from './plans';
import { markRequestsBooked } from './requests';

export const BOOKING_WINDOW_DAYS = 45;
export const PUBLIC_NOTICE_MIN = 60;
export const SMS_CONSENT_TEXT =
  'Yes, text me appointment confirmations and reminders from Muleshoe Body Studio. Msg frequency varies, about 3 per visit. Msg & data rates may apply. Reply STOP to opt out, HELP for help.';
export const MARKETING_CONSENT_TEXT =
  'Yes, Muleshoe Body Studio may text me follow-ups and offers at this number. Up to 4 msgs/month. Consent is not a condition of purchase. Msg & data rates may apply. Reply STOP to opt out.';

export interface Service {
  id: string; name: string; name_es: string | null; description: string;
  duration_min: number; spots: number; price_cents: number; public: boolean; active: boolean; sort: number;
}

export async function listServices(publicOnly = true): Promise<Service[]> {
  return q<Service>(
    `select * from services where active ${publicOnly ? 'and public' : ''} order by sort, name`,
  );
}

export async function getService(id: string) {
  return (await q<Service>('select * from services where id = $1 and active', [id]))[0] ?? null;
}

async function loadHours(): Promise<Record<number, Hours>> {
  const rows = await q<{ weekday: number; opens: string | null; closes: string | null }>('select * from business_hours');
  return Object.fromEntries(rows.map((r) => [r.weekday, { opens: r.opens, closes: r.closes }]));
}

async function loadBusy(from: Date, to: Date, excludeAppointment?: string): Promise<Busy[]> {
  const rows = await q<{ spot: number; s: Date; e: Date }>(
    `select spot, lower(during) s, upper(during) e from appointment_spots
     where active and during && tstzrange($1, $2) and ($3::uuid is null or appointment_id <> $3::uuid)`,
    [from, to, excludeAppointment ?? null],
  );
  return rows.map((r) => ({ spot: r.spot, start: new Date(r.s), end: new Date(r.e) }));
}

/** Open times per day for a service, from `from` for `days` days. */
export async function availability(service: Service, from: string, days: number, opts: { noticeMin?: number; excludeAppointment?: string } = {}) {
  const hours = await loadHours();
  const to = addDays(from, days);
  const closed = new Set(
    (await q<{ day: string }>(`select to_char(day,'YYYY-MM-DD') as day from closures where day >= $1 and day < $2`, [from, to])).map((r) => r.day),
  );
  const busy = await loadBusy(studioInstant(from, 0), studioInstant(to, 0), opts.excludeAppointment);
  const now = new Date();
  const out: { date: string; times: string[] }[] = [];
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i);
    const slots = daySlots({
      date, hours: hours[weekday(date)], closed: closed.has(date), service, busy, now,
      noticeMin: opts.noticeMin ?? PUBLIC_NOTICE_MIN,
    });
    if (hours[weekday(date)]?.opens && !closed.has(date)) out.push({ date, times: slots.map((s) => s.toISOString()) });
  }
  return out;
}

export class BookingError extends Error {
  constructor(public code: 'slot_taken' | 'invalid' | 'closed' | 'too_many', message: string) { super(message); }
}

export interface NewBooking {
  serviceId: string; start: Date; name: string; phone: string; email: string | null;
  smsConsent: boolean; marketingConsent?: boolean; goal: string;
  /** 'auto' uses the client's plan or membership when they have one; 'single' always charges per visit */
  payType?: 'auto' | 'single';
  touch?: Record<string, string>;
  source: 'web' | 'studio'; staffId?: string | null; language?: 'en' | 'es';
  /** staff may book outside hours / with no notice */
  override?: boolean;
}

export async function createBooking(b: NewBooking) {
  const service = await getService(b.serviceId);
  if (!service) throw new BookingError('invalid', 'That service is not available.');
  if (b.source === 'web' && !service.public) throw new BookingError('invalid', 'That service is not available.');
  const start = b.start;
  const end = new Date(start.getTime() + service.duration_min * 60_000);
  const date = studioDate(start);

  if (!b.override) {
    const days = await availability(service, date, 1, { noticeMin: b.source === 'web' ? PUBLIC_NOTICE_MIN : 0 });
    const ok = days[0]?.times.includes(start.toISOString());
    if (!ok) throw new BookingError('slot_taken', 'That time is no longer open. Please pick another.');
    if (date > addDays(studioDate(new Date()), BOOKING_WINDOW_DAYS)) throw new BookingError('closed', 'That date is too far out to book online.');
  }

  try {
    return await tx(async (c) => {
      const client = (await c.query(
        `insert into clients (name, phone, email, sms_consent_at, sms_consent_text, language, marketing_consent_at, marketing_consent_text, first_touch)
         values ($1, $2, $3, case when $4 then now() end, case when $4 then $5 end, $6,
                 case when $8 then now() end, case when $8 then $9 end, $10)
         on conflict (phone) do update set
           name = case when $7 = 'studio' then excluded.name else clients.name end,
           email = coalesce(excluded.email, clients.email),
           sms_consent_at = case when $4 then now() else clients.sms_consent_at end,
           sms_consent_text = case when $4 then $5 else clients.sms_consent_text end,
           sms_opted_out_at = case when $4 then null else clients.sms_opted_out_at end,
           marketing_consent_at = case when $8 then now() else clients.marketing_consent_at end,
           marketing_consent_text = case when $8 then $9 else clients.marketing_consent_text end,
           closed_at = null
         returning *`,
        [b.name, b.phone, b.email, b.smsConsent, SMS_CONSENT_TEXT, b.language ?? 'en', b.source,
         !!b.marketingConsent, MARKETING_CONSENT_TEXT, b.touch ?? {}],
      )).rows[0];

      if (b.source === 'web') {
        const open = (await c.query(
          `select count(*)::int n from appointments where client_id = $1 and status = 'booked' and starts_at > now()`, [client.id],
        )).rows[0].n;
        if (open >= 4) throw new BookingError('too_many', 'You already have 4 upcoming visits. Call the studio to book more.');
      }

      // Lock the spot rows for this window so two bookings can't pick the same spot at once;
      // the exclusion constraint is the final guard.
      await c.query('select pg_advisory_xact_lock(42)');
      const busyRows = (await c.query(
        `select spot, lower(during) s, upper(during) e from appointment_spots where active and during && tstzrange($1,$2)`, [start, end],
      )).rows.map((r: any) => ({ spot: r.spot, start: new Date(r.s), end: new Date(r.e) }));
      const spots = pickSpots(busyRows, start, end, service.spots);
      if (!spots) throw new BookingError('slot_taken', 'That time is no longer open. Please pick another.');

      // Paid visits draw from the client's plan or membership when they have room.
      let payType: 'free' | 'single' | 'plan' | 'maintenance' = 'single';
      let planId: string | null = null;
      if (service.price_cents === 0) payType = 'free';
      else if (b.payType !== 'single') {
        const plan = await planForVisit(c, client.id, start);
        if (plan) { planId = plan.id; payType = plan.kind === 'package' ? 'plan' : 'maintenance'; }
      }

      const appt = (await c.query(
        `insert into appointments (client_id, service_id, starts_at, ends_at, pay_type, goal, source, created_by, client_plan_id, touch)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning *`,
        [client.id, service.id, start, end, payType, b.goal, b.source, b.staffId ?? null, planId, b.touch ?? {}],
      )).rows[0];
      for (const spot of spots) {
        await c.query(`insert into appointment_spots (appointment_id, spot, during) values ($1,$2,tstzrange($3,$4))`, [appt.id, spot, start, end]);
      }
      // Any time request or unfinished form from this number is now answered.
      await markRequestsBooked(c, client.phone, appt.id, b.staffId);
      await scheduleReminders(c, appt.id, start, !!client.sms_consent_at && !client.sms_opted_out_at, !!client.email);
      return { appointment: appt, client, service, spots };
    });
  } catch (e: any) {
    if (e?.code === '23P01') throw new BookingError('slot_taken', 'That time was just taken. Please pick another.');
    throw e;
  }
}

/** Reminder plan: 48h email, 24h text, 2h text. Ones already in the past are skipped. */
export async function scheduleReminders(c: { query: (...a: any[]) => Promise<any> }, apptId: string, start: Date, sms: boolean, email: boolean) {
  const plan: [string, 'sms' | 'email', number][] = [];
  if (email) plan.push(['reminder_48h_email', 'email', 48]);
  if (sms) plan.push(['reminder_24h_sms', 'sms', 24], ['reminder_2h_sms', 'sms', 2]);
  else if (email) plan.push(['reminder_24h_email', 'email', 24]);
  const now = Date.now();
  for (const [kind, channel, hours] of plan) {
    const at = new Date(start.getTime() - hours * 3600_000);
    if (at.getTime() <= now + 5 * 60_000) continue;
    await c.query(
      `insert into scheduled_messages (appointment_id, kind, channel, send_at) values ($1,$2,$3,$4)
       on conflict (appointment_id, kind) do update set send_at = excluded.send_at, status = 'pending', attempts = 0`,
      [apptId, kind, channel, at],
    );
  }
}

export const MAX_SELF_RESCHEDULES = 3;

/**
 * Moves a booked visit to a new start time. The visit keeps its plan, payment and link;
 * its machine spots and reminders move with it. Web moves need the usual notice and are capped.
 */
export async function rescheduleAppointment(id: string, newStart: Date, by: { source: 'web' | 'studio'; staffId?: string | null; override?: boolean }) {
  const cur = (await q<any>(
    `select a.*, s.duration_min, s.spots, s.public from appointments a join services s on s.id = a.service_id where a.id = $1`, [id],
  ))[0];
  if (!cur || cur.status !== 'booked') throw new BookingError('invalid', 'Only upcoming visits can be moved.');
  if (by.source === 'web') {
    if (new Date(cur.starts_at).getTime() < Date.now() + PUBLIC_NOTICE_MIN * 60_000) throw new BookingError('closed', 'Your visit is less than an hour away. Please call the studio to change it.');
    if (cur.reschedule_count >= MAX_SELF_RESCHEDULES) throw new BookingError('too_many', 'This visit has been moved a few times already. Please call the studio to change it.');
  }
  if (Number.isNaN(newStart.getTime())) throw new BookingError('invalid', 'Please pick a time.');
  if (newStart.getTime() === new Date(cur.starts_at).getTime()) throw new BookingError('invalid', 'That is already your time.');
  const service = (await getService(cur.service_id))!;
  const date = studioDate(newStart);
  if (!by.override) {
    const days = await availability(service, date, 1, { noticeMin: by.source === 'web' ? PUBLIC_NOTICE_MIN : 0, excludeAppointment: id });
    if (!days[0]?.times.includes(newStart.toISOString())) throw new BookingError('slot_taken', 'That time is no longer open. Please pick another.');
    if (by.source === 'web' && date > addDays(studioDate(new Date()), BOOKING_WINDOW_DAYS)) throw new BookingError('closed', 'That date is too far out to book online.');
  }
  const end = new Date(newStart.getTime() + service.duration_min * 60_000);
  try {
    return await tx(async (c) => {
      const appt = (await c.query(`select * from appointments where id = $1 and status = 'booked' for update`, [id])).rows[0];
      if (!appt) throw new BookingError('invalid', 'Only upcoming visits can be moved.');
      await c.query('select pg_advisory_xact_lock(42)');
      const busyRows = (await c.query(
        `select spot, lower(during) s, upper(during) e from appointment_spots where active and appointment_id <> $3 and during && tstzrange($1,$2)`, [newStart, end, id],
      )).rows.map((r: any) => ({ spot: r.spot, start: new Date(r.s), end: new Date(r.e) }));
      const spots = pickSpots(busyRows, newStart, end, service.spots);
      if (!spots) throw new BookingError('slot_taken', 'That time is no longer open. Please pick another.');
      await c.query('delete from appointment_spots where appointment_id = $1', [id]);
      for (const spot of spots) {
        await c.query(`insert into appointment_spots (appointment_id, spot, during) values ($1,$2,tstzrange($3,$4))`, [id, spot, newStart, end]);
      }
      const moved = (await c.query(
        `update appointments set starts_at = $2, ends_at = $3, reschedule_count = reschedule_count + case when $4 then 1 else 0 end where id = $1 returning *`,
        [id, newStart, end, by.source === 'web'],
      )).rows[0];
      const client = (await c.query('select * from clients where id = $1', [appt.client_id])).rows[0];
      // Old reminders no longer apply; queue fresh ones for the new time.
      await c.query(`update scheduled_messages set status = 'skipped' where appointment_id = $1 and status = 'pending'`, [id]);
      await scheduleReminders(c, id, newStart, !!client.sms_consent_at && !client.sms_opted_out_at, !!client.email);
      await c.query(`insert into audit_log (staff_id, action, detail) values ($1,'reschedule',$2)`,
        [by.staffId ?? null, { appointment: id, from: appt.starts_at, to: newStart, source: by.source }]);
      return { appointment: moved, previousStart: new Date(appt.starts_at), client, service };
    });
  } catch (e: any) {
    if (e?.code === '23P01') throw new BookingError('slot_taken', 'That time was just taken. Please pick another.');
    throw e;
  }
}

export async function cancelAppointment(id: string, by: { staffId?: string | null }) {
  return tx(async (c) => {
    const appt = (await c.query(
      `update appointments set status = 'cancelled', cancelled_at = now()
       where id = $1 and status in ('booked','checked_in') returning *`, [id],
    )).rows[0];
    if (!appt) return null;
    await c.query('update appointment_spots set active = false where appointment_id = $1', [id]);
    await c.query(`update scheduled_messages set status = 'skipped' where appointment_id = $1 and status = 'pending'`, [id]);
    if (by.staffId) await c.query(`insert into audit_log (staff_id, action, detail) values ($1,'cancel',$2)`, [by.staffId, { appointment: id }]);
    return appt;
  });
}

export async function setStatus(id: string, status: 'booked' | 'checked_in' | 'completed' | 'no_show', staffId: string) {
  await tx(async (c) => {
    const appt = (await c.query(`update appointments set status = $2 where id = $1 and status <> 'cancelled' returning id, client_plan_id`, [id, status])).rows[0];
    if (!appt) return;
    if (status === 'completed') await settlePlan(c, appt.client_plan_id);
    // undoing a "done" reopens a package that was closed by it
    if (status === 'booked' && appt.client_plan_id) {
      await c.query(`update client_plans p set status = 'active' where p.id = $1 and p.status = 'completed'
        and (select count(*) from appointments a where a.client_plan_id = p.id and a.status = 'completed') < p.sessions_total`, [appt.client_plan_id]);
    }
    // a finished or missed visit frees nothing (its time has passed), but stop any reminders still queued
    if (status === 'completed' || status === 'no_show') {
      await c.query(`update scheduled_messages set status = 'skipped' where appointment_id = $1 and status = 'pending'`, [id]);
    }
    await c.query(`insert into audit_log (staff_id, action, detail) values ($1,'status',$2)`, [staffId, { appointment: id, status }]);
  });
}

export async function findByToken(token: string) {
  if (!/^[a-f0-9]{36}$/.test(token)) return null;
  return (await q(
    `select a.*, c.name client_name, c.phone, c.email, s.name service_name, s.name_es service_name_es, s.duration_min, s.price_cents
     from appointments a join clients c on c.id = a.client_id join services s on s.id = a.service_id
     where a.manage_token = $1`, [token],
  ))[0] ?? null;
}

export { isDate };
