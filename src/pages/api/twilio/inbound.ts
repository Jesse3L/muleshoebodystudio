import type { APIRoute } from 'astro';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { q } from '../../../lib/db';
import { esc, sendEmail, shell, siteUrl } from '../../../lib/notify';
import { prettyPhone } from '../../../lib/validate';

export const prerender = false;

// Twilio calls this when someone texts the studio number. Set it as the Messaging Service's
// incoming-message webhook: https://muleshoebodystudio.com/api/twilio/inbound (HTTP POST).
// Twilio signs these webhooks with the account's Auth Token, so TWILIO_AUTH_TOKEN is still needed here even
// when sending uses an API key.
const STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit|optout|revoke)\s*$/i;
const START = /^\s*(start|unstop|yes|subscribe)\s*$/i;

function validSignature(url: string, params: URLSearchParams, sig: string, token: string) {
  const data = url + [...params.keys()].sort().map((k) => k + params.get(k)).join('');
  const expected = createHmac('sha1', token).update(data).digest('base64');
  const a = Buffer.from(expected), b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

const twiml = (body = '') => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`, { headers: { 'content-type': 'text/xml' } });

export const POST: APIRoute = async ({ request }) => {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return new Response('not configured', { status: 503 });
  const params = new URLSearchParams(await request.text());
  const url = siteUrl() + '/api/twilio/inbound';
  if (!validSignature(url, params, request.headers.get('x-twilio-signature') ?? '', token)) return new Response('forbidden', { status: 403 });

  const from = params.get('From') ?? '', body = (params.get('Body') ?? '').slice(0, 1000);
  const client = (await q<any>('select id, name from clients where phone = $1', [from]))[0];
  await q(`insert into message_log (client_id, channel, kind, recipient, status, provider_id, body) values ($1,'sms','inbound',$2,'received',$3,$4)`,
    [client?.id ?? null, from, params.get('MessageSid'), body]).catch(() => {});

  // Twilio handles the STOP/START replies itself; we mirror them so the dashboard and sending logic agree.
  if (STOP.test(body)) { await q('update clients set sms_opted_out_at = now(), marketing_consent_at = null where phone = $1', [from]); return twiml(); }
  if (START.test(body)) { await q('update clients set sms_opted_out_at = null where phone = $1', [from]); return twiml(); }

  const to = process.env.STUDIO_NOTIFY_EMAIL;
  if (to) {
    const who = client ? `${client.name} (${prettyPhone(from)})` : prettyPhone(from);
    const link = client ? `<p><a href="${siteUrl()}/studio/clients/${client.id}#texts">Open their texts</a></p>` : `<p><a href="${siteUrl()}/studio/requests">Open the studio dashboard</a></p>`;
    await sendEmail(to, `Text from ${who}`, shell('New text message', `<p><b>${esc(who)}</b> wrote:</p><blockquote style="border-left:4px solid #e0262f;margin:0;padding:6px 12px">${esc(body)}</blockquote>${link}<p style="font-size:14px;color:#6d5662">Reply from the studio dashboard (their client page has a text box), or call them. Replies to this email do not go to their phone.</p>`),
      `Text from ${who}: ${body}`, { clientId: client?.id, kind: 'studio_inbound' }).catch(() => {});
  }
  return twiml();
};
