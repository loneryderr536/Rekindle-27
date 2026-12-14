import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, test } from "vitest";
import { db } from "@/db/client";
import { adminUsers, bookings, emailOutbox, rateLimits, seats, tickets } from "@/db/schema";
import { POST as approveRoute } from "@/app/api/admin/payments/[id]/approve/route";
import { POST as rejectRoute } from "@/app/api/admin/payments/[id]/reject/route";
import { POST as addSeatsRoute } from "@/app/api/admin/seats/add/route";
import { POST as capacityRoute } from "@/app/api/admin/tiers/capacity/route";
import { POST as upiSubmitRoute } from "@/app/api/payments/upi/route";
import { createSession } from "@/server/auth/session";
import { settleKickedOutbox } from "@/server/email/kickOutbox";
import { setEmailSenderForTests } from "@/server/email/sender";
import { createHold } from "@/server/holds/createHold";
import { fillRateLimit, seedVenue } from "../helpers/db";
import { FakeEmailSender } from "../helpers/fakes";
import { guest, guestN } from "../helpers/holds";

const ORIGIN = "http://localhost:3000";

let adminCookie: string;
let scannerCookie: string;

beforeEach(async () => {
  setEmailSenderForTests(new FakeEmailSender());
  const [admin] = await db
    .insert(adminUsers)
    .values({ email: "upi-admin@example.com", role: "admin", passwordHash: "x" })
    .returning();
  const [scanner] = await db
    .insert(adminUsers)
    .values({ email: "upi-scanner@example.com", role: "scanner", passwordHash: "x" })
    .returning();
  adminCookie = `admin_session=${await createSession(admin.id)}`;
  scannerCookie = `admin_session=${await createSession(scanner.id)}`;
});

afterEach(async () => {
  await settleKickedOutbox();
  setEmailSenderForTests(null);
});

function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("POST /api/payments/upi validates UTR, rejects unknown token, prevents duplicate UTR & double submit", async () => {
  await seedVenue();
  const h1 = await createHold({ seatCount: 2, ...guest });
  const h2 = await createHold({ seatCount: 1, ...guestN(2) });

  // Invalid UTR -> 400
  const badUtr = await upiSubmitRoute(
    postJson("http://localhost/api/payments/upi", { accessToken: h1.accessToken, utr: "12345" }, { "x-forwarded-for": "10.0.0.1" }),
  );
  expect(badUtr.status).toBe(400);

  // Unknown token -> 404
  const notFound = await upiSubmitRoute(
    postJson("http://localhost/api/payments/upi", { accessToken: "missing-token", utr: "412345678901" }, { "x-forwarded-for": "10.0.0.1" }),
  );
  expect(notFound.status).toBe(404);

  // Valid submission -> 200 verifying
  const ok = await upiSubmitRoute(
    postJson("http://localhost/api/payments/upi", { accessToken: h1.accessToken, utr: "4123 4567 8901" }, { "x-forwarded-for": "10.0.0.1" }),
  );
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ status: "verifying", publicCode: h1.publicCode, seatsSecured: true });

  // Resubmitting same booking -> 409 ALREADY_SUBMITTED
  const again = await upiSubmitRoute(
    postJson("http://localhost/api/payments/upi", { accessToken: h1.accessToken, utr: "412345678901" }, { "x-forwarded-for": "10.0.0.1" }),
  );
  expect(again.status).toBe(409);

  // Reusing same UTR on a different booking -> 409 UTR_IN_USE
  const dupUtr = await upiSubmitRoute(
    postJson("http://localhost/api/payments/upi", { accessToken: h2.accessToken, utr: "412345678901" }, { "x-forwarded-for": "10.0.0.1" }),
  );
  expect(dupUtr.status).toBe(409);
});

const submitUtr = (accessToken: string, ip: string) =>
  upiSubmitRoute(postJson("http://localhost/api/payments/upi", { accessToken, utr: "bad" }, { "x-forwarded-for": ip }));

test("40 guests on one connection can all submit a UTR", async () => {
  for (let i = 0; i < 40; i++) expect((await submitUtr(`token-${i}`, "10.0.0.99")).status).toBe(400);
});

test("one booking link is limited to 20 UTR attempts, whatever the connection", async () => {
  for (let i = 0; i < 20; i++) expect((await submitUtr("same-token", `10.0.1.${i}`)).status).toBe(400);
  const limited = await submitUtr("same-token", "10.0.2.1");
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
  expect((await submitUtr("other-token", "10.0.2.1")).status).toBe(400);
  // The token opens the booking, so it must not be readable in the counter table.
  expect(JSON.stringify(await db.select().from(rateLimits))).not.toContain("same-token");
});

test("UTR attempts from one connection stop at 300", async () => {
  await fillRateLimit("upi-submit:ip:10.0.0.98", 299);
  expect((await submitUtr("a", "10.0.0.98")).status).toBe(400);
  const limited = await submitUtr("b", "10.0.0.98");
  expect(limited.status).toBe(429);
  expect(limited.headers.get("retry-after")).toBeTruthy();
});

test("admin payment approve & reject enforce auth, origin, and update seats/tickets/outbox", async () => {
  await seedVenue();
  const h1 = await createHold({ seatCount: 2, ...guest });
  const h2 = await createHold({ seatCount: 1, ...guestN(2) });

  await upiSubmitRoute(postJson("http://localhost/api/payments/upi", { accessToken: h1.accessToken, utr: "512345678901" }));
  await upiSubmitRoute(postJson("http://localhost/api/payments/upi", { accessToken: h2.accessToken, utr: "512345678902" }));

  const ctx1 = { params: Promise.resolve({ id: h1.bookingId }) } as never;
  const ctx2 = { params: Promise.resolve({ id: h2.bookingId }) } as never;

  // Missing origin -> 403
  const noOrigin = await approveRoute(
    new Request(`${ORIGIN}/api/admin/payments/${h1.bookingId}/approve`, { method: "POST", headers: { cookie: adminCookie } }),
    ctx1,
  );
  expect(noOrigin.status).toBe(403);

  // Unauthenticated -> 401
  const unauth = await approveRoute(
    new Request(`${ORIGIN}/api/admin/payments/${h1.bookingId}/approve`, { method: "POST", headers: { origin: ORIGIN } }),
    ctx1,
  );
  expect(unauth.status).toBe(401);

  // Scanner role -> 403
  const forbidden = await approveRoute(
    new Request(`${ORIGIN}/api/admin/payments/${h1.bookingId}/approve`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: scannerCookie },
    }),
    ctx1,
  );
  expect(forbidden.status).toBe(403);

  // Admin approve -> 200 paid, 2 tickets, outbox row
  const approved = await approveRoute(
    new Request(`${ORIGIN}/api/admin/payments/${h1.bookingId}/approve`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: adminCookie },
    }),
    ctx1,
  );
  expect(approved.status).toBe(200);
  expect(await approved.json()).toEqual({ ok: true, status: "paid" });

  const [b1] = await db.select().from(bookings).where(eq(bookings.id, h1.bookingId));
  expect(b1.status).toBe("paid");
  const t1 = await db.select().from(tickets).where(eq(tickets.bookingId, h1.bookingId));
  expect(t1).toHaveLength(2);
  const s1 = await db.select().from(seats).where(eq(seats.bookingId, h1.bookingId));
  expect(s1.every((s) => s.status === "sold")).toBe(true);

  // Reject with short reason -> 400
  const badReject = await rejectRoute(
    postJson(`${ORIGIN}/api/admin/payments/${h2.bookingId}/reject`, { reason: "no" }, { origin: ORIGIN, cookie: adminCookie }),
    ctx2,
  );
  expect(badReject.status).toBe(400);

  // Admin reject -> 200 rejected, seats freed, payment_rejected outbox
  const rejected = await rejectRoute(
    postJson(
      `${ORIGIN}/api/admin/payments/${h2.bookingId}/reject`,
      { reason: "Amount not received in statement" },
      { origin: ORIGIN, cookie: adminCookie },
    ),
    ctx2,
  );
  expect(rejected.status).toBe(200);
  const [b2] = await db.select().from(bookings).where(eq(bookings.id, h2.bookingId));
  expect(b2.status).toBe("rejected");
  const s2 = await db.select().from(seats).where(eq(seats.bookingId, h2.bookingId));
  expect(s2).toHaveLength(0);
  const out2 = await db.select().from(emailOutbox).where(eq(emailOutbox.bookingId, h2.bookingId));
  expect(out2.some((o) => o.kind === "payment_rejected")).toBe(true);
});

test("POST /api/admin/seats/add and /api/admin/tiers/capacity enforce admin auth & update counts", async () => {
  const { tiers: [gold] } = await seedVenue({ seatsPerTier: 4 });

  // Scanner cannot add seats -> 403
  const denied = await addSeatsRoute(
    postJson(`${ORIGIN}/api/admin/seats/add`, { tierId: gold.id, count: 2 }, { origin: ORIGIN, cookie: scannerCookie }),
  );
  expect(denied.status).toBe(403);

  // Admin adds 3 seats -> onSale becomes 7
  const added = await addSeatsRoute(
    postJson(`${ORIGIN}/api/admin/seats/add`, { tierId: gold.id, count: 3 }, { origin: ORIGIN, cookie: adminCookie }),
  );
  expect(added.status).toBe(200);
  expect(await added.json()).toEqual({ tierName: "Gold", added: 3, onSale: 7 });

  // Admin sets capacity to 5 -> 2 seats blocked, 5 on sale
  const cap = await capacityRoute(
    postJson(`${ORIGIN}/api/admin/tiers/capacity`, { id: gold.id, seats: 5 }, { origin: ORIGIN, cookie: adminCookie }),
  );
  expect(cap.status).toBe(200);
  const goldSeats = await db.select().from(seats).where(eq(seats.tierId, gold.id));
  expect(goldSeats.filter((s) => s.status !== "blocked")).toHaveLength(5);
  expect(goldSeats.filter((s) => s.status === "blocked")).toHaveLength(2);
});
