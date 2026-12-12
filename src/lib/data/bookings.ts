import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, gt, inArray, isNull, lt, ne } from "drizzle-orm";
import { EXCLUSION_VIOLATION, getDb, pgErrorCode } from "@/db/client";
import { bookings, services, stylistServices, stylists, workingHours } from "@/db/schema";
import { booking as rules, depositFor, site } from "@/config/site";
import { computeSlots, type Slot } from "@/lib/availability";
import { cancellationEmail, confirmationEmail, reminderEmail, type EmailBooking } from "@/lib/email/templates";
import { sendEmail } from "@/lib/email/send";
import { newBookingRef } from "@/lib/ref";
import { assertSafeKey, getStripe, paymentsEnabled } from "@/lib/stripe";
import { addDays, salonDate, salonInstant, weekdayOf } from "@/lib/time";

/*
 * Booking lifecycle
 *
 *   createBooking ──(no Stripe)──────────────────────────────▶ confirmed ──▶ completed / no_show
 *        │                                                        ▲   │
 *        └─(Stripe)─▶ pending_payment ──deposit paid──────────────┘   └──▶ cancelled (customer/salon)
 *                         │
 *                         └──hold expired / checkout abandoned──▶ cancelled (system)
 *
 * Every transition is a conditional UPDATE (… WHERE status = 'pending_payment'),
 * so the Stripe webhook and the customer's browser can both report the same
 * payment and only one of them changes anything or sends an email.
 */

const UNIQUE_VIOLATION = "23505";
/** Extra time past Stripe's own expiry before a hold is released, so a payment
 *  completed in the last second still finds its slot. */
const HOLD_GRACE_MS = 2 * 60_000;

/** Rejects dates in the past or beyond the booking horizon. */
export function isBookableDate(date: string, now = new Date()): boolean {
  const today = salonDate(now);
  return date >= today && date <= addDays(today, rules.horizonDays);
}

/** Cancels unpaid bookings whose hold has run out, freeing their slots. */
export async function releaseExpiredHolds(now = new Date()): Promise<number> {
  const db = await getDb();
  const released = await db
    .update(bookings)
    .set({ status: "cancelled", depositStatus: "none", cancelledAt: now, cancelledBy: "system", holdExpiresAt: null })
    .where(and(eq(bookings.status, "pending_payment"), lt(bookings.holdExpiresAt, now)))
    .returning({ id: bookings.id });
  return released.length;
}

/**
 * Free start times for a service on a salon-local date.
 * `stylistId` null means "any available stylist".
 */
export async function getAvailability(params: {
  serviceId: number;
  stylistId: number | null;
  date: string;
}): Promise<{ service: { id: number; durationMin: number; priceCents: number }; slots: Slot[] } | null> {
  const now = new Date();
  if (!isBookableDate(params.date, now)) return null;
  await releaseExpiredHolds(now);
  const db = await getDb();

  const [service] = await db
    .select({ id: services.id, durationMin: services.durationMin, priceCents: services.priceCents })
    .from(services)
    .where(and(eq(services.id, params.serviceId), eq(services.active, true)));
  if (!service) return null;

  // Active stylists who offer this service (optionally just the chosen one).
  const qualified = await db
    .select({ id: stylists.id })
    .from(stylists)
    .innerJoin(stylistServices, eq(stylistServices.stylistId, stylists.id))
    .where(
      and(
        eq(stylists.active, true),
        eq(stylistServices.serviceId, service.id),
        params.stylistId === null ? undefined : eq(stylists.id, params.stylistId),
      ),
    );
  const ids = qualified.map((s) => s.id);
  if (!ids.length) return { service, slots: [] };

  const dayStart = salonInstant(params.date, 0);
  const dayEnd = salonInstant(addDays(params.date, 1), 0);

  const [hours, busy] = await Promise.all([
    db
      .select()
      .from(workingHours)
      .where(and(inArray(workingHours.stylistId, ids), eq(workingHours.weekday, weekdayOf(params.date)))),
    db
      .select({ stylistId: bookings.stylistId, start: bookings.startsAt, end: bookings.endsAt })
      .from(bookings)
      .where(
        and(
          inArray(bookings.stylistId, ids),
          ne(bookings.status, "cancelled"),
          lt(bookings.startsAt, dayEnd),
          gt(bookings.endsAt, dayStart),
        ),
      ),
  ]);

  const slots = computeSlots({
    date: params.date,
    durationMin: service.durationMin,
    now,
    stylists: ids.map((id) => {
      const h = hours.find((row) => row.stylistId === id);
      return {
        stylistId: id,
        hours: h ? { startMin: h.startMin, endMin: h.endMin } : null,
        busy: busy.filter((b) => b.stylistId === id),
      };
    }),
  });

  return { service, slots };
}

export type NewBooking = {
  serviceId: number;
  stylistId: number | null;
  startsAt: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  notes: string | null;
};

export type CreateBookingResult =
  | { ok: true; id: string; ref: string; manageToken: string; status: "confirmed" | "pending_payment" }
  | { ok: false; reason: "slot_unavailable" | "invalid" };

/**
 * Books a slot. The slot is re-checked against fresh availability, and the
 * database's exclusion constraint is the final guard: if two customers race
 * for the same time, exactly one insert succeeds.
 *
 * With Stripe configured the booking starts as `pending_payment` and holds the
 * slot until the deposit is paid or the hold expires. Without Stripe it is
 * confirmed straight away and the confirmation email is sent.
 */
export async function createBooking(input: NewBooking, now = new Date()): Promise<CreateBookingResult> {
  const start = new Date(input.startsAt);
  if (Number.isNaN(start.getTime())) return { ok: false, reason: "invalid" };

  const availability = await getAvailability({
    serviceId: input.serviceId,
    stylistId: input.stylistId,
    date: salonDate(start),
  });
  if (!availability) return { ok: false, reason: "invalid" };

  const slot = availability.slots.find((s) => s.startsAt === start.toISOString());
  if (!slot) return { ok: false, reason: "slot_unavailable" };

  const { service } = availability;
  const end = new Date(start.getTime() + service.durationMin * 60_000);
  const takeDeposit = paymentsEnabled();
  const db = await getDb();

  // "Any stylist": try each free stylist in turn until one insert succeeds.
  for (const stylistId of slot.stylistIds) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const ref = newBookingRef();
      const manageToken = randomBytes(32).toString("hex");
      try {
        const [row] = await db
          .insert(bookings)
          .values({
            ref,
            manageToken,
            serviceId: service.id,
            stylistId,
            startsAt: start,
            endsAt: end,
            customerName: input.customerName,
            customerEmail: input.customerEmail,
            customerPhone: input.customerPhone,
            notes: input.notes,
            priceCents: service.priceCents,
            status: takeDeposit ? "pending_payment" : "confirmed",
            depositCents: takeDeposit ? depositFor(service.priceCents) : 0,
            depositStatus: takeDeposit ? "pending" : "none",
            holdExpiresAt: takeDeposit
              ? new Date(now.getTime() + rules.holdMinutes * 60_000 + HOLD_GRACE_MS)
              : null,
          })
          .returning({ id: bookings.id });

        if (!takeDeposit) await notify(row.id, "confirmation");
        return { ok: true, id: row.id, ref, manageToken, status: takeDeposit ? "pending_payment" : "confirmed" };
      } catch (error) {
        const code = pgErrorCode(error);
        if (code === UNIQUE_VIOLATION) continue; // reference/token collision: try again
        if (code === EXCLUSION_VIOLATION) break; // just taken: next stylist
        throw error;
      }
    }
  }
  return { ok: false, reason: "slot_unavailable" };
}

/* ------------------------------------------------------------------ */
/* Deposits (Stripe Checkout)                                          */
/* ------------------------------------------------------------------ */

/**
 * Creates (or reuses) the Stripe Checkout page for a pending booking and
 * returns its URL. If Stripe can't be reached, the hold is released.
 */
export async function startDepositCheckout(bookingId: string): Promise<{ url: string } | { error: string }> {
  const stripe = getStripe();
  if (!stripe) return { error: "Online payment isn't available right now." };
  assertSafeKey();
  const db = await getDb();
  const b = await loadBooking(eq(bookings.id, bookingId));
  if (!b || b.status !== "pending_payment" || !b.holdExpiresAt) {
    return { error: "This booking is no longer waiting for payment." };
  }
  if (b.stripeCheckoutUrl) return { url: b.stripeCheckoutUrl };

  // Stripe must stop taking payment before we release the slot. Stripe also
  // requires a session to stay open at least 30 minutes, so extend the hold
  // if less than that remains.
  const minExpiry = Date.now() + 31 * 60_000;
  const expiresAtMs = Math.max(b.holdExpiresAt.getTime() - HOLD_GRACE_MS, minExpiry);
  const expiresAt = Math.floor(expiresAtMs / 1000);
  try {
    if (expiresAtMs + HOLD_GRACE_MS > b.holdExpiresAt.getTime()) {
      const extended = await db
        .update(bookings)
        .set({ holdExpiresAt: new Date(expiresAtMs + HOLD_GRACE_MS) })
        .where(and(eq(bookings.id, b.id), eq(bookings.status, "pending_payment")))
        .returning({ id: bookings.id });
      if (!extended.length) return { error: "This booking is no longer waiting for payment." };
    }
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        customer_email: b.customerEmail,
        client_reference_id: b.id,
        metadata: { booking_id: b.id, booking_ref: b.ref },
        payment_intent_data: { metadata: { booking_id: b.id, booking_ref: b.ref } },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: rules.currency.toLowerCase(),
              unit_amount: b.depositCents,
              product_data: {
                name: `Deposit: ${b.serviceName}`,
                description: `${site.name} · ${b.stylistName} · ref ${b.ref}. The rest is paid in the salon.`,
              },
            },
          },
        ],
        expires_at: expiresAt,
        success_url: `${site.url}/appointment/${b.manageToken}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${site.url}/appointment/${b.manageToken}?payment=cancelled`,
      },
      { idempotencyKey: `checkout-${b.id}-${expiresAt}` },
    );
    await db
      .update(bookings)
      .set({ stripeSessionId: session.id, stripeCheckoutUrl: session.url })
      .where(eq(bookings.id, b.id));
    if (!session.url) throw new Error("Stripe returned no Checkout URL");
    return { url: session.url };
  } catch (error) {
    console.error("Stripe Checkout failed", error);
    await releaseHold(b.id);
    return { error: "We couldn't start the payment, so your slot was released. Please try again." };
  }
}

/**
 * Applies a Checkout Session's outcome to its booking. Safe to call many
 * times, from the webhook and from the customer's return page.
 */
export async function applyCheckoutSession(session: {
  id: string;
  payment_status: string;
  status: string | null;
  payment_intent: string | { id: string } | null;
  client_reference_id: string | null;
}): Promise<"confirmed" | "already" | "expired" | "conflict_refunded" | "ignored"> {
  const bookingId = session.client_reference_id;
  if (!bookingId) return "ignored";
  const db = await getDb();
  const paymentIntent =
    typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);

  if (session.status === "expired") {
    return (await releaseHold(bookingId)) ? "expired" : "ignored";
  }
  if (session.payment_status !== "paid") return "ignored";

  // Normal case: pending → confirmed. Only one caller wins this update.
  const confirmed = await db
    .update(bookings)
    .set({ status: "confirmed", depositStatus: "paid", stripePaymentIntent: paymentIntent, holdExpiresAt: null })
    .where(and(eq(bookings.id, bookingId), eq(bookings.status, "pending_payment")))
    .returning({ id: bookings.id });
  if (confirmed.length) {
    await notify(bookingId, "confirmation");
    return "confirmed";
  }

  const b = await loadBooking(eq(bookings.id, bookingId));
  if (!b || b.depositStatus === "paid" || b.depositStatus === "refunded") return "already";

  // Rare: the hold was released just before the payment landed. Take the slot
  // back if it's still free; otherwise refund the deposit automatically.
  if (b.status === "cancelled" && b.cancelledBy === "system") {
    try {
      await db
        .update(bookings)
        .set({ status: "confirmed", depositStatus: "paid", stripePaymentIntent: paymentIntent, cancelledAt: null, cancelledBy: null })
        .where(and(eq(bookings.id, bookingId), eq(bookings.status, "cancelled")));
      await notify(bookingId, "confirmation");
      return "confirmed";
    } catch (error) {
      if (pgErrorCode(error) !== EXCLUSION_VIOLATION) throw error;
      await db.update(bookings).set({ stripePaymentIntent: paymentIntent, depositStatus: "paid" }).where(eq(bookings.id, bookingId));
      await refundDeposit(bookingId);
      await notify(bookingId, "cancellation", "system");
      return "conflict_refunded";
    }
  }
  return "already";
}

/** Looks up the Checkout Session with Stripe and applies it (used on the return page). */
export async function syncCheckoutSession(bookingId: string, sessionId: string) {
  const stripe = getStripe();
  if (!stripe) return "ignored" as const;
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.client_reference_id !== bookingId) return "ignored" as const;
  return applyCheckoutSession(session);
}

async function releaseHold(bookingId: string): Promise<boolean> {
  const db = await getDb();
  const released = await db
    .update(bookings)
    .set({ status: "cancelled", depositStatus: "none", cancelledAt: new Date(), cancelledBy: "system", holdExpiresAt: null })
    .where(and(eq(bookings.id, bookingId), eq(bookings.status, "pending_payment")))
    .returning({ id: bookings.id });
  return released.length > 0;
}

/** Refunds a paid deposit in full. Idempotent on Stripe's side and ours. */
async function refundDeposit(bookingId: string): Promise<boolean> {
  const db = await getDb();
  const b = await loadBooking(eq(bookings.id, bookingId));
  if (!b || b.depositStatus !== "paid" || !b.stripePaymentIntent) return false;
  const stripe = getStripe();
  if (!stripe) throw new Error("Stripe is not configured, so the deposit can't be refunded.");
  await stripe.refunds.create({ payment_intent: b.stripePaymentIntent }, { idempotencyKey: `refund-${b.id}` });
  await db.update(bookings).set({ depositStatus: "refunded" }).where(eq(bookings.id, b.id));
  return true;
}

/* ------------------------------------------------------------------ */
/* Cancelling                                                          */
/* ------------------------------------------------------------------ */

export type CancelResult =
  | { ok: true; refunded: boolean }
  | { ok: false; reason: "not_found" | "not_cancellable" | "too_late" };

/** The customer cancels from their private link. */
export async function cancelByCustomer(manageToken: string, now = new Date()): Promise<CancelResult> {
  const b = await loadBooking(eq(bookings.manageToken, manageToken));
  if (!b) return { ok: false, reason: "not_found" };

  if (b.status === "pending_payment") {
    await releaseHold(b.id);
    if (b.stripeSessionId) await getStripe()?.checkout.sessions.expire(b.stripeSessionId).catch(() => {});
    return { ok: true, refunded: false };
  }
  if (b.status !== "confirmed") return { ok: false, reason: "not_cancellable" };
  if (b.startsAt.getTime() - now.getTime() < rules.freeCancellationHours * 3_600_000) {
    return { ok: false, reason: "too_late" };
  }
  return cancelConfirmed(b.id, "customer");
}

/** The salon cancels from the dashboard. Any deposit is refunded. */
export async function cancelBySalon(bookingId: string): Promise<CancelResult> {
  const b = await loadBooking(eq(bookings.id, bookingId));
  if (!b) return { ok: false, reason: "not_found" };
  if (b.status === "pending_payment") {
    await releaseHold(b.id);
    return { ok: true, refunded: false };
  }
  if (b.status !== "confirmed") return { ok: false, reason: "not_cancellable" };
  return cancelConfirmed(b.id, "salon");
}

async function cancelConfirmed(bookingId: string, by: "customer" | "salon"): Promise<CancelResult> {
  const db = await getDb();
  const cancelled = await db
    .update(bookings)
    .set({ status: "cancelled", cancelledAt: new Date(), cancelledBy: by })
    .where(and(eq(bookings.id, bookingId), eq(bookings.status, "confirmed")))
    .returning({ id: bookings.id });
  if (!cancelled.length) return { ok: false, reason: "not_cancellable" };
  const refunded = await refundDeposit(bookingId);
  await notify(bookingId, "cancellation", by);
  return { ok: true, refunded };
}

/* ------------------------------------------------------------------ */
/* Reminders                                                           */
/* ------------------------------------------------------------------ */

/** Emails every confirmed customer whose appointment is tomorrow (salon time). Once each. */
export async function sendDueReminders(now = new Date()): Promise<number> {
  const db = await getDb();
  const tomorrow = addDays(salonDate(now), 1);
  const due = await db
    .select({ id: bookings.id })
    .from(bookings)
    .where(
      and(
        eq(bookings.status, "confirmed"),
        isNull(bookings.reminderSentAt),
        gt(bookings.startsAt, salonInstant(tomorrow, 0)),
        lt(bookings.startsAt, salonInstant(addDays(tomorrow, 1), 0)),
      ),
    );

  let sent = 0;
  for (const { id } of due) {
    // Claim the reminder first, so overlapping cron runs can't double-send.
    const claimed = await db
      .update(bookings)
      .set({ reminderSentAt: now })
      .where(and(eq(bookings.id, id), isNull(bookings.reminderSentAt)))
      .returning({ id: bookings.id });
    if (claimed.length) {
      await notify(id, "reminder");
      sent++;
    }
  }
  return sent;
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

async function loadBooking(where: ReturnType<typeof eq>) {
  const db = await getDb();
  const [row] = await db
    .select({
      id: bookings.id,
      ref: bookings.ref,
      status: bookings.status,
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      customerName: bookings.customerName,
      customerEmail: bookings.customerEmail,
      priceCents: bookings.priceCents,
      depositCents: bookings.depositCents,
      depositStatus: bookings.depositStatus,
      stripeSessionId: bookings.stripeSessionId,
      stripeCheckoutUrl: bookings.stripeCheckoutUrl,
      stripePaymentIntent: bookings.stripePaymentIntent,
      holdExpiresAt: bookings.holdExpiresAt,
      manageToken: bookings.manageToken,
      cancelledBy: bookings.cancelledBy,
      serviceName: services.name,
      stylistName: stylists.name,
    })
    .from(bookings)
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .innerJoin(stylists, eq(stylists.id, bookings.stylistId))
    .where(where);
  return row ?? null;
}

async function notify(bookingId: string, kind: "confirmation" | "reminder"): Promise<void>;
async function notify(bookingId: string, kind: "cancellation", by: "customer" | "salon" | "system"): Promise<void>;
async function notify(bookingId: string, kind: "confirmation" | "reminder" | "cancellation", by?: "customer" | "salon" | "system") {
  const b = await loadBooking(eq(bookings.id, bookingId));
  if (!b) return;
  const data: EmailBooking = b;
  const email =
    kind === "confirmation" ? confirmationEmail(data) : kind === "reminder" ? reminderEmail(data) : cancellationEmail(data, by!);
  await sendEmail({ to: b.customerEmail, kind, bookingId, email });
}

/** What the customer's private appointment page shows. */
export async function getAppointment(manageToken: string) {
  if (!/^[a-f0-9]{64}$/.test(manageToken)) return null;
  await releaseExpiredHolds();
  const b = await loadBooking(eq(bookings.manageToken, manageToken));
  if (!b) return null;
  return {
    id: b.id,
    ref: b.ref,
    status: b.status,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    firstName: b.customerName.split(" ")[0],
    serviceName: b.serviceName,
    stylistName: b.stylistName,
    priceCents: b.priceCents,
    depositCents: b.depositCents,
    depositStatus: b.depositStatus,
    holdExpiresAt: b.holdExpiresAt,
    cancelledBy: b.cancelledBy,
    hasCheckout: Boolean(b.stripeCheckoutUrl),
  };
}

/** Public confirmation details by reference (older links). Only what the page shows. */
export async function getBookingSummary(ref: string) {
  const b = await loadBooking(eq(bookings.ref, ref));
  if (!b) return null;
  return {
    ref: b.ref,
    status: b.status,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    priceCents: b.priceCents,
    serviceName: b.serviceName,
    stylistName: b.stylistName,
    firstName: b.customerName.split(" ")[0],
  };
}
