import { applyCheckoutSession } from "@/lib/data/bookings";
import { getStripe } from "@/lib/stripe";

/**
 * Stripe → us. The source of truth for deposits: the customer's browser may
 * never make it back from Checkout, but this always arrives (with retries).
 */
export async function POST(request: Request) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return new Response("Payments are not configured", { status: 503 });

  const signature = request.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });

  const payload = await request.text(); // raw body: the signature covers exact bytes
  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(payload, signature, secret);
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.expired": {
      const outcome = await applyCheckoutSession(event.data.object);
      return Response.json({ received: true, outcome });
    }
    default:
      return Response.json({ received: true, ignored: event.type });
  }
}
