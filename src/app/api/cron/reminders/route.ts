import { releaseExpiredHolds, sendDueReminders } from "@/lib/data/bookings";

/** Runs daily from Vercel Cron (vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const released = await releaseExpiredHolds();
  const reminders = await sendDueReminders();
  return Response.json({ reminders, released });
}
