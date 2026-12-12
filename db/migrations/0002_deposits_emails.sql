-- Phase 2: Stripe deposits, customer self-service links and an email outbox.

-- A booking waiting for its deposit holds the slot (the no-overlap rule
-- still applies) until hold_expires_at; expired holds are cancelled.
alter table bookings drop constraint bookings_status_check;
alter table bookings add constraint bookings_status_check
  check (status in ('pending_payment', 'confirmed', 'completed', 'cancelled', 'no_show'));

alter table bookings
  add column deposit_cents        integer not null default 0 check (deposit_cents >= 0),
  add column deposit_status       text not null default 'none'
                                  check (deposit_status in ('none', 'pending', 'paid', 'refunded')),
  add column stripe_session_id    text unique,
  add column stripe_checkout_url  text,
  add column stripe_payment_intent text,
  add column hold_expires_at      timestamptz,
  -- Secret for the customer's private "manage your booking" link.
  add column manage_token         text,
  add column reminder_sent_at     timestamptz,
  add column cancelled_at         timestamptz,
  add column cancelled_by         text check (cancelled_by in ('customer', 'salon', 'system'));

-- Give existing bookings a token: two random UUIDs without dashes = 64 hex chars.
update bookings
set manage_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
where manage_token is null;

alter table bookings alter column manage_token set not null;
-- A default keeps the previous deploy's inserts working until the new code is live.
alter table bookings alter column manage_token
  set default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
create unique index bookings_manage_token_idx on bookings (manage_token);
create index bookings_pending_idx on bookings (hold_expires_at) where status = 'pending_payment';

-- Every email the app sends (or would send) is recorded here. With no email
-- provider configured, this is the only destination, viewable in the admin.
create table email_outbox (
  id           uuid primary key default gen_random_uuid(),
  booking_id   uuid references bookings(id) on delete set null,
  kind         text not null check (kind in ('confirmation', 'cancellation', 'reminder')),
  to_email     text not null,
  subject      text not null,
  html         text not null,
  text_body    text not null,
  status       text not null check (status in ('sent', 'logged', 'failed')),
  provider_id  text,
  error        text,
  created_at   timestamptz not null default now()
);

create index email_outbox_created_idx on email_outbox (created_at desc);
