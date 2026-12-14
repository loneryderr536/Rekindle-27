import { sql } from "drizzle-orm";
import { db } from "@/db/client";

export const CSV_HEADER = "booking_code,status,name,email,phone,ticket,price_inr,paid_at,checked_in_at";

/** Stops a spreadsheet from running guest-typed text as a formula (CSV injection). */
export function neutraliseFormula(value: string): string {
  // A plus followed only by digits (our normalised phones) cannot be a formula.
  const risky = /^[=+\-@\t\r]/.test(value) && !/^\+\d+$/.test(value);
  return risky ? `'${value}` : value;
}

/** Quotes when needed and neutralises spreadsheet formulas. */
export function csvField(value: string): string {
  const safe = neutraliseFormula(value);
  return /[,"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** One row per ticket of paid and comp bookings, numbered within its own booking (general admission: no seats). */
export async function exportCsv(): Promise<string> {
  const ist = (col: string) =>
    sql.raw(`to_char(${col} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD"T"HH24:MI:SS') || '+05:30'`);
  const { rows } = await db.execute<{
    public_code: string; status: string; name: string; email: string; phone: string;
    ticket_index: number; ticket_count: number; price_paise: number; paid_at: string | null; checked_in_at: string | null;
  }>(sql`
    SELECT b.public_code, b.status, b.name, b.email, b.phone, bi.price_paise,
           row_number() OVER (PARTITION BY b.id ORDER BY s.label) AS ticket_index,
           count(*) OVER (PARTITION BY b.id) AS ticket_count,
           ${ist("b.paid_at")} AS paid_at, ${ist("t.checked_in_at")} AS checked_in_at
      FROM bookings b
      JOIN booking_items bi ON bi.booking_id = b.id
      JOIN seats s ON s.id = bi.seat_id
      LEFT JOIN tickets t ON t.seat_id = bi.seat_id AND t.booking_id = b.id
     WHERE b.status IN ('paid', 'comp')
     ORDER BY b.public_code, s.label`);
  const lines = rows.map((r) =>
    [
      r.public_code, r.status, r.name, r.email, r.phone, `${r.ticket_index} of ${r.ticket_count}`,
      (r.price_paise / 100).toFixed(2), r.paid_at ?? "", r.checked_in_at ?? "",
    ].map(csvField).join(","),
  );
  return [CSV_HEADER, ...lines].join("\r\n") + "\r\n";
}
