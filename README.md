# Muleshoe Body Studio

Live at https://muleshoebodystudio.com. Website, booking system and staff dashboard for Muleshoe Body Studio: invisa-RED red light treatments in Muleshoe, TX.

Stack: Astro 7 (server routes on Vercel) · Tailwind CSS 4 · Postgres (Neon) · Resend email · Twilio SMS · Vercel Cron.

## Run it locally

```bash
npm install
cp .env.example .env          # fill in DATABASE_URL at minimum
npm run db:migrate            # creates tables, hours and services
npm run staff:create -- you@example.com "Your Name" owner "a-long-password"
npm run dev                   # http://localhost:4321
npm test                      # slot logic tests
```

Without `RESEND_API_KEY` or Twilio keys, messages are logged as `skipped` in `message_log` instead of sent, so you can test booking safely.

## What's where

| Area | Path |
|---|---|
| Public pages (home, how it works, treatments, science, safety, plans, FAQ, find us) | `src/pages/` |
| Booking flow | `src/pages/book.astro` → `/api/availability`, `/api/book` |
| Client's visit page (view or cancel) | `src/pages/visit/[token].astro` |
| Staff dashboard (day view, clients, setup) | `src/pages/studio/` (login at `/studio/login`) |
| Slot math (pure, tested) | `src/lib/slots.ts`, `tests/slots.test.ts` |
| Booking, cancel, reminders | `src/lib/booking.ts`, `src/lib/reminders.ts` |
| Email and text sending | `src/lib/notify.ts` |
| Database schema | `db/migrations/001_init.sql` |
| Business details and prices | `src/site.ts` |
| Treatment and FAQ copy | `src/content/` |

### How the machine schedule works

The studio has one invisa-RED with two client spots. A targeted session or assessment takes one spot; a full-body session takes both. Every booking writes rows to `appointment_spots`, and a Postgres exclusion constraint makes it impossible for two active bookings to overlap on the same spot, even if two people tap "book" at the same second. Hours, closures and services are edited in **Studio → Setup**.

### Reminders

On booking, the client gets an email confirmation (with a calendar file) and, if they agreed to texts, a text. Reminders are queued in `scheduled_messages`: email 48 hours before, text 24 hours and 2 hours before (or a 24-hour email if they didn't opt in to texts). Vercel Cron calls `/api/cron/reminders` every 15 minutes with `Authorization: Bearer $CRON_SECRET`. Texts and emails never include health details. Replying STOP is honored automatically.

## Going live checklist

1. **Database**: Vercel → Storage → create a Neon Postgres database and connect it to this project (sets `DATABASE_URL`). Run `npm run db:migrate` against it once.
2. **Logins**: `npm run staff:create` for Jesse (owner) and Mindy (staff or manager).
3. **Env vars** in Vercel: `SITE_URL=https://muleshoebodystudio.com`, `CRON_SECRET` (any long random string), `STUDIO_NOTIFY_EMAIL`.
4. **Email**: verify muleshoebodystudio.com in Resend, then set `RESEND_API_KEY`, `EMAIL_FROM` and `EMAIL_REPLY_TO`.
5. **Texts**: buy a Twilio number, finish A2P 10DLC registration (takes days to a couple of weeks), then set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_MESSAGING_SERVICE_SID` (or `TWILIO_FROM`).
6. **Cron**: the 15-minute schedule in `vercel.json` needs a Vercel Pro plan. On Hobby, change it to once a day or reminders will be late.

## Keyword targeting

Ubersuggest, US data, Nov 2026. Vol = monthly searches, SD = SEO difficulty (0–100).

| Keyword | Vol | SD | Where it's used |
|---|---|---|---|
| body sculpting near me | 12,100 | 14 | Intro, benefits, schema |
| red light therapy weight loss | 6,600 | 26 | Title, H2s, FAQ, schema |
| non invasive fat reduction | 6,600 | 18 | Meta description, hero, intro |
| laser lipo near me | 4,400 | 9 | FAQ "Is invisa-RED the same as laser lipo?" |
| non invasive fat reduction treatment | 4,400 | 46 | Hero, benefits |
| invisa red | 720 | 8 | Hero, results, FAQ (brand searches) |
| red light therapy weight loss before and after | 590 | 15 | Results section (add real client photos later) |
| laser body contouring | 170 | 37 | Title, how-it-works |
| red light therapy weight loss near me | 90 | 9 | Local copy + LocalBusiness schema |
| laser body contouring near me | 30 | 23 | Local copy |

Local modifiers worked into the copy: Muleshoe, Bailey County, Lubbock, Clovis, Littlefield, Friona, Farwell, Sudan, Earth, Morton, Dimmitt, Portales, Bovina. "City + body contouring" searches are tiny (for example, "body contouring lubbock" gets about 10/mo), so the plan is to rank on the "near me" and service terms through Google Business Profile proximity. That's why matching NAP and reviews matter.

**Next pages to add, ranked by opportunity:**
- `/red-light-therapy-weight-loss` — long-form guide (targets the 6.6k term + "does it work", "results")
- `/laser-lipo-vs-red-light` — comparison page (captures "laser lipo" 18k/27k searchers looking for non-surgical options)
- `/cellulite-treatment-muleshoe` and `/skin-tightening` — service pages
- `/results` — real client before/after photos (with consent), targeting the "before and after" terms

## Claims and compliance

The invisa-RED ELITE is FDA 510(k) cleared (K192275) for the **temporary reduction of waist, hip and thigh circumference**. Weight and fat-loss numbers on the page come from the manufacturer's report of trial NCT03811093 and are labeled that way, with a "results vary" disclaimer. Don't use the manufacturer's patient before/after photos as if they were studio results. Use your own clients' photos, with their written consent.

Images are from the manufacturer's site (invisaredtech.com), for use as an invisa-RED provider.
