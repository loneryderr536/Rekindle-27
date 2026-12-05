import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { db } from "@/db/client";
import { adminUsers, bookingItems, bookings, seats, tickets, tiers } from "@/db/schema";
import { createHold } from "@/server/holds/createHold";
import { releaseExpiredHolds } from "@/server/jobs/cleanup";
import { approveUpiPayment, listPaymentQueue, submitUpiPayment } from "@/server/payments/upiManual";
import { scanTicket } from "@/server/scan/scanTicket";
import { listPassOptions } from "@/server/seats/passOptions";
import { setupPasses } from "@/server/seats/setupPasses";
import { seedVenue } from "../helpers/db";
import { guestN } from "../helpers/holds";

const MIN = 60_000;

/** Two passes: Silver ₹500 (3 seats), Regular ₹300 (5 seats). */
async function venue() {
  const v = await seedVenue({
    tiers: [{ name: "Regular", pricePaise: 30000 }, { name: "Silver", pricePaise: 50000 }],
    seatsPerTier: 5,
  });
  const regular = v.tiers.find((t) => t.name === "Regular")!;
  const silver = v.tiers.find((t) => t.name === "Silver")!;
  // Make Silver only 3 seats: block the other two.
  const silverSeats = v.seats.filter((s) => s.tierId === silver.id);
  for (const s of silverSeats.slice(3)) await db.update(seats).set({ status: "blocked" }).where(eq(seats.id, s.id));
  return { regular, silver };
}

async function itemsOf(bookingId: string) {
  return (await db.select().from(bookingItems).where(eq(bookingItems.bookingId, bookingId)))
    .map((i) => `${i.tierName}:${i.pricePaise}`).sort();
}

test("pass options list premium first with seats left", async () => {
  await venue();
  const opts = await listPassOptions();
  expect(opts.map((o) => [o.name, o.pricePaise, o.available])).toEqual([["Silver", 50000, 3], ["Regular", 30000, 5]]);
});

test("a mixed booking holds seats of each pass and prices them separately", async () => {
  const { regular, silver } = await venue();
  const h = await createHold({
    ...guestN(1), seatCount: 3, passes: [{ tierId: silver.id, count: 1 }, { tierId: regular.id, count: 2 }],
  });
  expect(h.amountPaise).toBe(50000 + 2 * 30000);
  expect(await itemsOf(h.bookingId)).toEqual(["Regular:30000", "Regular:30000", "Silver:50000"]);
  expect((await listPassOptions()).map((o) => o.available)).toEqual([2, 3]);
});

test("asking for more of a pass than is left names the pass", async () => {
  const { silver } = await venue();
  await expect(createHold({ ...guestN(1), seatCount: 4, passes: [{ tierId: silver.id, count: 4 }] }))
    .rejects.toMatchObject({ code: "NOT_ENOUGH_SEATS", message: "Only 3 Silver passes are left" });
  await createHold({ ...guestN(2), seatCount: 3, passes: [{ tierId: silver.id, count: 3 }] });
  await expect(createHold({ ...guestN(3), seatCount: 1, passes: [{ tierId: silver.id, count: 1 }] }))
    .rejects.toMatchObject({ code: "NOT_ENOUGH_SEATS", message: "Silver passes are sold out" });
  await expect(createHold({ ...guestN(4), seatCount: 2, passes: [{ tierId: silver.id, count: 1 }] }))
    .rejects.toMatchObject({ code: "VALIDATION" });
});

test("late UPI submission re-takes seats of the same pass; scanner reports the pass", async () => {
  const { regular, silver } = await venue();
  const [admin] = await db.insert(adminUsers).values({ email: "a@example.com", role: "admin", passwordHash: "x" }).returning();
  const t0 = new Date();
  const h = await createHold({
    ...guestN(1), seatCount: 2, holdMinutes: 30, passes: [{ tierId: silver.id, count: 1 }, { tierId: regular.id, count: 1 }],
  }, t0);
  await releaseExpiredHolds(new Date(t0.getTime() + 31 * MIN));
  await submitUpiPayment({ accessToken: h.accessToken, utr: "777788889999" }, new Date(t0.getTime() + 32 * MIN));
  const held = await db.select({ tierId: seats.tierId }).from(seats).where(eq(seats.bookingId, h.bookingId));
  expect(held.map((s) => s.tierId).sort()).toEqual([regular.id, silver.id].sort());
  expect((await listPaymentQueue())[0].passes).toBe("1 × Silver, 1 × Regular");

  await approveUpiPayment(h.bookingId, admin.id);
  const ts = await db.select().from(tickets).where(eq(tickets.bookingId, h.bookingId));
  const results = await Promise.all(ts.map((t) => scanTicket({ token: t.token, adminUserId: admin.id, gate: "Main" })));
  expect(results.map((r) => (r.result === "ok" ? r.tierName : null)).sort()).toEqual(["Regular", "Silver"]);
});

test("setupPasses: front seats become Silver, the rest Regular, unused tiers go; dry run changes nothing", async () => {
  await seedVenue({ tiers: [{ name: "General admission", pricePaise: 50000 }], seatsPerTier: 10 });
  const dry = await setupPasses({ silverSeats: 3, regularSeats: 6, silverPricePaise: 50000, regularPricePaise: 30000 }, { apply: false });
  expect(dry).toMatchObject({ totalSeats: 10, silver: 3, regular: 6, blocked: 1, removedTiers: ["General admission"], applied: false });
  expect((await db.select().from(tiers)).map((t) => t.name)).toEqual(["General admission"]);

  await setupPasses({ silverSeats: 3, regularSeats: 6, silverPricePaise: 50000, regularPricePaise: 30000 }, { apply: true });
  const opts = await listPassOptions();
  expect(opts.map((o) => [o.name, o.pricePaise, o.available])).toEqual([["Silver", 50000, 3], ["Regular", 30000, 6]]);
  // Silver = the three seats nearest the stage (smallest x in this one-row venue).
  const silverRows = await db.select({ number: seats.number }).from(seats)
    .innerJoin(tiers, eq(seats.tierId, tiers.id)).where(eq(tiers.name, "Silver"));
  expect(silverRows.map((r) => r.number).sort()).toEqual([1, 2, 3]);
  // Regular is now the default tier for bookings that name no pass.
  const h = await createHold({ ...guestN(1), seatCount: 1 });
  expect((await db.select().from(bookings).where(eq(bookings.id, h.bookingId)))[0].amountPaise).toBe(30000);
  // Idempotent.
  await setupPasses({ silverSeats: 3, regularSeats: 6, silverPricePaise: 50000, regularPricePaise: 30000 }, { apply: true });
  expect((await db.select().from(tiers)).map((t) => t.name).sort()).toEqual(["Regular", "Silver"]);
});
