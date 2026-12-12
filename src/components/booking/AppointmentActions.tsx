"use client";

import { useActionState, useState, useTransition } from "react";
import { CreditCard, Loader2 } from "lucide-react";
import { cancelAppointment, payDeposit, type CancelState } from "@/app/(site)/book/actions";
import type { BookingStatus } from "@/db/schema";

export function AppointmentActions({
  token,
  status,
  canCancel,
  depositLabel,
  refundOnCancel,
}: {
  token: string;
  status: BookingStatus;
  canCancel: boolean;
  depositLabel: string;
  refundOnCancel: boolean;
}) {
  const [cancelState, cancelAction, cancelling] = useActionState<CancelState, FormData>(cancelAppointment, {});
  const [paying, startPaying] = useTransition();
  const [payError, setPayError] = useState<string | null>(null);

  const pay = () =>
    startPaying(async () => {
      setPayError(null);
      const result = await payDeposit(token); // redirects to Stripe on success
      if (result?.error) setPayError(result.error);
    });

  return (
    <>
      {status === "pending_payment" && (
        <button type="button" onClick={pay} disabled={paying} className="btn btn-primary">
          {paying ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CreditCard className="size-4" aria-hidden />}
          {paying ? "Opening secure payment…" : `Pay ${depositLabel} deposit`}
        </button>
      )}
      {canCancel && (status === "confirmed" || status === "pending_payment") && (
        <form
          action={cancelAction}
          onSubmit={(e) => {
            const message =
              status === "pending_payment"
                ? "Release this time slot?"
                : `Cancel this appointment?${refundOnCancel ? ` Your ${depositLabel} deposit will be refunded.` : ""}`;
            if (!confirm(message)) e.preventDefault();
          }}
        >
          <input type="hidden" name="token" value={token} />
          <button type="submit" disabled={cancelling} className="btn btn-ghost">
            {cancelling && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {status === "pending_payment" ? "Release this slot" : "Cancel appointment"}
          </button>
        </form>
      )}
      {(cancelState.error || payError) && (
        <p role="alert" className="w-full rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
          {cancelState.error ?? payError}
        </p>
      )}
    </>
  );
}
