import "server-only";
import Stripe from "stripe";

/*
 * Stripe is optional. With STRIPE_SECRET_KEY set, bookings take a deposit
 * through Stripe Checkout; without it, customers pay in the salon.
 */

let client: Stripe | null | undefined;

export function getStripe(): Stripe | null {
  if (client === undefined) {
    const key = process.env.STRIPE_SECRET_KEY;
    client = key ? new Stripe(key, { maxNetworkRetries: 2, timeout: 15_000 }) : null;
  }
  return client;
}

export function paymentsEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

/** Refuses live keys outside production, so a demo can never take real money by accident. */
export function assertSafeKey(): void {
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (key.startsWith("sk_live_") && process.env.ALLOW_LIVE_PAYMENTS !== "1") {
    throw new Error("A live Stripe key is configured but ALLOW_LIVE_PAYMENTS is not set.");
  }
}
