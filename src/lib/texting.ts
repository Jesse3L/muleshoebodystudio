// Texts and review requests that staff send by hand from the dashboard.
// Rules: visit texts only go to clients who agreed to appointment texts; review requests by text only
// to clients who agreed to follow-up texts (everyone else gets the review request by email).
import { q } from './db';
import { button, emailConfigured, esc, first, sendEmail, sendSms, shell, siteUrl, smsConfigured } from './notify';
import { fmtDay, fmtTime } from './time';
import { site } from '../site';

export interface ReviewLinks { google: string; facebook: string }

export async function reviewLinks(): Promise<ReviewLinks> {
  const v = (await q<any>(`select value from settings where key = 'reviews'`).catch(() => []))[0]?.value ?? {};
  return { google: v.google ?? '', facebook: v.facebook ?? '' };
}

export async function saveReviewLinks(l: ReviewLinks) {
  await q(`insert into settings (key, value) values ('reviews', $1) on conflict (key) do update set value = excluded.value`, [l]);
}

export const isUrl = (s: string) => { try { return ['https:', 'http:'].includes(new URL(s).protocol); } catch { return false; } };

export interface TextClient {
  id: string; name: string; phone: string; email: string | null;
  sms_consent_at: string | null; sms_opted_out_at: string | null; marketing_consent_at: string | null; email_opted_out_at: string | null;
}

export const canTextVisit = (c: TextClient) => !!c.sms_consent_at && !c.sms_opted_out_at;
export const canTextOffers = (c: TextClient) => !!c.marketing_consent_at && !c.sms_opted_out_at;

/** Ready-made texts staff can start from. */
export async function templates(c: TextClient) {
  const next = (await q<any>(`select a.starts_at, a.manage_token from appointments a where a.client_id = $1 and a.status = 'booked' and a.starts_at > now() order by a.starts_at limit 1`, [c.id]))[0];
  const links = await reviewLinks();
  const out: { id: string; label: string; text: string }[] = [];
  if (next) {
    const d = new Date(next.starts_at);
    out.push({ id: 'reminder', label: 'Reminder of their next visit',
      text: `Hi ${first(c.name)}, a reminder from Muleshoe Body Studio: we'll see you ${fmtDay(d)} at ${fmtTime(d)}. Need to change it? ${siteUrl()}/visit/${next.manage_token}` });
  }
  out.push({ id: 'book', label: 'Invite them to book',
    text: `Hi ${first(c.name)}, it's Muleshoe Body Studio. Ready for your next visit? Pick a time here: ${siteUrl()}/book` });
  if (links.google || links.facebook) out.push({ id: 'review', label: 'Ask for a review', text: reviewText(c, links) });
  return out;
}

function reviewText(c: TextClient, l: ReviewLinks) {
  const where = [l.google && `Google: ${l.google}`, l.facebook && `Facebook: ${l.facebook}`].filter(Boolean).join(' or ');
  return `Hi ${first(c.name)}, thank you for coming to Muleshoe Body Studio! If you have a minute, a review helps a small studio a lot. ${where}`;
}

export class TextError extends Error {}

/** Sends a text a staff member wrote (or picked from a template). */
export async function sendStaffText(c: TextClient, body: string, staffId: string, kind = 'staff_text') {
  if (!smsConfigured()) throw new TextError('Texting is not connected yet (Twilio).');
  if (c.sms_opted_out_at) throw new TextError(`${first(c.name)} replied STOP, so texts can't be sent. Call them instead.`);
  if (!canTextVisit(c) && !canTextOffers(c)) throw new TextError(`${first(c.name)} hasn't agreed to texts. Ask them, then tick the box under Contact.`);
  const text = body.trim();
  if (text.length < 2) throw new TextError('Write a message first.');
  if (text.length > 480) throw new TextError('Keep it under 480 characters (about 3 texts).');
  // Opt-out reminder on the first text of a conversation, not on every back-and-forth reply.
  const recent = (await q(`select 1 from message_log where client_id = $1 and channel = 'sms' and status = 'sent' and created_at > now() - interval '30 days' limit 1`, [c.id])).length;
  const withStop = recent || /reply stop/i.test(text) ? text : `${text} Reply STOP to opt out.`;
  await sendSms(c.phone, withStop, { clientId: c.id, kind });
  await q(`insert into audit_log (staff_id, action, detail) values ($1,'text',$2)`, [staffId, { client: c.id, kind }]);
}

/**
 * Asks for a Google / Facebook review: by text if they agreed to follow-up texts, otherwise by email.
 * Asks each client at most once every 90 days.
 */
export async function requestReview(c: TextClient, staffId: string): Promise<string> {
  const links = await reviewLinks();
  if (!links.google && !links.facebook) throw new TextError('Add the Google or Facebook review link in Setup first.');
  const recent = (await q(`select 1 from message_log where client_id = $1 and kind = 'review_request' and status = 'sent' and created_at > now() - interval '90 days' limit 1`, [c.id])).length;
  if (recent) throw new TextError(`${first(c.name)} was already asked for a review in the last 90 days.`);
  if (canTextOffers(c) && smsConfigured()) {
    await sendStaffText(c, reviewText(c, links), staffId, 'review_request');
    return `Review request texted to ${first(c.name)}.`;
  }
  if (c.email && !c.email_opted_out_at && emailConfigured()) {
    const btns = [links.google && button(links.google, 'Review us on Google'), links.facebook && button(links.facebook, 'Review us on Facebook')].filter(Boolean).join(' &nbsp; ');
    await sendEmail(c.email, 'How was your visit?', shell('How was your visit?', `<p>Hi ${esc(first(c.name))}, thank you for coming to Muleshoe Body Studio.</p>
<p>If you have a minute, a short review helps other people in the area find us. It means a lot to a small studio.</p><p style="margin:20px 0">${btns}</p>`,
      `<p style="margin:14px 0 0;font-size:13px;color:#8a7380">Questions? Call ${esc(site.phone)}.</p>`),
      `Thank you for coming to Muleshoe Body Studio! A short review helps a lot: ${[links.google, links.facebook].filter(Boolean).join(' ')}`, { clientId: c.id, kind: 'review_request' });
    await q(`insert into audit_log (staff_id, action, detail) values ($1,'review_request',$2)`, [staffId, { client: c.id, channel: 'email' }]);
    return `Review request emailed to ${first(c.name)}${canTextOffers(c) ? '' : ' (they haven\'t agreed to follow-up texts, so it went by email)'}.`;
  }
  throw new TextError(`${first(c.name)} can't get a review request: no follow-up text consent and no email on file.`);
}

/** The text conversation with one client, oldest first. */
export async function conversation(clientId: string) {
  return (await q<any>(
    `select channel, kind, status, body, created_at from message_log
     where client_id = $1 and channel = 'sms' and body is not null order by created_at desc limit 40`, [clientId],
  )).reverse();
}

/** Texts people sent the studio in the last 2 weeks, newest first. */
export async function recentInbound() {
  return q<any>(
    `select m.recipient phone, m.body, m.created_at, c.id client_id, c.name from message_log m left join clients c on c.id = m.client_id
     where m.kind = 'inbound' and m.created_at > now() - interval '14 days' order by m.created_at desc limit 20`,
  );
}
