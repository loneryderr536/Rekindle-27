import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import type { Booking } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { normalizeIndianPhone } from "@/lib/phone";
import { logAudit } from "./audit";
import type { Tx } from "@/server/tickets/tokens";
import type { BookingSummary } from "./dashboard";

function escapeLike(q: string): string {
  return q.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** A pending booking whose hold has run out is expired, even if the cleanup job has not marked it yet. */
const effectiveStatus = (now: Date) => sql`
  CASE WHEN status = 'pending' AND hold_expires_at <= ${now} THEN 'expired' ELSE status::text END`;

/** No UTR and no gateway order: nothing suggests money was sent (same rule as deleteUnpaidBooking). */
const DELETABLE = sql.raw(`(status IN ('pending', 'expired') AND upi_ref IS NULL
  AND razorpay_order_id IS NULL AND razorpay_payment_id IS NULL)`);

export type FoundBooking = BookingSummary & {
  deletable: boolean;
  /** An unpaid, expired attempt by a guest (same email and mobile) who has booked again since. */
  olderAttempt: boolean;
};

/** Admin lookup by booking code, email, phone (any format) or name. Newest first. */
export async function searchBookings(q: string, limit = 50, now: Date = new Date()): Promise<FoundBooking[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const like = `%${escapeLike(term)}%`;
  const phone = normalizeIndianPhone(term);
  const phoneMatch = phone ? sql`OR phone = ${phone}` : sql``;
  const { rows } = await db.execute<{
    id: string; public_code: string; name: string; status: Booking["status"];
    amount_paise: number; seat_count: number; created_at: Date; deletable: boolean; older_attempt: boolean;
  }>(sql`
    SELECT id, public_code, name, ${effectiveStatus(now)} AS status, amount_paise, seat_count, created_at,
           ${DELETABLE} AS deletable,
           (${DELETABLE} AND hold_expires_at <= ${now} AND upper(public_code) <> upper(${term})
             AND EXISTS (SELECT 1 FROM bookings n
                          WHERE n.email = bookings.email AND n.phone = bookings.phone
                            AND n.created_at > bookings.created_at)) AS older_attempt
      FROM bookings
     WHERE upper(public_code) = upper(${term})
        OR email ILIKE ${like}
        OR name ILIKE ${like}
        ${phoneMatch}
     ORDER BY created_at DESC, id
     LIMIT ${limit}`);
  return rows.map((r) => ({
    id: r.id, publicCode: r.public_code, name: r.name, status: r.status,
    amountPaise: r.amount_paise, seatCount: r.seat_count, createdAt: new Date(r.created_at),
    deletable: r.deletable, olderAttempt: r.older_attempt,
  }));
}

export type AdminBookingDetail = {
  id: string; publicCode: string; name: string; email: string; phone: string;
  status: Booking["status"]; amountPaise: number; paidAt: Date | null; createdAt: Date;
  upiRef: string | null; paymentSubmittedAt: Date | null; rejectionReason: string | null; verifiedAt: Date | null;
  /** How an admin must return the money after a cancel; null when Razorpay refunds it or nothing was paid. */
  refundByHand: "upi" | "cash" | null;
  /** Unpaid with no payment details, so an admin may delete it. */
  deletable: boolean;
  seats: { label: string; tierName: string; pricePaise: number; checkedInAt: Date | null; gate: string | null }[];
};

export async function getBookingDetail(id: string, now: Date = new Date()): Promise<AdminBookingDetail | null> {
  const { rows } = await db.execute<{
    id: string; public_code: string; name: string; email: string; phone: string;
    status: Booking["status"]; amount_paise: number; paid_at: Date | null; created_at: Date;
    upi_ref: string | null; payment_submitted_at: Date | null; rejection_reason: string | null; verified_at: Date | null;
    razorpay_payment_id: string | null; deletable: boolean;
  }>(sql`
    SELECT id, public_code, name, email, phone, ${effectiveStatus(now)} AS status, ${DELETABLE} AS deletable, amount_paise, paid_at, created_at,
           upi_ref, payment_submitted_at, rejection_reason, verified_at, razorpay_payment_id
      FROM bookings WHERE id = ${id}`);
  const b = rows[0];
  if (!b) return null;
  const items = await db.execute<{
    label: string; tier_name: string; price_paise: number; checked_in_at: Date | null; gate: string | null;
  }>(sql`
    SELECT s.label, bi.tier_name, bi.price_paise, t.checked_in_at, t.gate
      FROM booking_items bi
      JOIN seats s ON s.id = bi.seat_id
      LEFT JOIN tickets t ON t.seat_id = bi.seat_id AND t.booking_id = bi.booking_id
     WHERE bi.booking_id = ${id}
     ORDER BY s.label`);
  return {
    id: b.id, publicCode: b.public_code, name: b.name, email: b.email, phone: b.phone,
    status: b.status, amountPaise: b.amount_paise,
    deletable: b.deletable,
    paidAt: b.paid_at ? new Date(b.paid_at) : null, createdAt: new Date(b.created_at),
    upiRef: b.upi_ref, rejectionReason: b.rejection_reason,
    paymentSubmittedAt: b.payment_submitted_at ? new Date(b.payment_submitted_at) : null,
    verifiedAt: b.verified_at ? new Date(b.verified_at) : null,
    refundByHand: b.status === "comp" || b.razorpay_payment_id !== null ? null : b.upi_ref !== null ? "upi" : "cash",
    seats: items.rows.map((r) => ({
      label: r.label, tierName: r.tier_name, pricePaise: r.price_paise,
      checkedInAt: r.checked_in_at ? new Date(r.checked_in_at) : null, gate: r.gate,
    })),
  };
}

/**
 * Inside `tx`: locks the booking (FOR SHARE), enforces the paid/comp rule (409 NOT_RESENDABLE)
 * and queues a fresh tickets email. Shared by the admin and guest resend paths.
 */
export async function queueTicketsEmail(tx: Tx, bookingId: string): Promise<{ publicCode: string }> {
  const { rows } = await tx.execute<{ public_code: string; status: Booking["status"] }>(sql`
    SELECT public_code, status FROM bookings WHERE id = ${bookingId} FOR SHARE`);
  const b = rows[0];
  if (!b) throw new AppError("NOT_FOUND", "Booking not found", 404);
  if (b.status !== "paid" && b.status !== "comp") {
    throw new AppError("NOT_RESENDABLE", "Tickets can only be resent for confirmed bookings", 409);
  }
  await tx.execute(sql`INSERT INTO email_outbox (booking_id, kind) VALUES (${bookingId}, 'tickets')`);
  return { publicCode: b.public_code };
}

/** Queues a fresh tickets email for a paid/comp booking and audits it, atomically. */
export async function resendTickets(bookingId: string, adminUserId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { publicCode } = await queueTicketsEmail(tx, bookingId);
    await logAudit(adminUserId, "resend_tickets", { bookingId, publicCode }, tx);
  });
}
