import { after } from "next/server";
import { syncBackup } from "@/server/backup/syncBackup";

const inFlight = new Set<Promise<void>>();

async function run(): Promise<void> {
  try {
    await syncBackup();
  } catch (e) {
    console.error(`kickBackup: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Copies changed bookings to the Google Sheet after the response has gone out, like `kickOutbox`.
 * Never throws and never delays the caller; the scheduled job catches anything missed.
 */
export function kickBackup(): void {
  try {
    after(run);
  } catch {
    const p = run().finally(() => inFlight.delete(p));
    inFlight.add(p);
  }
}

/** Test helper: waits for runs started by the detached fallback, so none outlive a test. */
export async function settleKickedBackup(): Promise<void> {
  await Promise.all([...inFlight]);
}
