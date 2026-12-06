import { q } from './db';
import { reminderContent, sendEmail, sendSms, type VisitInfo } from './notify';

/** Sends every reminder that is due. Safe to run often and concurrently. */
export async function runDueReminders(limit = 50) {
  // Claim rows first so two overlapping runs never send the same message.
  const due = await q<any>(
    `update scheduled_messages m set attempts = attempts + 1
     where m.id in (
       select id from scheduled_messages where status = 'pending' and send_at <= now() and attempts < 3
       order by send_at limit $1 for update skip locked)
     returning m.*`, [limit],
  );
  const results = { sent: 0, skipped: 0, failed: 0 };
  for (const m of due) {
    const v = (await q<any>(
      `select a.id, a.starts_at, a.status, a.manage_token, c.id client_id, c.name, c.phone, c.email, c.language,
              c.sms_consent_at, c.sms_opted_out_at, s.name service_name, s.duration_min
       from appointments a join clients c on c.id = a.client_id join services s on s.id = a.service_id where a.id = $1`,
      [m.appointment_id],
    ))[0];
    const stale = !v || v.status !== 'booked' || new Date(v.starts_at) < new Date();
    const noSms = m.channel === 'sms' && (!v?.sms_consent_at || v?.sms_opted_out_at);
    const noEmail = m.channel === 'email' && !v?.email;
    if (stale || noSms || noEmail) {
      await q(`update scheduled_messages set status = 'skipped' where id = $1`, [m.id]);
      results.skipped++; continue;
    }
    const info: VisitInfo = {
      appointmentId: v.id, clientId: v.client_id, clientName: v.name, phone: v.phone, email: v.email,
      serviceName: v.service_name, start: new Date(v.starts_at), durationMin: v.duration_min, manageToken: v.manage_token, language: v.language,
    };
    try {
      const c: any = reminderContent(m.kind, info);
      const ctx = { appointmentId: v.id, clientId: v.client_id, kind: m.kind };
      const r = m.channel === 'sms' ? await sendSms(v.phone, c.text, ctx) : await sendEmail(v.email, c.subject, c.html, c.text, ctx);
      await q(`update scheduled_messages set status = $2, sent_at = now(), last_error = null where id = $1`, [m.id, r.ok ? 'sent' : 'skipped']);
      r.ok ? results.sent++ : results.skipped++;
    } catch (e: any) {
      await q(`update scheduled_messages set status = case when attempts >= 3 then 'failed' else 'pending' end, last_error = $2 where id = $1`, [m.id, String(e?.message ?? e).slice(0, 300)]);
      results.failed++;
    }
  }
  // housekeeping: expired staff sessions
  await q(`delete from staff_sessions where expires_at < now()`).catch(() => {});
  return results;
}
