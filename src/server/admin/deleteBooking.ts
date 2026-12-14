import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { AppError } from "@/lib/errors";
import { logAudit } from "@/server/admin/audit";

/**
 * Permanently deletes a booking nobody paid for, and puts any seats it still holds back on sale.
 * Refused for anything that has, or may have, money behind it: only `pending` and `expired` bookings
 * with no UTR and no Razorpay order qualify. The guest's details are kept in the audit log.
 */
export async function deleteUnpaidBooking(bookingId: string, adminUserId: string): Promise<{ publicCode: string }> {
  return db.transaction(async (tx) => {
    // Booking row first, then seats in id order: the shared lock order. A guest submitting their UTR
    // right now takes the same lock, so either the UTR wins (and this refuses) or the delete does.
    const { rows } = await tx.execute<{
      public_code: string; status: string; name: string; email: string; phone: string; amount_paise: number;
      seat_count: number; upi_ref: string | null; order_id: string | null; payment_id: string | null; created_at: Date;
    }>(sql`
      SELECT public_code, status, name, email, phone, amount_paise, seat_count, upi_ref,
             razorpay_order_id AS order_id, razorpay_payment_id AS payment_id, created_at
        FROM bookings WHERE id = ${bookingId} FOR UPDATE`);
    const b = rows[0];
    if (!b) throw new AppError("NOT_FOUND", "Booking not found", 404);
    if ((b.status !== "pending" && b.status !== "expired") || b.upi_ref || b.order_id || b.payment_id) {
      throw new AppError("NOT_DELETABLE", "Only unpaid bookings with no payment details can be deleted", 409);
    }
    await tx.execute(sql`SELECT id FROM seats WHERE booking_id = ${bookingId} ORDER BY id FOR UPDATE`);
    await tx.execute(sql`
      UPDATE seats SET status = 'available', booking_id = NULL, held_until = NULL
       WHERE booking_id = ${bookingId} AND status = 'held'`);
    await tx.execute(sql`DELETE FROM booking_items WHERE booking_id = ${bookingId}`);
    await tx.execute(sql`DELETE FROM email_outbox WHERE booking_id = ${bookingId}`);
    await tx.execute(sql`DELETE FROM booking_backups WHERE booking_id = ${bookingId}`);
    await tx.execute(sql`DELETE FROM bookings WHERE id = ${bookingId}`);
    await logAudit(adminUserId, "delete_unpaid_booking", {
      bookingId, publicCode: b.public_code, status: b.status, name: b.name, email: b.email, phone: b.phone,
      amountPaise: b.amount_paise, seatCount: b.seat_count, createdAt: new Date(b.created_at).toISOString(),
    }, tx);
    return { publicCode: b.public_code };
  });
}
