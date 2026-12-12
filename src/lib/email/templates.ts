import { booking as rules, site } from "@/config/site";
import { formatLongDate, formatMoney, formatTime } from "@/lib/format";

/*
 * Plain HTML emails with inline styles (what email clients reliably render),
 * plus a text version. Every value from a customer is escaped.
 */

export type EmailBooking = {
  ref: string;
  customerName: string;
  serviceName: string;
  stylistName: string;
  startsAt: Date;
  endsAt: Date;
  priceCents: number;
  depositCents: number;
  depositStatus: "none" | "pending" | "paid" | "refunded";
  manageToken: string;
};

export type RenderedEmail = { subject: string; html: string; text: string };

const esc = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const manageUrl = (token: string) => `${site.url}/appointment/${token}`;

function layout(title: string, intro: string, b: EmailBooking, extraHtml: string, button?: { label: string; href: string }) {
  const rows: [string, string][] = [
    ["Service", b.serviceName],
    ["Stylist", b.stylistName],
    ["Date", formatLongDate(b.startsAt)],
    ["Time", `${formatTime(b.startsAt)} – ${formatTime(b.endsAt)}`],
    ["Price", formatMoney(b.priceCents)],
    ...(b.depositStatus === "paid"
      ? ([["Deposit paid", `${formatMoney(b.depositCents)} · ${formatMoney(b.priceCents - b.depositCents)} due in salon`]] as [string, string][])
      : b.depositStatus === "refunded"
        ? ([["Deposit", `${formatMoney(b.depositCents)} refunded`]] as [string, string][])
        : []),
    ["Reference", b.ref],
  ];
  return `<!doctype html>
<html><body style="margin:0;background:#f8f3ec;font-family:Helvetica,Arial,sans-serif;color:#2b201b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8f3ec;padding:32px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf9;border:1px solid #e2d5c4;border-radius:16px;padding:32px">
<tr><td>
  <p style="margin:0 0 24px;font-family:Georgia,serif;font-size:20px">Maison <em style="color:#b4613f">Lune</em></p>
  <h1 style="margin:0 0 12px;font-family:Georgia,serif;font-size:26px;font-weight:normal">${esc(title)}</h1>
  <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#5a4a41">${intro}</p>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e2d5c4;font-size:14px">
    ${rows
      .map(
        ([k, v]) =>
          `<tr><td style="padding:10px 0;border-bottom:1px solid #e2d5c4;color:#8a786c;width:38%">${esc(k)}</td><td style="padding:10px 0;border-bottom:1px solid #e2d5c4;font-weight:600">${esc(v)}</td></tr>`,
      )
      .join("")}
  </table>
  ${extraHtml}
  ${
    button
      ? `<p style="margin:28px 0 0"><a href="${esc(button.href)}" style="display:inline-block;background:#2b201b;color:#f8f3ec;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:600;font-size:14px">${esc(button.label)}</a></p>`
      : ""
  }
  <p style="margin:28px 0 0;font-size:12px;line-height:1.6;color:#8a786c">${esc(site.name)} · ${esc(site.address.street)}, ${esc(site.address.city)} ${esc(site.address.postcode)} · ${esc(site.phone)}</p>
</td></tr></table>
</td></tr></table>
</body></html>`;
}

function textVersion(title: string, intro: string, b: EmailBooking, outro: string) {
  return [
    title,
    "",
    intro,
    "",
    `Service:   ${b.serviceName}`,
    `Stylist:   ${b.stylistName}`,
    `When:      ${formatLongDate(b.startsAt)}, ${formatTime(b.startsAt)}–${formatTime(b.endsAt)}`,
    `Price:     ${formatMoney(b.priceCents)}`,
    `Reference: ${b.ref}`,
    "",
    outro,
    "",
    `${site.name} · ${site.address.street}, ${site.address.city} · ${site.phone}`,
  ].join("\n");
}

const firstName = (b: EmailBooking) => b.customerName.split(" ")[0];

export function confirmationEmail(b: EmailBooking): RenderedEmail {
  const title = `You're booked, ${firstName(b)}`;
  const policy = `Need to change plans? Cancel online up to ${rules.freeCancellationHours} hours before${
    b.depositStatus === "paid" ? " and your deposit is refunded in full" : ""
  }.`;
  return {
    subject: `Confirmed: ${b.serviceName}, ${formatLongDate(b.startsAt)} at ${formatTime(b.startsAt)}`,
    html: layout(
      title,
      "Thank you for booking with us. Here are your appointment details.",
      b,
      `<p style="margin:20px 0 0;font-size:14px;line-height:1.6;color:#5a4a41">${esc(policy)}</p>`,
      { label: "View or cancel booking", href: manageUrl(b.manageToken) },
    ),
    text: textVersion(title, "Thank you for booking with us.", b, `${policy}\nManage your booking: ${manageUrl(b.manageToken)}`),
  };
}

export function cancellationEmail(b: EmailBooking, by: "customer" | "salon" | "system"): RenderedEmail {
  const title = "Your appointment is cancelled";
  const reason =
    by === "salon"
      ? "We're sorry: the salon has had to cancel this appointment. Please call us or book another time."
      : by === "system"
        ? "We're sorry: your payment finished after the hold on this time ran out, and someone else had booked it in the meantime."
        : "As requested, we've cancelled this appointment.";
  const refund = b.depositStatus === "refunded" ? ` Your ${formatMoney(b.depositCents)} deposit has been refunded; it can take 5–10 days to appear.` : "";
  return {
    subject: `Cancelled: ${b.serviceName}, ${formatLongDate(b.startsAt)}`,
    html: layout(title, esc(reason + refund), b, "", { label: "Book another time", href: `${site.url}/book` }),
    text: textVersion(title, reason + refund, b, `Book again: ${site.url}/book`),
  };
}

export function reminderEmail(b: EmailBooking): RenderedEmail {
  const title = `See you tomorrow, ${firstName(b)}`;
  return {
    subject: `Reminder: ${b.serviceName} tomorrow at ${formatTime(b.startsAt)}`,
    html: layout(
      title,
      "A quick reminder of your appointment tomorrow. Please arrive five minutes early.",
      b,
      "",
      { label: "View booking", href: manageUrl(b.manageToken) },
    ),
    text: textVersion(title, "A quick reminder of your appointment tomorrow.", b, `View booking: ${manageUrl(b.manageToken)}`),
  };
}
