/**
 * Everything a new client would change lives here: brand, location,
 * time zone, currency and booking rules.
 */
export const site = {
  name: "Maison Lune",
  tagline: "Hair & colour studio",
  description:
    "A calm, appointment-only hair studio in Shoreditch. Book cuts, colour and treatments online in under a minute.",
  url: process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000",
  address: {
    street: "14 Calvert Avenue",
    city: "London",
    postcode: "E2 7JP",
  },
  phone: "+44 20 7946 0321",
  email: "hello@maisonlune.example",
  instagram: "@maisonlune.studio",
  /** Shown on the site. Stylists' own schedules decide what's bookable. */
  openingHours: [
    { days: "Monday", hours: "10:00 – 19:00" },
    { days: "Tuesday – Wednesday", hours: "09:00 – 19:00" },
    { days: "Thursday", hours: "09:00 – 20:00" },
    { days: "Friday", hours: "09:00 – 19:00" },
    { days: "Saturday", hours: "09:00 – 17:00" },
    { days: "Sunday", hours: "10:00 – 16:00" },
  ],
} as const;

export const booking = {
  /** IANA time zone the salon operates in. All slots are shown in this zone. */
  timeZone: "Europe/London",
  locale: "en-GB",
  currency: "GBP",
  /** Granularity of the start times offered to customers. */
  slotStepMinutes: 15,
  /** Customers can't book a slot that starts sooner than this. */
  minLeadMinutes: 60,
  /** How far ahead the calendar opens. */
  horizonDays: 30,
  /** Deposit taken online when Stripe is configured: a share of the price, with a floor. */
  deposit: { percent: 20, minCents: 1000 },
  /** How long an unpaid booking holds its slot. Stripe Checkout allows 30 min at the least. */
  holdMinutes: 30,
  /** Customers can cancel online (deposit refunded) up to this many hours before. */
  freeCancellationHours: 24,
} as const;

/** Deposit for a service price, rounded to whole pounds. Never more than the price. */
export function depositFor(priceCents: number): number {
  const share = Math.round((priceCents * booking.deposit.percent) / 100 / 100) * 100;
  return Math.min(priceCents, Math.max(booking.deposit.minCents, share));
}
