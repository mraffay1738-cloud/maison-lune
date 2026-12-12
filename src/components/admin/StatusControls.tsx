"use client";

import { useActionState } from "react";
import { updateBookingStatus, type StatusState } from "@/app/admin/actions";
import type { BookingStatus } from "@/db/schema";

const ACTIONS: Record<BookingStatus, { status: BookingStatus; label: string; tone: "primary" | "plain" | "danger" }[]> = {
  confirmed: [
    { status: "completed", label: "Complete", tone: "primary" },
    { status: "no_show", label: "No-show", tone: "plain" },
    { status: "cancelled", label: "Cancel", tone: "danger" },
  ],
  completed: [{ status: "confirmed", label: "Undo", tone: "plain" }],
  no_show: [{ status: "confirmed", label: "Undo", tone: "plain" }],
  cancelled: [{ status: "confirmed", label: "Restore", tone: "plain" }],
};

const toneClass = {
  primary: "bg-espresso text-ivory hover:bg-clay-deep",
  plain: "border border-sand bg-white hover:bg-linen",
  danger: "border border-sand bg-white text-danger hover:bg-danger-soft",
};

export function StatusControls({ bookingId, status, customer }: { bookingId: string; status: BookingStatus; customer: string }) {
  const [state, action, pending] = useActionState<StatusState, FormData>(updateBookingStatus, {});
  return (
    <div>
      <form action={action} className="flex flex-wrap gap-1.5">
        <input type="hidden" name="bookingId" value={bookingId} />
        {ACTIONS[status].map((a) => (
          <button
            key={a.status}
            type="submit"
            name="status"
            value={a.status}
            disabled={pending}
            aria-label={`${a.label}: ${customer}`}
            onClick={(e) => {
              if (a.status === "cancelled" && !confirm(`Cancel ${customer}'s appointment?`)) e.preventDefault();
            }}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${toneClass[a.tone]}`}
          >
            {a.label}
          </button>
        ))}
      </form>
      {state.error && (
        <p role="alert" className="mt-1.5 text-xs text-danger">
          {state.error}
        </p>
      )}
    </div>
  );
}
