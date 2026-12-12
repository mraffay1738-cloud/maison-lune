import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft } from "lucide-react";
import { getOutbox } from "@/lib/data/admin";
import { formatShortDate, formatTime } from "@/lib/format";

export const metadata: Metadata = { title: "Emails" };

const kindLabel = { confirmation: "Confirmation", cancellation: "Cancellation", reminder: "Reminder" } as const;
const statusStyle = {
  sent: "bg-sage-soft text-sage",
  logged: "bg-linen text-cocoa",
  failed: "bg-danger-soft text-danger",
} as const;

export default function OutboxPage() {
  return (
    <div className="container-page space-y-6 py-8">
      <Link href="/admin" className="inline-flex items-center gap-1 text-sm text-cocoa hover:text-clay">
        <ChevronLeft className="size-4" aria-hidden /> Back to diary
      </Link>
      <div>
        <p className="eyebrow">Outbox</p>
        <h1 className="mt-2 font-serif text-4xl tracking-tight">Emails to customers</h1>
        <p className="mt-2 max-w-2xl text-cocoa">
          Every confirmation, reminder and cancellation the studio sends. <em>Logged</em> means no email provider is
          connected, so the message was recorded here instead of delivered.
        </p>
      </div>
      <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-sand/60" />}>
        <Outbox />
      </Suspense>
    </div>
  );
}

async function Outbox() {
  const emails = await getOutbox();
  if (!emails.length) {
    return <p className="rounded-3xl border border-sand bg-white p-6 text-cocoa">No emails yet. Make a booking to see one.</p>;
  }
  return (
    <ul className="space-y-3">
      {emails.map((e, i) => (
        <li key={e.id} className="rounded-3xl border border-sand bg-white">
          <details open={i === 0} className="group">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 p-5">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusStyle[e.status]}`}>{e.status}</span>
              <span className="text-xs font-semibold uppercase tracking-wider text-taupe">{kindLabel[e.kind]}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{e.subject}</span>
              <span className="text-sm text-cocoa">{e.toEmail}</span>
              <span className="text-sm tabular-nums text-taupe">
                {formatShortDate(e.createdAt)}, {formatTime(e.createdAt)}
              </span>
            </summary>
            {e.error && <p className="mx-5 mb-3 text-sm text-danger">Provider error: {e.error}</p>}
            <iframe
              title={`Email: ${e.subject}`}
              srcDoc={e.html}
              sandbox=""
              loading="lazy"
              className="h-[34rem] w-full rounded-b-3xl border-t border-sand bg-ivory"
            />
          </details>
        </li>
      ))}
    </ul>
  );
}
