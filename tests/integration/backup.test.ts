import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST as approveRoute } from "@/app/api/admin/payments/[id]/approve/route";
import { GET as cronBackup } from "@/app/api/cron/backup/route";
import { POST as submitRoute } from "@/app/api/payments/upi/route";
import { db } from "@/db/client";
import { adminUsers, bookings, jobRuns, tickets } from "@/db/schema";
import { resetEnvForTests } from "@/lib/env";
import { cancelBooking } from "@/server/payments/cancelBooking";
import { approveUpiPayment, submitUpiPayment } from "@/server/payments/upiManual";
import { createSession } from "@/server/auth/session";
import { BACKUP_COLUMNS } from "@/server/backup/bookingRows";
import { settleKickedBackup } from "@/server/backup/kickBackup";
import { syncBackup } from "@/server/backup/syncBackup";
import { settleKickedOutbox } from "@/server/email/kickOutbox";
import { setEmailSenderForTests } from "@/server/email/sender";
import { createHold } from "@/server/holds/createHold";
import { staleJobs } from "@/server/jobs/health";
import { seedVenue } from "../helpers/db";
import { FakeEmailSender } from "../helpers/fakes";
import { guest, guestN, paidBooking } from "../helpers/holds";

const ORIGIN = "http://localhost:3000";
const URL_ = "https://script.google.com/macros/s/test/exec";
const SECRET = "backup-secret-for-tests";

type Body = { secret: string; readAt: number; columns: string[]; rows: string[][] };

/** Stands in for the Google script: keeps the newest row per booking, as docs/backup/Code.gs does. */
function fakeGoogle() {
  const calls: Body[] = [];
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    calls.push(body);
    return Response.json({ ok: true, saved: body.rows.length });
  });
  return { calls, fetch: fetch as unknown as typeof globalThis.fetch, spy: fetch };
}
const asObject = (row: string[]) => Object.fromEntries(BACKUP_COLUMNS.map((c, i) => [c, row[i]]));

function configure(on: boolean) {
  vi.stubEnv("BACKUP_SHEET_URL", on ? URL_ : undefined);
  vi.stubEnv("BACKUP_SHEET_SECRET", on ? SECRET : undefined);
  resetEnvForTests();
}

let adminId: string;
beforeEach(async () => {
  configure(true);
  setEmailSenderForTests(new FakeEmailSender());
  const [u] = await db.insert(adminUsers).values({ email: "boss@example.com", role: "admin", passwordHash: "x" }).returning();
  adminId = u.id;
});
afterEach(async () => {
  await Promise.all([settleKickedOutbox(), settleKickedBackup()]);
  setEmailSenderForTests(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetEnvForTests();
});

test("the first run copies every booking and the next copies only changes", async () => {
  await seedVenue();
  const a = await createHold({ ...guestN(1), seatCount: 2 });
  await createHold({ ...guestN(2), seatCount: 1 });
  const g = fakeGoogle();
  expect(await syncBackup({ fetch: g.fetch })).toEqual({ saved: 2 });
  expect(g.spy.mock.calls[0][0]).toBe(URL_);
  expect(g.calls[0]).toMatchObject({ secret: SECRET, columns: [...BACKUP_COLUMNS] });
  expect(g.calls[0].readAt).toBeGreaterThan(Date.now() - 3_600_000);
  expect(g.calls[0].rows).toHaveLength(2);
  expect(asObject(g.calls[0].rows.find((r) => r[0] === a.publicCode)!)).toMatchObject({
    booking_code: a.publicCode, status: "pending", name: "Guest 1", email: "guest1@example.com", phone: "+919800000001",
    seat_count: "2", amount_inr: (a.amountPaise / 100).toFixed(2), discount_inr: "0.00", utr: "", checked_in: "0 of 2",
  });

  expect(await syncBackup({ fetch: g.fetch })).toEqual({ saved: 0 });
  expect(g.calls).toHaveLength(1); // nothing changed, Google not called

  await submitUpiPayment({ accessToken: a.accessToken, utr: "012345678901" });
  expect(await syncBackup({ fetch: g.fetch })).toEqual({ saved: 1 });
  expect(g.calls[1].rows).toHaveLength(1);
});

test("a status change is copied again and the UTR stays", async () => {
  await seedVenue({ tiers: [{ name: "Silver", pricePaise: 50000 }, { name: "Regular", pricePaise: 30000 }] });
  const h = await createHold({ ...guest, seatCount: 2 });
  const g = fakeGoogle();
  const latest = () => asObject(g.calls.at(-1)!.rows[0]);
  await submitUpiPayment({ accessToken: h.accessToken, utr: "012345678901" });
  await syncBackup({ fetch: g.fetch });
  expect(latest()).toMatchObject({ status: "verifying", utr: "012345678901", paid_at: "" });
  expect(latest().passes).toMatch(/^\d × (Silver|Regular)/);
  expect(latest().utr_submitted_at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
  await approveUpiPayment(h.bookingId, adminId);
  await syncBackup({ fetch: g.fetch });
  expect(latest()).toMatchObject({ status: "paid", utr: "012345678901" });
  expect(latest().paid_at).not.toBe("");
  const [t] = await db.select().from(tickets).where(eq(tickets.bookingId, h.bookingId));
  await db.update(tickets).set({ checkedInAt: new Date() }).where(eq(tickets.id, t.id));
  await syncBackup({ fetch: g.fetch });
  expect(latest().checked_in).toBe("1 of 2");
  await db.update(tickets).set({ checkedInAt: null }).where(eq(tickets.id, t.id)); // scanned tickets cannot be cancelled
  await cancelBooking(h.bookingId, adminId);
  await syncBackup({ fetch: g.fetch });
  expect(latest()).toMatchObject({ status: "cancelled", utr: "012345678901" });
});

test("nothing is marked as saved when Google fails", async () => {
  await paidBooking(1);
  const failures: [string, typeof globalThis.fetch][] = [
    ["network error", async () => { throw new TypeError("fetch failed"); }],
    ["timeout", (_u, init) => new Promise((_, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason)))],
    ["sign-in page", async () => new Response("<html>Sign in</html>", { headers: { "content-type": "text/html" } })],
    ["refusal with status 200", async () => Response.json({ ok: false, error: "Wrong secret" })],
    ["server error", async () => Response.json({ ok: true, saved: 1 }, { status: 500 })],
  ];
  for (const [name, fetch] of failures) {
    await expect(syncBackup({ fetch, timeoutMs: 50 }), name).rejects.toThrow(/Booking backup/);
  }
  const g = fakeGoogle();
  expect(await syncBackup({ fetch: g.fetch })).toEqual({ saved: 1 });
});

test("many bookings go in groups of 200", async () => {
  await db.execute(sql`
    INSERT INTO bookings (public_code, access_token, name, email, phone, status, amount_paise, seat_count, hold_expires_at)
    SELECT 'C' || n, 't' || n, 'G', 'g@example.com', '+919800000000', 'paid', 100, 1, now() FROM generate_series(1, 450) n`);
  const g = fakeGoogle();
  expect(await syncBackup({ fetch: g.fetch })).toEqual({ saved: 450 });
  expect(g.calls.map((c) => c.rows.length)).toEqual([200, 200, 50]);
  expect(await syncBackup({ fetch: g.fetch })).toEqual({ saved: 0 });
});

test.each(["never answers", "fails"])("UTR submission and approval work as usual when Google %s", async (mode) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  const google = vi.fn(async () => {
    if (mode === "never answers") await gate;
    throw new TypeError("fetch failed");
  });
  vi.stubGlobal("fetch", google);
  try {
    await seedVenue();
    const h = await createHold({ ...guest, seatCount: 1 });
    const submit = await submitRoute(new Request(`${ORIGIN}/api/payments/upi`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ accessToken: h.accessToken, utr: "412345678901" }),
    }));
    expect(await submit.json()).toEqual({ status: "verifying", publicCode: h.publicCode, seatsSecured: true });
    const approve = await approveRoute(
      new Request(`${ORIGIN}/api/admin/payments/${h.bookingId}/approve`, {
        method: "POST", headers: { origin: ORIGIN, cookie: `admin_session=${await createSession(adminId)}` },
      }),
      { params: Promise.resolve({ id: h.bookingId }) },
    );
    expect(await approve.json()).toEqual({ ok: true, status: "paid" });
    expect((await db.select().from(bookings).where(eq(bookings.id, h.bookingId)))[0].status).toBe("paid");
    await expect.poll(() => google.mock.calls.length).toBeGreaterThan(0); // the backup really was attempted
  } finally {
    release();
    await settleKickedBackup();
  }
  expect(log).toHaveBeenCalledWith(expect.stringMatching(/Booking backup/));
  expect(JSON.stringify(log.mock.calls)).not.toContain(SECRET);
});

test("no database connection is held while Google is called", async () => {
  await paidBooking(1);
  let open = -1;
  const fetch = async () => {
    const { rows } = await db.execute<{ n: number }>(sql`
      SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE datname = current_database() AND state LIKE 'idle in transaction%'`);
    open = rows[0].n;
    return Response.json({ ok: true, saved: 1 });
  };
  await syncBackup({ fetch });
  expect(open).toBe(0);
});

test("does nothing when the backup is not configured, and is not reported as stopped", async () => {
  await paidBooking(1);
  expect((await staleJobs()).map((j) => j.name)).toEqual(["cleanup", "outbox", "backup"]);
  configure(false);
  const g = fakeGoogle();
  expect(await syncBackup({ fetch: g.fetch })).toEqual({ saved: 0 });
  expect(g.spy).not.toHaveBeenCalled();
  expect((await staleJobs()).map((j) => j.name)).toEqual(["cleanup", "outbox"]);
});

test("only Google's script address is accepted, so bookings cannot go elsewhere by a typing mistake", async () => {
  await paidBooking(1);
  const g = fakeGoogle();
  for (const bad of ["https://example.com/exec", "http://script.google.com/macros/s/x/exec", "not a url"]) {
    vi.stubEnv("BACKUP_SHEET_URL", bad);
    resetEnvForTests();
    await expect(syncBackup({ fetch: g.fetch })).rejects.toThrow(/BACKUP_SHEET_URL/);
  }
  expect(g.spy).not.toHaveBeenCalled();
});

test("names that look like formulas are neutralised; phone numbers are not", async () => {
  await paidBooking(1, { ...guest, name: "=1+1" });
  const g = fakeGoogle();
  await syncBackup({ fetch: g.fetch });
  expect(asObject(g.calls[0].rows[0])).toMatchObject({ name: "'=1+1", phone: "+919876543210" });
});

test("no secrets are copied", async () => {
  const h = await paidBooking(1);
  const [t] = await db.select().from(tickets);
  const g = fakeGoogle();
  await syncBackup({ fetch: g.fetch });
  const sent = JSON.stringify(g.calls);
  expect(sent).not.toContain(h.accessToken);
  expect(sent).not.toContain(t.token);
});

test("cron route: wrong secret sends nothing; success is recorded; a Google failure is a 502", async () => {
  await paidBooking(1);
  const g = fakeGoogle();
  vi.stubGlobal("fetch", g.fetch);
  const call = (secret: string) => cronBackup(new Request("http://localhost/api/cron/backup", { headers: { "x-cron-secret": secret } }));
  expect((await call("wrong")).status).toBe(401);
  expect(g.spy).not.toHaveBeenCalled();

  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async () => { throw new TypeError("fetch failed"); });
  const failed = await call("test_cron");
  expect(failed.status).toBe(502);
  expect((await failed.json()).error.code).toBe("BACKUP_FAILED");
  expect(await db.select().from(jobRuns)).toEqual([]);
  expect(log).toHaveBeenCalled();

  vi.stubGlobal("fetch", g.fetch);
  const ok = await call("test_cron");
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ saved: 1 });
  expect((await db.select().from(jobRuns)).map((r) => r.name)).toEqual(["backup"]);
});
