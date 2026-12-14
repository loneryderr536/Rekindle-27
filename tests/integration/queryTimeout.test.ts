import net from "node:net";
import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { closeDb, db, pool } from "@/db/client";
import { isDatabaseDown } from "@/db/isDatabaseDown";
import { tiers } from "@/db/schema";

// A proxy in front of the test database that can freeze: connections stay open but nothing moves.
const real = new URL(process.env.DATABASE_URL!);
let proxy: net.Server;
let sockets: net.Socket[];
let frozen: boolean;

function freeze(on: boolean) {
  frozen = on;
  for (const s of sockets) if (on) s.pause(); else s.resume();
}

beforeEach(async () => {
  sockets = [];
  frozen = false;
  proxy = net.createServer((from) => {
    const to = net.connect(Number(real.port), real.hostname);
    for (const [a, b] of [[from, to], [to, from]]) {
      sockets.push(a);
      a.on("data", (d) => b.write(d));
      a.on("close", () => b.destroy());
      a.on("error", () => b.destroy());
      if (frozen) a.pause();
    }
  });
  await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
  await closeDb();
  const url = new URL(real);
  url.hostname = "127.0.0.1";
  url.port = String((proxy.address() as net.AddressInfo).port);
  vi.stubEnv("DATABASE_URL", url.toString());
  vi.stubEnv("DB_QUERY_TIMEOUT_MS", "200");
  vi.stubEnv("DB_POOL_MAX", "3");
});
afterEach(async () => {
  freeze(false);
  await closeDb();
  proxy.close();
  vi.unstubAllEnvs();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const addTier = (name: string) =>
  db.transaction(async (tx) => {
    await tx.insert(tiers).values({ name, pricePaise: 100, color: "#000000" });
  });
const openTransactions = async () =>
  (await db.execute<{ n: number }>(sql`
    SELECT count(*)::int AS n FROM pg_stat_activity
     WHERE datname = current_database() AND state LIKE 'idle in transaction%'`)).rows[0].n;

test("a frozen database is reported as down instead of waiting for ever, and the site recovers", async () => {
  await Promise.all([1, 2, 3].map(() => db.execute(sql`SELECT pg_sleep(0.05)`))); // three open connections
  freeze(true);
  const results = await Promise.allSettled([1, 2, 3].map(() => db.execute(sql`SELECT 1`)));
  expect(results.map((r) => r.status === "rejected" && isDatabaseDown(r.reason))).toEqual([true, true, true]);
  freeze(false);
  expect((await db.execute(sql`SELECT 1 AS n`)).rows).toEqual([{ n: 1 }]);
});

test("payment transactions caught in a freeze finish normally and leave the pool healthy", async () => {
  await Promise.all([1, 2, 3].map(() => db.execute(sql`SELECT pg_sleep(0.05)`)));
  freeze(true);
  const work = Promise.allSettled(["A", "B", "C"].map(addTier));
  await wait(700); // well past the limit for single statements
  freeze(false);
  expect((await work).map((r) => r.status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
  expect(await openTransactions()).toBe(0);
  expect((await db.select().from(tiers)).map((t) => t.name).sort()).toEqual(["A", "B", "C"]);
  expect(pool.waitingCount).toBe(0);
});

test("a slow step inside a transaction is never cut off half way", async () => {
  await db.transaction(async (tx) => {
    await tx.insert(tiers).values({ name: "Slow", pricePaise: 100, color: "#000000" });
    await tx.execute(sql`SELECT pg_sleep(0.6)`);
  });
  expect((await db.select().from(tiers)).map((t) => t.name)).toEqual(["Slow"]);
  expect(await openTransactions()).toBe(0);
});
