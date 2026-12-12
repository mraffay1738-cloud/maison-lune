import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { BookingWizard } from "@/components/booking/BookingWizard";
import { getCatalog } from "@/lib/data/catalog";
import { paymentsEnabled } from "@/lib/stripe";
import { salonDate } from "@/lib/time";

export const metadata: Metadata = {
  title: "Book an appointment",
  description: "See live availability and book a cut, colour or treatment in under a minute.",
};

export default function BookPage({ searchParams }: PageProps<"/book">) {
  return (
    <div className="container-page py-12 md:py-16">
      <p className="eyebrow">Online booking</p>
      <h1 className="mt-3 mb-10 font-serif text-4xl tracking-tight md:text-5xl">Book an appointment</h1>
      <Suspense fallback={<WizardSkeleton />}>
        <Booking searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Booking({ searchParams }: Pick<PageProps<"/book">, "searchParams">) {
  const params = await searchParams;
  await connection();
  const catalog = await getCatalog();

  // ?service=balayage&stylist=isla deep-links from the homepage.
  const slug = (key: string) => (typeof params[key] === "string" ? params[key] : undefined);
  const serviceId = catalog.services.find((s) => s.slug === slug("service"))?.id ?? null;
  const stylistId = catalog.stylists.find((s) => s.slug === slug("stylist"))?.id ?? null;

  return (
    <BookingWizard
      catalog={catalog}
      today={salonDate(new Date())}
      initialServiceId={serviceId}
      initialStylistId={stylistId}
      depositsEnabled={paymentsEnabled()}
    />
  );
}

function WizardSkeleton() {
  return (
    <div className="grid animate-pulse gap-8 lg:grid-cols-[1fr_20rem]" aria-label="Loading booking">
      <div className="space-y-3">
        <div className="h-9 w-2/3 rounded-full bg-linen" />
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-20 rounded-2xl bg-linen" />
        ))}
      </div>
      <div className="h-72 rounded-3xl bg-linen" />
    </div>
  );
}
