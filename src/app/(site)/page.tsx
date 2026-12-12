import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ArrowRight, CalendarCheck, Clock, MapPin, Sparkles } from "lucide-react";
import { site } from "@/config/site";
import { getCatalog } from "@/lib/data/catalog";
import { formatDuration, formatMoney } from "@/lib/format";

export default function HomePage() {
  return (
    <>
      <Hero />
      <section id="services" className="scroll-mt-20 border-t border-sand bg-white py-20 md:py-28">
        <div className="container-page">
          <SectionHeading
            eyebrow="Services & prices"
            title="A short menu, done properly"
            text="Every appointment starts with a consultation. Prices are fixed: no surprises at the till."
          />
          <Suspense fallback={<ListSkeleton rows={6} />}>
            <ServiceMenu />
          </Suspense>
        </div>
      </section>
      <section id="team" className="scroll-mt-20 py-20 md:py-28">
        <div className="container-page">
          <SectionHeading
            eyebrow="The team"
            title="Four chairs, four specialists"
            text="Choose your stylist when you book, or pick “any stylist” for the most availability."
          />
          <Suspense fallback={<ListSkeleton rows={4} />}>
            <Team />
          </Suspense>
        </div>
      </section>
      <Visit />
    </>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden">
      <div className="container-page grid items-center gap-14 py-16 md:grid-cols-[1.15fr_1fr] md:py-24">
        <div>
          <p className="eyebrow">{site.tagline} · Shoreditch</p>
          <h1 className="mt-5 font-serif text-5xl leading-[1.02] tracking-tight md:text-7xl">
            Good hair,
            <br />
            <span className="italic text-clay">without</span> the fuss.
          </h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-cocoa">
            Precision cuts, soft colour and quiet appointments. See real-time availability and book in under a minute.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Link href="/book" className="btn btn-primary">
              Book an appointment <ArrowRight className="size-4" aria-hidden />
            </Link>
            <Link href="/#services" className="btn btn-ghost">
              View services
            </Link>
          </div>
          <ul className="mt-12 grid max-w-lg grid-cols-3 gap-4 border-t border-sand pt-6 text-sm text-cocoa">
            <li>
              <CalendarCheck className="mb-2 size-5 text-clay" aria-hidden />
              Live availability
            </li>
            <li>
              <Clock className="mb-2 size-5 text-clay" aria-hidden />
              Open 7 days
            </li>
            <li>
              <Sparkles className="mb-2 size-5 text-clay" aria-hidden />
              Free consultation
            </li>
          </ul>
        </div>
        <HeroArt />
      </div>
    </section>
  );
}

/** Decorative composition: an arch "window" with a rising moon. No photos needed. */
function HeroArt() {
  return (
    <div aria-hidden className="relative mx-auto aspect-[4/5] w-full max-w-sm md:max-w-none">
      <div className="absolute inset-0 rounded-t-full bg-gradient-to-b from-clay-soft via-linen to-sand" />
      <div className="absolute left-1/2 top-[18%] size-40 -translate-x-1/2 rounded-full bg-white shadow-[0_0_80px_20px_rgba(255,253,249,0.9)] md:size-48" />
      <div className="absolute left-1/2 top-[18%] size-40 -translate-x-[38%] -translate-y-[6%] rounded-full bg-clay-soft md:size-48" />
      <div className="absolute inset-x-0 bottom-0 h-2/5 rounded-b-3xl bg-gradient-to-t from-espresso/90 to-transparent" />
      <div className="absolute bottom-6 left-6 right-6 rounded-2xl bg-white/95 p-5 shadow-xl shadow-espresso/10">
        <p className="eyebrow !text-[0.65rem]">Booking confirmed</p>
        <p className="mt-2 font-serif text-xl">Balayage with Isla</p>
        <p className="mt-1 text-sm text-cocoa">Saturday · 10:00 · 3 hr</p>
      </div>
    </div>
  );
}

function SectionHeading({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return (
    <div className="mb-12 max-w-2xl">
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="mt-4 font-serif text-4xl tracking-tight md:text-5xl">{title}</h2>
      <p className="mt-4 text-lg text-cocoa">{text}</p>
    </div>
  );
}

async function ServiceMenu() {
  await connection(); // read the database at request time, not during the build
  const { services } = await getCatalog();
  const categories = [...new Set(services.map((s) => s.category))];

  return (
    <div className="grid gap-12 md:grid-cols-3 md:gap-10">
      {categories.map((category) => (
        <div key={category}>
          <h3 className="border-b border-espresso pb-3 font-serif text-2xl">{category}</h3>
          <ul>
            {services
              .filter((s) => s.category === category)
              .map((s) => (
                <li key={s.id} className="border-b border-sand py-5">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="font-medium">{s.name}</p>
                    <p className="font-serif text-lg">{formatMoney(s.priceCents)}</p>
                  </div>
                  <p className="mt-1 text-sm text-cocoa">{s.description}</p>
                  <div className="mt-3 flex items-center justify-between text-sm">
                    <span className="text-taupe">{formatDuration(s.durationMin)}</span>
                    <Link
                      href={`/book?service=${s.slug}`}
                      className="font-semibold text-clay underline-offset-4 hover:underline"
                    >
                      Book<span className="sr-only"> {s.name}</span>
                    </Link>
                  </div>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

async function Team() {
  await connection();
  const { stylists } = await getCatalog();

  return (
    <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
      {stylists.map((s, i) => (
        <li key={s.id} className="rounded-3xl border border-sand bg-white p-6">
          <div
            aria-hidden
            className={`mb-6 flex aspect-square items-end rounded-2xl p-4 font-serif text-6xl text-white/90 ${
              ["bg-clay", "bg-sage", "bg-cocoa", "bg-taupe"][i % 4]
            }`}
          >
            {s.name.split(" ").map((part) => part[0]).join("")}
          </div>
          <p className="font-serif text-xl">{s.name}</p>
          <p className="eyebrow mt-1 !text-[0.65rem]">{s.title}</p>
          <p className="mt-3 text-sm leading-relaxed text-cocoa">{s.bio}</p>
          <Link href={`/book?stylist=${s.slug}`} className="mt-4 inline-block text-sm font-semibold text-clay hover:underline">
            Book with {s.name.split(" ")[0]}
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Visit() {
  return (
    <section id="visit" className="scroll-mt-20 bg-espresso py-20 text-ivory md:py-28">
      <div className="container-page grid gap-12 md:grid-cols-2">
        <div>
          <p className="eyebrow !text-clay-soft">Visit</p>
          <h2 className="mt-4 font-serif text-4xl tracking-tight md:text-5xl">Two minutes from Shoreditch High Street</h2>
          <p className="mt-6 flex items-start gap-3 text-lg text-sand">
            <MapPin className="mt-1 size-5 shrink-0 text-clay-soft" aria-hidden />
            {site.address.street}, {site.address.city} {site.address.postcode}
          </p>
          <Link href="/book" className="btn mt-9 bg-ivory text-espresso hover:bg-clay-soft">
            Book your visit <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
        <dl className="divide-y divide-cocoa/60 border-y border-cocoa/60">
          {site.openingHours.map((row) => (
            <div key={row.days} className="flex justify-between py-4">
              <dt className="text-sand">{row.days}</dt>
              <dd className="font-serif text-lg">{row.hours}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div className="grid animate-pulse gap-4 md:grid-cols-3" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="h-28 rounded-2xl bg-linen" />
      ))}
    </div>
  );
}
