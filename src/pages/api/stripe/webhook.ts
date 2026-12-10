import type { APIRoute } from 'astro';
import { handleEvent, stripe, stripeConfigured } from '../../../lib/stripe';

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripeConfigured() || !secret) return new Response('not configured', { status: 503 });
  const sig = request.headers.get('stripe-signature');
  const raw = await request.text();
  let evt;
  try {
    evt = stripe().webhooks.constructEvent(raw, sig ?? '', secret);
  } catch {
    return new Response('bad signature', { status: 400 });
  }
  try {
    const r = await handleEvent(evt);
    return new Response(JSON.stringify(r), { status: 200, headers: { 'content-type': 'application/json' } });
  } catch (e) {
    console.error('stripe webhook', evt.type, e);
    return new Response('error', { status: 500 }); // Stripe retries
  }
};
