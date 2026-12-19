-- Booking requests: every way someone can ask for a visit without finishing online booking
-- ends up here, so staff can call them back and book them.
--   time_request  they asked for a time the calendar didn't show ("none of these times work")
--   fallback      online booking failed on our side; their details and chosen time were saved instead
--   unfinished    they typed a name and mobile number on the booking form but never pressed Book
create table booking_requests (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('time_request','fallback','unfinished')),
  status text not null default 'open' check (status in ('open','booked','closed')),
  name text not null default '',
  phone text not null,                     -- E.164
  email text,
  service_id text references services(id),
  preferred_date date,                     -- the day they want, if they named one
  preferred_time text not null default '', -- 'morning', 'midday', 'afternoon', 'any', or an exact HH:MM (fallback)
  note text not null default '',
  sms_consent boolean not null default false,
  client_id uuid references clients(id) on delete set null,
  appointment_id uuid references appointments(id) on delete set null,
  attempts int not null default 0,         -- times staff tried to reach them
  touch jsonb not null default '{}',
  studio_nudged_at timestamptz,            -- when we last emailed the studio about it
  handled_by uuid references staff(id),
  handled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index booking_requests_open_idx on booking_requests (status, created_at) where status = 'open';
create index booking_requests_phone_idx on booking_requests (phone) where status = 'open';

-- Self-service reschedules: count them so one visit can't be moved forever.
alter table appointments add column reschedule_count int not null default 0;
