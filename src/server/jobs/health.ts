import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { jobRuns } from "@/db/schema";
import { backupConfigured } from "@/server/backup/syncBackup";

export type JobName = "cleanup" | "outbox" | "backup";

const STALE_MS = 15 * 60_000;

/** Notes that a job finished. Never throws: the job's own work is already done. */
export async function recordJobRun(name: JobName, now: Date = new Date()): Promise<void> {
  try {
    await db.insert(jobRuns).values({ name, lastOkAt: now })
      .onConflictDoUpdate({ target: jobRuns.name, set: { lastOkAt: sql`excluded.last_ok_at` } });
  } catch (e) {
    console.error(`recordJobRun ${name}: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Jobs with no successful run in the last 15 minutes; `lastOkAt` is null if it never ran. */
export async function staleJobs(now: Date = new Date()): Promise<{ name: JobName; lastOkAt: Date | null }[]> {
  const last = new Map((await db.select().from(jobRuns)).map((r) => [r.name, r.lastOkAt]));
  const jobs: JobName[] = backupConfigured() ? ["cleanup", "outbox", "backup"] : ["cleanup", "outbox"];
  return jobs.map((name) => ({ name, lastOkAt: last.get(name) ?? null }))
    .filter((j) => !j.lastOkAt || now.getTime() - j.lastOkAt.getTime() >= STALE_MS);
}
