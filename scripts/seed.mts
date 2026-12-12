/**
 * Resets the database to demo data: services, stylists, schedules, an owner
 * login and ~3 weeks of bookings around today.
 *
 * Usage: npm run db:seed
 * Refuses to run against DATABASE_URL (a hosted database) unless --force.
 */
import { randomBytes } from "node:crypto";
import { sql } from "drizzle-orm";
import { getHandle } from "../src/db/client";
import {
  admins,
  bookings,
  services,
  stylistServices,
  stylists,
  workingHours,
  type BookingStatus,
} from "../src/db/schema";
import { depositFor } from "../src/config/site";
import { hashPassword } from "../src/lib/password";
import { newBookingRef } from "../src/lib/ref";
import { addDays, salonDate, salonInstant, weekdayOf } from "../src/lib/time";

if (process.env.DATABASE_URL && process.env.USE_PGLITE !== "1" && !process.argv.includes("--force")) {
  console.error("DATABASE_URL is set. Seeding wipes all data; re-run with --force if you mean it.");
  process.exit(1);
}

const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "owner@maisonlune.example";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "maison-demo-2026";

const SERVICES = [
  { slug: "cut-blow-dry", name: "Cut & blow-dry", category: "Cut & style", durationMin: 60, price: 68, description: "Consultation, wash, precision cut and a finished blow-dry." },
  { slug: "mens-cut", name: "Men's cut", category: "Cut & style", durationMin: 45, price: 42, description: "Scissor or clipper cut, wash and style." },
  { slug: "blow-dry", name: "Blow-dry & style", category: "Cut & style", durationMin: 45, price: 38, description: "Wash and a smooth, voluminous or textured finish." },
  { slug: "fringe-trim", name: "Fringe trim", category: "Cut & style", durationMin: 15, price: 12, description: "A quick tidy between appointments." },
  { slug: "root-touch-up", name: "Root touch-up", category: "Colour", durationMin: 90, price: 85, description: "Permanent colour on up to 3 cm of regrowth." },
  { slug: "full-colour", name: "Full head colour", category: "Colour", durationMin: 120, price: 120, description: "All-over permanent or semi-permanent colour." },
  { slug: "balayage", name: "Balayage", category: "Colour", durationMin: 180, price: 195, description: "Hand-painted, soft-grown-out lightness with toner." },
  { slug: "gloss", name: "Gloss & tone", category: "Colour", durationMin: 45, price: 45, description: "Refreshes tone and adds high shine." },
  { slug: "bond-repair", name: "Bond repair treatment", category: "Treatments", durationMin: 30, price: 35, description: "Rebuilds broken bonds in coloured or heat-styled hair." },
  { slug: "scalp-ritual", name: "Scalp ritual", category: "Treatments", durationMin: 45, price: 40, description: "Exfoliation, massage and a calming mask." },
];

// weekday → [start, end] in minutes since midnight
const h = (hh: number, mm = 0) => hh * 60 + mm;
type SeedStylist = {
  slug: string;
  name: string;
  title: string;
  bio: string;
  services: string[];
  hours: Partial<Record<number, [number, number]>>;
};
const STYLISTS: SeedStylist[] = [
  {
    slug: "amara", name: "Amara Okafor", title: "Creative director",
    bio: "Fifteen years in London and Paris salons. Known for soft, lived-in shapes.",
    services: SERVICES.map((s) => s.slug),
    hours: { 2: [h(9, 30), h(18)], 3: [h(9, 30), h(18)], 4: [h(9, 30), h(18)], 5: [h(9, 30), h(18)], 6: [h(9), h(17)] },
  },
  {
    slug: "theo", name: "Theo Marchetti", title: "Senior stylist",
    bio: "Precision cutting and short hair specialist. Happy to talk you through a big change.",
    services: ["cut-blow-dry", "mens-cut", "blow-dry", "fringe-trim", "bond-repair", "scalp-ritual"],
    hours: { 1: [h(10), h(19)], 3: [h(10), h(19)], 4: [h(11), h(20)], 5: [h(10), h(19)], 6: [h(9), h(17)] },
  },
  {
    slug: "isla", name: "Isla Brennan", title: "Colour specialist",
    bio: "Balayage, colour corrections and anything blonde. Always does a strand test.",
    services: ["root-touch-up", "full-colour", "balayage", "gloss", "blow-dry", "bond-repair"],
    hours: { 2: [h(9), h(17, 30)], 3: [h(9), h(17, 30)], 4: [h(9), h(17, 30)], 5: [h(9), h(17, 30)], 6: [h(9), h(16)] },
  },
  {
    slug: "yusuf", name: "Yusuf Haddad", title: "Stylist",
    bio: "Fades, textured crops and quick, sharp appointments. Sunday hours too.",
    services: ["mens-cut", "cut-blow-dry", "blow-dry", "fringe-trim", "scalp-ritual"],
    hours: { 0: [h(10), h(16)], 1: [h(11), h(19)], 2: [h(11), h(19)], 4: [h(11), h(19)], 5: [h(11), h(19)] },
  },
];

const CUSTOMERS = [
  "Olivia Hughes", "Amelia Clarke", "Jack Turner", "Sophie Patel", "Harry Evans",
  "Grace Walsh", "Noah Bennett", "Mia Fraser", "Leo Morgan", "Ella Shaw",
  "Freya Collins", "Oscar Reid", "Isabella Khan", "Charlie Ward", "Poppy Lewis",
  "Ava Thompson", "George Hill", "Lily Murphy", "Arthur Price", "Zara Ahmed",
];

// Deterministic randomness so every reseed produces the same demo week.
let state = 20261212;
const rand = () => ((state = (state * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32);
const pick = <T,>(items: readonly T[]) => items[Math.floor(rand() * items.length)];

const { db, close } = await getHandle();

try {
  await db.execute(
    sql`truncate email_outbox, bookings, working_hours, stylist_services, stylists, services, admins restart identity cascade`,
  );

  const insertedServices = await db
    .insert(services)
    .values(
      SERVICES.map(({ price, ...s }, i) => ({ ...s, priceCents: price * 100, sort: i })),
    )
    .returning();
  const serviceBySlug = new Map(insertedServices.map((s) => [s.slug, s]));

  for (const [i, s] of STYLISTS.entries()) {
    const [row] = await db
      .insert(stylists)
      .values({ slug: s.slug, name: s.name, title: s.title, bio: s.bio, sort: i })
      .returning();
    await db.insert(stylistServices).values(
      s.services.map((slug) => ({ stylistId: row.id, serviceId: serviceBySlug.get(slug)!.id })),
    );
    await db.insert(workingHours).values(
      Object.entries(s.hours).map(([weekday, [startMin, endMin] = [0, 0]]) => ({
        stylistId: row.id,
        weekday: Number(weekday),
        startMin,
        endMin,
      })),
    );

    // Fill this stylist's diary from 21 days ago to 10 days ahead.
    const today = salonDate(new Date());
    const demo: (typeof bookings.$inferInsert)[] = [];
    for (let offset = -21; offset <= 10; offset++) {
      const date = addDays(today, offset);
      const hours = s.hours[weekdayOf(date)];
      if (!hours) continue;
      // Busier in the past (already booked up), lighter further ahead.
      const fill = offset < 0 ? 0.7 : Math.max(0.15, 0.6 - offset * 0.05);
      let cursor = hours[0];
      while (cursor < hours[1]) {
        const service = serviceBySlug.get(pick(s.services))!;
        if (cursor + service.durationMin > hours[1]) break;
        if (rand() > fill) {
          cursor += 30;
          continue;
        }
        const name = pick(CUSTOMERS);
        const roll = rand();
        const status: BookingStatus =
          offset < 0
            ? roll < 0.85 ? "completed" : roll < 0.95 ? "cancelled" : "no_show"
            : roll < 0.92 ? "confirmed" : "cancelled";
        demo.push({
          ref: newBookingRef(),
          serviceId: service.id,
          stylistId: row.id,
          startsAt: salonInstant(date, cursor),
          endsAt: salonInstant(date, cursor + service.durationMin),
          customerName: name,
          customerEmail: `${name.toLowerCase().replace(/\W+/g, ".")}@example.com`,
          customerPhone: `+44 7700 900${String(Math.floor(rand() * 1000)).padStart(3, "0")}`,
          priceCents: service.priceCents,
          status,
          manageToken: randomBytes(32).toString("hex"),
          // Most online bookings paid a deposit; a salon cancellation refunded it.
          ...(rand() < 0.7
            ? { depositCents: depositFor(service.priceCents), depositStatus: status === "cancelled" ? "refunded" : "paid" }
            : {}),
          ...(status === "cancelled" ? { cancelledBy: rand() < 0.7 ? "customer" : "salon", cancelledAt: new Date() } : {}),
        });
        cursor += service.durationMin + (rand() < 0.5 ? 0 : 15);
      }
    }
    if (demo.length) await db.insert(bookings).values(demo);
    console.log(`  ${s.name}: ${demo.length} demo bookings`);
  }

  await db.insert(admins).values({
    email: ADMIN_EMAIL,
    name: "Salon owner",
    passwordHash: await hashPassword(ADMIN_PASSWORD),
  });

  console.log(`\nSeeded ${SERVICES.length} services and ${STYLISTS.length} stylists.`);
  console.log(`Owner login: ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
} finally {
  await close();
}
