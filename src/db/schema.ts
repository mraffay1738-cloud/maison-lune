import {
  boolean,
  integer,
  pgTable,
  primaryKey,
  serial,
  smallint,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/*
 * TypeScript mirror of db/migrations/*.sql, used for type-safe queries.
 * The SQL files are the source of truth: they also hold constraints Drizzle
 * can't express, such as the no-double-booking exclusion constraint.
 */

export const services = pgTable("services", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  category: text("category").notNull(),
  description: text("description").notNull(),
  durationMin: integer("duration_min").notNull(),
  priceCents: integer("price_cents").notNull(),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
});

export const stylists = pgTable("stylists", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  title: text("title").notNull(),
  bio: text("bio").notNull(),
  active: boolean("active").notNull().default(true),
  sort: integer("sort").notNull().default(0),
});

export const stylistServices = pgTable(
  "stylist_services",
  {
    stylistId: integer("stylist_id")
      .notNull()
      .references(() => stylists.id, { onDelete: "cascade" }),
    serviceId: integer("service_id")
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.stylistId, t.serviceId] })],
);

/** Weekly schedule. Minutes from midnight in the salon's time zone. */
export const workingHours = pgTable(
  "working_hours",
  {
    stylistId: integer("stylist_id")
      .notNull()
      .references(() => stylists.id, { onDelete: "cascade" }),
    /** 0 = Sunday … 6 = Saturday */
    weekday: smallint("weekday").notNull(),
    startMin: integer("start_min").notNull(),
    endMin: integer("end_min").notNull(),
  },
  (t) => [primaryKey({ columns: [t.stylistId, t.weekday] })],
);

export const bookingStatuses = [
  "pending_payment",
  "confirmed",
  "completed",
  "cancelled",
  "no_show",
] as const;
export type BookingStatus = (typeof bookingStatuses)[number];

export const bookings = pgTable("bookings", {
  id: uuid("id").primaryKey().defaultRandom(),
  ref: text("ref").notNull().unique(),
  serviceId: integer("service_id")
    .notNull()
    .references(() => services.id),
  stylistId: integer("stylist_id")
    .notNull()
    .references(() => stylists.id),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  customerName: text("customer_name").notNull(),
  customerEmail: text("customer_email").notNull(),
  customerPhone: text("customer_phone").notNull(),
  notes: text("notes"),
  /** Price at the time of booking, so later price changes don't rewrite history. */
  priceCents: integer("price_cents").notNull(),
  status: text("status").$type<BookingStatus>().notNull().default("confirmed"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),

  // Phase 2 (db/migrations/0002_deposits_emails.sql)
  depositCents: integer("deposit_cents").notNull().default(0),
  depositStatus: text("deposit_status").$type<DepositStatus>().notNull().default("none"),
  stripeSessionId: text("stripe_session_id").unique(),
  stripeCheckoutUrl: text("stripe_checkout_url"),
  stripePaymentIntent: text("stripe_payment_intent"),
  /** While status is pending_payment, the slot is held until this time. */
  holdExpiresAt: timestamp("hold_expires_at", { withTimezone: true }),
  /** Secret for the customer's private manage-booking link. */
  manageToken: text("manage_token").notNull().unique(),
  reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
  cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
  cancelledBy: text("cancelled_by").$type<"customer" | "salon" | "system">(),
});

export type DepositStatus = "none" | "pending" | "paid" | "refunded";

export const emailKinds = ["confirmation", "cancellation", "reminder"] as const;
export type EmailKind = (typeof emailKinds)[number];

export const emailOutbox = pgTable("email_outbox", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id").references(() => bookings.id, { onDelete: "set null" }),
  kind: text("kind").$type<EmailKind>().notNull(),
  toEmail: text("to_email").notNull(),
  subject: text("subject").notNull(),
  html: text("html").notNull(),
  textBody: text("text_body").notNull(),
  /** sent = delivered to the provider, logged = no provider configured, failed = provider error */
  status: text("status").$type<"sent" | "logged" | "failed">().notNull(),
  providerId: text("provider_id"),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const admins = pgTable("admins", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});
