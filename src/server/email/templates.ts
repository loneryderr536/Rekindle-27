import { env } from "@/lib/env";
import { CONTACT } from "@/lib/event";
import { formatInr } from "@/lib/money";
import type { BookingWithTickets } from "@/server/tickets/loadBooking";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/**
 * Content ID of a ticket's inline QR image, keyed by its internal seat label (unique per ticket).
 * Mail clients only match plain IDs, so any character other than letters, digits, "." and "-" is
 * written as _<hex>_ (distinct labels stay distinct).
 */
export function ticketCid(seatLabel: string): string {
  return `ticket-${seatLabel.replace(/[^A-Za-z0-9.-]/gu, (c) => `_${c.codePointAt(0)!.toString(16)}_`)}`;
}

export function ticketsEmail(b: BookingWithTickets): { subject: string; html: string } {
  const link = `${env.APP_URL}/booking/${b.accessToken}`;
  const count = b.tickets.length;
  const blocks = b.tickets
    .map((t, i) => {
      const pass = `${t.tierName} pass`;
      const label = count > 1 ? `${pass} · Ticket ${i + 1} of ${count}` : pass;
      return `<div style="margin:16px 0">
<p style="margin:0 0 4px"><strong>${escapeHtml(label)}</strong> &middot; ${formatInr(t.pricePaise)}</p>
<img src="cid:${escapeHtml(ticketCid(t.seatLabel))}" alt="QR code for ${escapeHtml(label)}" width="200" height="200">
</div>`;
    })
    .join("\n");
  const code = `<strong>${escapeHtml(b.publicCode)}</strong>`;
  const intro = b.status === "comp"
    ? `Your complimentary booking ${code} is confirmed.`
    : `We have received your payment. Your booking ${code} is confirmed. Total paid: ${formatInr(b.amountPaise)}.`;
  const html = `<!doctype html>
<html><body style="font-family:sans-serif">
<p>Hi ${escapeHtml(b.name)},</p>
<p>${intro}</p>
${blocks}
<p>Show one QR code per person at the gate. You can also view your tickets any time at
<a href="${escapeHtml(link)}">${escapeHtml(link)}</a>.</p>
</body></html>`;
  return { subject: `Your tickets – ${b.publicCode}`, html };
}

export function cancellationEmail(b: BookingWithTickets): { subject: string; html: string } {
  // Set when an admin cancels a booking paid by UPI or cash: our team returns the money by hand.
  const refund = b.refundAmountPaise
    ? `\n<p>Our team will refund your payment of <strong>${formatInr(b.refundAmountPaise)}</strong>. Questions? Call us on ${CONTACT.phoneDisplay}.</p>`
    : "";
  const html = `<!doctype html>
<html><body style="font-family:sans-serif">
<p>Hi ${escapeHtml(b.name)},</p>
<p>Your booking <strong>${escapeHtml(b.publicCode)}</strong> has been cancelled and its tickets are no longer valid.</p>${refund}
<p>If you think this is a mistake, please reply to this email.</p>
</body></html>`;
  return { subject: `Booking ${b.publicCode} cancelled`, html };
}

export function refundNoticeEmail(b: BookingWithTickets): { subject: string; html: string } {
  const amount = formatInr(b.refundAmountPaise ?? b.amountPaise);
  const code = `<strong>${escapeHtml(b.publicCode)}</strong>`;
  // paidAt is set only for a booking that was confirmed and later cancelled.
  const reason = b.paidAt
    ? `Your booking ${code} has been cancelled and its tickets are no longer valid. Your payment is being refunded.`
    : `We could not confirm your seats for booking ${code}, so your payment is being refunded.`;
  const html = `<!doctype html>
<html><body style="font-family:sans-serif">
<p>Hi ${escapeHtml(b.name)},</p>
<p>${reason}</p>
<p>Refund amount: <strong>${amount}</strong>. It should reach your original payment method within 5&ndash;7 working days.</p>
</body></html>`;
  return { subject: `Refund for booking ${b.publicCode}`, html };
}

/** Manual UPI: an admin could not find the guest's payment in the bank. */
export function paymentRejectedEmail(
  b: BookingWithTickets & { rejectionReason?: string | null },
): { subject: string; html: string } {
  const link = `${env.APP_URL}/booking/${b.accessToken}`;
  const reason = b.rejectionReason ? `<p>Reason: <em>${escapeHtml(b.rejectionReason)}</em></p>` : "";
  const html = `<!doctype html>
<html><body style="font-family:sans-serif">
<p>Hi ${escapeHtml(b.name)},</p>
<p>We could not confirm the UPI payment of ${formatInr(b.amountPaise)} for booking <strong>${escapeHtml(b.publicCode)}</strong>,
so no tickets were issued and the seats have been released.</p>
${reason}
<p>If money did leave your account, reply to this email with a screenshot of the payment, or call us on ${CONTACT.phoneDisplay}, and we will sort it out.
Details: <a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>
</body></html>`;
  return { subject: `Payment not received – ${b.publicCode}`, html };
}
