import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { closeDb, db } from "@/db/client";
import { isDatabaseDown } from "@/db/isDatabaseDown";
import { tiers } from "@/db/schema";

beforeAll(async () => {
  await closeDb();
  vi.stubEnv("DB_QUERY_TIMEOUT_MS", "300");
});
afterAll(async () => {
  await closeDb();
  vi.unstubAllEnvs();
});

test("a frozen database is reported as down instead of waiting for ever", async () => {
  const e = await db.execute(sql`SELECT pg_sleep(1)`).then(() => null, (err: unknown) => err);
  expect(isDatabaseDown(e)).toBe(true);
  expect((await db.execute(sql`SELECT 1 AS n`)).rows).toEqual([{ n: 1 }]);
});

test("a transaction that runs out of time saves nothing", async () => {
  const work = db.transaction(async (tx) => {
    await tx.insert(tiers).values({ name: "Half", pricePaise: 100, color: "#000000" });
    await tx.execute(sql`SELECT pg_sleep(0.5)`);
  });
  await expect(work).rejects.toThrow();
  await new Promise((r) => setTimeout(r, 400)); // let the database finish the sleep and roll back
  expect(await db.select().from(tiers).where(eq(tiers.name, "Half"))).toEqual([]);
});
