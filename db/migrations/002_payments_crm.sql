-- Phase 2: payments (Stripe), plan tracking, CRM and automated follow-ups.

-- What the studio sells. Prices live here so the owner can change them in Setup.
create table offers (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('package','subscription','single')),
  sessions int check (sessions is null or sessions > 0),          -- package size; null for subscriptions
  sessions_per_month int check (sessions_per_month is null or sessions_per_month > 0), -- subscriptions; null = no limit
  price_cents int not null check (price_cents >= 0),
  public boolean not null default true,                            -- can be bought on the website
  active boolean not null default true,
  sort int not null default 0
);
insert into offers (id, name, kind, sessions, sessions_per_month, price_cents, public, sort) values
  ('plan12', '12-session plan', 'package', 12, null, 189900, true, 1),
  ('plan24', '24-session plan', 'package', 24, null, 250000, true, 2),
  ('maintenance', 'Maintenance membership', 'subscription', null, 4, 25000, true, 3),
  ('single', 'Single session', 'single', 1, null, 6000, false, 4);

-- CRM fields on the client.
alter table clients
  add column stripe_customer_id text unique,
  add column follow_up_on date,
  add column closed_at timestamptz,                 -- "not interested": stops all follow-ups
  add column marketing_consent_at timestamptz,      -- texts about offers / follow-ups (separate from reminders)
  add column marketing_consent_text text,
  add column email_opted_out_at timestamptz,        -- unsubscribed from follow-up emails
  add column first_touch jsonb not null default '{}',  -- utm_source, gclid, fbclid, landing page
  add column token text not null unique default encode(gen_random_bytes(16), 'hex'); -- unsubscribe links

-- A purchase: a package of sessions, a membership, or one paid session.
create table client_plans (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id),
  offer_id text not null references offers(id),
  name text not null,
  kind text not null check (kind in ('package','subscription','single')),
  sessions_total int,
  sessions_per_month int,
  amount_cents int not null,
  status text not null default 'pending'
    check (status in ('pending','processing','active','completed','past_due','cancelled','refunded','void')),
  pay_token text not null unique default encode(gen_random_bytes(16), 'hex'),
  stripe_checkout_session text unique,
  stripe_payment_intent text,
  stripe_subscription_id text unique,
  current_period_end timestamptz,
  paid_method text,
  paid_at timestamptz,
  source text not null default 'studio' check (source in ('web','studio')),
  created_by uuid references staff(id),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index client_plans_client_idx on client_plans (client_id);

create table payments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id),
  client_plan_id uuid references client_plans(id),
  amount_cents int not null,
  refunded_cents int not null default 0,
  status text not null check (status in ('paid','refunded','partially_refunded','failed')),
  method text not null default 'card',             -- card, affirm, klarna, cash, check, other
  stripe_ref text unique,                           -- payment intent or invoice id
  recorded_by uuid references staff(id),
  note text not null default '',
  created_at timestamptz not null default now()
);
create index payments_client_idx on payments (client_id);

alter table appointments
  add column client_plan_id uuid references client_plans(id),
  add column touch jsonb not null default '{}';
-- a single-session payment is for one specific visit
alter table client_plans add column for_appointment uuid references appointments(id);

create table client_notes (
  id bigserial primary key,
  client_id uuid not null references clients(id) on delete cascade,
  staff_id uuid references staff(id),
  body text not null,
  created_at timestamptz not null default now()
);
create index client_notes_client_idx on client_notes (client_id, created_at desc);

-- Follow-ups: one row per message we decided to send; the key makes each one send at most once.
create table outreach_log (
  dedupe_key text primary key,
  client_id uuid not null references clients(id) on delete cascade,
  kind text not null,
  channel text not null,
  status text not null default 'claimed',
  error text,
  attempts int not null default 1,
  created_at timestamptz not null default now()
);

-- Stripe sends each event at least once; remember the ones we handled.
create table webhook_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);

create table settings (
  key text primary key,
  value jsonb not null
);
insert into settings (key, value) values
  ('followups', '{"assessment": true, "missed": true, "plan_idle": true, "plan_ending": true, "lapsed": true, "unpaid": true}');

-- Simple fixed-window rate limit for public endpoints.
create table rate_hits (
  key text not null,
  at timestamptz not null default now()
);
create index rate_hits_idx on rate_hits (key, at);

alter table message_log alter column recipient drop not null;
