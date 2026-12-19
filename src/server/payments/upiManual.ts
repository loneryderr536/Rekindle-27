import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { normalizeUtr, isValidUtr } from "@/lib/upi";
import { logAudit } from "@/server/admin/audit";
import { getDefaultTier } from "@/server/seats/defaultTier";
import { createTicketsForBooking, type Tx } from "@/server/tickets/tokens";

/**
 * Manual UPI payment pipeline (the guest pays the bank directly; an admin checks the statement):
 *
 *   pending ──guest submits UTR──▶ verifying ──admin: received──▶ paid      (tickets + email)
 *      │                               └──────admin: not received──▶ rejected (seats freed + email)
 *      └─ hold runs out ─▶ expired ──guest submits UTR late──▶ verifying (seats re-taken if free)
 *
 * While `verifying` the seats stay held (far-future held_until) so nobody else can take them and the
 * cleanup job (which only touches `pending`) leaves the booking alone.
 */

/** Seats of a booking under verification stay held this long; an admin decides well before. */
const VERIFYING_HOLD_DAYS = 30;
const UNIQUE_VIOLATION = "23505";

type LockedBooking = {
  id: string; public_code: string; status: string; seat_count: number; amount_paise: number; upi_ref: string | null;
};

function pgCode(e: unknown): string | undefined {
  const err = e as { code?: unknown; cause?: { code?: unknown } };
  const code = err.cause?.code ?? err.code;
  return typeof code === "string" ? code : undefined;
}

/**
 * Makes sure all `seat_count` seats are held by this booking until `until`. Seats the booking lost
 * (its hold ran out and cleanup freed them) are replaced with free seats of the same pass, and
 * booking_items are moved to the new seats at the price the guest was quoted. Returns false (and
 * changes nothing) when not enough seats are free.
 */
async function holdAllSeats(tx: Tx, b: LockedBooking, until: Date, now: Date): Promise<boolean> {
  const { rows: attached } = await tx.execute<{ id: string }>(sql`
    SELECT id FROM seats WHERE booking_id = ${b.id} AND status = 'held' ORDER BY id FOR UPDATE`);
  const missing = b.seat_count - attached.length;
  if (missing > 0) {
    const keep = sql.param(attached.map((s) => s.id));
    // Items whose seat was lost: each gets a new free seat of the same pass (tier), at the price the
    // guest was quoted. A tier renamed since the hold falls back to the default tier.
    const { rows: lost } = await tx.execute<{ id: string; tier_name: string }>(sql`
      SELECT id, tier_name FROM booking_items
       WHERE booking_id = ${b.id} AND NOT (seat_id = ANY(${keep}::uuid[]))
       ORDER BY id`);
    if (lost.length !== missing) {
      throw new Error(`holdAllSeats: booking ${b.id} has ${lost.length} orphan items for ${missing} missing seats`);
    }
    const fallback = await getDefaultTier(tx);
    const byTier = new Map<string, string[]>();
    for (const item of lost) byTier.set(item.tier_name, [...(byTier.get(item.tier_name) ?? []), item.id]);
    const moves: { itemId: string; seatId: string }[] = [];
    for (const [tierName, itemIds] of byTier) {
      const { rows: picked } = await tx.execute<{ id: string }>(sql`
        SELECT s.id FROM seats s
         WHERE s.tier_id = COALESCE((SELECT id FROM tiers WHERE name = ${tierName}), ${fallback.id})
           AND (s.status = 'available' OR (s.status = 'held' AND s.held_until <= ${now}))
         ORDER BY s.section, s.row, s.number
           FOR UPDATE SKIP LOCKED
         LIMIT ${itemIds.length}`);
      if (picked.length < itemIds.length) return false;
      itemIds.forEach((itemId, k) => moves.push({ itemId, seatId: picked[k].id }));
    }
    for (const m of moves) {
      await tx.execute(sql`UPDATE booking_items SET seat_id = ${m.seatId} WHERE id = ${m.itemId}`);
    }
    await tx.execute(sql`
      UPDATE seats SET status = 'held', booking_id = ${b.id}
       WHERE id = ANY(${sql.param(moves.map((m) => m.seatId))}::uuid[])`);
  }
  await tx.execute(sql`
    UPDATE seats SET held_until = ${until} WHERE booking_id = ${b.id} AND status = 'held'`);
  return true;
}

export type SubmitResult = { status: "verifying"; publicCode: string; seatsSecured: boolean };

/**
 * The guest says "I've paid" and gives the UPI reference. Moves the booking to `verifying` and keeps
 * its seats. A late submission (hold already expired) is still accepted, because the money may
 * already be in the bank; `seatsSecured` is false if the seats could not be taken back, and the
 * admin sees that in the queue.
 */
export async function submitUpiPayment(
  p: { accessToken: string; utr: string },
  now: Date = new Date(),
): Promise<SubmitResult> {
  const utr = normalizeUtr(p.utr);
  if (!isValidUtr(utr)) {
    throw new AppError("INVALID_UTR", "Enter the 12-digit UPI reference number (UTR) from your payment app", 400);
  }
  try {
    return await db.transaction(async (tx) => {
      const { rows } = await tx.execute<LockedBooking>(sql`
        SELECT id, public_code, status, seat_count, amount_paise, upi_ref
          FROM bookings WHERE access_token = ${p.accessToken} FOR UPDATE`);
      const b = rows[0];
      if (!b) throw new AppError("NOT_FOUND", "Booking not found", 404);
      if (b.status === "verifying") {
        throw new AppError("ALREADY_SUBMITTED", "This payment is already waiting for verification", 409);
      }
      if (b.status !== "pending" && b.status !== "expired") {
        throw new AppError("NOT_PAYABLE", "This booking can no longer be paid", 409);
      }
      const until = new Date(now.getTime() + VERIFYING_HOLD_DAYS * 86_400_000);
      const seatsSecured = await holdAllSeats(tx, b, until, now);
      await tx.execute(sql`
        UPDATE bookings
           SET status = 'verifying', upi_ref = ${utr}, payment_submitted_at = ${now},
               hold_expires_at = ${until}, rejection_reason = NULL
         WHERE id = ${b.id}`);
      await queueAdminNotice(tx, b.id);
      return { status: "verifying" as const, publicCode: b.public_code, seatsSecured };
    });
  } catch (e) {
    if (pgCode(e) === UNIQUE_VIOLATION) {
      throw new AppError(
        "UTR_IN_USE",
        "That UPI reference has already been used for another booking. Check the number, or contact us.",
        409,
      );
    }
    throw e;
  }
}

/**
 * Queues the "payment to verify" email for staff, if ADMIN_NOTIFY_EMAIL is set. In a savepoint, so a
 * failure here is only logged: the guest's payment is saved and is in the dashboard queue regardless.
 */
async function queueAdminNotice(tx: Tx, bookingId: string): Promise<void> {
  if (!env.ADMIN_NOTIFY_EMAIL) return;
  try {
    await tx.transaction((sp) => sp.execute(sql`
      INSERT INTO email_outbox (booking_id, kind, status) VALUES (${bookingId}, 'admin_payment_review', 'pending')`));
  } catch (e) {
    console.error("queueAdminNotice failed", e);
  }
}

async function lockVerifying(tx: Tx, bookingId: string): Promise<LockedBooking> {
  const { rows } = await tx.execute<LockedBooking>(sql`
    SELECT id, public_code, status, seat_count, amount_paise, upi_ref
      FROM bookings WHERE id = ${bookingId} FOR UPDATE`);
  const b = rows[0];
  if (!b) throw new AppError("NOT_FOUND", "Booking not found", 404);
  if (b.status !== "verifying") {
    throw new AppError("NOT_VERIFYING", `Booking ${b.public_code} is not waiting for verification (it is ${b.status})`, 409);
  }
  return b;
}

/**
 * Admin confirms the money reached the bank: seats become sold, tickets (with gate QR codes) are
 * created, and the tickets email is queued. Fails with NO_SEATS if the booking lost its seats and no
 * others are free; the admin should then reject it and refund the guest by hand.
 */
export async function approveUpiPayment(bookingId: string, adminUserId: string, now: Date = new Date()): Promise<void> {
  await db.transaction(async (tx) => {
    const b = await lockVerifying(tx, bookingId);
    const far = new Date(now.getTime() + VERIFYING_HOLD_DAYS * 86_400_000);
    if (!(await holdAllSeats(tx, b, far, now))) {
      throw new AppError(
        "NO_SEATS",
        "This booking lost its seats and there are not enough free seats now. Reject it and refund the guest.",
        409,
      );
    }
    const sold = await tx.execute(sql`
      UPDATE seats SET status = 'sold', held_until = NULL WHERE booking_id = ${b.id} AND status = 'held'`);
    if (sold.rowCount !== b.seat_count) {
      throw new Error(`approveUpiPayment: sold ${sold.rowCount} of ${b.seat_count} seats`);
    }
    await tx.execute(sql`
      UPDATE bookings
         SET status = 'paid', paid_at = ${now}, verified_at = ${now}, verified_by = ${adminUserId}
       WHERE id = ${b.id}`);
    await createTicketsForBooking(tx, b.id);
    await tx.execute(sql`INSERT INTO email_outbox (booking_id, kind, status) VALUES (${b.id}, 'tickets', 'pending')`);
    await logAudit(adminUserId, "upi_payment_approved", {
      bookingId: b.id, publicCode: b.public_code, utr: b.upi_ref, amountPaise: b.amount_paise,
    }, tx);
  });
}

/** Admin could not find the money: seats go back on sale and the guest is told why, on the page and by email. */
export async function rejectUpiPayment(
  bookingId: string, adminUserId: string, reason: string, now: Date = new Date(),
): Promise<void> {
  const why = reason.trim();
  if (why.length < 3) throw new AppError("VALIDATION", "Give the guest a short reason", 400);
  await db.transaction(async (tx) => {
    const b = await lockVerifying(tx, bookingId);
    await tx.execute(sql`
      SELECT id FROM seats WHERE booking_id = ${b.id} AND status = 'held' ORDER BY id FOR UPDATE`);
    await tx.execute(sql`
      UPDATE seats SET status = 'available', booking_id = NULL, held_until = NULL
       WHERE booking_id = ${b.id} AND status = 'held'`);
    // The UTR stays on the record; the unique index skips rejected bookings, so the guest can book
    // again with the same reference if the rejection turns out to be a mistake.
    await tx.execute(sql`
      UPDATE bookings
         SET status = 'rejected', rejection_reason = ${why.slice(0, 500)},
             verified_at = ${now}, verified_by = ${adminUserId}
       WHERE id = ${b.id}`);
    await tx.execute(sql`
      INSERT INTO email_outbox (booking_id, kind, status) VALUES (${b.id}, 'payment_rejected', 'pending')`);
    await logAudit(adminUserId, "upi_payment_rejected", {
      bookingId: b.id, publicCode: b.public_code, utr: b.upi_ref, amountPaise: b.amount_paise, reason: why,
    }, tx);
  });
}

export type QueueRow = {
  id: string; publicCode: string; name: string; email: string; phone: string;
  amountPaise: number; seatCount: number; upiRef: string | null; submittedAt: Date | null;
  /** Seats currently held for this booking; less than seatCount means approving needs free seats. */
  seatsHeld: number;
  /** e.g. "1 × Silver, 2 × Regular". */
  passes: string;
};

export type DecidedRow = QueueRow & {
  status: "paid" | "rejected"; verifiedAt: Date | null; verifiedBy: string | null; rejectionReason: string | null;
};

type RawRow = {
  id: string; public_code: string; name: string; email: string; phone: string; amount_paise: number;
  seat_count: number; upi_ref: string | null; payment_submitted_at: Date | null; seats_held: number;
  passes: string | null;
};

function toQueueRow(r: RawRow): QueueRow {
  return {
    id: r.id, publicCode: r.public_code, name: r.name, email: r.email, phone: r.phone,
    amountPaise: r.amount_paise, seatCount: r.seat_count, upiRef: r.upi_ref,
    submittedAt: r.payment_submitted_at ? new Date(r.payment_submitted_at) : null, seatsHeld: r.seats_held,
    passes: r.passes ?? "",
  };
}

/** Payments waiting for an admin, oldest first (those are closest to the 24-hour promise). */
export async function listPaymentQueue(): Promise<QueueRow[]> {
  const { rows } = await db.execute<RawRow>(sql`
    SELECT b.id, b.public_code, b.name, b.email, b.phone, b.amount_paise, b.seat_count, b.upi_ref,
           b.payment_submitted_at,
           (SELECT count(*)::int FROM seats s WHERE s.booking_id = b.id AND s.status = 'held') AS seats_held,
           (SELECT string_agg(x.n || ' × ' || x.tier_name, ', ' ORDER BY x.price DESC)
              FROM (SELECT tier_name, count(*)::int AS n, max(price_paise) AS price
                      FROM booking_items WHERE booking_id = b.id GROUP BY tier_name) x) AS passes
      FROM bookings b
     WHERE b.status = 'verifying'
     ORDER BY b.payment_submitted_at NULLS FIRST, b.id`);
  return rows.map(toQueueRow);
}

/** The most recent manual-UPI decisions, newest first, with who made them. */
export async function listRecentDecisions(limit = 30): Promise<DecidedRow[]> {
  const { rows } = await db.execute<RawRow & {
    status: "paid" | "rejected"; verified_at: Date | null; verified_by_email: string | null; rejection_reason: string | null;
  }>(sql`
    SELECT b.id, b.public_code, b.name, b.email, b.phone, b.amount_paise, b.seat_count, b.upi_ref,
           b.payment_submitted_at, 0 AS seats_held, b.status,
           (SELECT string_agg(x.n || ' × ' || x.tier_name, ', ' ORDER BY x.price DESC)
              FROM (SELECT tier_name, count(*)::int AS n, max(price_paise) AS price
                      FROM booking_items WHERE booking_id = b.id GROUP BY tier_name) x) AS passes, b.verified_at, b.rejection_reason,
           a.email AS verified_by_email
      FROM bookings b
      LEFT JOIN admin_users a ON a.id = b.verified_by
     WHERE b.verified_at IS NOT NULL AND b.status IN ('paid', 'rejected')
     ORDER BY b.verified_at DESC
     LIMIT ${limit}`);
  return rows.map((r) => ({
    ...toQueueRow(r),
    status: r.status,
    verifiedAt: r.verified_at ? new Date(r.verified_at) : null,
    verifiedBy: r.verified_by_email,
    rejectionReason: r.rejection_reason,
  }));
}

export async function countPaymentQueue(): Promise<number> {
  const { rows } = await db.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM bookings WHERE status = 'verifying'`);
  return rows[0]?.n ?? 0;
}
