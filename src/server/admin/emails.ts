import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { AppError } from "@/lib/errors";
import { logAudit } from "@/server/admin/audit";

export type EmailProblem = {
  id: string; bookingId: string; publicCode: string; guestName: string; kind: string;
  status: "pending" | "failed"; attempts: number; error: string | null; nextAttemptAt: Date; createdAt: Date;
};

const SHOW_DAYS = 7;

/** For `email_outbox e` joined to `bookings b`: it failed at least once, still applies, and no later copy arrived. */
const IS_PROBLEM = sql`
  (e.status = 'failed' OR (e.status = 'pending' AND e.last_error IS NOT NULL))
  AND CASE e.kind::text
        WHEN 'tickets' THEN b.status IN ('paid', 'comp')
        WHEN 'payment_rejected' THEN b.status = 'rejected'
        WHEN 'cancellation' THEN b.status = 'cancelled'
        WHEN 'refund_notice' THEN b.status IN ('refund_due', 'refunded')
        WHEN 'admin_payment_review' THEN b.status = 'verifying'
        ELSE false
      END
  AND NOT EXISTS (
    SELECT 1 FROM email_outbox later
     WHERE later.booking_id = e.booking_id AND later.kind = e.kind
       AND later.status = 'sent' AND later.created_at > e.created_at)`;

/** Emails from the last 7 days that an admin may need to act on; those that gave up come first. */
export async function listEmailProblems(now: Date = new Date()): Promise<EmailProblem[]> {
  const since = new Date(now.getTime() - SHOW_DAYS * 86_400_000);
  const { rows } = await db.execute<{
    id: string; booking_id: string; public_code: string; name: string; kind: string; status: "pending" | "failed";
    attempts: number; last_error: string | null; next_attempt_at: string; created_at: string;
  }>(sql`
    SELECT e.id, e.booking_id, b.public_code, b.name, e.kind, e.status, e.attempts, e.last_error, e.next_attempt_at, e.created_at
      FROM email_outbox e JOIN bookings b ON b.id = e.booking_id
     WHERE e.created_at > ${since} AND ${IS_PROBLEM}
     ORDER BY (e.status = 'failed') DESC, e.created_at DESC, e.id`);
  return rows.map((r) => ({
    id: r.id, bookingId: r.booking_id, publicCode: r.public_code, guestName: r.name, kind: r.kind,
    status: r.status, attempts: r.attempts, error: r.last_error,
    nextAttemptAt: new Date(r.next_attempt_at), createdAt: new Date(r.created_at),
  }));
}

/** Makes a failed email due now, with a fresh set of tries. */
export async function retryEmail(id: string, adminUserId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const { rows } = await tx.execute<{ booking_id: string; public_code: string; kind: string; ok: boolean }>(sql`
      SELECT e.booking_id, b.public_code, e.kind, (${IS_PROBLEM}) AS ok
        FROM email_outbox e JOIN bookings b ON b.id = e.booking_id
       WHERE e.id = ${id} FOR UPDATE OF e`);
    const e = rows[0];
    if (!e) throw new AppError("NOT_FOUND", "Email not found", 404);
    if (!e.ok) {
      throw new AppError("NOT_RETRYABLE", "This email was already sent, is already queued, or no longer applies. Reload the page.", 409);
    }
    await tx.execute(sql`
      UPDATE email_outbox SET status = 'pending', attempts = 0, last_error = NULL, next_attempt_at = now() WHERE id = ${id}`);
    await logAudit(adminUserId, "retry_email", { bookingId: e.booking_id, publicCode: e.public_code, kind: e.kind }, tx);
  });
}
