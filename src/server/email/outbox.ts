import { sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { env } from "@/lib/env";
import { getEmailSender } from "@/server/email/sender";
import { adminPaymentEmail, cancellationEmail, paymentRejectedEmail, refundNoticeEmail, ticketCid, ticketsEmail } from "@/server/email/templates";
import { loadBookingWithTickets } from "@/server/tickets/loadBooking";
import { qrPng } from "@/server/tickets/qr";
import { qrPayload } from "@/server/tickets/tokens";

/** Waits after each failed try. Together about 46 hours, so a one-day Gmail block does not lose an email. */
export const RETRY_MINUTES = [1, 5, 15, 60, 180, 360, 720, 1440];
export const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;

/** A sender owns the row for this long. If it stops half way, the email is due again afterwards. */
const CLAIM_MINUTES = 5;
/** The external scheduler gives up after about 30 seconds, so start nothing new after this. */
const BUDGET_MS = 20_000;

type Kind = "tickets" | "refund_notice" | "cancellation" | "payment_rejected" | "admin_payment_review";
type Row = { id: string; booking_id: string; kind: Kind; attempts: number };

/** The email to send, or null if the booking changed and the email no longer applies. */
async function buildMessage(row: Row) {
  const b = await loadBookingWithTickets(row.booking_id);
  if (!b) throw new Error(`Booking ${row.booking_id} not found`);
  if (row.kind === "admin_payment_review") {
    // Already approved or rejected, or the setting was removed: nothing left to tell staff.
    if (b.status !== "verifying" || !env.ADMIN_NOTIFY_EMAIL) return null;
    return { to: env.ADMIN_NOTIFY_EMAIL, ...adminPaymentEmail(b) };
  }
  if (row.kind === "tickets" && b.status !== "paid" && b.status !== "comp") return null;
  if (row.kind === "refund_notice") return { to: b.email, ...refundNoticeEmail(b) };
  if (row.kind === "cancellation") return { to: b.email, ...cancellationEmail(b) };
  if (row.kind === "payment_rejected") return { to: b.email, ...paymentRejectedEmail(b) };
  if (row.kind !== "tickets") throw new Error(`Unknown email kind ${String(row.kind)}`);
  const attachments = await Promise.all(
    b.tickets
      .filter((t) => t.token !== null)
      .map(async (t) => ({
        filename: `ticket-${t.seatLabel}.png`,
        content: await qrPng(qrPayload(t.token!)),
        contentId: ticketCid(t.seatLabel),
      })),
  );
  return { to: b.email, ...ticketsEmail(b), attachments };
}

/**
 * Takes the next due email in one short statement, so no transaction or connection is held while it is
 * sent. Moving `next_attempt_at` forward hides it from other workers until the claim runs out.
 */
async function claimNext(now: SQL): Promise<Row | undefined> {
  const { rows } = await db.execute<Row>(sql`
    UPDATE email_outbox
       SET attempts = attempts + 1, next_attempt_at = ${now} + make_interval(mins => ${CLAIM_MINUTES})
     WHERE id = (SELECT id FROM email_outbox
                  WHERE status = 'pending' AND next_attempt_at <= ${now}
                  ORDER BY next_attempt_at, created_at, id
                  LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id, booking_id, kind, attempts`);
  return rows[0];
}

/** Records a result only while this worker's claim is the latest, so a slow old try cannot undo a newer one. */
async function record(row: Row, set: SQL): Promise<void> {
  await db.execute(sql`
    UPDATE email_outbox SET ${set}
     WHERE id = ${row.id} AND status = 'pending' AND attempts = ${row.attempts}`);
}

/**
 * Sends up to `limit` due emails, one at a time. If the server stops after the provider accepts an email
 * but before that is recorded, the guest may get it twice, which is better than never.
 */
export async function processOutbox(
  limit = 20,
  opts: { now?: () => Date; budgetMs?: number } = {},
): Promise<{ sent: number; failed: number }> {
  const budgetMs = opts.budgetMs ?? BUDGET_MS;
  const startedAt = Date.now();
  // The database's clock decides what is due, so a server clock that runs behind cannot skip a new email.
  const nowSql = () => (opts.now ? sql`${opts.now()}::timestamptz` : sql`now()`);
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < limit && Date.now() - startedAt < budgetMs; i++) {
    const row = await claimNext(nowSql());
    if (!row) break;
    try {
      const message = await buildMessage(row);
      if (!message) {
        await record(row, sql`status = 'failed', last_error = ${row.kind === "admin_payment_review" ? "No longer waiting for verification" : "Booking is no longer confirmed"}`);
        continue;
      }
      // One key per outbox row: a provider that supports it drops a repeat of an unrecorded success.
      // An admin resend inserts a new row, so it does send again.
      await getEmailSender().send({ ...message, idempotencyKey: `outbox-${row.id}` });
    } catch (e) {
      const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      const wait = RETRY_MINUTES[row.attempts - 1];
      await record(row, wait === undefined
        ? sql`status = 'failed', last_error = ${error}`
        : sql`last_error = ${error}, next_attempt_at = ${nowSql()} + make_interval(mins => ${wait})`);
      failed += 1;
      continue;
    }
    await record(row, sql`status = 'sent', sent_at = now()`);
    sent += 1;
  }
  return { sent, failed };
}
