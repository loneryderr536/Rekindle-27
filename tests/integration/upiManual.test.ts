import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { db } from "@/db/client";
import { adminUsers, auditLog, bookings, emailOutbox, seats, tickets } from "@/db/schema";
import { createHold } from "@/server/holds/createHold";
import { releaseExpiredHolds } from "@/server/jobs/cleanup";
import { scanTicket } from "@/server/scan/scanTicket";
import {
  approveUpiPayment, countPaymentQueue, listPaymentQueue, listRecentDecisions, rejectUpiPayment, submitUpiPayment,
} from "@/server/payments/upiManual";
import { countHeldSeats } from "@/server/tickets/loadBooking";
import { seedVenue } from "../helpers/db";
import { guestN } from "../helpers/holds";

const MIN = 60_000;

async function admin() {
  const [u] = await db.insert(adminUsers).values({ email: "boss@example.com", role: "admin", passwordHash: "x" }).returning();
  return u.id;
}

async function bookingRow(id: string) {
  const [b] = await db.select().from(bookings).where(eq(bookings.id, id));
  return b;
}

async function seatsOf(bookingId: string) {
  return db.select().from(seats).where(eq(seats.bookingId, bookingId));
}

async function outboxKinds(bookingId: string) {
  return (await db.select().from(emailOutbox).where(eq(emailOutbox.bookingId, bookingId))).map((r) => r.kind);
}

async function upiHold(i: number, seatCount = 2, now = new Date()) {
  return createHold({ ...guestN(i), seatCount, holdMinutes: 30 }, now);
}

test("submit → verifying keeps seats held past the hold, cleanup leaves it alone", async () => {
  await seedVenue();
  const now = new Date();
  const h = await upiHold(1, 2, now);
  const r = await submitUpiPayment({ accessToken: h.accessToken, utr: "4123 4567 8901" }, now);
  expect(r).toEqual({ status: "verifying", publicCode: h.publicCode, seatsSecured: true });

  const b = await bookingRow(h.bookingId);
  expect(b.status).toBe("verifying");
  expect(b.upiRef).toBe("412345678901");
  expect(b.paymentSubmittedAt!.getTime()).toBe(now.getTime());

  // An hour later the 30-minute hold would have run out; cleanup must not touch a verifying booking.
  await releaseExpiredHolds(new Date(now.getTime() + 60 * MIN));
  const held = await seatsOf(h.bookingId);
  expect(held.map((s) => s.status)).toEqual(["held", "held"]);
  expect((await bookingRow(h.bookingId)).status).toBe("verifying");
  expect(await countPaymentQueue()).toBe(1);
  expect((await listPaymentQueue())[0]).toMatchObject({ publicCode: h.publicCode, upiRef: "412345678901", seatsHeld: 2 });
  expect(await countHeldSeats(h.bookingId)).toBe(2);
});

test("submit validates the UTR, refuses double submission and a UTR already used", async () => {
  await seedVenue();
  const a = await upiHold(1, 1);
  const b = await upiHold(2, 1);
  await expect(submitUpiPayment({ accessToken: a.accessToken, utr: "12345" })).rejects.toMatchObject({ code: "INVALID_UTR" });
  await submitUpiPayment({ accessToken: a.accessToken, utr: "111122223333" });
  await expect(submitUpiPayment({ accessToken: a.accessToken, utr: "111122223333" })).rejects.toMatchObject({ code: "ALREADY_SUBMITTED" });
  await expect(submitUpiPayment({ accessToken: b.accessToken, utr: "111122223333" })).rejects.toMatchObject({ code: "UTR_IN_USE" });
  expect((await bookingRow(b.bookingId)).status).toBe("pending");
  await expect(submitUpiPayment({ accessToken: "nope", utr: "111122223334" })).rejects.toMatchObject({ code: "NOT_FOUND" });
});

test("approve: seats sold, scannable tickets issued, tickets email queued, audit logged", async () => {
  await seedVenue();
  const adminId = await admin();
  const h = await upiHold(1, 2);
  await submitUpiPayment({ accessToken: h.accessToken, utr: "555566667777" });
  await approveUpiPayment(h.bookingId, adminId);

  const b = await bookingRow(h.bookingId);
  expect(b.status).toBe("paid");
  expect(b.paidAt).not.toBeNull();
  expect(b.verifiedBy).toBe(adminId);
  expect((await seatsOf(h.bookingId)).map((s) => s.status)).toEqual(["sold", "sold"]);
  const ts = await db.select().from(tickets).where(eq(tickets.bookingId, h.bookingId));
  expect(ts).toHaveLength(2);
  expect(await outboxKinds(h.bookingId)).toEqual(["tickets"]);
  const audit = await db.select().from(auditLog);
  expect(audit.map((a) => a.action)).toEqual(["upi_payment_approved"]);
  expect(await countPaymentQueue()).toBe(0);
  expect((await listRecentDecisions())[0]).toMatchObject({ status: "paid", verifiedBy: "boss@example.com" });

  // The gate scanner accepts the new ticket once, then flags the repeat.
  const first = await scanTicket({ token: ts[0].token, gate: "Main", adminUserId: adminId });
  expect(first.result).toBe("ok");
  const again = await scanTicket({ token: ts[0].token, gate: "Main", adminUserId: adminId });
  expect(again.result).toBe("already");

  await expect(approveUpiPayment(h.bookingId, adminId)).rejects.toMatchObject({ code: "NOT_VERIFYING" });
});

test("reject: seats freed, reason stored, rejection email queued, UTR reusable", async () => {
  await seedVenue();
  const adminId = await admin();
  const h = await upiHold(1, 2);
  await submitUpiPayment({ accessToken: h.accessToken, utr: "999988887777" });
  await expect(rejectUpiPayment(h.bookingId, adminId, " ")).rejects.toMatchObject({ code: "VALIDATION" });
  await rejectUpiPayment(h.bookingId, adminId, "No payment with this UTR");

  const b = await bookingRow(h.bookingId);
  expect(b.status).toBe("rejected");
  expect(b.rejectionReason).toBe("No payment with this UTR");
  expect(b.upiRef).toBe("999988887777");
  expect(await seatsOf(h.bookingId)).toHaveLength(0);
  expect(await outboxKinds(h.bookingId)).toEqual(["payment_rejected"]);
  expect(await db.select().from(tickets)).toHaveLength(0);

  // A rejection by mistake: the guest can book again with the same UTR.
  const again = await upiHold(1, 1);
  await submitUpiPayment({ accessToken: again.accessToken, utr: "999988887777" });
  expect((await bookingRow(again.bookingId)).status).toBe("verifying");
});

test("late submission after cleanup released the seats re-takes free seats", async () => {
  await seedVenue({ tiers: [{ name: "GA", pricePaise: 50000 }], seatsPerTier: 3 });
  const adminId = await admin();
  const t0 = new Date();
  const h = await upiHold(1, 2, t0);
  await releaseExpiredHolds(new Date(t0.getTime() + 31 * MIN));
  expect((await bookingRow(h.bookingId)).status).toBe("expired");

  const r = await submitUpiPayment({ accessToken: h.accessToken, utr: "121212121212" }, new Date(t0.getTime() + 40 * MIN));
  expect(r.seatsSecured).toBe(true);
  expect(await seatsOf(h.bookingId)).toHaveLength(2);
  await approveUpiPayment(h.bookingId, adminId);
  expect(await db.select().from(tickets).where(eq(tickets.bookingId, h.bookingId))).toHaveLength(2);
  expect((await bookingRow(h.bookingId)).amountPaise).toBe(100000);
});

test("late submission with no seats left is still recorded; approve says NO_SEATS", async () => {
  await seedVenue({ tiers: [{ name: "GA", pricePaise: 50000 }], seatsPerTier: 2 });
  const adminId = await admin();
  const t0 = new Date();
  const late = await upiHold(1, 2, t0);
  await releaseExpiredHolds(new Date(t0.getTime() + 31 * MIN));
  await upiHold(2, 2, new Date(t0.getTime() + 32 * MIN)); // someone else takes both seats

  const r = await submitUpiPayment({ accessToken: late.accessToken, utr: "343434343434" }, new Date(t0.getTime() + 33 * MIN));
  expect(r.seatsSecured).toBe(false);
  expect((await bookingRow(late.bookingId)).status).toBe("verifying");
  expect(await countHeldSeats(late.bookingId)).toBe(0);
  await expect(approveUpiPayment(late.bookingId, adminId, new Date(t0.getTime() + 34 * MIN)))
    .rejects.toMatchObject({ code: "NO_SEATS" });
  expect((await bookingRow(late.bookingId)).status).toBe("verifying");
});
