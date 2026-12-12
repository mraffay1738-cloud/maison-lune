import { booking } from "@/config/site";
import { minutesToClock, salonInstant } from "@/lib/time";

/*
 * Pure slot calculation, with no database access, so it is easy to test.
 *
 * For one calendar day, a start time is offered when at least one qualified
 * stylist is working for the whole appointment, has no overlapping booking,
 * and the time is at least `minLeadMinutes` in the future.
 */

export type BusyInterval = { start: Date; end: Date };

export type StylistDay = {
  stylistId: number;
  /** Working window in minutes since salon-local midnight, or null if off. */
  hours: { startMin: number; endMin: number } | null;
  busy: BusyInterval[];
};

export type Slot = {
  /** Minutes since salon-local midnight. */
  minutes: number;
  /** "14:30" */
  label: string;
  /** ISO instant, used to submit the booking. */
  startsAt: string;
  /** Stylists free for this whole appointment. */
  stylistIds: number[];
};

export function computeSlots(input: {
  date: string;
  durationMin: number;
  stylists: StylistDay[];
  now: Date;
  stepMinutes?: number;
  minLeadMinutes?: number;
}): Slot[] {
  const step = input.stepMinutes ?? booking.slotStepMinutes;
  const earliest = input.now.getTime() + (input.minLeadMinutes ?? booking.minLeadMinutes) * 60_000;
  const byMinute = new Map<number, Slot>();

  for (const stylist of input.stylists) {
    if (!stylist.hours) continue;
    const { startMin, endMin } = stylist.hours;

    for (let m = startMin; m + input.durationMin <= endMin; m += step) {
      const start = salonInstant(input.date, m);
      const end = salonInstant(input.date, m + input.durationMin);
      if (start.getTime() < earliest) continue;

      const clashes = stylist.busy.some(
        (b) => b.start.getTime() < end.getTime() && start.getTime() < b.end.getTime(),
      );
      if (clashes) continue;

      const slot = byMinute.get(m) ?? {
        minutes: m,
        label: minutesToClock(m),
        startsAt: start.toISOString(),
        stylistIds: [],
      };
      slot.stylistIds.push(stylist.stylistId);
      byMinute.set(m, slot);
    }
  }

  return [...byMinute.values()].sort((a, b) => a.minutes - b.minutes);
}
