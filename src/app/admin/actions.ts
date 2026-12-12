"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { z } from "zod";
import { EXCLUSION_VIOLATION, getDb, pgErrorCode } from "@/db/client";
import { bookings, bookingStatuses, type BookingStatus } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";

export type StatusState = { error?: string };

/** Which status changes the dashboard allows. */
const transitions: Record<BookingStatus, BookingStatus[]> = {
  confirmed: ["completed", "no_show", "cancelled"],
  completed: ["confirmed"],
  no_show: ["confirmed"],
  cancelled: ["confirmed"],
};

const input = z.object({
  bookingId: z.uuid(),
  status: z.enum(bookingStatuses),
});

export async function updateBookingStatus(_prev: StatusState, formData: FormData): Promise<StatusState> {
  await requireAdmin();
  const parsed = input.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: "Invalid request." };
  const { bookingId, status } = parsed.data;

  const db = await getDb();
  const [current] = await db.select({ status: bookings.status }).from(bookings).where(eq(bookings.id, bookingId));
  if (!current) return { error: "Booking not found." };
  if (!transitions[current.status].includes(status)) {
    return { error: `Can't change a ${current.status.replace("_", "-")} booking to ${status.replace("_", "-")}.` };
  }

  try {
    await db.update(bookings).set({ status }).where(eq(bookings.id, bookingId));
  } catch (error) {
    // Restoring a cancelled booking whose time has since been re-booked.
    if (pgErrorCode(error) === EXCLUSION_VIOLATION) {
      return { error: "That time has been re-booked, so this booking can't be restored." };
    }
    throw error;
  }

  refresh();
  return {};
}
