import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CalendarPlus, CheckCircle2, Clock, MapPin, XCircle } from "lucide-react";
import { AppointmentActions } from "@/components/booking/AppointmentActions";
import { booking as rules, site } from "@/config/site";
import { getAppointment, syncCheckoutSession } from "@/lib/data/bookings";
import { formatLongDate, formatMoney, formatTime } from "@/lib/format";

export const metadata: Metadata = {
  title: "Your appointment",
  robots: { index: false, follow: false },
  referrer: "no-referrer", // the URL is the customer's private key
};

export default function AppointmentPage({ params, searchParams }: PageProps<"/appointment/[token]">) {
  return (
    <div className="container-page max-w-2xl py-16 md:py-24">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-linen" />}>
        <Appointment params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Appointment({ params, searchParams }: PageProps<"/appointment/[token]">) {
  const [{ token }, query] = await Promise.all([params, searchParams]);
  await connection();

  let a = await getAppointment(token);
  if (!a) notFound();

  // Back from Stripe: confirm straight away instead of waiting for the webhook.
  const sessionId = typeof query.session_id === "string" ? query.session_id : null;
  if (sessionId && a.status === "pending_payment") {
    await syncCheckoutSession(a.id, sessionId).catch((e) => console.error("Checkout sync failed", e));
    a = (await getAppointment(token))!;
  }

  const justBooked = query.new === "1" || Boolean(sessionId);
  const paymentCancelled = query.payment === "cancelled" && a.status === "pending_payment";
  const now = new Date();
  const canCancelOnline =
    a.status === "pending_payment" ||
    (a.status === "confirmed" && a.startsAt.getTime() - now.getTime() >= rules.freeCancellationHours * 3_600_000);

  const location = `${site.address.street}, ${site.address.city} ${site.address.postcode}`;
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const calendarUrl =
    "https://calendar.google.com/calendar/render?" +
    new URLSearchParams({
      action: "TEMPLATE",
      text: `${a.serviceName} at ${site.name}`,
      dates: `${stamp(a.startsAt)}/${stamp(a.endsAt)}`,
      details: `With ${a.stylistName}. Booking reference ${a.ref}.`,
      location,
    });

  const heading = {
    pending_payment: { eyebrow: "One more step", title: `Pay your deposit to confirm, ${a.firstName}.` },
    confirmed: justBooked
      ? { eyebrow: "You're booked", title: `See you soon, ${a.firstName}.` }
      : { eyebrow: "Your appointment", title: `Hello again, ${a.firstName}.` },
    cancelled: { eyebrow: "Cancelled", title: "This appointment is cancelled." },
    completed: { eyebrow: "Thank you", title: "We hope you loved it." },
    no_show: { eyebrow: "Missed appointment", title: "We missed you." },
  }[a.status];

  return (
    <div className="rounded-3xl border border-sand bg-white p-8 md:p-12">
      {a.status === "confirmed" && <CheckCircle2 className="size-12 text-sage" aria-hidden />}
      {a.status === "pending_payment" && <Clock className="size-12 text-clay" aria-hidden />}
      {a.status === "cancelled" && <XCircle className="size-12 text-taupe" aria-hidden />}
      <p className="eyebrow mt-6">{heading.eyebrow}</p>
      <h1 className="mt-3 font-serif text-4xl tracking-tight md:text-5xl">{heading.title}</h1>

      {a.status === "pending_payment" && (
        <div className="mt-6 rounded-2xl bg-clay-soft/60 p-5 text-sm leading-relaxed">
          {paymentCancelled && <p className="mb-2 font-semibold text-clay-deep">Your payment wasn&apos;t completed.</p>}
          <p>
            We&apos;re holding this time for you
            {a.holdExpiresAt ? ` until ${formatTime(a.holdExpiresAt)}` : ""}. A {formatMoney(a.depositCents)} deposit
            confirms it; the rest is paid in the salon.
          </p>
        </div>
      )}
      {a.status === "cancelled" && (
        <p className="mt-6 text-cocoa">
          {a.cancelledBy === "system"
            ? "The deposit wasn't paid in time, so the slot was released."
            : a.depositStatus === "refunded"
              ? `Your ${formatMoney(a.depositCents)} deposit has been refunded. It can take 5–10 days to appear.`
              : "No payment was taken."}
        </p>
      )}

      <dl className="mt-10 grid gap-6 border-y border-sand py-8 sm:grid-cols-2">
        <Item label="Service" value={a.serviceName} />
        <Item label="Stylist" value={a.stylistName} />
        <Item label="Date" value={formatLongDate(a.startsAt)} />
        <Item label="Time" value={`${formatTime(a.startsAt)} – ${formatTime(a.endsAt)}`} />
        <Item
          label="Price"
          value={
            a.depositStatus === "paid"
              ? `${formatMoney(a.priceCents)} · ${formatMoney(a.depositCents)} paid, ${formatMoney(a.priceCents - a.depositCents)} in salon`
              : `${formatMoney(a.priceCents)}${a.status === "confirmed" ? ", paid in salon" : ""}`
          }
        />
        <Item label="Reference" value={a.ref} mono />
      </dl>

      <p className="mt-8 flex items-start gap-3 text-cocoa">
        <MapPin className="mt-0.5 size-5 shrink-0 text-clay" aria-hidden />
        {location}
      </p>

      <div className="mt-10 flex flex-wrap items-start gap-3">
        {a.status === "confirmed" && (
          <a href={calendarUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
            <CalendarPlus className="size-4" aria-hidden /> Add to Google Calendar
          </a>
        )}
        {(a.status === "cancelled" || a.status === "completed" || a.status === "no_show") && (
          <Link href="/book" className="btn btn-primary">Book again</Link>
        )}
        <AppointmentActions
          token={token}
          status={a.status}
          canCancel={canCancelOnline}
          depositLabel={formatMoney(a.depositCents)}
          refundOnCancel={a.depositStatus === "paid"}
        />
      </div>

      {a.status === "confirmed" && !canCancelOnline && (
        <p className="mt-6 text-sm text-taupe">
          Online cancellation closes {rules.freeCancellationHours} hours before. To change this appointment, call us on{" "}
          {site.phone}.
        </p>
      )}
      {a.status === "confirmed" && canCancelOnline && (
        <p className="mt-6 text-sm text-taupe">
          Free cancellation until {rules.freeCancellationHours} hours before
          {a.depositStatus === "paid" ? ", with your deposit refunded in full" : ""}. Keep this page&apos;s link: it&apos;s
          also in your confirmation email.
        </p>
      )}
    </div>
  );
}

function Item({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <dt className="text-sm text-taupe">{label}</dt>
      <dd className={`mt-1 text-lg ${mono ? "font-mono tracking-wider" : "font-medium"}`}>{value}</dd>
    </div>
  );
}
