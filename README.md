# Maison Lune: Salon Booking System

> Maison Lune is a fictional salon created for portfolio demonstration. Names, prices and bookings are illustrative.

**Live demo: [maison-lune-five.vercel.app](https://maison-lune-five.vercel.app)** · Owner dashboard: [/admin](https://maison-lune-five.vercel.app/admin) (demo login shown on the page)

A full-stack online booking system for a hair salon. Customers see real-time availability and book in under a minute. The owner manages the day from a dashboard with a per-stylist diary and live revenue numbers.

**Stack:** Next.js 16 (App Router, Cache Components, Server Actions) · React 19 · TypeScript · Tailwind CSS v4 · PostgreSQL · Drizzle ORM · Zod · Stripe Checkout · Resend

> **Try a deposit:** the live demo runs Stripe in test mode. Pay with card `4242 4242 4242 4242`, any future expiry, any CVC. No real money moves.

## Features

**For customers**
- 4-step booking: service → stylist (or "any stylist") → date & time → details
- Real-time availability calculated from each stylist's working hours, existing bookings, appointment length and a minimum-notice rule
- Deep links from the homepage (`/book?service=balayage`, `/book?stylist=isla`)
- **Deposit to secure the booking** (20%, min £10) via Stripe Checkout; the slot is held while they pay and released automatically if they don't
- Private "manage my appointment" link: pay a pending deposit, add to Google Calendar, or **cancel online up to 24 h before with an automatic refund**
- Confirmation, cancellation and day-before reminder emails
- Responsive, keyboard-accessible, works without hydration delays

**For the salon owner** (`/admin`)
- Secure login (scrypt password hashing, encrypted session cookie, rate limiting)
- Day diary: a timeline with one column per stylist, off-hours shaded and a "now" line
- Key numbers: appointments, day revenue, week revenue vs last week, cancellation / no-show rate
- 7-day load overview
- One-click status changes: complete, no-show, cancel (refunds the deposit and emails the customer), restore
- Deposit badges (paid / refunded / held until …) on every appointment
- Email outbox: every message sent, with a rendered preview

## Engineering highlights

- **No double-bookings, even under race conditions.** A PostgreSQL exclusion constraint (`btree_gist`, `tstzrange … WITH &&`) makes overlapping bookings for one stylist impossible at the database level. The test suite fires 5 simultaneous bookings at one slot and checks that exactly one succeeds.
- **Payments that can't get out of sync.** Every booking state change is a conditional `UPDATE … WHERE status = 'pending_payment'`, so the Stripe webhook and the customer's return page can both report the same payment and exactly one of them confirms it and sends the email (tested by racing them). Webhooks are verified against the raw body signature; refunds and Checkout sessions use idempotency keys.
- **Holds that expire correctly.** An unpaid booking reserves its slot (the same no-overlap constraint applies) until Stripe's Checkout session expires, plus a short grace period, so a payment made in the final second still finds its slot. If a payment ever arrives for a slot that was meanwhile re-booked, it is refunded automatically.
- **Secure self-service links.** Each booking gets a 256-bit random manage token; the page is `noindex` and sends no referrer.
- **Time-zone correct.** All slots are computed in the salon's zone (Europe/London) whatever the server's zone, including daylight-saving changes.
- **Server is the source of truth.** Prices, durations and slot validity are re-checked on the server; the browser only sends IDs and a start time.
- **Data Access Layer.** Every admin query and action checks the session itself, not just the page.
- **Partial prerendering.** Pages ship an instant static shell; live data streams in.
- **Zero-setup local database.** PGlite (Postgres compiled to WebAssembly) runs locally with no install; production uses any hosted Postgres via `DATABASE_URL`.

## Run locally

Requires Node.js 20.9+.

```bash
npm install
npm run db:setup     # create tables + demo data (prints the owner login)
npm run dev          # http://localhost:3000
```

Demo owner login: `owner@maisonlune.example` / `maison-demo-2026`

Other scripts:

```bash
npm run test:booking # 17 booking-engine checks against the real DB (stop `dev` first)
npm run typecheck
npm run lint
npm run build
```

> The local PGlite database allows one process at a time. Stop `npm run dev` before running `db:seed` or `test:booking`.

## Deploy (Vercel + Supabase/Neon)

1. Create a Postgres database on Supabase or Neon and copy its connection string.
2. Locally: `DATABASE_URL=... npm run db:migrate`, then `DATABASE_URL=... npm run db:seed -- --force` for demo data.
3. Import the repo on Vercel and set `DATABASE_URL`, `SESSION_SECRET` (32+ chars) and `NEXT_PUBLIC_SITE_URL`.
4. Optional deposits: set `STRIPE_SECRET_KEY` (test key), add a Stripe webhook endpoint at `https://<your-site>/api/stripe/webhook` for `checkout.session.completed`, `checkout.session.expired` and `checkout.session.async_payment_succeeded`, and set its signing secret as `STRIPE_WEBHOOK_SECRET`.
5. Optional email: set `RESEND_API_KEY` and `EMAIL_FROM`. Without them, emails appear in the dashboard's Outbox.
6. Reminders: set `CRON_SECRET`; `vercel.json` schedules `/api/cron/reminders` daily at 08:00 UTC.

## Project structure

```
db/migrations/        SQL migrations (source of truth, incl. the no-overlap constraint)
scripts/              migrate, seed, booking-engine tests
src/config/site.ts    brand, address, time zone, booking rules: edit to re-skin for a client
src/db/               Drizzle schema + database client (PGlite or Postgres)
src/lib/availability  pure slot calculation
src/lib/data/         server-only data access (catalog, bookings, admin)
src/lib/email/        email templates + sender (Resend or outbox)
src/lib/stripe.ts     Stripe client (optional)
src/app/(site)/       public site: home, /book, /appointment/[token]
src/app/admin/        owner login, dashboard, email outbox
src/app/api/          Stripe webhook, reminder cron
```

## Roadmap

- [x] Stripe deposits to reduce no-shows
- [x] Email confirmations, cancellations and reminders
- [x] Customer self-service cancel link with automatic refund
- [ ] Online rescheduling
- [ ] SMS reminders
- [ ] Admin editing of services, stylists and hours
