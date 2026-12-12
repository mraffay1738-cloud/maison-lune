import "server-only";
import { and, asc, count, eq, gte, inArray, lt, ne, sql, sum } from "drizzle-orm";
import { getDb } from "@/db/client";
import { bookings, services, stylists, workingHours, type BookingStatus } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { addDays, salonInstant, weekdayOf } from "@/lib/time";

/*
 * Admin-only reads. Each function calls requireAdmin() itself, so data can't
 * leak even if a page forgets to check (React cache() makes repeats free).
 */

const range = (from: string, toExclusive: string) =>
  and(gte(bookings.startsAt, salonInstant(from, 0)), lt(bookings.startsAt, salonInstant(toExclusive, 0)));

export type ScheduleBooking = {
  id: string;
  ref: string;
  stylistId: number;
  startsAt: Date;
  endsAt: Date;
  status: BookingStatus;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  notes: string | null;
  priceCents: number;
  serviceName: string;
};

export async function getDaySchedule(date: string) {
  await requireAdmin();
  const db = await getDb();
  const [team, hours, rows] = await Promise.all([
    db.select({ id: stylists.id, name: stylists.name }).from(stylists).where(eq(stylists.active, true)).orderBy(asc(stylists.sort)),
    db.select().from(workingHours).where(eq(workingHours.weekday, weekdayOf(date))),
    db
      .select({
        id: bookings.id,
        ref: bookings.ref,
        stylistId: bookings.stylistId,
        startsAt: bookings.startsAt,
        endsAt: bookings.endsAt,
        status: bookings.status,
        customerName: bookings.customerName,
        customerEmail: bookings.customerEmail,
        customerPhone: bookings.customerPhone,
        notes: bookings.notes,
        priceCents: bookings.priceCents,
        serviceName: services.name,
      })
      .from(bookings)
      .innerJoin(services, eq(services.id, bookings.serviceId))
      .where(range(date, addDays(date, 1)))
      .orderBy(asc(bookings.startsAt)),
  ]);

  return {
    stylists: team.map((s) => {
      const h = hours.find((row) => row.stylistId === s.id);
      return { ...s, hours: h ? { startMin: h.startMin, endMin: h.endMin } : null };
    }),
    bookings: rows satisfies ScheduleBooking[],
  };
}

/** Monday of the week containing `date`. */
function weekStart(date: string) {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}

export async function getStats(date: string) {
  await requireAdmin();
  const db = await getDb();
  const earning = inArray(bookings.status, ["confirmed", "completed"]);
  const monday = weekStart(date);

  const [[day], [week], [lastWeek], [month]] = await Promise.all([
    db
      .select({ appointments: count(), revenue: sum(bookings.priceCents) })
      .from(bookings)
      .where(and(range(date, addDays(date, 1)), earning)),
    db
      .select({ revenue: sum(bookings.priceCents) })
      .from(bookings)
      .where(and(range(monday, addDays(monday, 7)), earning)),
    db
      .select({ revenue: sum(bookings.priceCents) })
      .from(bookings)
      .where(and(range(addDays(monday, -7), monday), earning)),
    db
      .select({
        total: count(),
        missed: sql<number>`count(*) filter (where ${bookings.status} in ('cancelled', 'no_show'))`.mapWith(Number),
      })
      .from(bookings)
      .where(range(addDays(date, -29), addDays(date, 1))),
  ]);

  return {
    dayAppointments: day.appointments,
    dayRevenueCents: Number(day.revenue ?? 0),
    weekRevenueCents: Number(week.revenue ?? 0),
    lastWeekRevenueCents: Number(lastWeek.revenue ?? 0),
    missedRate: month.total ? month.missed / month.total : 0,
  };
}

/** Active appointments per day for the 7 days starting at `date`. */
export async function getWeekAhead(date: string) {
  await requireAdmin();
  const db = await getDb();
  const rows = await db
    .select({ startsAt: bookings.startsAt })
    .from(bookings)
    .where(and(range(date, addDays(date, 7)), ne(bookings.status, "cancelled")));

  return Array.from({ length: 7 }, (_, i) => {
    const day = addDays(date, i);
    const start = salonInstant(day, 0).getTime();
    const end = salonInstant(addDays(day, 1), 0).getTime();
    return {
      date: day,
      count: rows.filter((r) => r.startsAt.getTime() >= start && r.startsAt.getTime() < end).length,
    };
  });
}
