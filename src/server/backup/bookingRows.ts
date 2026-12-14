import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { neutraliseFormula } from "@/server/admin/export";

/** The sheet's columns, in order. The first one identifies the booking. */
export const BACKUP_COLUMNS = [
  "booking_code", "status", "name", "email", "phone", "passes", "seat_count", "amount_inr", "discount_code",
  "discount_inr", "utr", "rejection_reason", "refund_inr", "booked_at", "utr_submitted_at", "verified_at", "paid_at", "checked_in",
] as const;

export type BackupRow = { bookingId: string; hash: string; values: string[] };

const ist = (col: string) => sql.raw(`to_char(${col} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI:SS')`);
const inr = (col: string) => sql.raw(`to_char(${col} / 100.0, 'FM9999999990.00')`);

/**
 * Every booking that changed since it was last copied, and when it was read (database clock), so the
 * sheet can ignore an older copy that arrives late. Ticket and access tokens are left out on purpose.
 */
export async function loadChangedRows(): Promise<{ readAt: number; rows: BackupRow[] }> {
  const { rows } = await db.execute<Record<(typeof BACKUP_COLUMNS)[number], string | null> & {
    id: string; row_hash: string | null; read_at: string;
  }>(sql`
    SELECT b.id, k.row_hash, floor(extract(epoch FROM now()) * 1000)::bigint::text AS read_at,
           b.public_code AS booking_code, b.status, b.name, b.email, b.phone, b.seat_count::text,
           (SELECT string_agg(x.n || ' × ' || x.tier_name, ', ' ORDER BY x.price DESC)
              FROM (SELECT tier_name, count(*)::int AS n, max(price_paise) AS price
                      FROM booking_items WHERE booking_id = b.id GROUP BY tier_name) x) AS passes,
           ${inr("b.amount_paise")} AS amount_inr, b.discount_code, ${inr("b.discount_paise")} AS discount_inr,
           b.upi_ref AS utr, b.rejection_reason, ${inr("b.refund_amount_paise")} AS refund_inr,
           ${ist("b.created_at")} AS booked_at, ${ist("b.payment_submitted_at")} AS utr_submitted_at,
           ${ist("b.verified_at")} AS verified_at, ${ist("b.paid_at")} AS paid_at,
           (SELECT count(*) FROM tickets t WHERE t.booking_id = b.id AND t.checked_in_at IS NOT NULL)
             || ' of ' || b.seat_count AS checked_in
      FROM bookings b
      LEFT JOIN booking_backups k ON k.booking_id = b.id
     ORDER BY b.created_at, b.id`);
  const changed = rows
    .map((r) => {
      const values = BACKUP_COLUMNS.map((c) => neutraliseFormula(r[c] ?? ""));
      const hash = createHash("sha256").update(JSON.stringify(values)).digest("hex");
      return { bookingId: r.id, hash, values, saved: r.row_hash };
    })
    .filter((r) => r.hash !== r.saved)
    .map(({ bookingId, hash, values }) => ({ bookingId, hash, values }));
  return { readAt: Number(rows[0]?.read_at ?? 0), rows: changed };
}
