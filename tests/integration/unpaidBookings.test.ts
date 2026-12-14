import { eq } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { DELETE as deleteRoute } from "@/app/api/admin/bookings/[id]/route";
import { db } from "@/db/client";
import { adminUsers, auditLog, bookingBackups, bookingItems, bookings, seats } from "@/db/schema";
import { getDashboard } from "@/server/admin/dashboard";
import { getBookingDetail, searchBookings } from "@/server/admin/bookings";
import { createSession } from "@/server/auth/session";
import { createHold } from "@/server/holds/createHold";
import { submitUpiPayment } from "@/server/payments/upiManual";
import { seedVenue } from "../helpers/db";
import { guest, guestN, holdWithOrder, paidBooking } from "../helpers/holds";

const MIN = 60_000;
const ago = (min: number) => new Date(Date.now() - min * MIN);
const upi = { seatCount: 2, holdMinutes: 30, replaceUnpaidHold: true };

let adminCookie: string;
let scannerCookie: string;

beforeEach(async () => {
  const add = async (email: string, role: "admin" | "scanner") => {
    const [u] = await db.insert(adminUsers).values({ email, role, passwordHash: "x" }).returning();
    return `admin_session=${await createSession(u.id)}`;
  };
  adminCookie = await add("boss@example.com", "admin");
  scannerCookie = await add("gate@example.com", "scanner");
});

const statusOfBooking = async (id: string) =>
  (await db.select({ s: bookings.status }).from(bookings).where(eq(bookings.id, id)))[0]?.s;
const heldBy = async (id: string) => (await db.select().from(seats).where(eq(seats.bookingId, id))).length;
const remove = (id: string, cookie: string | null, origin = "http://localhost:3000") =>
  deleteRoute(
    new Request(`http://localhost:3000/api/admin/bookings/${id}`, { method: "DELETE", headers: { origin, ...(cookie ? { cookie } : {}) } }),
    { params: Promise.resolve({ id }) },
  );

test("a guest who starts again replaces their own unpaid booking", async () => {
  await seedVenue();
  const first = await createHold({ ...guest, ...upi });
  const second = await createHold({ ...guest, name: "Asha R", email: " ASHA@example.com", phone: "98765 43210", ...upi });
  expect(await statusOfBooking(first.bookingId)).toBe("expired");
  expect(await heldBy(first.bookingId)).toBe(0);
  expect(await statusOfBooking(second.bookingId)).toBe("pending");
  expect(await heldBy(second.bookingId)).toBe(2);
});

test("a guest who did pay for the replaced booking can still submit its UTR", async () => {
  await seedVenue();
  const first = await createHold({ ...guest, ...upi });
  await createHold({ ...guest, ...upi });
  expect(await submitUpiPayment({ accessToken: first.accessToken, utr: "412345678901" }))
    .toMatchObject({ status: "verifying", seatsSecured: true });
});

test("only the email or only the mobile matching never replaces someone else's booking", async () => {
  await seedVenue();
  const first = await createHold({ ...guest, ...upi });
  for (const who of [{ ...guestN(1), email: guest.email }, { ...guestN(1), phone: guest.phone }]) {
    await expect(createHold({ ...who, ...upi })).rejects.toMatchObject({ code: "ACTIVE_HOLD_EXISTS" });
  }
  expect(await statusOfBooking(first.bookingId)).toBe("pending");
  expect(await heldBy(first.bookingId)).toBe(2);
});

test("a replacement that cannot get its seats leaves the old booking untouched", async () => {
  await seedVenue({ seatsPerTier: 3 });
  const first = await createHold({ ...guest, ...upi });
  await expect(createHold({ ...guest, ...upi, seatCount: 4 })).rejects.toMatchObject({ code: "NOT_ENOUGH_SEATS" });
  expect(await statusOfBooking(first.bookingId)).toBe("pending");
  expect(await heldBy(first.bookingId)).toBe(2);
});

test("a booking being verified is not replaced, and parallel attempts leave one active booking", async () => {
  await seedVenue();
  const paid = await createHold({ ...guest, ...upi });
  await submitUpiPayment({ accessToken: paid.accessToken, utr: "412345678901" });
  await Promise.all(Array.from({ length: 5 }, () => createHold({ ...guest, ...upi, seatCount: 1 })));
  const all = await db.select().from(bookings);
  expect(await statusOfBooking(paid.bookingId)).toBe("verifying");
  expect(all.filter((b) => b.status === "pending")).toHaveLength(1);
  expect((await db.select().from(seats).where(eq(seats.status, "held")))).toHaveLength(3);
});

test("admin deletes an unpaid booking: seats go back on sale and the audit log keeps the details", async () => {
  await seedVenue();
  const h = await createHold({ ...guest, ...upi });
  await db.insert(bookingBackups).values({ bookingId: h.bookingId, rowHash: "x", backedUpAt: new Date() });
  const res = await remove(h.bookingId, adminCookie);
  expect(res.status).toBe(200);
  expect(await statusOfBooking(h.bookingId)).toBeUndefined();
  expect(await db.select().from(bookingItems)).toHaveLength(0);
  expect(await db.select().from(seats).where(eq(seats.status, "held"))).toHaveLength(0);
  const [log] = await db.select().from(auditLog);
  expect(log).toMatchObject({ action: "delete_unpaid_booking", details: { publicCode: h.publicCode, email: guest.email, phone: guest.phone } });
  expect((await remove(h.bookingId, adminCookie)).status).toBe(404);
});

test("deleting a lapsed booking leaves seats someone else has since taken", async () => {
  await seedVenue({ seatsPerTier: 2 });
  const old = await createHold({ ...guest, ...upi }, ago(60));
  const next = await createHold({ ...guestN(1), ...upi });
  expect((await remove(old.bookingId, adminCookie)).status).toBe(200);
  expect(await heldBy(next.bookingId)).toBe(2);
});

test("bookings with money behind them cannot be deleted, nor can anyone but an admin delete", async () => {
  const paid = await paidBooking(1);
  const verifying = await createHold({ ...guestN(1), ...upi });
  await submitUpiPayment({ accessToken: verifying.accessToken, utr: "412345678901" });
  const [free] = await db.select().from(seats).where(eq(seats.status, "available")).limit(1);
  const razorpay = await holdWithOrder([free.id], guestN(2));
  for (const id of [paid.bookingId, verifying.bookingId, razorpay.bookingId]) {
    const res = await remove(id, adminCookie);
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("NOT_DELETABLE");
  }
  const open = await createHold({ ...guestN(3), ...upi, seatCount: 1 });
  expect((await remove(open.bookingId, null)).status).toBe(401);
  expect((await remove(open.bookingId, scannerCookie)).status).toBe(403);
  expect((await remove(open.bookingId, adminCookie, "https://evil.example")).status).toBe(403);
  expect(await statusOfBooking(open.bookingId)).toBe("pending");
});

test("search shows lapsed holds as expired and marks a guest's earlier attempts", async () => {
  await seedVenue();
  const oldest = await createHold({ ...guest, ...upi }, ago(120));
  const older = await createHold({ ...guest, ...upi }, ago(60));
  const latest = await createHold({ ...guest, ...upi });
  for (const [h, min] of [[oldest, 120], [older, 60]] as const) {
    await db.update(bookings).set({ createdAt: ago(min) }).where(eq(bookings.id, h.bookingId));
  }
  expect((await searchBookings(guest.phone)).map((b) => [b.id, b.status, b.olderAttempt, b.deletable])).toEqual([
    [latest.bookingId, "pending", false, true],
    [older.bookingId, "expired", true, true],
    [oldest.bookingId, "expired", true, true],
  ]);
  // Looking up an old attempt by its own code always shows it.
  expect((await searchBookings(oldest.publicCode))[0]).toMatchObject({ id: oldest.bookingId, olderAttempt: false });
  expect(await getBookingDetail(oldest.bookingId)).toMatchObject({ status: "expired", deletable: true });
  expect((await getDashboard()).recent.map((b) => b.id)).toEqual([latest.bookingId]);
});
