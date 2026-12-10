// Stripe Checkout for plans, memberships and single sessions, plus webhook handling.
// Prices come from the offers table, so no products need to exist in Stripe beforehand.
// Affirm and Klarna show up automatically at checkout once they're turned on in the
// Stripe Dashboard (Settings → Payment methods); we don't hard-code payment methods.
import Stripe from 'stripe';
import { q, tx } from './db';
import type { Offer } from './plans';
import { sendPurchaseConfirmation, siteUrl } from './notify';

let client: Stripe | null = null;
export function stripeConfigured() { return !!process.env.STRIPE_SECRET_KEY; }
export function stripe() {
  if (!client) {
    if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not set');
    client = new Stripe(process.env.STRIPE_SECRET_KEY, { maxNetworkRetries: 2, timeout: 20_000 });
  }
  return client;
}

export class PayError extends Error {}

/** Creates the pending purchase row. The client pays later through /pay/<token>. */
export async function createPendingPlan(o: {
  clientId: string; offer: Offer; source: 'web' | 'studio'; staffId?: string | null; note?: string; amountCents?: number;
  appointmentId?: string | null;
}) {
  const amount = o.amountCents ?? o.offer.price_cents;
  return (await q<any>(
    `insert into client_plans (client_id, offer_id, name, kind, sessions_total, sessions_per_month, amount_cents, source, created_by, note, for_appointment)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
    [o.clientId, o.offer.id, o.offer.name, o.offer.kind, o.offer.kind === 'subscription' ? null : o.offer.sessions,
     o.offer.sessions_per_month, amount, o.source, o.staffId ?? null, o.note ?? '', o.appointmentId ?? null],
  ))[0];
}

async function ensureCustomer(c: any) {
  if (c.stripe_customer_id) return c.stripe_customer_id as string;
  const cust = await stripe().customers.create(
    { name: c.name, phone: c.phone, email: c.email ?? undefined, metadata: { client_id: c.id } },
    { idempotencyKey: `cust-${c.id}` },
  );
  await q('update clients set stripe_customer_id = $2 where id = $1 and stripe_customer_id is null', [c.id, cust.id]);
  return cust.id;
}

/** Returns a Stripe Checkout URL for a pending purchase. Called each time the pay link is opened. */
export async function checkoutUrl(payToken: string) {
  const plan = (await q<any>(
    `select p.*, c.name client_name, c.phone, c.email, c.stripe_customer_id, c.id cid
     from client_plans p join clients c on c.id = p.client_id where p.pay_token = $1`, [payToken],
  ))[0];
  if (!plan) throw new PayError('This payment link is not valid.');
  if (plan.status === 'active' || plan.status === 'completed') throw new PayError('This is already paid. Thank you!');
  if (plan.status === 'processing') throw new PayError('Your payment is processing. We will email you when it clears.');
  if (plan.status !== 'pending') throw new PayError('This payment link is no longer active. Please call the studio.');

  // Reuse an open session if one exists, so the person can't pay twice.
  if (plan.stripe_checkout_session) {
    const s = await stripe().checkout.sessions.retrieve(plan.stripe_checkout_session).catch(() => null);
    if (s?.status === 'open' && s.url) return s.url;
    if (s?.status === 'complete') throw new PayError('This is already paid. Thank you!');
  }

  const customer = await ensureCustomer({ id: plan.cid, name: plan.client_name, phone: plan.phone, email: plan.email, stripe_customer_id: plan.stripe_customer_id });
  const product_data = { name: `${plan.name} · Muleshoe Body Studio` };
  const meta = { client_plan_id: plan.id, client_id: plan.cid };
  const base = siteUrl();
  const common = {
    customer,
    client_reference_id: plan.id,
    metadata: meta,
    success_url: `${base}/pay/done?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/pay/${plan.pay_token}?cancelled=1`,
    expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 2,
    customer_update: { name: 'auto' as const, address: 'auto' as const },
  };
  const session = plan.kind === 'subscription'
    ? await stripe().checkout.sessions.create({
        ...common,
        mode: 'subscription',
        line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: plan.amount_cents, recurring: { interval: 'month' }, product_data } }],
        subscription_data: { metadata: meta },
      })
    : await stripe().checkout.sessions.create({
        ...common,
        mode: 'payment',
        line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: plan.amount_cents, product_data } }],
        payment_intent_data: { metadata: meta, description: plan.name },
      });
  await q('update client_plans set stripe_checkout_session = $2 where id = $1', [plan.id, session.id]);
  return session.url!;
}

const methodOf = (pi: Stripe.PaymentIntent | null) => {
  const ch: any = pi?.latest_charge;
  return (typeof ch === 'object' && ch?.payment_method_details?.type) || pi?.payment_method_types?.[0] || 'card';
};

/** Webhook entry point. Returns what happened, for logs. Safe to receive the same event twice. */
export async function handleEvent(evt: Stripe.Event): Promise<{ activatedPlanId?: string; note: string }> {
  const fresh = (await q(`insert into webhook_events (id, type) values ($1,$2) on conflict do nothing returning id`, [evt.id, evt.type])).length;
  if (!fresh) return { note: 'duplicate' };
  try {
    return await route(evt);
  } catch (e) {
    await q('delete from webhook_events where id = $1', [evt.id]); // let Stripe retry
    throw e;
  }
}

async function route(evt: Stripe.Event): Promise<{ activatedPlanId?: string; note: string }> {
  switch (evt.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const s = evt.data.object as Stripe.Checkout.Session;
      const planId = s.metadata?.client_plan_id;
      if (!planId) return { note: 'not ours' };
      if (s.payment_status === 'unpaid') {
        await q(`update client_plans set status = 'processing' where id = $1 and status = 'pending'`, [planId]);
        return { note: 'processing' };
      }
      if (s.mode === 'subscription') {
        // The membership is paid once the session completes. The period end is a nice-to-have: if Stripe is slow to
        // answer, invoice.paid and customer.subscription.updated fill it in, so a lookup error never blocks activation.
        const subId = typeof s.subscription === 'string' ? s.subscription : s.subscription?.id ?? null;
        const sub = subId ? await stripe().subscriptions.retrieve(subId).catch(() => null) : null;
        const end = sub?.items.data[0]?.current_period_end;
        await activate(planId, {
          subscription: subId ?? undefined, periodEnd: end ? new Date(end * 1000) : null, method: 'card',
          paymentRef: String(s.invoice ?? s.id), amount: s.amount_total ?? 0,
        });
      } else {
        const piId = typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent?.id ?? null;
        // Only used to label how they paid (card, Affirm, Klarna); never blocks activation.
        const pi = piId ? await stripe().paymentIntents.retrieve(piId, { expand: ['latest_charge'] }).catch(() => null) : null;
        await activate(planId, {
          paymentIntent: piId ?? undefined, method: pi ? methodOf(pi) : (s.payment_method_types?.[0] ?? 'card'),
          paymentRef: piId ?? s.id, amount: s.amount_total ?? pi?.amount ?? 0,
        });
      }
      return { activatedPlanId: planId, note: 'activated' };
    }
    case 'checkout.session.async_payment_failed': {
      const s = evt.data.object as Stripe.Checkout.Session;
      if (s.metadata?.client_plan_id) await q(`update client_plans set status = 'pending', stripe_checkout_session = null where id = $1 and status = 'processing'`, [s.metadata.client_plan_id]);
      return { note: 'async failed' };
    }
    case 'invoice.paid': {
      const inv = evt.data.object as Stripe.Invoice;
      const subId = (inv.parent as any)?.subscription_details?.subscription;
      if (!subId) return { note: 'no subscription' };
      const plan = (await q<any>('select * from client_plans where stripe_subscription_id = $1', [subId]))[0];
      if (!plan) return { note: 'unknown subscription' }; // first invoice may arrive before checkout.session.completed; that handler records it
      const end = inv.lines?.data?.[0]?.period?.end;
      await tx(async (c) => {
        await c.query(`update client_plans set status = 'active', current_period_end = coalesce($2, current_period_end) where id = $1`, [plan.id, end ? new Date(end * 1000) : null]);
        await c.query(
          `insert into payments (client_id, client_plan_id, amount_cents, status, method, stripe_ref) values ($1,$2,$3,'paid','card',$4)
           on conflict (stripe_ref) do nothing`, [plan.client_id, plan.id, inv.amount_paid, inv.id]);
      });
      return { note: 'renewal recorded' };
    }
    case 'invoice.payment_failed': {
      const inv = evt.data.object as Stripe.Invoice;
      const subId = (inv.parent as any)?.subscription_details?.subscription;
      if (subId) await q(`update client_plans set status = 'past_due' where stripe_subscription_id = $1 and status = 'active'`, [subId]);
      return { note: 'past due' };
    }
    case 'customer.subscription.deleted': {
      const sub = evt.data.object as Stripe.Subscription;
      await q(`update client_plans set status = 'cancelled' where stripe_subscription_id = $1`, [sub.id]);
      return { note: 'membership ended' };
    }
    case 'customer.subscription.updated': {
      const sub = evt.data.object as Stripe.Subscription;
      const end = sub.items.data[0]?.current_period_end;
      const status = sub.status === 'active' || sub.status === 'trialing' ? 'active' : sub.status === 'past_due' || sub.status === 'unpaid' ? 'past_due' : sub.status === 'canceled' ? 'cancelled' : null;
      if (status) await q(`update client_plans set status = $2, current_period_end = coalesce($3, current_period_end) where stripe_subscription_id = $1 and status <> 'pending'`, [sub.id, status, end ? new Date(end * 1000) : null]);
      return { note: 'membership updated' };
    }
    case 'charge.refunded': {
      const ch = evt.data.object as Stripe.Charge;
      const ref = String(ch.payment_intent ?? '');
      const full = ch.amount_refunded >= ch.amount;
      const pay = (await q<any>(
        `update payments set refunded_cents = $2, status = $3 where stripe_ref = $1 returning *`,
        [ref, ch.amount_refunded, full ? 'refunded' : 'partially_refunded'],
      ))[0];
      if (pay?.client_plan_id && full) {
        await q(`update client_plans set status = 'refunded' where id = $1`, [pay.client_plan_id]);
        // future visits on a refunded plan become pay-per-visit so the day view shows them as unpaid
        await q(`update appointments set pay_type = 'single', client_plan_id = null where client_plan_id = $1 and status = 'booked' and starts_at > now()`, [pay.client_plan_id]);
      }
      return { note: 'refund recorded' };
    }
    default:
      return { note: 'ignored' };
  }
}

async function activate(planId: string, p: { subscription?: string; periodEnd?: Date | null; paymentIntent?: string; method: string; paymentRef: string; amount: number }) {
  const changed = await tx(async (c) => {
    const plan = (await c.query(
      `update client_plans set status = 'active', paid_at = coalesce(paid_at, now()), paid_method = $2,
         stripe_subscription_id = coalesce($3, stripe_subscription_id), stripe_payment_intent = coalesce($4, stripe_payment_intent),
         current_period_end = coalesce($5, current_period_end)
       where id = $1 and status in ('pending','processing') returning *`,
      [planId, p.method, p.subscription ?? null, p.paymentIntent ?? null, p.periodEnd ?? null],
    )).rows[0];
    if (!plan) return false;
    await c.query(
      `insert into payments (client_id, client_plan_id, amount_cents, status, method, stripe_ref) values ($1,$2,$3,'paid',$4,$5)
       on conflict (stripe_ref) do nothing`, [plan.client_id, plan.id, p.amount, p.method, p.paymentRef]);
    // A paid single session settles the visit it was bought for.
    if (plan.kind === 'single') {
      await c.query(
        `update appointments set client_plan_id = $1 where id = $2 and client_plan_id is null`, [plan.id, plan.for_appointment]);
    } else {
      // Upcoming visits booked as pay-per-visit now draw from the new plan, oldest first, while it has room.
      const upcoming = (await c.query(
        `select id from appointments where client_id = $1 and pay_type = 'single' and client_plan_id is null and status = 'booked'
         and starts_at > now() order by starts_at`, [plan.client_id])).rows;
      let room = plan.kind === 'package' ? plan.sessions_total : Infinity;
      for (const a of upcoming) {
        if (room-- <= 0) break;
        await c.query(`update appointments set client_plan_id = $2, pay_type = $3 where id = $1`, [a.id, plan.id, plan.kind === 'package' ? 'plan' : 'maintenance']);
      }
    }
    return true;
  });
  if (changed) await confirmPurchase(planId).catch((e) => console.error('purchase confirmation', e));
  return changed;
}

async function confirmPurchase(planId: string) {
  const r = (await q<any>(`select p.*, c.name client_name, c.phone, c.email from client_plans p join clients c on c.id = p.client_id where p.id = $1`, [planId]))[0];
  if (!r) return;
  await sendPurchaseConfirmation({
    clientId: r.client_id, clientName: r.client_name, phone: r.phone, email: r.email, planName: r.name, amountCents: r.amount_cents,
    kind: r.kind, sessions: r.sessions_total, sessionsPerMonth: r.sessions_per_month,
  });
}

/** Called from the thank-you page so the purchase shows up even if the webhook is slow. */
export async function syncCheckout(sessionId: string) {
  if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return null;
  const s = await stripe().checkout.sessions.retrieve(sessionId);
  if (s.status === 'complete') await route({ type: 'checkout.session.completed', data: { object: s } } as any);
  const plan = s.metadata?.client_plan_id
    ? (await q<any>('select id, name, kind, amount_cents, status from client_plans where id = $1', [s.metadata.client_plan_id]))[0] : null;
  return { session: s, plan };
}

/** Staff recorded a payment taken some other way (cash, check, card at the desk). */
export async function recordManualPayment(planId: string, method: string, staffId: string, note: string) {
  await tx(async (c) => {
    const plan = (await c.query(
      `update client_plans set status = 'active', paid_at = now(), paid_method = $2 where id = $1 and status = 'pending' and kind <> 'subscription' returning *`,
      [planId, method],
    )).rows[0];
    if (!plan) throw new PayError('Only an unpaid plan or session can be marked paid here. Memberships bill through Stripe.');
    await c.query(
      `insert into payments (client_id, client_plan_id, amount_cents, status, method, recorded_by, note) values ($1,$2,$3,'paid',$4,$5,$6)`,
      [plan.client_id, plan.id, plan.amount_cents, method, staffId, note]);
    await c.query(`insert into audit_log (staff_id, action, detail) values ($1,'manual_payment',$2)`, [staffId, { plan: planId, method }]);
  });
}

/** Ends a membership at the end of the month that's paid for. */
export async function cancelMembership(planId: string, staffId: string) {
  const plan = (await q<any>(`select * from client_plans where id = $1 and kind = 'subscription'`, [planId]))[0];
  if (!plan?.stripe_subscription_id) throw new PayError('That membership has no Stripe subscription.');
  await stripe().subscriptions.update(plan.stripe_subscription_id, { cancel_at_period_end: true });
  await q(`insert into audit_log (staff_id, action, detail) values ($1,'cancel_membership',$2)`, [staffId, { plan: planId }]);
}
