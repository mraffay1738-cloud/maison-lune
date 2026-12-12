import { TZDate } from "@date-fns/tz";
import { booking } from "@/config/site";

/*
 * Calendar dates are plain "YYYY-MM-DD" strings in the salon's time zone.
 * Instants are JS Dates (UTC under the hood). These helpers convert between
 * the two, so the app behaves the same whether the server runs in London,
 * Lahore or a UTC data centre, including across daylight-saving changes.
 */

const TZ = booking.timeZone;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDateString(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

/** The salon-local calendar date of an instant. */
export function salonDate(instant: Date): string {
  const local = new TZDate(instant, TZ);
  return [
    local.getFullYear(),
    String(local.getMonth() + 1).padStart(2, "0"),
    String(local.getDate()).padStart(2, "0"),
  ].join("-");
}

/** Minutes since salon-local midnight for an instant. */
export function salonMinutes(instant: Date): number {
  const local = new TZDate(instant, TZ);
  return local.getHours() * 60 + local.getMinutes();
}

/** The instant for a salon-local date and minutes since midnight. */
export function salonInstant(date: string, minutes: number): Date {
  const [y, m, d] = date.split("-").map(Number);
  const local = new TZDate(y, m - 1, d, Math.floor(minutes / 60), minutes % 60, 0, TZ);
  return new Date(local.getTime());
}

/** 0 = Sunday … 6 = Saturday, for a calendar date. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** "09:30" for 570. */
export function minutesToClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
