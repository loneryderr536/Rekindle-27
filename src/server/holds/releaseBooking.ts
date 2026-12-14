import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import type { Tx } from "@/server/tickets/tokens";

/**
 * Frees the held seats of a pending booking and marks it expired. Locks the booking row first, then
 * its seats in id order (the lock order confirmBooking and cleanup use). A booking that is no longer
 * pending once locked (e.g. the guest just submitted a UTR) is left alone.
 */
export async function releaseBooking(bookingId: string): Promise<boolean> {
  return db.transaction((tx) => releaseBookingIn(tx, bookingId));
}

/** releaseBooking as part of the caller's transaction. */
export async function releaseBookingIn(tx: Tx, bookingId: string): Promise<boolean> {
  const { rows } = await tx.execute<{ status: string }>(sql`
    SELECT status FROM bookings WHERE id = ${bookingId} FOR UPDATE`);
  if (rows[0]?.status !== "pending") return false;
  await tx.execute(sql`
    SELECT id FROM seats WHERE booking_id = ${bookingId} AND status = 'held' ORDER BY id FOR UPDATE`);
  await tx.execute(sql`
    UPDATE seats
       SET status = 'available', booking_id = NULL, held_until = NULL
     WHERE booking_id = ${bookingId} AND status = 'held'`);
  await tx.execute(sql`UPDATE bookings SET status = 'expired' WHERE id = ${bookingId} AND status = 'pending'`);
  return true;
}
