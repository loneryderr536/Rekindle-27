import { sql } from "drizzle-orm";
import { readOnlySnapshot, takeSnapshot } from "@/server/backup/snapshot";
import { expectPgError } from "../helpers/db";
import { paidBooking } from "../helpers/holds";

test("a full copy holds every booking with its ticket tokens", async () => {
  const h = await paidBooking(2);
  const copy = await takeSnapshot();
  expect(Object.keys(copy).sort()).toEqual(
    ["audit_log", "booking_items", "bookings", "discount_codes", "email_outbox", "seats", "tickets", "tiers"]);
  expect(copy.bookings).toEqual([expect.objectContaining({ id: h.bookingId, status: "paid" })]);
  expect(copy.tickets).toHaveLength(2);
  expect((copy.tickets[0] as { token: string }).token).toMatch(/.{16,}/);
});

test("nothing can be written while copying", async () => {
  await expectPgError(readOnlySnapshot((tx) => tx.execute(sql`DELETE FROM bookings`)), /read-only transaction/);
});
