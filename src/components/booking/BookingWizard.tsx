"use client";

import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { ArrowLeft, Check, Loader2, Users } from "lucide-react";
import { fetchSlots, submitBooking, type BookingFormState, type SlotsResult } from "@/app/(site)/book/actions";
import { booking, depositFor } from "@/config/site";
import type { Catalog, CatalogService, CatalogStylist } from "@/lib/data/catalog";
import { formatCalendarDate, formatDuration, formatMoney } from "@/lib/format";
import { addDays, weekdayOf } from "@/lib/time";

type Step = "service" | "stylist" | "time" | "details";
const STEPS: { id: Step; label: string }[] = [
  { id: "service", label: "Service" },
  { id: "stylist", label: "Stylist" },
  { id: "time", label: "Date & time" },
  { id: "details", label: "Your details" },
];

/** null = not chosen yet, "any" = first available stylist. */
type StylistChoice = number | "any" | null;
type ChosenSlot = { label: string; startsAt: string };

export function BookingWizard({
  catalog,
  today,
  initialServiceId,
  initialStylistId,
  depositsEnabled,
}: {
  catalog: Catalog;
  /** True when Stripe is configured: a deposit secures each booking. */
  depositsEnabled: boolean;
  /** Salon-local "YYYY-MM-DD", computed on the server so SSR and browser agree. */
  today: string;
  initialServiceId: number | null;
  initialStylistId: number | null;
}) {
  const { services, stylists } = catalog;
  const initialStylistValid =
    initialStylistId !== null &&
    (initialServiceId === null ||
      stylists.some((s) => s.id === initialStylistId && s.serviceIds.includes(initialServiceId)));

  const [serviceId, setServiceId] = useState<number | null>(initialServiceId);
  const [stylist, setStylist] = useState<StylistChoice>(initialStylistValid ? initialStylistId : null);
  const [step, setStep] = useState<Step>(
    initialServiceId === null ? "service" : initialStylistValid ? "time" : "stylist",
  );
  const [pickedDate, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<ChosenSlot | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const service = services.find((s) => s.id === serviceId) ?? null;
  const stylistRow = typeof stylist === "number" ? stylists.find((s) => s.id === stylist) ?? null : null;
  const qualified = useMemo(
    () => (service ? stylists.filter((s) => s.serviceIds.includes(service.id)) : []),
    [service, stylists],
  );

  // ----- Dates the salon could possibly offer for this service/stylist -----
  const days = useMemo(() => {
    const pool = stylistRow ? [stylistRow] : qualified;
    const worked = new Set(pool.flatMap((s) => s.weekdays));
    return Array.from({ length: booking.horizonDays + 1 }, (_, i) => {
      const d = addDays(today, i);
      return { date: d, open: worked.has(weekdayOf(d)) };
    });
  }, [qualified, stylistRow, today]);

  // The chosen date, or the first open day if none (or a closed one) is chosen.
  const date =
    pickedDate && days.find((d) => d.date === pickedDate)?.open
      ? pickedDate
      : (days.find((d) => d.open)?.date ?? null);

  // ----- Slots for the selected date -----
  const [slots, setSlots] = useState<SlotsResult | null>(null);
  const [loadingSlots, startLoading] = useTransition();
  const [reloadKey, setReloadKey] = useState(0);
  const requestId = useRef(0);

  useEffect(() => {
    if (step !== "time" || !service || stylist === null || !date) return;
    const id = ++requestId.current;
    startLoading(async () => {
      const result = await fetchSlots({
        serviceId: service.id,
        stylistId: stylist === "any" ? null : stylist,
        date,
      });
      if (id === requestId.current) setSlots(result); // ignore out-of-order replies
    });
  }, [step, service, stylist, date, reloadKey]);

  // ----- Submitting -----
  // On success the server redirects to the confirmation page. If someone else
  // took the time meanwhile, send the customer back to pick another slot.
  const [formState, formAction, submitting] = useActionState<BookingFormState, FormData>(
    async (prev, formData) => {
      const result = await submitBooking(prev, formData);
      if (result.slotTaken) {
        setSlot(null);
        setNotice(result.error ?? null);
        setStep("time");
        setReloadKey((k) => k + 1);
      }
      return result;
    },
    {},
  );

  // ----- Navigation helpers -----
  const chooseService = (s: CatalogService) => {
    setServiceId(s.id);
    setSlot(null);
    setNotice(null);
    // Keep a preselected stylist only if they offer this service.
    if (typeof stylist === "number" && stylists.find((x) => x.id === stylist)?.serviceIds.includes(s.id)) {
      setStep("time");
    } else {
      setStylist(null);
      setStep("stylist");
    }
  };
  const chooseStylist = (choice: number | "any") => {
    setStylist(choice);
    setSlot(null);
    setNotice(null);
    setStep("time");
  };
  const chooseSlot = (s: ChosenSlot) => {
    setSlot(s);
    setNotice(null);
    setStep("details");
  };

  const reachable: Record<Step, boolean> = {
    service: true,
    stylist: service !== null,
    time: service !== null && stylist !== null,
    details: slot !== null,
  };
  const stepIndex = STEPS.findIndex((s) => s.id === step);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_20rem] lg:gap-12">
      <div className="min-w-0">
        <ol className="mb-8 flex flex-wrap gap-2" aria-label="Booking steps">
          {STEPS.map((s, i) => {
            const current = s.id === step;
            const done = i < stepIndex;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={!reachable[s.id] || current}
                  onClick={() => setStep(s.id)}
                  aria-current={current ? "step" : undefined}
                  className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm transition-colors ${
                    current
                      ? "border-espresso bg-espresso text-ivory"
                      : done
                        ? "border-sand bg-white text-espresso hover:border-clay"
                        : "border-sand text-taupe"
                  } disabled:cursor-default`}
                >
                  <span
                    className={`grid size-5 place-items-center rounded-full text-xs ${
                      current ? "bg-ivory text-espresso" : done ? "bg-sage text-white" : "bg-linen"
                    }`}
                  >
                    {done ? <Check className="size-3" aria-hidden /> : i + 1}
                  </span>
                  {s.label}
                </button>
              </li>
            );
          })}
        </ol>

        {step === "service" && (
          <ServiceStep
            services={services}
            selectedId={serviceId}
            onlyFor={stylistRow}
            onClearStylist={() => setStylist(null)}
            onChoose={chooseService}
          />
        )}

        {step === "stylist" && service && (
          <StepPanel title="Who would you like?" onBack={() => setStep("service")}>
            <div className="grid gap-3 sm:grid-cols-2">
              <ChoiceCard selected={stylist === "any"} onClick={() => chooseStylist("any")}>
                <span className="grid size-11 place-items-center rounded-full bg-clay-soft text-clay">
                  <Users className="size-5" aria-hidden />
                </span>
                <span>
                  <span className="block font-medium">Any stylist</span>
                  <span className="text-sm text-cocoa">Most availability</span>
                </span>
              </ChoiceCard>
              {qualified.map((s) => (
                <ChoiceCard key={s.id} selected={stylist === s.id} onClick={() => chooseStylist(s.id)}>
                  <Initials stylist={s} />
                  <span>
                    <span className="block font-medium">{s.name}</span>
                    <span className="text-sm text-cocoa">{s.title}</span>
                  </span>
                </ChoiceCard>
              ))}
            </div>
          </StepPanel>
        )}

        {step === "time" && service && (
          <StepPanel title="Pick a date and time" onBack={() => setStep("stylist")}>
            {notice && <Alert>{notice}</Alert>}
            <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-3" role="listbox" aria-label="Date">
              {days.map((d) => {
                const selected = d.date === date;
                const [weekday, dayNum, month] = formatCalendarDate(d.date, "short").replace(",", "").split(" ");
                return (
                  <button
                    key={d.date}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    disabled={!d.open}
                    onClick={() => {
                      setDate(d.date);
                      setNotice(null);
                    }}
                    aria-label={formatCalendarDate(d.date) + (d.open ? "" : " (closed)")}
                    className={`flex w-16 shrink-0 snap-start flex-col items-center rounded-2xl border py-3 transition-colors ${
                      selected
                        ? "border-espresso bg-espresso text-ivory"
                        : "border-sand bg-white hover:border-clay disabled:border-transparent disabled:bg-transparent disabled:text-sand"
                    }`}
                  >
                    <span className="text-xs uppercase tracking-wider">{weekday}</span>
                    <span className="font-serif text-2xl">{dayNum}</span>
                    <span className="text-xs">{month}</span>
                  </button>
                );
              })}
            </div>

            <div className="mt-6 min-h-48" aria-live="polite" aria-busy={loadingSlots}>
              {!date ? (
                <p className="text-cocoa">No open days in the next {booking.horizonDays} days. Please call us.</p>
              ) : loadingSlots || !slots ? (
                <p className="flex items-center gap-2 text-cocoa">
                  <Loader2 className="size-4 animate-spin" aria-hidden /> Checking the diary…
                </p>
              ) : !slots.ok ? (
                <Alert>{slots.error}</Alert>
              ) : slots.slots.length === 0 ? (
                <div className="rounded-2xl bg-linen p-6 text-cocoa">
                  <p className="font-medium text-espresso">Fully booked on {formatCalendarDate(date)}.</p>
                  <p className="mt-1 text-sm">Try another day{stylist !== "any" ? ", or choose “any stylist”" : ""}.</p>
                </div>
              ) : (
                <SlotGroups slots={slots.slots} selected={slot?.startsAt ?? null} onChoose={chooseSlot} />
              )}
            </div>
          </StepPanel>
        )}

        {step === "details" && service && slot && date && (
          <StepPanel title="Your details" onBack={() => setStep("time")}>
            {process.env.NEXT_PUBLIC_DEMO_MODE !== "false" && (
              <p className="mb-5 rounded-xl bg-sage-soft px-4 py-3 text-sm text-espresso">
                <strong className="font-semibold">Demo site:</strong> please use made-up details. Bookings are
                visible to anyone using the public demo login.
              </p>
            )}
            {formState.error && !formState.slotTaken && <Alert>{formState.error}</Alert>}
            <form action={formAction} className="grid gap-5">
              <input type="hidden" name="serviceId" value={service.id} />
              <input type="hidden" name="stylistId" value={stylist === "any" || stylist === null ? "any" : stylist} />
              <input type="hidden" name="startsAt" value={slot.startsAt} />
              <div className="grid gap-5 sm:grid-cols-2">
                <Field label="Full name" name="name" autoComplete="name" required minLength={2}
                  defaultValue={formState.values?.name} error={formState.fieldErrors?.name} />
                <Field label="Phone" name="phone" type="tel" autoComplete="tel" required
                  defaultValue={formState.values?.phone} error={formState.fieldErrors?.phone} />
              </div>
              <Field label="Email" name="email" type="email" autoComplete="email" required
                hint="We'll send your confirmation here."
                defaultValue={formState.values?.email} error={formState.fieldErrors?.email} />
              <Field label="Anything we should know? (optional)" name="notes" textarea maxLength={500}
                hint="Allergies, inspiration, or if it's your first visit."
                defaultValue={formState.values?.notes} error={formState.fieldErrors?.notes} />
              {depositsEnabled ? (
                <p className="text-sm text-cocoa">
                  A {formatMoney(depositFor(service.priceCents))} deposit secures your time; pay the rest in the salon.
                  Free cancellation, with a full refund, up to {booking.freeCancellationHours} hours before.
                  {process.env.NEXT_PUBLIC_DEMO_MODE !== "false" && (
                    <> Stripe is in test mode: use card <span className="font-mono">4242 4242 4242 4242</span>, any future date and any CVC.</>
                  )}
                </p>
              ) : (
                <p className="text-sm text-cocoa">
                  Pay in the salon after your appointment. Free cancellation up to {booking.freeCancellationHours} hours before.
                </p>
              )}
              <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={submitting}>
                {submitting ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                {submitting
                  ? depositsEnabled ? "Holding your time…" : "Booking…"
                  : depositsEnabled
                    ? `Continue to pay ${formatMoney(depositFor(service.priceCents))} deposit`
                    : `Confirm booking · ${formatMoney(service.priceCents)}`}
              </button>
            </form>
          </StepPanel>
        )}
      </div>

      <Summary
        service={service}
        stylistLabel={stylist === "any" ? "Any stylist" : stylistRow?.name ?? null}
        date={slot && date ? formatCalendarDate(date) : null}
        time={slot?.label ?? null}
      />
    </div>
  );
}

/* ------------------------------------------------------------------------ */

function ServiceStep({
  services,
  selectedId,
  onlyFor,
  onClearStylist,
  onChoose,
}: {
  services: CatalogService[];
  selectedId: number | null;
  onlyFor: CatalogStylist | null;
  onClearStylist: () => void;
  onChoose: (s: CatalogService) => void;
}) {
  const visible = onlyFor ? services.filter((s) => onlyFor.serviceIds.includes(s.id)) : services;
  const categories = [...new Set(visible.map((s) => s.category))];
  return (
    <StepPanel title="What are you booking?">
      {onlyFor && (
        <p className="mb-5 text-sm text-cocoa">
          Showing services offered by {onlyFor.name.split(" ")[0]}.{" "}
          <button type="button" onClick={onClearStylist} className="font-semibold text-clay hover:underline">
            Show all
          </button>
        </p>
      )}
      <div className="space-y-8">
        {categories.map((category) => (
          <div key={category}>
            <h3 className="eyebrow mb-3">{category}</h3>
            <div className="grid gap-3">
              {visible
                .filter((s) => s.category === category)
                .map((s) => (
                  <ChoiceCard key={s.id} selected={s.id === selectedId} onClick={() => onChoose(s)}>
                    <span className="flex-1">
                      <span className="block font-medium">{s.name}</span>
                      <span className="text-sm text-cocoa">{s.description}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-serif text-lg">{formatMoney(s.priceCents)}</span>
                      <span className="text-sm text-taupe">{formatDuration(s.durationMin)}</span>
                    </span>
                  </ChoiceCard>
                ))}
            </div>
          </div>
        ))}
      </div>
    </StepPanel>
  );
}

function SlotGroups({
  slots,
  selected,
  onChoose,
}: {
  slots: ChosenSlot[];
  selected: string | null;
  onChoose: (s: ChosenSlot) => void;
}) {
  const groups = [
    { label: "Morning", items: slots.filter((s) => s.label < "12:00") },
    { label: "Afternoon", items: slots.filter((s) => s.label >= "12:00" && s.label < "17:00") },
    { label: "Evening", items: slots.filter((s) => s.label >= "17:00") },
  ].filter((g) => g.items.length);

  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <div key={g.label}>
          <h3 className="mb-3 text-sm font-medium text-cocoa">{g.label}</h3>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5 md:grid-cols-6">
            {g.items.map((s) => (
              <button
                key={s.startsAt}
                type="button"
                onClick={() => onChoose(s)}
                aria-pressed={s.startsAt === selected}
                className={`rounded-xl border py-2.5 text-sm font-medium tabular-nums transition-colors ${
                  s.startsAt === selected
                    ? "border-espresso bg-espresso text-ivory"
                    : "border-sand bg-white hover:border-clay hover:text-clay"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function Summary({
  service,
  stylistLabel,
  date,
  time,
}: {
  service: CatalogService | null;
  stylistLabel: string | null;
  date: string | null;
  time: string | null;
}) {
  const rows = [
    { label: "Service", value: service ? `${service.name} · ${formatDuration(service.durationMin)}` : null },
    { label: "Stylist", value: stylistLabel },
    { label: "When", value: date && time ? `${date}, ${time}` : null },
  ];
  return (
    <aside className="h-fit rounded-3xl border border-sand bg-white p-6 lg:sticky lg:top-24">
      <h2 className="font-serif text-2xl">Your appointment</h2>
      <dl className="mt-5 space-y-4 text-sm">
        {rows.map((r) => (
          <div key={r.label}>
            <dt className="text-taupe">{r.label}</dt>
            <dd className={r.value ? "mt-0.5 font-medium" : "mt-0.5 text-sand"}>{r.value ?? "Not chosen yet"}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 flex items-baseline justify-between border-t border-sand pt-4">
        <span className="text-sm text-taupe">Total</span>
        <span className="font-serif text-2xl">{service ? formatMoney(service.priceCents) : "–"}</span>
      </div>
    </aside>
  );
}

function StepPanel({ title, onBack, children }: { title: string; onBack?: () => void; children: React.ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Move focus to each new step for keyboard and screen-reader users.
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <section>
      <div className="mb-6 flex items-center gap-3">
        {onBack && (
          <button type="button" onClick={onBack} className="grid size-9 place-items-center rounded-full border border-sand hover:bg-linen" aria-label="Back">
            <ArrowLeft className="size-4" aria-hidden />
          </button>
        )}
        <h2 ref={heading} tabIndex={-1} className="font-serif text-3xl tracking-tight outline-none">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

function ChoiceCard({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-colors ${
        selected ? "border-espresso bg-white ring-1 ring-espresso" : "border-sand bg-white hover:border-clay"
      }`}
    >
      {children}
    </button>
  );
}

function Initials({ stylist }: { stylist: CatalogStylist }) {
  return (
    <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-linen font-serif text-lg">
      {stylist.name.split(" ").map((p) => p[0]).join("")}
    </span>
  );
}

function Alert({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="mb-5 rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
      {children}
    </p>
  );
}

function Field({
  label,
  name,
  error,
  hint,
  textarea,
  ...props
}: {
  label: string;
  name: string;
  error?: string;
  hint?: string;
  textarea?: boolean;
} & React.InputHTMLAttributes<HTMLInputElement> &
  React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const describedBy = error ? `${name}-error` : hint ? `${name}-hint` : undefined;
  const shared = { id: name, name, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy, className: "field" };
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium">
        {label}
      </label>
      {textarea ? (
        <textarea {...shared} rows={3} {...(props as React.TextareaHTMLAttributes<HTMLTextAreaElement>)} />
      ) : (
        <input {...shared} {...(props as React.InputHTMLAttributes<HTMLInputElement>)} />
      )}
      {error ? (
        <p id={`${name}-error`} className="mt-1.5 text-sm text-danger">{error}</p>
      ) : hint ? (
        <p id={`${name}-hint`} className="mt-1.5 text-sm text-taupe">{hint}</p>
      ) : null}
    </div>
  );
}
