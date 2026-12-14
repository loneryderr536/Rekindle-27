import { sql } from "drizzle-orm";
import { db } from "@/db/client";

const TABLES = [
  "tiers", "seats", "bookings", "booking_items", "tickets", "discount_codes", "audit_log", "email_outbox",
] as const;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * One consistent, read-only view. The settings go in the BEGIN statement and end with the
 * transaction: a session-level SET would leak to the live site through the shared pooler.
 */
export function readOnlySnapshot<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(work, { isolationLevel: "repeatable read", accessMode: "read only" });
}

/** Every row needed to rebuild the bookings, including ticket tokens. Treat the result as secret. */
export function takeSnapshot(): Promise<Record<string, unknown[]>> {
  return readOnlySnapshot(async (tx) => {
    const copy: Record<string, unknown[]> = {};
    for (const table of TABLES) {
      copy[table] = (await tx.execute(sql`SELECT * FROM ${sql.identifier(table)}`)).rows;
    }
    return copy;
  });
}
