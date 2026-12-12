import "server-only";
import { getDb } from "@/db/client";
import { emailOutbox, type EmailKind } from "@/db/schema";
import type { RenderedEmail } from "./templates";

/*
 * Records every email in the outbox table, and delivers it through Resend
 * when RESEND_API_KEY and EMAIL_FROM are set. Never throws: a failed email
 * must not undo a booking or a payment.
 */
export async function sendEmail(input: {
  to: string;
  kind: EmailKind;
  bookingId: string | null;
  email: RenderedEmail;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  let status: "sent" | "logged" | "failed" = "logged";
  let providerId: string | null = null;
  let error: string | null = null;

  if (apiKey && from) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: [input.to], subject: input.email.subject, html: input.email.html, text: input.email.text }),
        signal: AbortSignal.timeout(10_000),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
      if (res.ok) {
        status = "sent";
        providerId = body.id ?? null;
      } else {
        status = "failed";
        error = `${res.status}: ${body.message ?? "unknown error"}`;
      }
    } catch (e) {
      status = "failed";
      error = e instanceof Error ? e.message : String(e);
    }
  }

  try {
    const db = await getDb();
    await db.insert(emailOutbox).values({
      bookingId: input.bookingId,
      kind: input.kind,
      toEmail: input.to,
      subject: input.email.subject,
      html: input.email.html,
      textBody: input.email.text,
      status,
      providerId,
      error,
    });
  } catch (e) {
    console.error("Could not record email in outbox", e);
  }
}
