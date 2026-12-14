import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, test } from "vitest";
import { POST as retryRoute } from "@/app/api/admin/emails/[id]/retry/route";
import { db } from "@/db/client";
import { adminUsers, auditLog, bookings, emailOutbox } from "@/db/schema";
import { listEmailProblems, retryEmail } from "@/server/admin/emails";
import { createSession, SESSION_COOKIE } from "@/server/auth/session";
import { settleKickedOutbox } from "@/server/email/kickOutbox";
import { setEmailSenderForTests } from "@/server/email/sender";
import { FakeEmailSender } from "../helpers/fakes";
import { paidBooking } from "../helpers/holds";

const ORIGIN = "http://localhost:3000";
const UNKNOWN = "00000000-0000-4000-8000-000000000000";
const DAY = 86_400_000;

let adminId: string;
let sender: FakeEmailSender;
let bookingId: string;
let emailId: string;

beforeEach(async () => {
  sender = new FakeEmailSender();
  setEmailSenderForTests(sender);
  const [u] = await db.insert(adminUsers).values({ email: "boss@example.com", role: "admin", passwordHash: "x" }).returning();
  adminId = u.id;
  bookingId = (await paidBooking(1)).bookingId; // queues its tickets email
  emailId = (await db.select().from(emailOutbox))[0].id;
});
afterEach(async () => {
  await settleKickedOutbox();
  setEmailSenderForTests(null);
});

const setEmail = (v: Partial<typeof emailOutbox.$inferInsert>, id = emailId) =>
  db.update(emailOutbox).set(v).where(eq(emailOutbox.id, id));
const setBooking = (status: typeof bookings.$inferSelect.status) =>
  db.update(bookings).set({ status }).where(eq(bookings.id, bookingId));
const row = async () => (await db.select().from(emailOutbox).where(eq(emailOutbox.id, emailId)))[0];
const fail = () => setEmail({ status: "failed", attempts: 9, lastError: "Gmail: blocked" });

test("lists failed emails and ones that have failed at least once", async () => {
  expect(await listEmailProblems()).toEqual([]); // queued, never tried
  await setEmail({ attempts: 1, lastError: "Gmail: busy" });
  const [second] = await db.insert(emailOutbox)
    .values({ bookingId, kind: "tickets", status: "failed", attempts: 9, lastError: "Gmail: blocked" }).returning();
  const list = await listEmailProblems();
  expect(list.map((p) => [p.id, p.status])).toEqual([[second.id, "failed"], [emailId, "pending"]]);
  expect(list[0]).toMatchObject({ bookingId, guestName: "Asha Rao", kind: "tickets", attempts: 9, error: "Gmail: blocked" });
  expect(list[0].createdAt).toBeInstanceOf(Date);
  expect(list[1].nextAttemptAt).toBeInstanceOf(Date);
});

test("an email being sent for the first time is not a problem yet", async () => {
  await setEmail({ attempts: 1, lastError: null });
  expect(await listEmailProblems()).toEqual([]);
});

test("leaves out problems already solved", async () => {
  await fail();
  await db.insert(emailOutbox).values({ bookingId, kind: "tickets", status: "sent", sentAt: new Date(), createdAt: new Date(Date.now() + 1000) });
  expect(await listEmailProblems()).toEqual([]);
});

test("leaves out emails that no longer apply", async () => {
  await fail();
  const cases = [
    ["tickets", ["paid", "comp"]], ["payment_rejected", ["rejected"]],
    ["cancellation", ["cancelled"]], ["refund_notice", ["refund_due", "refunded"]],
  ] as const;
  for (const [kind, fits] of cases) {
    await setEmail({ kind });
    for (const status of ["paid", "comp", "rejected", "cancelled", "refund_due", "refunded", "verifying"] as const) {
      await setBooking(status);
      expect(await listEmailProblems(), `${kind} / ${status}`).toHaveLength((fits as readonly string[]).includes(status) ? 1 : 0);
    }
  }
});

test("leaves out rows older than 7 days", async () => {
  await fail();
  const created = (await row()).createdAt.getTime();
  expect(await listEmailProblems(new Date(created + 7 * DAY - 1000))).toHaveLength(1);
  expect(await listEmailProblems(new Date(created + 7 * DAY + 1000))).toEqual([]);
});

test("retry makes a failed email due now and audits it", async () => {
  await fail();
  await setEmail({ nextAttemptAt: new Date(Date.now() + DAY) });
  await Promise.allSettled([retryEmail(emailId, adminId), retryEmail(emailId, adminId)]);
  const r = await row();
  expect(r).toMatchObject({ status: "pending", attempts: 0, lastError: null });
  expect(r.nextAttemptAt.getTime()).toBeLessThan(Date.now() + 5000);
  expect(await db.select().from(emailOutbox)).toHaveLength(1);
  const audit = await db.select().from(auditLog).where(eq(auditLog.action, "retry_email"));
  expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({ adminUserId: adminId, details: expect.objectContaining({ bookingId, kind: "tickets" }) });
});

test("retry refuses sent emails, solved ones, ones that no longer apply, and unknown ids", async () => {
  const refused = { code: "NOT_RETRYABLE", status: 409 };
  await setEmail({ status: "sent" });
  await expect(retryEmail(emailId, adminId)).rejects.toMatchObject(refused);
  await fail();
  await setBooking("cancelled");
  await expect(retryEmail(emailId, adminId)).rejects.toMatchObject(refused);
  await setBooking("paid");
  await db.insert(emailOutbox).values({ bookingId, kind: "tickets", status: "sent", createdAt: new Date(Date.now() + 1000) });
  await expect(retryEmail(emailId, adminId)).rejects.toMatchObject(refused);
  await expect(retryEmail(UNKNOWN, adminId)).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });
  expect(await db.select().from(auditLog)).toHaveLength(0);
});

test("route: only a signed-in admin on this site can retry, and the email goes out", async () => {
  await fail();
  const call = (headers: Record<string, string>) =>
    retryRoute(new Request(`${ORIGIN}/api/admin/emails/${emailId}/retry`, { method: "POST", headers }), { params: Promise.resolve({ id: emailId }) });
  const [scanner] = await db.insert(adminUsers).values({ email: "gate@example.com", role: "scanner", passwordHash: "x" }).returning();
  const cookie = async (id: string) => `${SESSION_COOKIE}=${await createSession(id)}`;
  expect((await call({ cookie: await cookie(adminId) })).status).toBe(403);
  expect((await call({ origin: ORIGIN })).status).toBe(401);
  expect((await call({ origin: ORIGIN, cookie: await cookie(scanner.id) })).status).toBe(403);
  expect((await row()).status).toBe("failed");
  const ok = await call({ origin: ORIGIN, cookie: await cookie(adminId) });
  expect(ok.status).toBe(200);
  expect(await ok.json()).toEqual({ ok: true });
  await settleKickedOutbox();
  expect(sender.sent).toHaveLength(1);
  expect((await row()).status).toBe("sent");
});
