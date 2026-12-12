"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { booking, site } from "@/config/site";
import {
  cancelByCustomer,
  createBooking,
  getAppointment,
  getAvailability,
  startDepositCheckout,
} from "@/lib/data/bookings";
import { rateLimit } from "@/lib/rate-limit";
import { isDateString } from "@/lib/time";

/*
 * Every action is a public endpoint: anything sent from the browser is
 * re-validated here, and prices and durations come from the database,
 * never from the client.
 */

const id = z.coerce.number().int().positive();
const optionalId = z.preprocess((v) => (v === "" || v === "any" || v == null ? null : v), id.nullable());
const date = z.string().refine(isDateString, "Invalid date");

export type SlotsResult =
  | { ok: true; slots: { label: string; startsAt: string }[] }
  | { ok: false; error: string };

export async function fetchSlots(input: {
  serviceId: number;
  stylistId: number | null;
  date: string;
}): Promise<SlotsResult> {
  const parsed = z.object({ serviceId: id, stylistId: optionalId, date }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Something went wrong. Please pick again." };

  const result = await getAvailability(parsed.data);
  if (!result) return { ok: false, error: "That date can't be booked online." };
  return {
    ok: true,
    slots: result.slots.map(({ label, startsAt }) => ({ label, startsAt })),
  };
}

const bookingForm = z.object({
  serviceId: id,
  stylistId: optionalId,
  startsAt: z.iso.datetime(),
  name: z.string().trim().min(2, "Please enter your name").max(80),
  email: z.email("Please enter a valid email").max(120),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[\d\s()-]{7,20}$/, "Please enter a valid phone number"),
  notes: z.string().trim().max(500, "Notes can be up to 500 characters").optional(),
});

export type BookingFormState = {
  error?: string;
  fieldErrors?: Partial<Record<"name" | "email" | "phone" | "notes", string>>;
  /** Set when the chosen time was taken, so the UI can send them back a step. */
  slotTaken?: boolean;
  /** What the customer typed, so the form can be refilled after an error. */
  values?: Partial<Record<"name" | "email" | "phone" | "notes", string>>;
};

export async function submitBooking(
  _prev: BookingFormState,
  formData: FormData,
): Promise<BookingFormState> {
  // Unpaid bookings hold their slot, so cap how many one visitor can make.
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!rateLimit(`book:${ip}`, 5, 60 * 60_000).ok) {
    return { error: `Too many bookings from this connection. Please call us on ${site.phone}.` };
  }

  const raw = Object.fromEntries(formData);
  const text = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string) : "");
  const values = { name: text("name"), email: text("email"), phone: text("phone"), notes: text("notes") };

  const parsed = bookingForm.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: BookingFormState["fieldErrors"] = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === "name" || key === "email" || key === "phone" || key === "notes") {
        fieldErrors[key] ??= issue.message;
      }
    }
    return Object.keys(fieldErrors).length
      ? { fieldErrors, values }
      : { error: "Your booking details were incomplete. Please start again.", values };
  }

  const data = parsed.data;
  const result = await createBooking({
    serviceId: data.serviceId,
    stylistId: data.stylistId,
    startsAt: data.startsAt,
    customerName: data.name,
    customerEmail: data.email.toLowerCase(),
    customerPhone: data.phone,
    notes: data.notes || null,
  });

  if (!result.ok) {
    return result.reason === "slot_unavailable"
      ? { error: "Sorry, that time was just booked by someone else. Please choose another.", slotTaken: true, values }
      : { error: "That appointment can't be booked online. Please choose again.", values };
  }

  if (result.status === "pending_payment") {
    const checkout = await startDepositCheckout(result.id);
    if ("error" in checkout) return { error: checkout.error, slotTaken: true, values };
    redirect(checkout.url); // Stripe Checkout; Stripe sends them back to /appointment/…
  }

  redirect(`/appointment/${result.manageToken}?new=1`);
}

/** The customer's "Pay deposit" button on their appointment page. */
export async function payDeposit(manageToken: string): Promise<{ error: string }> {
  const appointment = await getAppointment(String(manageToken));
  if (!appointment || appointment.status !== "pending_payment") {
    return { error: "This booking is no longer waiting for payment." };
  }
  const checkout = await startDepositCheckout(appointment.id);
  if ("error" in checkout) return checkout;
  redirect(checkout.url);
}

export type CancelState = { error?: string };

/** The customer's "Cancel appointment" button on their appointment page. */
export async function cancelAppointment(_prev: CancelState, formData: FormData): Promise<CancelState> {
  const token = String(formData.get("token") ?? "");
  const result = await cancelByCustomer(token);
  if (!result.ok) {
    return {
      error:
        result.reason === "too_late"
          ? `Online cancellation closes ${booking.freeCancellationHours} hours before the appointment. Please call us on ${site.phone}.`
          : "This appointment can't be cancelled online.",
    };
  }
  refresh();
  return {};
}
