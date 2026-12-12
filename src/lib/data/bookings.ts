import "server-only";
import { and, eq, gt, inArray, lt, ne } from "drizzle-orm";
import { EXCLUSION_VIOLATION, getDb, pgErrorCode } from "@/db/client";
import { bookings, services, stylistServices, stylists, workingHours } from "@/db/schema";
import { booking as rules } from "@/config/site";
import { computeSlots, type Slot } from "@/lib/availability";
import { newBookingRef } from "@/lib/ref";
import { addDays, salonDate, salonInstant, weekdayOf } from "@/lib/time";

const UNIQUE_VIOLATION = "23505";

/** Rejects dates in the past or beyond the booking horizon. */
export function isBookableDate(date: string, now = new Date()): boolean {
  const today = salonDate(now);
  return date >= today && date <= addDays(today, rules.horizonDays);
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
  | { ok: true; ref: string }
  | { ok: false; reason: "slot_unavailable" | "invalid" };

/**
 * Books a slot. The slot is re-checked against fresh availability, and the
 * database's exclusion constraint is the final guard: if two customers race
 * for the same time, exactly one insert succeeds.
 */
export async function createBooking(input: NewBooking): Promise<CreateBookingResult> {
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
  const db = await getDb();

  // "Any stylist": try each free stylist in turn until one insert succeeds.
  for (const stylistId of slot.stylistIds) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const ref = newBookingRef();
      try {
        await db.insert(bookings).values({
          ref,
          serviceId: service.id,
          stylistId,
          startsAt: start,
          endsAt: end,
          customerName: input.customerName,
          customerEmail: input.customerEmail,
          customerPhone: input.customerPhone,
          notes: input.notes,
          priceCents: service.priceCents,
        });
        return { ok: true, ref };
      } catch (error) {
        const code = pgErrorCode(error);
        if (code === UNIQUE_VIOLATION) continue; // reference collision: new ref
        if (code === EXCLUSION_VIOLATION) break; // just taken: next stylist
        throw error;
      }
    }
  }
  return { ok: false, reason: "slot_unavailable" };
}

/** Public confirmation details. Only what the confirmation page shows. */
export async function getBookingSummary(ref: string) {
  const db = await getDb();
  const [row] = await db
    .select({
      ref: bookings.ref,
      status: bookings.status,
      startsAt: bookings.startsAt,
      endsAt: bookings.endsAt,
      customerName: bookings.customerName,
      priceCents: bookings.priceCents,
      serviceName: services.name,
      stylistName: stylists.name,
    })
    .from(bookings)
    .innerJoin(services, eq(services.id, bookings.serviceId))
    .innerJoin(stylists, eq(stylists.id, bookings.stylistId))
    .where(eq(bookings.ref, ref));
  if (!row) return null;
  const { customerName, ...rest } = row;
  return { ...rest, firstName: customerName.split(" ")[0] };
}
