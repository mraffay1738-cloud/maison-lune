import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, LogOut, Mail } from "lucide-react";
import { logout } from "@/app/admin/login/actions";
import { StatusControls } from "@/components/admin/StatusControls";
import { Logo } from "@/components/site/Logo";
import type { BookingStatus } from "@/db/schema";
import { requireAdmin } from "@/lib/auth";
import { getDaySchedule, getStats, getWeekAhead, type ScheduleBooking } from "@/lib/data/admin";
import { formatCalendarDate, formatMoney, formatTime } from "@/lib/format";
import { addDays, isDateString, minutesToClock, salonDate, salonMinutes } from "@/lib/time";

export default function AdminPage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard searchParams={searchParams} />
    </Suspense>
  );
}

async function Dashboard({ searchParams }: Pick<PageProps<"/admin">, "searchParams">) {
  const admin = await requireAdmin();
  const params = await searchParams;
  const now = new Date();
  const today = salonDate(now);
  const date = typeof params.date === "string" && isDateString(params.date) ? params.date : today;

  const [schedule, stats, weekAhead] = await Promise.all([
    getDaySchedule(date),
    getStats(date),
    getWeekAhead(date),
  ]);
  const weekChange = stats.lastWeekRevenueCents
    ? (stats.weekRevenueCents - stats.lastWeekRevenueCents) / stats.lastWeekRevenueCents
    : null;

  return (
    <>
      <header className="border-b border-sand bg-white">
        <div className="container-page flex h-16 items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Logo />
            <span className="hidden rounded-full bg-linen px-2.5 py-0.5 text-xs font-semibold text-cocoa sm:inline">Studio</span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="hidden text-cocoa sm:inline">{admin.name}</span>
            <Link href="/admin/outbox" className="btn btn-ghost !px-3 !py-2">
              <Mail className="size-4" aria-hidden /> <span className="hidden sm:inline">Emails</span>
            </Link>
            <Link href="/" className="btn btn-ghost !px-3 !py-2" target="_blank">
              <ExternalLink className="size-4" aria-hidden /> <span className="hidden sm:inline">Site</span>
            </Link>
            <form action={logout}>
              <button className="btn btn-ghost !px-3 !py-2" type="submit">
                <LogOut className="size-4" aria-hidden /> <span className="hidden sm:inline">Log out</span>
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="container-page space-y-8 py-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">{date === today ? "Today" : date < today ? "Past day" : "Upcoming"}</p>
            <h1 className="mt-2 font-serif text-4xl tracking-tight">{formatCalendarDate(date)}</h1>
          </div>
          <nav aria-label="Change day" className="flex items-center gap-2">
            <Link href={`/admin?date=${addDays(date, -1)}`} className="btn btn-ghost !p-2.5" aria-label="Previous day">
              <ChevronLeft className="size-4" aria-hidden />
            </Link>
            {date !== today && (
              <Link href="/admin" className="btn btn-ghost !py-2">Today</Link>
            )}
            <Link href={`/admin?date=${addDays(date, 1)}`} className="btn btn-ghost !p-2.5" aria-label="Next day">
              <ChevronRight className="size-4" aria-hidden />
            </Link>
            <form action="/admin" className="flex items-center gap-2">
              <label htmlFor="date" className="sr-only">Go to date</label>
              <input id="date" name="date" type="date" defaultValue={date} className="field !w-auto !py-2" />
              <button type="submit" className="btn btn-primary !py-2">Go</button>
            </form>
          </nav>
        </div>

        <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Appointments" value={String(stats.dayAppointments)} note="on this day" />
          <Stat label="Day revenue" value={formatMoney(stats.dayRevenueCents)} note="booked & completed" />
          <Stat
            label="This week"
            value={formatMoney(stats.weekRevenueCents)}
            note={
              weekChange === null
                ? "Mon – Sun"
                : `${weekChange >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(weekChange * 100))}% vs last week`
            }
            tone={weekChange === null ? undefined : weekChange >= 0 ? "good" : "bad"}
          />
          <Stat label="Cancel / no-show" value={`${Math.round(stats.missedRate * 100)}%`} note="last 30 days" />
        </section>

        <section aria-labelledby="week-heading" className="rounded-3xl border border-sand bg-white p-6">
          <h2 id="week-heading" className="font-serif text-xl">Next 7 days</h2>
          <WeekBars days={weekAhead} selected={date} />
        </section>

        <section aria-labelledby="timeline-heading" className="rounded-3xl border border-sand bg-white p-6">
          <h2 id="timeline-heading" className="mb-5 font-serif text-xl">Diary</h2>
          <Timeline schedule={schedule} nowMinutes={date === today ? salonMinutes(now) : null} />
        </section>

        <section aria-labelledby="list-heading" className="rounded-3xl border border-sand bg-white p-6">
          <h2 id="list-heading" className="mb-5 font-serif text-xl">
            Appointments <span className="text-base text-taupe">({schedule.bookings.length})</span>
          </h2>
          <AppointmentList schedule={schedule} />
        </section>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------------ */

function Stat({ label, value, note, tone }: { label: string; value: string; note: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-3xl border border-sand bg-white p-5">
      <p className="text-sm text-taupe">{label}</p>
      <p className="mt-2 font-serif text-3xl tabular-nums">{value}</p>
      <p className={`mt-1 text-xs ${tone === "good" ? "text-sage" : tone === "bad" ? "text-danger" : "text-taupe"}`}>{note}</p>
    </div>
  );
}

function WeekBars({ days, selected }: { days: { date: string; count: number }[]; selected: string }) {
  const max = Math.max(1, ...days.map((d) => d.count));
  return (
    <ul className="mt-5 grid grid-cols-7 gap-2 sm:gap-4">
      {days.map((d) => (
        <li key={d.date}>
          <Link
            href={`/admin?date=${d.date}`}
            aria-label={`${formatCalendarDate(d.date)}: ${d.count} appointments`}
            className={`group flex flex-col items-center gap-2 rounded-2xl p-2 transition-colors hover:bg-linen ${d.date === selected ? "bg-linen" : ""}`}
          >
            <span className="text-sm font-semibold tabular-nums">{d.count}</span>
            <span className="flex h-20 w-full items-end justify-center">
              <span
                className={`w-full max-w-8 rounded-t-md ${d.date === selected ? "bg-clay" : "bg-sand group-hover:bg-clay-soft"}`}
                style={{ height: `${Math.max(4, (d.count / max) * 100)}%` }}
              />
            </span>
            <span className="text-xs text-cocoa">{formatCalendarDate(d.date, "short").split(" ")[0]}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const statusStyle: Record<BookingStatus, { block: string; badge: string; label: string }> = {
  pending_payment: {
    block: "bg-white border-dashed border-clay text-cocoa",
    badge: "bg-white text-clay-deep ring-1 ring-clay",
    label: "Awaiting deposit",
  },
  confirmed: { block: "bg-clay-soft border-clay text-espresso", badge: "bg-clay-soft text-clay-deep", label: "Confirmed" },
  completed: { block: "bg-sage-soft border-sage text-espresso", badge: "bg-sage-soft text-sage", label: "Completed" },
  no_show: { block: "bg-danger-soft border-danger text-espresso", badge: "bg-danger-soft text-danger", label: "No-show" },
  cancelled: { block: "bg-linen border-sand text-taupe line-through", badge: "bg-linen text-taupe", label: "Cancelled" },
};

type Schedule = Awaited<ReturnType<typeof getDaySchedule>>;
const PX_PER_MIN = 1.4;

function Timeline({ schedule, nowMinutes }: { schedule: Schedule; nowMinutes: number | null }) {
  const working = schedule.stylists.filter((s) => s.hours);
  if (!working.length) return <p className="text-cocoa">The salon is closed on this day.</p>;

  const active = schedule.bookings.filter((b) => b.status !== "cancelled");
  const startMin = Math.floor(Math.min(...working.map((s) => s.hours!.startMin)) / 60) * 60;
  const endMin = Math.ceil(Math.max(...working.map((s) => s.hours!.endMin)) / 60) * 60;
  const height = (endMin - startMin) * PX_PER_MIN;
  const hourMarks = Array.from({ length: (endMin - startMin) / 60 + 1 }, (_, i) => startMin + i * 60);
  const y = (min: number) => (min - startMin) * PX_PER_MIN;

  return (
    <div className="overflow-x-auto pb-3">
      <div className="grid min-w-[44rem]" style={{ gridTemplateColumns: `3.5rem repeat(${working.length}, minmax(9rem, 1fr))` }}>
        <div />
        {working.map((s) => (
          <p key={s.id} className="border-b border-sand px-2 pb-3 text-sm font-semibold">{s.name}</p>
        ))}

        <div className="relative" style={{ height }}>
          {hourMarks.map((m) => (
            <span key={m} className="absolute -translate-y-1/2 text-xs tabular-nums text-taupe" style={{ top: y(m) }}>
              {minutesToClock(m)}
            </span>
          ))}
        </div>

        {working.map((s) => (
          <div key={s.id} className="relative border-l border-sand" style={{ height }}>
            {hourMarks.map((m) => (
              <div key={m} className="absolute inset-x-0 border-t border-dashed border-sand/70" style={{ top: y(m) }} />
            ))}
            {/* Shade the hours this stylist isn't working. */}
            <div className="absolute inset-x-0 top-0 bg-linen/70" style={{ height: y(s.hours!.startMin) }} />
            <div className="absolute inset-x-0 bottom-0 bg-linen/70" style={{ top: y(s.hours!.endMin) }} />

            {active
              .filter((b) => b.stylistId === s.id)
              .map((b) => {
                const start = salonMinutes(b.startsAt);
                const end = salonMinutes(b.endsAt);
                return (
                  <div
                    key={b.id}
                    title={`${formatTime(b.startsAt)} ${b.customerName}: ${b.serviceName}`}
                    className={`absolute inset-x-1 overflow-hidden rounded-lg border-l-4 px-2 py-1 text-xs leading-tight ${statusStyle[b.status].block}`}
                    style={{ top: y(start) + 1, height: Math.max(18, (end - start) * PX_PER_MIN - 2) }}
                  >
                    <p className="font-semibold">{formatTime(b.startsAt)} {b.customerName}</p>
                    <p className="truncate opacity-80">{b.serviceName}</p>
                  </div>
                );
              })}

            {nowMinutes !== null && nowMinutes >= startMin && nowMinutes <= endMin && (
              <div aria-hidden className="absolute inset-x-0 z-10 border-t-2 border-danger" style={{ top: y(nowMinutes) }} />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function AppointmentList({ schedule }: { schedule: Schedule }) {
  if (!schedule.bookings.length) return <p className="text-cocoa">No appointments on this day.</p>;
  const stylistName = new Map(schedule.stylists.map((s) => [s.id, s.name]));

  return (
    <ul className="divide-y divide-sand">
      {schedule.bookings.map((b: ScheduleBooking) => (
        <li key={b.id} className="grid gap-3 py-4 md:grid-cols-[5.5rem_1fr_1fr_14rem] md:items-center">
          <p className="font-serif text-lg tabular-nums">
            {formatTime(b.startsAt)}
            <span className="block text-xs text-taupe">to {formatTime(b.endsAt)}</span>
          </p>
          <div>
            <p className="font-medium">{b.customerName}</p>
            <p className="text-sm text-cocoa">
              <a href={`tel:${b.customerPhone.replace(/\s/g, "")}`} className="hover:text-clay">{b.customerPhone}</a>
              {" · "}
              <a href={`mailto:${b.customerEmail}`} className="hover:text-clay">{b.customerEmail}</a>
            </p>
            {b.notes && <p className="mt-1 text-sm italic text-cocoa">“{b.notes}”</p>}
          </div>
          <div className="text-sm">
            <p>{b.serviceName} · {formatMoney(b.priceCents)}</p>
            <p className="text-cocoa">with {stylistName.get(b.stylistId) ?? "—"} · <span className="font-mono text-xs">{b.ref}</span></p>
          </div>
          <div className="flex flex-col items-start gap-2 md:items-end">
            <div className="flex flex-wrap gap-1.5 md:justify-end">
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusStyle[b.status].badge}`}>
                {statusStyle[b.status].label}
              </span>
              <DepositBadge booking={b} />
            </div>
            <StatusControls
              bookingId={b.id}
              status={b.status}
              customer={b.customerName}
              refundLabel={b.depositStatus === "paid" ? formatMoney(b.depositCents) : undefined}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

function DepositBadge({ booking: b }: { booking: ScheduleBooking }) {
  if (b.depositStatus === "paid") {
    return <span className="rounded-full bg-sage-soft px-2.5 py-0.5 text-xs font-semibold text-sage">{formatMoney(b.depositCents)} deposit paid</span>;
  }
  if (b.depositStatus === "refunded") {
    return <span className="rounded-full bg-linen px-2.5 py-0.5 text-xs font-semibold text-taupe">{formatMoney(b.depositCents)} refunded</span>;
  }
  if (b.status === "pending_payment" && b.holdExpiresAt) {
    return <span className="rounded-full bg-linen px-2.5 py-0.5 text-xs text-cocoa">held until {formatTime(b.holdExpiresAt)}</span>;
  }
  return null;
}

function DashboardSkeleton() {
  return (
    <div className="container-page animate-pulse space-y-8 py-8" aria-label="Loading dashboard">
      <div className="h-12 w-72 rounded-full bg-sand/60" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-28 rounded-3xl bg-sand/60" />)}
      </div>
      <div className="h-96 rounded-3xl bg-sand/60" />
    </div>
  );
}
