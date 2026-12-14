import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import type { Booking } from "@/db/schema";

export type TicketInfo = {
  seatLabel: string;
  tierName: string;
  pricePaise: number;
  /** Null until the booking is confirmed (tickets are created on payment). */
  token: string | null;
};

export type BookingWithTickets = Pick<
  Booking,
  "id" | "publicCode" | "accessToken" | "name" | "email" | "status" | "amountPaise" | "refundAmountPaise" | "seatCount"
  | "paidAt" | "upiRef" | "paymentSubmittedAt" | "rejectionReason" | "holdExpiresAt" | "phone"
> & { tickets: TicketInfo[] };

type BookingRow = {
  id: string; public_code: string; access_token: string; name: string; email: string;
  status: Booking["status"]; amount_paise: number; refund_amount_paise: number | null; seat_count: number;
  paid_at: Date | null; upi_ref: string | null; payment_submitted_at: Date | null; rejection_reason: string | null;
  hold_expires_at: Date; phone: string;
};

async function loadTickets(bookingId: string): Promise<TicketInfo[]> {
  const items = await db.execute<{ label: string; tier_name: string; price_paise: number; token: string | null }>(sql`
    SELECT s.label, bi.tier_name, bi.price_paise, t.token
      FROM booking_items bi
      JOIN seats s ON s.id = bi.seat_id
      LEFT JOIN tickets t ON t.seat_id = bi.seat_id AND t.booking_id = bi.booking_id
     WHERE bi.booking_id = ${bookingId}
     ORDER BY s.label`);
  return items.rows.map((r) => ({
    seatLabel: r.label, tierName: r.tier_name, pricePaise: r.price_paise, token: r.token,
  }));
}

function toBooking(b: BookingRow, tickets: TicketInfo[]): BookingWithTickets {
  return {
    id: b.id,
    publicCode: b.public_code,
    accessToken: b.access_token,
    name: b.name,
    email: b.email,
    status: b.status,
    amountPaise: b.amount_paise,
    refundAmountPaise: b.refund_amount_paise,
    seatCount: b.seat_count,
    paidAt: b.paid_at ? new Date(b.paid_at) : null,
    upiRef: b.upi_ref,
    paymentSubmittedAt: b.payment_submitted_at ? new Date(b.payment_submitted_at) : null,
    rejectionReason: b.rejection_reason,
    holdExpiresAt: new Date(b.hold_expires_at),
    phone: b.phone,
    tickets,
  };
}

/** The booking plus one entry per seat (ordered by seat label), or null if it does not exist. */
export async function loadBookingWithTickets(bookingId: string): Promise<BookingWithTickets | null> {
  // The booking row and its tickets both key off the already-known bookingId, so they run concurrently
  // instead of waiting on each other.
  const [{ rows }, tickets] = await Promise.all([
    db.execute<BookingRow>(sql`
      SELECT id, public_code, access_token, name, email, status, amount_paise, refund_amount_paise, seat_count, paid_at,
             upi_ref, payment_submitted_at, rejection_reason, hold_expires_at, phone
        FROM bookings WHERE id = ${bookingId}`),
    loadTickets(bookingId),
  ]);
  const b = rows[0];
  return b ? toBooking(b, tickets) : null;
}

export async function getBookingByAccessToken(token: string): Promise<BookingWithTickets | null> {
  // Looks up the booking directly by access token instead of a separate token→id query first.
  const { rows } = await db.execute<BookingRow>(sql`
    SELECT id, public_code, access_token, name, email, status, amount_paise, refund_amount_paise, seat_count, paid_at,
             upi_ref, payment_submitted_at, rejection_reason, hold_expires_at, phone
      FROM bookings WHERE access_token = ${token}`);
  const b = rows[0];
  if (!b) return null;
  return toBooking(b, await loadTickets(b.id));
}

/** Seats this booking holds right now; fewer than its seat count means a late UTR could not get them all back. */
export async function countHeldSeats(bookingId: string): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM seats WHERE booking_id = ${bookingId} AND status = 'held'`);
  return rows[0].n;
}
