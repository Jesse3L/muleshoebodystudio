import { q } from './db';
import { MARKETING_CONSENT_TEXT, SMS_CONSENT_TEXT } from './booking';

/** Find-or-create a client by mobile number. Web sign-ups never overwrite a name staff already entered. */
export async function upsertClient(o: {
  name: string; phone: string; email: string | null; smsConsent?: boolean; marketingConsent?: boolean;
  source: 'web' | 'studio'; touch?: Record<string, string>;
}) {
  return (await q<any>(
    `insert into clients (name, phone, email, sms_consent_at, sms_consent_text, marketing_consent_at, marketing_consent_text, first_touch)
     values ($1,$2,$3, case when $4 then now() end, case when $4 then $5 end, case when $6 then now() end, case when $6 then $7 end, $8)
     on conflict (phone) do update set
       name = case when $9 = 'studio' then excluded.name else clients.name end,
       email = coalesce(excluded.email, clients.email),
       sms_consent_at = case when $4 then now() else clients.sms_consent_at end,
       sms_consent_text = case when $4 then $5 else clients.sms_consent_text end,
       marketing_consent_at = case when $6 then now() else clients.marketing_consent_at end,
       marketing_consent_text = case when $6 then $7 else clients.marketing_consent_text end,
       closed_at = null
     returning *`,
    [o.name, o.phone, o.email, !!o.smsConsent, SMS_CONSENT_TEXT, !!o.marketingConsent, MARKETING_CONSENT_TEXT, o.touch ?? {}, o.source],
  ))[0];
}

/** Cleans the first-touch / ad attribution object sent by the browser. */
export function cleanTouch(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid', 'landing', 'referrer']) {
    const v = (raw as any)[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 200);
  }
  return out;
}

/** A short label for where a client came from. */
export function sourceLabel(t: Record<string, string> | null | undefined) {
  if (!t) return 'Unknown';
  if (t.gclid) return 'Google Ads';
  if (t.fbclid || /facebook|instagram|meta|fb|ig/i.test(t.utm_source ?? '')) return t.utm_medium && /paid|cpc|ads?/i.test(t.utm_medium) ? 'Meta Ads' : 'Facebook / Instagram';
  if (t.utm_source) return t.utm_source + (t.utm_medium ? ` / ${t.utm_medium}` : '');
  if (t.referrer && /google\./.test(t.referrer)) return 'Google search';
  if (t.referrer) { try { return new URL(t.referrer).hostname.replace(/^www\./, ''); } catch { return 'Referral'; } }
  return t.landing ? 'Direct' : 'Unknown';
}
