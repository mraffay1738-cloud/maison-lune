/**
 * End-to-end check of the booking engine against the real database.
 * Usage: npm run test:booking   (stop `npm run dev` first when using PGlite)
 *
 * Creates bookings with a @test.invalid email and deletes them afterwards.
 */
import assert from "node:assert/strict";
import { eq, like } from "drizzle-orm";
import { getHandle } from "../src/db/client";
import { bookings, services, stylists } from "../src/db/schema";
import { computeSlots } from "../src/lib/availability";
import { createBooking, getAvailability } from "../src/lib/data/bookings";
import { addDays, salonDate, salonInstant } from "../src/lib/time";

const { db, close } = await getHandle();
const TEST_EMAIL = "%@test.invalid";
let passed = 0;
const ok = (name: string) => {
  passed++;
  console.log(`  ✓ ${name}`);
};

try {
  // ---- Pure slot maths -------------------------------------------------
  const day = "2027-03-10";
  const slots = computeSlots({
    date: day,
    durationMin: 60,
    now: new Date("2027-03-01T00:00:00Z"),
    stylists: [
      {
        stylistId: 1,
        hours: { startMin: 9 * 60, endMin: 12 * 60 },
        busy: [{ start: salonInstant(day, 10 * 60), end: salonInstant(day, 10 * 60 + 30) }],
      },
    ],
  });
  assert.deepEqual(slots.map((s) => s.label), ["09:00", "10:30", "10:45", "11:00"]);
  ok("slots skip a busy 10:00–10:30 and never run past closing");

  const late = computeSlots({
    date: day,
    durationMin: 30,
    now: salonInstant(day, 10 * 60),
    stylists: [{ stylistId: 1, hours: { startMin: 9 * 60, endMin: 12 * 60 }, busy: [] }],
  });
  assert.equal(late[0].label, "11:00");
  ok("slots respect the 60-minute minimum notice");

  // British Summer Time starts 28 March 2027: 10:00 local is 09:00 UTC.
  assert.equal(salonInstant("2027-03-29", 600).toISOString(), "2027-03-29T09:00:00.000Z");
  assert.equal(salonInstant("2027-03-27", 600).toISOString(), "2027-03-27T10:00:00.000Z");
  ok("London daylight-saving change handled");

  // ---- Real database ---------------------------------------------------
  const [balayage] = await db.select().from(services).where(eq(services.slug, "balayage"));
  const [isla] = await db.select().from(stylists).where(eq(stylists.slug, "isla"));

  // Find the first future day where Isla has a free balayage slot.
  let date = addDays(salonDate(new Date()), 1);
  let free = null as Awaited<ReturnType<typeof getAvailability>>;
  for (let i = 0; i < 30 && !free?.slots.length; i++, date = addDays(date, 1)) {
    free = await getAvailability({ serviceId: balayage.id, stylistId: isla.id, date });
  }
  assert.ok(free?.slots.length, "expected a free balayage slot within 30 days");
  const slot = free.slots[0];
  ok(`found free slot: ${salonDate(new Date(slot.startsAt))} ${slot.label} with Isla`);

  const base = {
    serviceId: balayage.id,
    stylistId: isla.id,
    startsAt: slot.startsAt,
    customerPhone: "+44 7700 900000",
    notes: null,
  };

  // Five customers hit "Confirm" for the same slot at the same moment.
  const results = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      createBooking({ ...base, customerName: `Racer ${i}`, customerEmail: `racer${i}@test.invalid` }),
    ),
  );
  const wins = results.filter((r) => r.ok);
  assert.equal(wins.length, 1, `exactly one should win, got ${wins.length}`);
  assert.ok(results.filter((r) => !r.ok).every((r) => !r.ok && r.reason === "slot_unavailable"));
  ok("5 simultaneous bookings for one slot → exactly 1 succeeds, 4 told it's taken");

  const after = await getAvailability({ serviceId: balayage.id, stylistId: isla.id, date: salonDate(new Date(slot.startsAt)) });
  assert.ok(!after?.slots.some((s) => s.startsAt === slot.startsAt));
  ok("booked time disappears from availability");

  // Overlapping (not identical) time for the same stylist is also rejected.
  const overlap = await createBooking({
    ...base,
    startsAt: new Date(new Date(slot.startsAt).getTime() + 60 * 60_000).toISOString(),
    customerName: "Overlap",
    customerEmail: "overlap@test.invalid",
  });
  assert.equal(overlap.ok, false);
  ok("overlapping start an hour later is rejected");

  // A made-up time that isn't a real slot (e.g. 03:07) is rejected.
  const bogus = await createBooking({
    ...base,
    startsAt: salonInstant(salonDate(new Date(slot.startsAt)), 3 * 60 + 7).toISOString(),
    customerName: "Bogus",
    customerEmail: "bogus@test.invalid",
  });
  assert.equal(bogus.ok, false);
  ok("time outside working hours is rejected");

  // Past date is rejected.
  const past = await getAvailability({ serviceId: balayage.id, stylistId: null, date: addDays(salonDate(new Date()), -1) });
  assert.equal(past, null);
  ok("past dates can't be booked");

  // Cancelling frees the slot again.
  const winner = wins[0];
  assert.ok(winner.ok);
  await db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.ref, winner.ref));
  const rebook = await createBooking({ ...base, customerName: "Second chance", customerEmail: "again@test.invalid" });
  assert.equal(rebook.ok, true);
  ok("cancelled slot can be booked again");

  console.log(`\nAll ${passed} checks passed.`);
} finally {
  await db.delete(bookings).where(like(bookings.customerEmail, TEST_EMAIL));
  await close();
}
