import { sql } from "drizzle-orm";
import { expect, test, vi } from "vitest";
import { GET as cronCleanup } from "@/app/api/cron/cleanup/route";
import { GET as cronOutbox } from "@/app/api/cron/outbox/route";
import { db } from "@/db/client";
import { jobRuns } from "@/db/schema";
import { recordJobRun, staleJobs } from "@/server/jobs/health";

const call = (route: (r: Request) => Promise<Response>, secret = "test_cron") =>
  route(new Request("http://localhost/api/cron/x", { headers: { "x-cron-secret": secret } }));

test("a job that never ran, or last ran 15 minutes ago, is stale", async () => {
  expect(await staleJobs()).toEqual([{ name: "cleanup", lastOkAt: null }, { name: "outbox", lastOkAt: null }]);
  const t = new Date("2026-12-14T10:00:00Z");
  await recordJobRun("cleanup", new Date(t.getTime() - 60_000));
  await recordJobRun("cleanup", t);
  await recordJobRun("outbox", t);
  expect(await staleJobs(new Date(t.getTime() + 15 * 60_000 - 1000))).toEqual([]);
  expect(await staleJobs(new Date(t.getTime() + 15 * 60_000))).toEqual([
    { name: "cleanup", lastOkAt: t }, { name: "outbox", lastOkAt: t },
  ]);
});

test("both cron routes record a successful run; a wrong secret records nothing", async () => {
  expect((await call(cronCleanup, "wrong")).status).toBe(401);
  expect((await call(cronOutbox, "wrong")).status).toBe(401);
  expect(await db.select().from(jobRuns)).toEqual([]);
  expect((await call(cronCleanup)).status).toBe(200);
  expect((await call(cronOutbox)).status).toBe(200);
  expect((await db.select().from(jobRuns)).map((r) => r.name).sort()).toEqual(["cleanup", "outbox"]);
});

test("a job still succeeds when its run cannot be recorded", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await db.execute(sql`ALTER TABLE job_runs RENAME TO job_runs_away`);
  try {
    const res = await call(cronOutbox);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 0, failed: 0 });
    expect(log).toHaveBeenCalled();
  } finally {
    await db.execute(sql`ALTER TABLE job_runs_away RENAME TO job_runs`);
    log.mockRestore();
  }
});
