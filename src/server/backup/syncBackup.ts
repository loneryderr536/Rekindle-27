import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { bookingBackups } from "@/db/schema";
import { env } from "@/lib/env";
import { BACKUP_COLUMNS, type BackupRow, loadChangedRows } from "@/server/backup/bookingRows";

const GROUP = 200;
const TIMEOUT_MS = 10_000;
const GOOGLE = "https://script.google.com/";

/** Off until both settings exist, so the site runs exactly as before without them. */
export function backupConfigured(): boolean {
  return Boolean(env.BACKUP_SHEET_URL?.trim() && env.BACKUP_SHEET_SECRET?.trim());
}

async function send(fetchFn: typeof fetch, timeoutMs: number, readAt: number, rows: BackupRow[]): Promise<void> {
  const url = env.BACKUP_SHEET_URL!.trim();
  if (!url.startsWith(GOOGLE)) throw new Error(`Booking backup: BACKUP_SHEET_URL must start with ${GOOGLE}`);
  let reply: { ok?: unknown; error?: unknown } | null;
  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret: env.BACKUP_SHEET_SECRET!.trim(), readAt, columns: BACKUP_COLUMNS, rows: rows.map((r) => r.values),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`Google answered ${res.status}`);
    reply = (await res.json().catch(() => null)) as typeof reply;
  } catch (e) {
    throw new Error(`Booking backup: ${e instanceof Error ? e.message : String(e)}`);
  }
  // Google answers 200 for script errors and sign-in pages too, so only an explicit ok counts.
  if (reply?.ok !== true) {
    throw new Error(`Booking backup: ${typeof reply?.error === "string" ? reply.error.slice(0, 200) : "unexpected reply from Google"}`);
  }
}

/**
 * Copies new and changed bookings to the Google Sheet. No connection or lock is held while Google is
 * called, and a booking counts as copied only after Google confirms it, so a failure is simply retried.
 */
export async function syncBackup(opts: { fetch?: typeof fetch; timeoutMs?: number } = {}): Promise<{ saved: number }> {
  if (!backupConfigured()) return { saved: 0 };
  const { readAt, rows } = await loadChangedRows();
  for (let i = 0; i < rows.length; i += GROUP) {
    const group = rows.slice(i, i + GROUP);
    await send(opts.fetch ?? globalThis.fetch, opts.timeoutMs ?? TIMEOUT_MS, readAt, group);
    await db.insert(bookingBackups)
      .values(group.map((r) => ({ bookingId: r.bookingId, rowHash: r.hash, backedUpAt: new Date() })))
      .onConflictDoUpdate({
        target: bookingBackups.bookingId,
        set: { rowHash: sql`excluded.row_hash`, backedUpAt: sql`excluded.backed_up_at` },
      });
  }
  return { saved: rows.length };
}
