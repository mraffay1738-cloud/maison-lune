"use client";

import { useActionState } from "react";
import { updateBookingStatus, type StatusState } from "@/app/admin/actions";
import type { BookingStatus } from "@/db/schema";

const ACTIONS: Record<BookingStatus, { status: BookingStatus; label: string; tone: "primary" | "plain" | "danger" }[]> = {
  pending_payment: [{ status: "cancelled", label: "Release", tone: "danger" }],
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

export function StatusControls({
  bookingId,
  status,
  customer,
  refundLabel,
}: {
  bookingId: string;
  status: BookingStatus;
  customer: string;
  /** Set when cancelling will refund a paid deposit, e.g. "£12". */
  refundLabel?: string;
}) {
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
              const question =
                status === "pending_payment"
                  ? `Release ${customer}'s unpaid hold?`
                  : `Cancel ${customer}'s appointment?${refundLabel ? ` Their ${refundLabel} deposit will be refunded.` : ""} They'll get an email.`;
              if (a.status === "cancelled" && !confirm(question)) e.preventDefault();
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
