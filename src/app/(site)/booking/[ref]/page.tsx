import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { CalendarPlus, CheckCircle2, MapPin } from "lucide-react";
import { site } from "@/config/site";
import { getBookingSummary } from "@/lib/data/bookings";
import { formatLongDate, formatMoney, formatTime } from "@/lib/format";

export const metadata: Metadata = {
  title: "Booking confirmed",
  robots: { index: false },
};

export default function BookingPage({ params }: PageProps<"/booking/[ref]">) {
  return (
    <div className="container-page max-w-2xl py-16 md:py-24">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-3xl bg-linen" />}>
        <Confirmation params={params} />
      </Suspense>
    </div>
  );
}

async function Confirmation({ params }: Pick<PageProps<"/booking/[ref]">, "params">) {
  const { ref } = await params;
  await connection(); // always read the booking fresh, at request time
  if (!/^ML-[A-Z0-9]{6}$/.test(ref)) notFound();
  const b = await getBookingSummary(ref);
  if (!b) notFound();

  const cancelled = b.status === "cancelled";
  const location = `${site.address.street}, ${site.address.city} ${site.address.postcode}`;
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const calendarUrl =
    "https://calendar.google.com/calendar/render?" +
    new URLSearchParams({
      action: "TEMPLATE",
      text: `${b.serviceName} at ${site.name}`,
      dates: `${stamp(b.startsAt)}/${stamp(b.endsAt)}`,
      details: `With ${b.stylistName}. Booking reference ${b.ref}.`,
      location,
    });

  return (
    <div className="rounded-3xl border border-sand bg-white p-8 md:p-12">
      {!cancelled && <CheckCircle2 className="size-12 text-sage" aria-hidden />}
      <p className="eyebrow mt-6">{cancelled ? "Booking cancelled" : "You're booked"}</p>
      <h1 className="mt-3 font-serif text-4xl tracking-tight md:text-5xl">
        {cancelled ? "This appointment was cancelled" : `See you soon, ${b.firstName}.`}
      </h1>

      <dl className="mt-10 grid gap-6 border-y border-sand py-8 sm:grid-cols-2">
        <Item label="Service" value={b.serviceName} />
        <Item label="Stylist" value={b.stylistName} />
        <Item label="Date" value={formatLongDate(b.startsAt)} />
        <Item label="Time" value={`${formatTime(b.startsAt)} – ${formatTime(b.endsAt)}`} />
        <Item label="Price" value={`${formatMoney(b.priceCents)}, paid in salon`} />
        <Item label="Reference" value={b.ref} mono />
      </dl>

      <p className="mt-8 flex items-start gap-3 text-cocoa">
        <MapPin className="mt-0.5 size-5 shrink-0 text-clay" aria-hidden />
        {location}
      </p>

      <div className="mt-10 flex flex-wrap gap-3">
        {!cancelled && (
          <a href={calendarUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
            <CalendarPlus className="size-4" aria-hidden /> Add to Google Calendar
          </a>
        )}
        <Link href="/" className="btn btn-ghost">
          Back to home
        </Link>
      </div>
      <p className="mt-8 text-sm text-taupe">
        Need to change something? Call us on {site.phone} and quote your reference.
      </p>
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
