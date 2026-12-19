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
TEST_DATABASE_URL=postgres://... npm test   # + the booking scenarios below (wipes that database)
```

Without `RESEND_API_KEY` or Twilio keys, messages are logged as `skipped` in `message_log` instead of sent, so you can test booking safely.

## What's where

| Area | Path |
|---|---|
| Public pages (home, how it works, treatments, science, safety, plans, FAQ, find us) | `src/pages/` |
| Booking flow | `src/pages/book.astro` → `/api/availability`, `/api/book`, `/api/request` |
| Booking requests (time requests, failed bookings, unfinished forms) | `src/lib/requests.ts`, `src/pages/studio/requests.astro` |
| Moving a visit | `/api/reschedule` (client), Day view "Move to another time" (staff) |
| Client's visit page (view or cancel) | `src/pages/visit/[token].astro` |
| Staff dashboard (day view, clients, setup) | `src/pages/studio/` (login at `/studio/login`) |
| Slot math (pure, tested) | `src/lib/slots.ts`, `tests/slots.test.ts` |
| Booking, cancel, reminders | `src/lib/booking.ts`, `src/lib/reminders.ts` |
| Email and text sending | `src/lib/notify.ts` |
| Payments (Stripe checkout, webhook, manual payments) | `src/lib/stripe.ts`, `src/pages/pay/`, `src/pages/buy/[offer].astro`, `/api/stripe/webhook` |
| Plans, session counts, client stages | `src/lib/plans.ts` |
| CRM (client list, profile, notes, follow-up dates) | `src/pages/studio/clients.astro`, `src/pages/studio/clients/[id].astro` |
| Automatic follow-ups (email + text) | `src/lib/outreach.ts`, run by the same cron |
| Reports | `src/pages/studio/reports.astro` |
| Ad tracking (Meta Pixel, Google tag) | `src/components/Tracking.astro` |
| Incoming texts (STOP/START, forward to studio) | `/api/twilio/inbound` |
| Database schema | `db/migrations/` |
| Business details and prices | `src/site.ts` |
| Treatment and FAQ copy | `src/content/` |

### How the machine schedule works

The studio has one invisa-RED with two client spots. A targeted session or assessment takes one spot; a full-body session takes both. Every booking writes rows to `appointment_spots`, and a Postgres exclusion constraint makes it impossible for two active bookings to overlap on the same spot, even if two people tap "book" at the same second. Hours, closures and services are edited in **Studio → Setup**.

### Booking scenarios (every path ends in a booking or a call-back)

| What happens | What the visitor sees | What the studio gets |
|---|---|---|
| Picks an open time and books | "You're booked", text + email + calendar file | New-booking email; visit on the Day view |
| Two people tap the same last spot | The second gets "That time was just taken" and fresh times | Nothing to fix: the database refuses the double booking |
| None of the times work, or every time is full | "None of these times work?" opens a request form (day + morning/midday/afternoon). It opens by itself when nothing is open | Request on **Studio → Requests**, an email right away (and a text if `STUDIO_NOTIFY_SMS` is set). The person gets an email/text saying we'll call |
| Open times won't load (outage) | The request form opens with the studio's number | Same as above; if the database is down the request is emailed instead |
| Booking breaks on our side after they press Book | "Request received: we'll call or text to confirm. You don't need to book again." | A "Booking failed, call to confirm" request with the exact time they picked, at the top of the list |
| Types a name and mobile number, then leaves | Nothing | After 30 minutes, a "Started booking, left" row for a friendly call. Dropped if they book |
| Needs a different time | "Change your time" on their visit page (link in every message). Plan, payment and link stay; reminders move | "Moved" email. Self-service moves stop after 3, or within an hour of the visit (they're asked to call) |
| Cancels | Cancellation email/text with a "Book a new time" link | Cancellation email listing anyone who asked for that day |
| Calls or walks in | Booked by staff, same confirmation | Staff book from the Day view; staff can also move or cancel any visit |
| Nobody has called a request back | Nothing | One digest email (at most every 2 hours, 9 AM to 7 PM Mon to Sat) of requests still waiting |

Each row is an automated test in `tests/scenarios.test.ts`.

### Texting from the dashboard

Staff can text a client from their client page (Texts box, with ready-made reminder, "book again" and review texts) and see the whole conversation, including replies. Replies to the studio number also show on **Studio → Requests → Texts from clients** and are emailed to `STUDIO_NOTIFY_EMAIL`. "Ask for review" (Day view on a finished visit, or the client page) texts the Google/Facebook links from **Setup → Review links** to clients who agreed to follow-up texts, and emails everyone else; each client is asked at most once every 90 days. Nobody without text consent, or who replied STOP, can be texted.

### Reminders

On booking, the client gets an email confirmation (with a calendar file) and, if they agreed to texts, a text. Reminders are queued in `scheduled_messages`: email 48 hours before, text 24 hours and 2 hours before (or a 24-hour email if they didn't opt in to texts). Vercel Cron calls `/api/cron/reminders` every 15 minutes with `Authorization: Bearer $CRON_SECRET`. Texts and emails never include health details. Replying STOP is honored automatically.

### Payments and plans

Prices live in the `offers` table (Studio → Setup → Plans and prices). Packages (12 and 24 sessions) and single visits are one-time Stripe Checkout payments; maintenance is a monthly Stripe subscription. Affirm and Klarna show at checkout when they are turned on in the Stripe Dashboard. Staff can also record cash, check or card-terminal payments on a client's profile. When a booking is made, the visit is drawn from the client's oldest active package with room, then from their membership's monthly allowance; otherwise it is pay-per-visit. The Stripe webhook is the source of truth and is safe to receive twice; the thank-you page also syncs the session in case the webhook is slow.

### Follow-ups

Every cron run checks for: assessments with no plan (day 1 and day 4–10), missed visits, plans with no visit in 10+ days, plans nearly used up, clients gone quiet 45–120 days, and unpaid payment links. Each message goes once per client per trigger, only 9 AM–7 PM Mon–Sat Central, emails carry an unsubscribe link, and marketing texts only go to clients who opted in. Each kind can be switched off in Setup.

## Going live checklist

1. **Database**: Vercel → Storage → create a Neon Postgres database and connect it to this project (sets `DATABASE_URL`). Run `npm run db:migrate` against it once.
2. **Logins**: `npm run staff:create` for Jesse (owner) and Mindy (staff or manager).
3. **Env vars** in Vercel: `SITE_URL=https://muleshoebodystudio.com`, `CRON_SECRET` (any long random string), `STUDIO_NOTIFY_EMAIL` (booking requests, cancellations and new bookings go here, so this one matters). Optional: `STUDIO_NOTIFY_SMS`, the studio phone that gets a text for each new request once Twilio is live.
4. **Email**: verify muleshoebodystudio.com in Resend, then set `RESEND_API_KEY`, `EMAIL_FROM` and `EMAIL_REPLY_TO`.
5. **Texts**: buy a Twilio number, finish A2P 10DLC registration (takes days to a couple of weeks), then set `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY_SID` + `TWILIO_API_KEY_SECRET` (sending), `TWILIO_AUTH_TOKEN` (checks incoming-text webhooks) and `TWILIO_FROM` (the studio number, like +18062554200). `TWILIO_FROM` wins when both are set, because the studio number shares a Messaging Service with another business; `TWILIO_MESSAGING_SERVICE_SID` is only used when there is no From number.
6. **Payments**: set `STRIPE_SECRET_KEY` (the studio's own Stripe account), add a webhook endpoint at `https://muleshoebodystudio.com/api/stripe/webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted` and `charge.refunded`, and set its signing secret as `STRIPE_WEBHOOK_SECRET`.
7. **Ads** (optional): `PUBLIC_META_PIXEL_ID`, `PUBLIC_GOOGLE_TAG_ID`, `PUBLIC_GOOGLE_ADS_BOOK`, `PUBLIC_GOOGLE_ADS_PURCHASE`. Only event names and amounts are sent.
8. **Cron**: the 15-minute schedule in `vercel.json` needs a Vercel Pro plan. On Hobby, change it to once a day or reminders will be late.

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
