/**
 * End-to-end check of the booking engine against the real database.
 * Usage: npm run test:booking   (stop `npm run dev` first when using PGlite)
 *
 * Creates bookings with a @test.invalid email and deletes them afterwards.
 */
import assert from "node:assert/strict";
import { eq, like } from "drizzle-orm";
import { depositFor } from "../src/config/site";
import { getHandle } from "../src/db/client";
import { bookings, emailOutbox, services, stylists } from "../src/db/schema";
import { computeSlots } from "../src/lib/availability";
import {
  applyCheckoutSession,
  cancelByCustomer,
  createBooking,
  getAvailability,
  releaseExpiredHolds,
  sendDueReminders,
} from "../src/lib/data/bookings";
import { addDays, salonDate, salonInstant } from "../src/lib/time";

const { db, close } = await getHandle();
// Start without Stripe (pay-in-salon mode); the deposit checks switch it on.
const realStripeKey = process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_SECRET_KEY;
const isLocalDb = process.env.USE_PGLITE === "1" || !process.env.DATABASE_URL;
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

  assert.equal(depositFor(1500), 1000); // £10 minimum
  assert.equal(depositFor(18500), 3700); // 20% of £185
  assert.equal(depositFor(500), 500); // never more than the price
  ok("deposit is 20%, at least £10, never above the price");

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
  assert.ok(rebook.ok);
  ok("cancelled slot can be booked again");

  // ---- Phase 2: emails, self-service cancel, deposits -------------------
  const outbox = (email: string) =>
    db.select({ kind: emailOutbox.kind, subject: emailOutbox.subject }).from(emailOutbox).where(eq(emailOutbox.toEmail, email));

  assert.equal(rebook.status, "confirmed");
  assert.deepEqual((await outbox("again@test.invalid")).map((e) => e.kind), ["confirmation"]);
  ok("without Stripe a booking is confirmed at once and a confirmation email is recorded");

  const start = new Date(slot.startsAt);
  const tooLate = await cancelByCustomer(rebook.manageToken, new Date(start.getTime() - 2 * 3_600_000));
  assert.deepEqual(tooLate, { ok: false, reason: "too_late" });
  assert.deepEqual(await cancelByCustomer("0".repeat(64)), { ok: false, reason: "not_found" });
  const cancelled = await cancelByCustomer(rebook.manageToken);
  assert.deepEqual(cancelled, { ok: true, refunded: false });
  assert.deepEqual((await outbox("again@test.invalid")).map((e) => e.kind).sort(), ["cancellation", "confirmation"]);
  ok("customer link cancels ≥24h ahead (with email), refuses inside 24h and unknown tokens");

  process.env.STRIPE_SECRET_KEY = "sk_test_offline_never_called";
  const held = await createBooking({ ...base, customerName: "Deposit Payer", customerEmail: "deposit@test.invalid" });
  assert.ok(held.ok && held.status === "pending_payment");
  const [heldRow] = await db.select().from(bookings).where(eq(bookings.id, held.id));
  assert.equal(heldRow.depositCents, depositFor(balayage.priceCents));
  assert.equal(heldRow.depositStatus, "pending");
  assert.ok(heldRow.holdExpiresAt && heldRow.holdExpiresAt > new Date());
  assert.equal((await outbox("deposit@test.invalid")).length, 0, "no confirmation before payment");
  const whileHeld = await getAvailability({ serviceId: balayage.id, stylistId: isla.id, date: salonDate(start) });
  assert.ok(!whileHeld?.slots.some((s) => s.startsAt === slot.startsAt));
  ok("with Stripe a booking holds the slot as pending_payment, no email yet");

  const paid = {
    id: "cs_test_offline",
    payment_status: "paid",
    status: "complete",
    payment_intent: "pi_test_offline",
    client_reference_id: held.id,
  };
  const [first, second] = await Promise.all([applyCheckoutSession(paid), applyCheckoutSession(paid)]);
  assert.deepEqual([first, second].sort(), ["already", "confirmed"]);
  const [paidRow] = await db.select().from(bookings).where(eq(bookings.id, held.id));
  assert.equal(paidRow.status, "confirmed");
  assert.equal(paidRow.depositStatus, "paid");
  assert.equal(paidRow.stripePaymentIntent, "pi_test_offline");
  assert.deepEqual((await outbox("deposit@test.invalid")).map((e) => e.kind), ["confirmation"]);
  ok("webhook + return page racing on one payment → confirmed once, one email");

  let openSlot = null as string | null;
  for (let d = salonDate(start); !openSlot; d = addDays(d, 1)) {
    openSlot = (await getAvailability({ serviceId: balayage.id, stylistId: isla.id, date: d }))?.slots[0]?.startsAt ?? null;
  }
  const abandoned = await createBooking({ ...base, startsAt: openSlot, customerName: "Walks Away", customerEmail: "abandon@test.invalid" });
  assert.ok(abandoned.ok && abandoned.status === "pending_payment");
  await db.update(bookings).set({ holdExpiresAt: new Date(Date.now() - 60_000) }).where(eq(bookings.id, abandoned.id));
  assert.ok((await releaseExpiredHolds()) >= 1);
  const [gone] = await db.select().from(bookings).where(eq(bookings.id, abandoned.id));
  assert.equal(gone.status, "cancelled");
  assert.equal(gone.cancelledBy, "system");
  assert.equal(await applyCheckoutSession({ ...paid, status: "expired", payment_status: "unpaid", client_reference_id: abandoned.id }), "ignored");
  ok("unpaid hold expires → slot released by the system");

  if (realStripeKey) process.env.STRIPE_SECRET_KEY = realStripeKey;
  else delete process.env.STRIPE_SECRET_KEY;

  if (isLocalDb) {
    // Reminders touch every booking due tomorrow, so only run them locally.
    const dayBefore = new Date(start.getTime() - 24 * 3_600_000);
    const sent = await sendDueReminders(dayBefore);
    assert.ok(sent >= 1);
    assert.equal(await sendDueReminders(dayBefore), 0, "second run sends nothing");
    assert.deepEqual((await outbox("deposit@test.invalid")).map((e) => e.kind).sort(), ["confirmation", "reminder"]);
    ok(`reminders: ${sent} sent the day before, none repeated`);
  } else {
    console.log("  – reminders check skipped on a hosted database");
  }

  console.log(`\nAll ${passed} checks passed.`);
} finally {
  await db.delete(emailOutbox).where(like(emailOutbox.toEmail, TEST_EMAIL));
  await db.delete(bookings).where(like(bookings.customerEmail, TEST_EMAIL));
  await close();
}
