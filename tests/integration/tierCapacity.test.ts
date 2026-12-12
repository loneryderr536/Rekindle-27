import { eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { adminUsers, auditLog, seats } from "@/db/schema";
import { addTierSeats, setTierCapacity, tierSeatCounts } from "@/server/admin/tiers";
import { seedVenue } from "../helpers/db";

async function admin() {
  const [u] = await db.insert(adminUsers).values({ email: "boss@example.com", role: "admin", passwordHash: "x" }).returning();
  return u.id;
}

const onSale = async (tierId: string) => (await tierSeatCounts())[tierId]?.onSale ?? 0;

test("raising a tier's seats reopens its blocked seats first, then adds new ones", async () => {
  const { tiers, seats: all } = await seedVenue({ seatsPerTier: 10 });
  const gold = tiers[0];
  const goldSeats = all.filter((s) => s.tierId === gold.id);
  await db.update(seats).set({ status: "blocked" }).where(eq(seats.id, goldSeats[9].id));
  const me = await admin();

  const r = await setTierCapacity({ id: gold.id, seats: 14 }, me);
  expect(r).toMatchObject({ before: 9, after: 14, reopened: 1, added: 4, blocked: 0 });
  expect(await onSale(gold.id)).toBe(14);
  const added = await db.select().from(seats).where(eq(seats.section, "Gold"));
  expect(added.map((s) => s.label).sort()).toEqual(["Gold-X-1", "Gold-X-2", "Gold-X-3", "Gold-X-4"]);

  // A second raise continues the numbering instead of clashing.
  await setTierCapacity({ id: gold.id, seats: 16 }, me);
  expect((await db.select().from(seats).where(eq(seats.section, "Gold"))).length).toBe(6);
  const [log] = await db.select().from(auditLog).where(eq(auditLog.action, "set_tier_capacity")).limit(1);
  expect(log).toBeDefined();
});

test("lowering blocks free seats only, and refuses to go below sold seats", async () => {
  const { tiers, seats: all } = await seedVenue({ seatsPerTier: 10 });
  const silver = tiers[1];
  const silverSeats = all.filter((s) => s.tierId === silver.id);
  // 3 seats sold: mark them sold without a booking for this unit of logic.
  await db.execute(sql`UPDATE seats SET status = 'sold' WHERE id = ANY(${sql.param(silverSeats.slice(0, 3).map((s) => s.id))}::uuid[])`);
  const me = await admin();

  const r = await setTierCapacity({ id: silver.id, seats: 5 }, me);
  expect(r).toMatchObject({ before: 10, after: 5, blocked: 5 });
  expect(await onSale(silver.id)).toBe(5);
  expect((await tierSeatCounts())[silver.id]).toMatchObject({ sold: 3, free: 2 });

  await expect(setTierCapacity({ id: silver.id, seats: 2 }, me)).rejects.toMatchObject({ code: "TIER_SEATS_TAKEN" });
  expect(await onSale(silver.id)).toBe(5);
});

test("same number is a no-op and unknown tier is 404", async () => {
  const { tiers } = await seedVenue({ seatsPerTier: 3 });
  const me = await admin();
  expect(await setTierCapacity({ id: tiers[0].id, seats: 3 }, me)).toMatchObject({ before: 3, after: 3, added: 0 });
  await expect(setTierCapacity({ id: "00000000-0000-4000-8000-000000000000", seats: 3 }, me)).rejects.toMatchObject({ status: 404 });
});

test("addTierSeats adds brand-new seats on sale, leaving blocked seats blocked", async () => {
  const { tiers, seats: all } = await seedVenue({ seatsPerTier: 5 });
  const gold = tiers[0];
  await db.update(seats).set({ status: "blocked" }).where(eq(seats.id, all.find((s) => s.tierId === gold.id)!.id));
  const me = await admin();
  const r = await addTierSeats({ tierId: gold.id, count: 100 }, me);
  expect(r).toEqual({ tierName: "Gold", added: 100, onSale: 104 });
  expect((await tierSeatCounts())[gold.id]).toMatchObject({ onSale: 104, free: 104 });
  await expect(addTierSeats({ tierId: gold.id, count: 0 }, me)).rejects.toThrow();
});
