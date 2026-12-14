import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, test } from "vitest";
import { db } from "@/db/client";
import { bookings, emailOutbox } from "@/db/schema";
import { POST as postLookup } from "@/app/api/booking/lookup/route";
import { MAX_ATTEMPTS, processOutbox, RETRY_MINUTES } from "@/server/email/outbox";
import { setEmailSenderForTests } from "@/server/email/sender";
import { confirmBooking } from "@/server/payments/confirmBooking";
import { getBookingByAccessToken, loadBookingWithTickets } from "@/server/tickets/loadBooking";
import { fillRateLimit, seedVenue } from "../helpers/db";
import { FakeEmailSender } from "../helpers/fakes";
import { guest, holdWithOrder, paidBooking } from "../helpers/holds";

let sender: FakeEmailSender;

beforeEach(() => {
  sender = new FakeEmailSender();
  setEmailSenderForTests(sender);
});
afterEach(() => setEmailSenderForTests(null));

async function outboxRow(bookingId: string) {
  const [r] = await db.select().from(emailOutbox).where(eq(emailOutbox.bookingId, bookingId));
  return r;
}

test("processOutbox sends tickets email with one QR attachment per seat", async () => {
  const h = await paidBooking(2);
  expect(await processOutbox()).toEqual({ sent: 1, failed: 0 });

  expect(sender.sent).toHaveLength(1);
  const m = sender.sent[0];
  expect(m.to).toBe(guest.email);
  expect(m.subject).toMatch(/^Your tickets – /);
  expect(m.attachments).toHaveLength(2);
  for (const a of m.attachments!) {
    expect(a.content.subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    expect(m.html).toContain(`cid:${a.contentId}`);
  }
  const row = await outboxRow(h.bookingId);
  expect(m.idempotencyKey).toBe(`outbox-${row.id}`);
  expect(row.status).toBe("sent");
  expect(row.sentAt).not.toBeNull();
  expect(await processOutbox()).toEqual({ sent: 0, failed: 0 });
  expect(sender.sent).toHaveLength(1);
});

test("failures wait longer each time and only the 9th is final", async () => {
  const h = await paidBooking(1);
  let t = Date.now() + 60_000;
  const now = () => new Date(t);
  sender.failNext(9);
  for (const [i, minutes] of RETRY_MINUTES.entries()) {
    expect(await processOutbox(20, { now })).toEqual({ sent: 0, failed: 1 });
    expect(await outboxRow(h.bookingId)).toMatchObject({ status: "pending", attempts: i + 1 });
    t += minutes * 60_000 - 1000;
    expect(await processOutbox(20, { now })).toEqual({ sent: 0, failed: 0 }); // too early
    t += 1000;
  }
  expect(await processOutbox(20, { now })).toEqual({ sent: 0, failed: 1 });
  expect(await outboxRow(h.bookingId)).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
  expect((await outboxRow(h.bookingId)).lastError).toContain("send failed");
  t += 7 * 86_400_000;
  expect(await processOutbox(20, { now })).toEqual({ sent: 0, failed: 0 });
});

test("no transaction stays open while an email is being sent", async () => {
  await paidBooking(1);
  let open = -1;
  sender.send = async () => {
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND state LIKE 'idle in transaction%'`);
    open = rows[0].n;
  };
  expect(await processOutbox()).toEqual({ sent: 1, failed: 0 });
  expect(open).toBe(0);
});

test("a booking cancelled before its ticket email goes out gets no ticket email", async () => {
  const h = await paidBooking(1);
  await db.update(bookings).set({ status: "cancelled" }).where(eq(bookings.id, h.bookingId));
  expect(await processOutbox()).toEqual({ sent: 0, failed: 0 });
  expect(sender.sent).toHaveLength(0);
  expect(await outboxRow(h.bookingId)).toMatchObject({ status: "failed", lastError: "Booking is no longer confirmed" });
});

test("an email claimed by a server that stopped is sent after 5 minutes", async () => {
  const h = await paidBooking(1);
  const t = Date.now() + 60_000;
  sender.send = () => new Promise(() => {}); // never finishes
  void processOutbox(1, { now: () => new Date(t) });
  await expect.poll(async () => (await outboxRow(h.bookingId)).attempts).toBe(1);
  const fresh = new FakeEmailSender();
  setEmailSenderForTests(fresh);
  expect(await processOutbox(1, { now: () => new Date(t + 4 * 60_000) })).toEqual({ sent: 0, failed: 0 });
  expect(await processOutbox(1, { now: () => new Date(t + 5 * 60_000) })).toEqual({ sent: 1, failed: 0 });
  expect(await outboxRow(h.bookingId)).toMatchObject({ status: "sent" });
});

test("a slow first try that fails late cannot undo a later success", async () => {
  const h = await paidBooking(1);
  const t = Date.now() + 60_000;
  let failFirst!: (e: Error) => void;
  sender.send = () => new Promise((_, reject) => { failFirst = reject; });
  const slow = processOutbox(1, { now: () => new Date(t) });
  await expect.poll(() => typeof failFirst).toBe("function");
  setEmailSenderForTests(new FakeEmailSender());
  expect(await processOutbox(1, { now: () => new Date(t + 5 * 60_000) })).toEqual({ sent: 1, failed: 0 });
  failFirst(new Error("too late"));
  await slow;
  expect(await outboxRow(h.bookingId)).toMatchObject({ status: "sent", lastError: null });
});

test("no new email is started once the time budget is used", async () => {
  const h = await paidBooking(1);
  expect(await processOutbox(20, { budgetMs: 0 })).toEqual({ sent: 0, failed: 0 });
  expect(await outboxRow(h.bookingId)).toMatchObject({ status: "pending", attempts: 0 });
});

test("a failing row does not block later rows, and last_error is truncated", async () => {
  await paidBooking(1);
  const v = await seedVenue({ tiers: [{ name: "Bronze", pricePaise: 50000 }] });
  const h2 = await holdWithOrder([v.seats[0].id], { name: "B", email: "b@example.com", phone: "+919800000002" });
  await confirmBooking({ orderId: h2.orderId, paymentId: "pay_b", amountPaise: h2.amountPaise });
  sender.failNext(1);
  expect(await processOutbox()).toEqual({ sent: 1, failed: 1 });
  expect(sender.sent).toHaveLength(1);
});

test("last_error is truncated to 500 chars", async () => {
  const h = await paidBooking(1);
  sender.send = async () => {
    throw new Error("x".repeat(2000));
  };
  await processOutbox();
  expect((await outboxRow(h.bookingId)).lastError).toHaveLength(500);
});

test("two concurrent processOutbox runs send each email once", async () => {
  await paidBooking(1);
  const v = await seedVenue({ tiers: [{ name: "Bronze", pricePaise: 50000 }] });
  const h2 = await holdWithOrder([v.seats[0].id], { name: "B", email: "b@example.com", phone: "+919800000002" });
  await confirmBooking({ orderId: h2.orderId, paymentId: "pay_b", amountPaise: h2.amountPaise });
  sender.delayMs = 50;
  const [a, b] = await Promise.all([processOutbox(), processOutbox()]);
  expect(a.sent + b.sent).toBe(2);
  expect(sender.sent).toHaveLength(2);
  expect(new Set(sender.sent.map((m) => m.to)).size).toBe(2);
});

test("refund_notice email renders and sends", async () => {
  const h = await paidBooking(1);
  await db.update(bookings).set({ status: "refund_due", refundAmountPaise: h.amountPaise }).where(eq(bookings.id, h.bookingId));
  await db.insert(emailOutbox).values({ bookingId: h.bookingId, kind: "refund_notice" });
  await processOutbox();
  const m = sender.sent.find((x) => x.subject.startsWith("Refund for booking"))!;
  expect(m).toBeDefined();
  expect(m.attachments).toBeUndefined();
  expect(m.to).toBe(guest.email);
});

test("loadBookingWithTickets returns seats ordered by label with tokens; null for unknown", async () => {
  const h = await paidBooking(3);
  const b = (await loadBookingWithTickets(h.bookingId))!;
  expect(b.tickets.map((t) => t.seatLabel)).toEqual(["G-A-1", "G-A-2", "G-A-3"]);
  expect(b.tickets[0]).toMatchObject({ tierName: "Gold", pricePaise: 150000 });
  for (const t of b.tickets) expect(t.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect((await getBookingByAccessToken(b.accessToken))!.id).toBe(h.bookingId);
  expect(await getBookingByAccessToken("nope")).toBeNull();
  expect(await loadBookingWithTickets("00000000-0000-0000-0000-000000000000")).toBeNull();
});

test("loadBookingWithTickets for a pending booking has seats but no tokens", async () => {
  const v = await seedVenue();
  const h = await holdWithOrder([v.seats[0].id]);
  const b = (await loadBookingWithTickets(h.bookingId))!;
  expect(b.status).toBe("pending");
  expect(b.tickets).toEqual([{ seatLabel: "G-A-1", tierName: "Gold", pricePaise: 150000, token: null }]);
});

function lookup(body: unknown, ip = "9.9.9.9") {
  return postLookup(
    new Request("http://localhost/api/booking/lookup", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    }),
  );
}

test("lookup finds booking case-insensitively; wrong email or code → identical 404", async () => {
  const h = await paidBooking(1);
  const b = (await loadBookingWithTickets(h.bookingId))!;
  const ok = await lookup({ publicCode: b.publicCode.toLowerCase(), email: `  ${guest.email.toUpperCase()} ` });
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ accessToken: b.accessToken });

  const badEmail = await lookup({ publicCode: b.publicCode, email: "other@example.com" });
  const badCode = await lookup({ publicCode: "ZZZZZZ", email: guest.email });
  expect(badEmail.status).toBe(404);
  expect(badCode.status).toBe(404);
  expect(await badEmail.json()).toEqual(await badCode.json());
});

const code = (i: number) => `CODE${String(i).padStart(2, "0")}`;

test("40 guests on one connection can all find their bookings", async () => {
  expect((await lookup({ publicCode: "", email: "a@b.c" }, "7.7.7.7")).status).toBe(400);
  for (let i = 0; i < 40; i++) expect((await lookup({ publicCode: code(i), email: "a@b.c" }, "7.7.7.7")).status).toBe(404);
});

test("guessing contacts for one code stops after 10, whatever the connection or letter case", async () => {
  for (let i = 0; i < 10; i++) {
    const publicCode = i % 2 ? "ABC234" : " abc234 ";
    expect((await lookup({ publicCode, contact: `98765432${10 + i}` }, `7.7.1.${i}`)).status).toBe(404);
  }
  const limited = await lookup({ publicCode: "aBc234", contact: "9876543299" }, "7.7.2.1");
  expect(limited.status).toBe(429);
  expect((await limited.json()).error.code).toBe("RATE_LIMITED");
  expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
});

test("lookups from one connection stop at 300", async () => {
  await fillRateLimit("lookup:ip:7.7.7.8", 299);
  expect((await lookup({ publicCode: code(1), email: "a@b.c" }, "7.7.7.8")).status).toBe(404);
  expect((await lookup({ publicCode: code(2), email: "a@b.c" }, "7.7.7.8")).status).toBe(429);
});

test("lookup by mobile number + code works in any common format; wrong number → 404", async () => {
  const h = await paidBooking(1);
  const b = (await loadBookingWithTickets(h.bookingId))!;
  // guest.phone is +919876543210
  for (const contact of ["9876543210", "98765 43210", "+91 98765 43210", "09876543210"]) {
    const res = await lookup({ publicCode: b.publicCode, contact }, `8.8.8.${contact.length}`);
    expect(res.status, contact).toBe(200);
    expect(await res.json()).toEqual({ accessToken: b.accessToken });
  }
  expect((await lookup({ publicCode: b.publicCode, contact: "9876543211" })).status).toBe(404);
  expect((await lookup({ publicCode: b.publicCode, contact: guest.email })).status).toBe(200);
  expect((await lookup({ publicCode: b.publicCode })).status).toBe(400);
});
