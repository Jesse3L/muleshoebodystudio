// Plans, memberships and what each client has left. Session math lives here and nowhere else.
import { q } from './db';
import { studioDate } from './time';

/** Visits that use up a plan session. Missed visits don't: clients keep every session they paid for. */
export const USES_SESSION = `('booked','checked_in','completed')`;

export interface Offer {
  id: string; name: string; kind: 'package' | 'subscription' | 'single'; sessions: number | null;
  sessions_per_month: number | null; price_cents: number; public: boolean; active: boolean; sort: number;
}

export async function listOffers(publicOnly = false) {
  return q<Offer>(`select * from offers where active ${publicOnly ? 'and public' : ''} order by sort`);
}
export async function getOffer(id: string) {
  return (await q<Offer>('select * from offers where id = $1 and active', [id]))[0] ?? null;
}

type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> };

/** Month bounds (studio time zone) for the month containing `d`, as YYYY-MM-DD strings. */
export function monthOf(d: Date) {
  const day = studioDate(d);
  const [y, m] = day.split('-').map(Number);
  const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  return { from: `${y}-${String(m).padStart(2, '0')}-01`, to: next };
}

/**
 * Picks the plan a new visit should draw from: the oldest package with sessions left,
 * then an active membership with room that month. Locks the plan rows so two bookings
 * can't both take a package's last session.
 */
export async function planForVisit(c: Db, clientId: string, start: Date): Promise<{ id: string; kind: string } | null> {
  const plans = (await c.query(
    `select p.id, p.kind, p.sessions_total, p.sessions_per_month from client_plans p
     where p.client_id = $1 and p.status in ('active','past_due') and p.kind in ('package','subscription')
     order by case p.kind when 'package' then 0 else 1 end, p.paid_at nulls last, p.created_at
     for update`, [clientId],
  )).rows;
  for (const p of plans) {
    if (p.kind === 'package') {
      const used = (await c.query(`select count(*)::int n from appointments where client_plan_id = $1 and status in ${USES_SESSION}`, [p.id])).rows[0].n;
      if (used < p.sessions_total) return { id: p.id, kind: p.kind };
    } else {
      if (!p.sessions_per_month) return { id: p.id, kind: p.kind };
      const { from, to } = monthOf(start);
      const used = (await c.query(
        `select count(*)::int n from appointments where client_plan_id = $1 and status in ${USES_SESSION}
         and (starts_at at time zone 'America/Chicago')::date >= $2::date and (starts_at at time zone 'America/Chicago')::date < $3::date`,
        [p.id, from, to],
      )).rows[0].n;
      if (used < p.sessions_per_month) return { id: p.id, kind: p.kind };
    }
  }
  return null;
}

/** After a visit is marked done, close out packages with no sessions left. */
export async function settlePlan(c: Db, planId: string | null) {
  if (!planId) return;
  await c.query(
    `update client_plans p set status = 'completed'
     where p.id = $1 and p.kind = 'package' and p.status = 'active'
       and (select count(*) from appointments a where a.client_plan_id = p.id and a.status = 'completed') >= p.sessions_total`,
    [planId],
  );
}

export interface PlanSummary {
  id: string; name: string; kind: string; status: string; amount_cents: number; sessions_total: number | null;
  sessions_per_month: number | null; booked: number; done: number; left: number | null; paid_at: string | null;
  paid_method: string | null; current_period_end: string | null; pay_token: string; created_at: string;
  stripe_subscription_id: string | null; stripe_payment_intent: string | null; this_month: number;
}

export async function clientPlans(clientId: string): Promise<PlanSummary[]> {
  const { from, to } = monthOf(new Date());
  const rows = await q<any>(
    `select p.*,
       (select count(*)::int from appointments a where a.client_plan_id = p.id and a.status in ('booked','checked_in')) booked,
       (select count(*)::int from appointments a where a.client_plan_id = p.id and a.status = 'completed') done,
       (select count(*)::int from appointments a where a.client_plan_id = p.id and a.status in ${USES_SESSION}
          and (a.starts_at at time zone 'America/Chicago')::date >= $2::date and (a.starts_at at time zone 'America/Chicago')::date < $3::date) this_month
     from client_plans p where p.client_id = $1 and p.status <> 'void' order by p.created_at desc`,
    [clientId, from, to],
  );
  return rows.map((p) => ({ ...p, left: p.kind === 'package' ? Math.max(0, p.sessions_total - p.booked - p.done) : null }));
}

/** Refund rule shown to staff: no refund after the 6th completed visit on a plan. */
export const REFUND_CUTOFF_VISITS = 6;
export function refundNote(p: Pick<PlanSummary, 'kind' | 'done' | 'status'>) {
  if (p.kind !== 'package' || p.status !== 'active') return '';
  if (p.done >= REFUND_CUTOFF_VISITS) return 'Past the refund window (6 visits done).';
  return `Refund window: ${REFUND_CUTOFF_VISITS - p.done} more visit${REFUND_CUTOFF_VISITS - p.done === 1 ? '' : 's'} before it closes.`;
}

export type Stage = 'lead' | 'assessed' | 'plan' | 'member' | 'past' | 'closed';
export const STAGE_LABEL: Record<Stage, string> = {
  lead: 'New lead', assessed: 'Assessed, no plan', plan: 'On a plan', member: 'Member', past: 'Past client', closed: 'Not interested',
};

/** SQL expression for a client's stage; `c` is the clients row alias. */
export const STAGE_SQL = `case
  when c.closed_at is not null then 'closed'
  when exists (select 1 from client_plans p where p.client_id = c.id and p.kind = 'subscription' and p.status in ('active','past_due')) then 'member'
  when exists (select 1 from client_plans p where p.client_id = c.id and p.kind = 'package' and p.status = 'active') then 'plan'
  when exists (select 1 from client_plans p where p.client_id = c.id and p.kind in ('package','subscription') and p.status in ('completed','cancelled','refunded')) then 'past'
  when exists (select 1 from appointments a where a.client_id = c.id and a.service_id = 'assessment' and a.status = 'completed') then 'assessed'
  else 'lead' end`;
