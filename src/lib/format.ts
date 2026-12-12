import { booking } from "@/config/site";

const { locale, currency, timeZone } = booking;

const money = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 });
const moneyExact = new Intl.NumberFormat(locale, { style: "currency", currency });

export function formatMoney(cents: number): string {
  return cents % 100 === 0 ? money.format(cents / 100) : moneyExact.format(cents / 100);
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

const longDate = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", timeZone });
const shortDate = new Intl.DateTimeFormat(locale, { weekday: "short", day: "numeric", month: "short", timeZone });
const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit", timeZone });

/** "Monday 14 December" in the salon's time zone. */
export const formatLongDate = (d: Date) => longDate.format(d);
/** "Mon 14 Dec" */
export const formatShortDate = (d: Date) => shortDate.format(d);
/** "14:30" */
export const formatTime = (d: Date) => time.format(d);

/** Formats a "YYYY-MM-DD" calendar date without time-zone surprises. */
export function formatCalendarDate(date: string, style: "long" | "short" = "long"): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, {
    weekday: style,
    day: "numeric",
    month: style,
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}
