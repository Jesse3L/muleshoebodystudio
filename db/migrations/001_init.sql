-- Muleshoe Body Studio: phase 1 schema (booking + reminders + staff)
create extension if not exists btree_gist;
create extension if not exists pgcrypto;

create table staff (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null,
  role text not null check (role in ('owner','manager','staff')),
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table staff_sessions (
  token_hash text primary key,
  staff_id uuid not null references staff(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- What can be booked. spots = how many of the machine's two client spots it uses
-- (a full-body session takes the whole machine).
create table services (
  id text primary key,
  name text not null,
  name_es text,
  description text not null default '',
  duration_min int not null check (duration_min between 5 and 240),
  spots int not null check (spots between 1 and 2),
  price_cents int not null default 0,
  public boolean not null default true,
  active boolean not null default true,
  sort int not null default 0
);

-- Weekly opening hours, local studio time. weekday: 0=Sunday .. 6=Saturday
create table business_hours (
  weekday int primary key check (weekday between 0 and 6),
  opens time,
  closes time,
  check ((opens is null and closes is null) or (opens < closes))
);

create table closures (
  id uuid primary key default gen_random_uuid(),
  day date not null unique,
  reason text not null default ''
);

create table clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  phone text not null unique,          -- E.164
  email text,
  sms_consent_at timestamptz,
  sms_consent_text text,
  sms_opted_out_at timestamptz,
  language text not null default 'en',
  notes text not null default '',
  created_at timestamptz not null default now()
);

create table appointments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references clients(id),
  service_id text not null references services(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'booked'
    check (status in ('booked','checked_in','completed','cancelled','no_show')),
  pay_type text not null default 'single'
    check (pay_type in ('free','single','plan','maintenance')),
  goal text not null default '',
  source text not null default 'web' check (source in ('web','studio')),
  manage_token text not null unique default encode(gen_random_bytes(18), 'hex'),
  created_by uuid references staff(id),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index appointments_starts_idx on appointments (starts_at);
create index appointments_client_idx on appointments (client_id);

-- Each row holds one of the machine's two spots (1 or 2) for the visit's time.
-- The exclusion constraint makes double-booking a spot impossible, even when two
-- people press "book" at the same moment.
create table appointment_spots (
  appointment_id uuid not null references appointments(id) on delete cascade,
  spot int not null check (spot in (1,2)),
  during tstzrange not null,
  active boolean not null default true,
  primary key (appointment_id, spot),
  exclude using gist (spot with =, during with &&) where (active)
);

create table scheduled_messages (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references appointments(id) on delete cascade,
  kind text not null,                 -- reminder_48h_email, reminder_24h_sms, reminder_2h_sms
  channel text not null check (channel in ('sms','email')),
  send_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending','sent','skipped','failed')),
  attempts int not null default 0,
  last_error text,
  sent_at timestamptz,
  unique (appointment_id, kind)
);
create index scheduled_messages_due_idx on scheduled_messages (send_at) where status = 'pending';

create table message_log (
  id bigserial primary key,
  appointment_id uuid references appointments(id) on delete set null,
  client_id uuid references clients(id) on delete set null,
  channel text not null,
  kind text not null,
  recipient text not null,
  status text not null,
  provider_id text,
  error text,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigserial primary key,
  staff_id uuid references staff(id),
  action text not null,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- Starting setup (editable in /studio/setup)
insert into business_hours (weekday, opens, closes) values
  (0, null, null), (1, '08:00', '17:00'), (2, '08:00', '17:00'), (3, '08:00', '17:00'),
  (4, '08:00', '17:00'), (5, null, null), (6, null, null);

insert into services (id, name, name_es, description, duration_min, spots, price_cents, public, sort) values
  ('assessment', 'Free assessment & demo', 'Evaluación y demostración gratis',
   'Your first visit: goals, measurements, a short demo on the invisa-RED and a plan. 30–45 minutes.', 45, 1, 0, true, 1),
  ('session', 'Targeted session', 'Sesión dirigida',
   'Arms, legs, back, tummy or an aesthetic area. 20–25 minutes including setup.', 30, 1, 6000, true, 2),
  ('session-full', 'Full-body session', 'Sesión de cuerpo completo',
   'All panels, whole body. Uses the full machine. 20–25 minutes including setup.', 30, 2, 6000, true, 3);

create table schema_migrations (name text primary key, applied_at timestamptz not null default now());
