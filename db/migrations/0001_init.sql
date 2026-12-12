-- Maison Lune: initial schema.
-- Runs on PGlite (local) and on any hosted Postgres 13+ (Supabase, Neon, RDS).

create extension if not exists btree_gist;

create table services (
  id            serial primary key,
  slug          text not null unique,
  name          text not null,
  category      text not null,
  description   text not null,
  duration_min  integer not null check (duration_min between 5 and 600),
  price_cents   integer not null check (price_cents >= 0),
  active        boolean not null default true,
  sort          integer not null default 0
);

create table stylists (
  id      serial primary key,
  slug    text not null unique,
  name    text not null,
  title   text not null,
  bio     text not null,
  active  boolean not null default true,
  sort    integer not null default 0
);

create table stylist_services (
  stylist_id  integer not null references stylists(id) on delete cascade,
  service_id  integer not null references services(id) on delete cascade,
  primary key (stylist_id, service_id)
);

create table working_hours (
  stylist_id  integer not null references stylists(id) on delete cascade,
  weekday     smallint not null check (weekday between 0 and 6),
  start_min   integer not null check (start_min between 0 and 1440),
  end_min     integer not null check (end_min between 0 and 1440),
  primary key (stylist_id, weekday),
  check (end_min > start_min)
);

create table bookings (
  id              uuid primary key default gen_random_uuid(),
  ref             text not null unique,
  service_id      integer not null references services(id),
  stylist_id      integer not null references stylists(id),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  customer_name   text not null,
  customer_email  text not null,
  customer_phone  text not null,
  notes           text,
  price_cents     integer not null check (price_cents >= 0),
  status          text not null default 'confirmed'
                  check (status in ('confirmed', 'completed', 'cancelled', 'no_show')),
  created_at      timestamptz not null default now(),
  check (ends_at > starts_at),

  -- The database itself refuses two active bookings for the same stylist that
  -- overlap in time, so a race between two customers can never double-book.
  -- Cancelled bookings free their slot.
  constraint bookings_no_overlap exclude using gist (
    stylist_id with =,
    tstzrange(starts_at, ends_at) with &&
  ) where (status <> 'cancelled')
);

create index bookings_starts_at_idx on bookings (starts_at);

create table admins (
  id             serial primary key,
  email          text not null unique,
  name           text not null,
  password_hash  text not null,
  created_at     timestamptz not null default now()
);
