// Automated follow-ups. Each runs from the cron, only during daytime hours, and each message
// sends at most once (outreach_log's key). Emails carry an unsubscribe link; follow-up texts only go
// to people who ticked the separate "follow-ups and offers" box. Nothing here mentions health details.
import { q } from './db';
import { button, emailConfigured, esc, first, sendEmail, sendSms, shell, siteUrl, payUrl, smsConfigured } from './notify';
import { TZ } from './time';

export const FOLLOWUPS = {
  assessment: 'After a free assessment with no plan: thank-you the next day, check-in 4 days later',
  missed: 'Missed visit: invite them to rebook',
  plan_idle: 'Plan clients with sessions left but nothing booked for 10+ days',
  plan_ending: 'Plan down to its last 2 sessions: offer the maintenance membership',
  lapsed: 'Past clients, 45 days after their last visit',
  unpaid: 'Payment link not used after a day: one reminder',
} as const;
export type FollowupKind = keyof typeof FOLLOWUPS;

export async function followupSettings(): Promise<Record<FollowupKind, boolean>> {
  const v = (await q<any>(`select value from settings where key = 'followups'`))[0]?.value ?? {};
  return Object.fromEntries(Object.keys(FOLLOWUPS).map((k) => [k, v[k] !== false])) as any;
}

/** 9 AM–7 PM, Monday–Saturday, studio time. */
export function inSendWindow(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(now);
  const h = +parts.find((p) => p.type === 'hour')!.value;
  const wd = parts.find((p) => p.type === 'weekday')!.value;
  return wd !== 'Sun' && h >= 9 && h < 19;
}

interface Target { client_id: string; name: string; phone: string; email: string | null; token: string; can_email: boolean; can_text: boolean; can_text_service: boolean; ref: string; pay_token?: string; plan_name?: string; left?: number }

const CLIENT_COLS = `c.id client_id, c.name, c.phone, c.email, c.token,
  (c.email is not null and c.email_opted_out_at is null) can_email,
  (c.marketing_consent_at is not null and c.sms_opted_out_at is null) can_text,
  (c.sms_consent_at is not null and c.sms_opted_out_at is null) can_text_service`;
const OPEN = `c.closed_at is null`;
const NO_FUTURE = `not exists (select 1 from appointments f where f.client_id = c.id and f.status = 'booked' and f.starts_at > now())`;
const NO_PLAN = `not exists (select 1 from client_plans p where p.client_id = c.id and p.kind in ('package','subscription') and p.status in ('active','past_due','processing','completed'))`;

const QUERIES: Record<string, string> = {
  assessment_1: `select ${CLIENT_COLS}, a.id::text ref from appointments a join clients c on c.id = a.client_id
    where a.service_id = 'assessment' and a.status = 'completed' and a.ends_at between now() - interval '72 hours' and now() - interval '18 hours'
      and ${OPEN} and ${NO_FUTURE} and ${NO_PLAN}`,
  assessment_2: `select ${CLIENT_COLS}, a.id::text ref from appointments a join clients c on c.id = a.client_id
    where a.service_id = 'assessment' and a.status = 'completed' and a.ends_at between now() - interval '10 days' and now() - interval '4 days'
      and ${OPEN} and ${NO_FUTURE} and ${NO_PLAN}`,
  missed: `select ${CLIENT_COLS}, a.id::text ref from appointments a join clients c on c.id = a.client_id
    where a.status = 'no_show' and a.starts_at between now() - interval '48 hours' and now() - interval '2 hours'
      and ${OPEN} and ${NO_FUTURE}`,
  plan_idle: `select ${CLIENT_COLS}, p.id::text || ':' || floor(extract(epoch from now()) / (14 * 86400))::text ref,
      p.sessions_total - (select count(*) from appointments x where x.client_plan_id = p.id and x.status in ('booked','checked_in','completed'))::int "left"
    from client_plans p join clients c on c.id = p.client_id
    where p.kind = 'package' and p.status = 'active' and ${OPEN} and ${NO_FUTURE}
      and coalesce((select max(starts_at) from appointments x where x.client_id = c.id and x.status in ('completed','checked_in')), p.paid_at) < now() - interval '10 days'
      and p.sessions_total > (select count(*) from appointments x where x.client_plan_id = p.id and x.status in ('booked','checked_in','completed'))`,
  plan_ending: `select ${CLIENT_COLS}, p.id::text ref from client_plans p join clients c on c.id = p.client_id
    where p.kind = 'package' and p.status in ('active','completed') and ${OPEN}
      and (select count(*) from appointments x where x.client_plan_id = p.id and x.status = 'completed') >= p.sessions_total - 2
      and not exists (select 1 from client_plans m where m.client_id = c.id and m.kind = 'subscription' and m.status in ('active','past_due','pending','processing'))
      and coalesce((select max(starts_at) from appointments x where x.client_plan_id = p.id and x.status = 'completed'), now()) > now() - interval '30 days'`,
  lapsed: `select ${CLIENT_COLS}, c.id::text || ':' || floor(extract(epoch from now()) / (90 * 86400))::text ref from clients c
    where ${OPEN} and ${NO_FUTURE}
      and not exists (select 1 from client_plans p where p.client_id = c.id and p.kind in ('package','subscription') and p.status in ('active','past_due','pending','processing'))
      and exists (select 1 from client_plans p where p.client_id = c.id and p.kind in ('package','subscription') and p.status in ('completed','cancelled'))
      and (select max(starts_at) from appointments x where x.client_id = c.id and x.status = 'completed') between now() - interval '120 days' and now() - interval '45 days'`,
  unpaid: `select ${CLIENT_COLS}, p.id::text ref, p.pay_token, p.name plan_name from client_plans p join clients c on c.id = p.client_id
    where p.status = 'pending' and p.kind <> 'single' and p.created_at between now() - interval '96 hours' and now() - interval '24 hours' and ${OPEN}`,
};
const KIND_OF: Record<string, FollowupKind> = {
  assessment_1: 'assessment', assessment_2: 'assessment', missed: 'missed', plan_idle: 'plan_idle', plan_ending: 'plan_ending', lapsed: 'lapsed', unpaid: 'unpaid',
};

function content(key: string, t: Target): { subject: string; html: string; text: string; sms?: string; smsService?: boolean } {
  const n = esc(first(t.name)), book = siteUrl() + '/book', plans = siteUrl() + '/plans';
  const unsub = `<p style="margin:14px 0 0;font-size:13px;color:#8a7380">Don't want these emails? <a href="${siteUrl()}/u/${t.token}" style="color:#8a7380">Unsubscribe</a>.</p>`;
  const wrap = (title: string, body: string) => shell(title, body, unsub);
  const stop = ' Reply STOP to opt out.';
  switch (key) {
    case 'assessment_1': return {
      subject: 'Thanks for coming in',
      html: wrap('Thanks for coming in', `<p>Hi ${n}, thank you for visiting Muleshoe Body Studio for your assessment.</p>
<p>When you're ready to start, plans are 12 or 24 sessions, and you can pay over time with Affirm or Klarna. Questions? Just reply to this email or call us.</p>
<p style="margin:20px 0">${button(plans, 'See plans')} &nbsp; ${button(book, 'Book a session')}</p>`),
      text: `Hi ${first(t.name)}, thanks for coming in for your assessment. See plans: ${plans}  Book: ${book}`,
      sms: `Muleshoe Body Studio: thanks for coming in, ${first(t.name)}! Ready to start? Book your first session: ${book}${stop}`,
    };
    case 'assessment_2': return {
      subject: 'Still thinking it over?',
      html: wrap('Still thinking it over?', `<p>Hi ${n}, just checking in after your assessment. If you have questions about plans or paying over time, reply here or call and we'll walk you through it.</p>
<p style="margin:20px 0">${button(book, 'Book a session')}</p>`),
      text: `Hi ${first(t.name)}, checking in after your assessment. Questions? Reply or call. Book: ${book}`,
    };
    case 'missed': return {
      subject: 'We missed you',
      html: wrap('We missed you', `<p>Hi ${n}, we missed you at your visit. No fee and no problem: pick a new time that works for you.</p><p style="margin:20px 0">${button(book, 'Pick a new time')}</p>`),
      text: `Hi ${first(t.name)}, we missed you. Pick a new time: ${book}`,
      sms: `Muleshoe Body Studio: we missed you today, ${first(t.name)}. No fee! Pick a new time: ${book}${stop}`,
    };
    case 'plan_idle': return {
      subject: `You have ${t.left} session${t.left === 1 ? '' : 's'} ready to book`,
      html: wrap('Your sessions are waiting', `<p>Hi ${n}, you have <b>${t.left}</b> session${t.left === 1 ? '' : 's'} left on your plan. Regular visits, about twice a week, work best.</p><p style="margin:20px 0">${button(book, 'Book your next session')}</p>`),
      text: `Hi ${first(t.name)}, you have ${t.left} sessions left on your plan. Book: ${book}`,
      sms: `Muleshoe Body Studio: you have ${t.left} session${t.left === 1 ? '' : 's'} left on your plan. Book your next one: ${book}${stop}`,
    };
    case 'plan_ending': return {
      subject: 'Keep your results going',
      html: wrap('Almost through your plan', `<p>Hi ${n}, you're nearly through your plan. To keep your results going, our maintenance membership includes regular sessions each month for a flat monthly price. Ask us at your next visit, or reply to this email.</p><p style="margin:20px 0">${button(plans, 'See the membership')}</p>`),
      text: `Hi ${first(t.name)}, you're nearly through your plan. Ask us about the maintenance membership: ${plans}`,
    };
    case 'lapsed': return {
      subject: 'It’s been a while',
      html: wrap('It’s been a while', `<p>Hi ${n}, it's been a little while since your last visit. If you'd like a refresher or want to start a membership, we'd love to see you.</p><p style="margin:20px 0">${button(book, 'Book a visit')}</p>`),
      text: `Hi ${first(t.name)}, it's been a while! Book a visit: ${book}`,
      sms: `Muleshoe Body Studio: it's been a while, ${first(t.name)}! Book a visit: ${book}${stop}`,
    };
    case 'unpaid': return {
      subject: `Your payment link for the ${t.plan_name}`,
      html: wrap('Your payment link', `<p>Hi ${n}, here's your secure link for the <b>${esc(t.plan_name ?? 'plan')}</b> again. You can pay by card or over time with Affirm or Klarna.</p><p style="margin:20px 0">${button(payUrl(t.pay_token!), 'Pay securely')}</p>`),
      text: `Hi ${first(t.name)}, your payment link: ${payUrl(t.pay_token!)}`,
      sms: `Muleshoe Body Studio: here's your secure payment link for the ${t.plan_name}: ${payUrl(t.pay_token!)}`, smsService: true,
    };
  }
  throw new Error('unknown follow-up ' + key);
}

async function claim(key: string, clientId: string, kind: string, channel: string) {
  // A failed send (provider outage) is retried on later runs, up to 3 tries in all; a sent one never repeats.
  return (await q(`insert into outreach_log (dedupe_key, client_id, kind, channel) values ($1,$2,$3,$4)
    on conflict (dedupe_key) do update set attempts = outreach_log.attempts + 1, status = 'claimed', error = null
      where outreach_log.status = 'failed' and outreach_log.attempts < 3
    returning dedupe_key`, [key, clientId, kind, channel])).length > 0;
}

export async function runFollowups(opts: { now?: Date; force?: boolean; limit?: number } = {}) {
  const out = { sent: 0, skipped: 0, failed: 0 };
  if (!opts.force && !inSendWindow(opts.now)) return { ...out, note: 'outside sending hours' };
  const on = await followupSettings();
  let budget = opts.limit ?? 40;
  for (const [key, sql] of Object.entries(QUERIES)) {
    if (!on[KIND_OF[key]]) continue;
    const rows = await q<Target>(sql + ' limit 50');
    for (const t of rows) {
      if (budget <= 0) return out;
      const c = content(key, t);
      const jobs: [string, () => Promise<unknown>][] = [];
      if (t.can_email && emailConfigured()) jobs.push(['email', () => sendEmail(t.email!, c.subject, c.html, c.text, { clientId: t.client_id, kind: key })]);
      const textOk = c.smsService ? t.can_text_service : t.can_text;
      if (c.sms && textOk && smsConfigured()) jobs.push(['sms', () => sendSms(t.phone, c.sms!, { clientId: t.client_id, kind: key })]);
      for (const [channel, send] of jobs) {
        const dk = `${key}:${channel}:${t.ref}`;
        if (!(await claim(dk, t.client_id, key, channel))) continue;
        budget--;
        try {
          const r: any = await send();
          await q(`update outreach_log set status = $2 where dedupe_key = $1`, [dk, r?.ok ? 'sent' : 'skipped']);
          r?.ok ? out.sent++ : out.skipped++;
        } catch (e: any) {
          await q(`update outreach_log set status = 'failed', error = $2 where dedupe_key = $1`, [dk, String(e?.message ?? e).slice(0, 300)]);
          out.failed++;
        }
      }
    }
  }
  return out;
}
