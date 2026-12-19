import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { POST as upiSubmitRoute } from "@/app/api/payments/upi/route";
import { db } from "@/db/client";
import { adminUsers, bookings, emailOutbox } from "@/db/schema";
import { resetEnvForTests } from "@/lib/env";
import { listEmailProblems } from "@/server/admin/emails";
import { settleKickedOutbox } from "@/server/email/kickOutbox";
import { processOutbox } from "@/server/email/outbox";
import { setEmailSenderForTests } from "@/server/email/sender";
import { createHold } from "@/server/holds/createHold";
import { approveUpiPayment, rejectUpiPayment, submitUpiPayment } from "@/server/payments/upiManual";
import { seedVenue } from "../helpers/db";
import { FakeEmailSender } from "../helpers/fakes";
import { guestN } from "../helpers/holds";

const STAFF = "staff@example.com";
const UTR = "412345678901";
let sender: FakeEmailSender;

function setNotify(to: string | undefined) {
  vi.stubEnv("ADMIN_NOTIFY_EMAIL", to);
  resetEnvForTests();
}

beforeEach(async () => {
  sender = new FakeEmailSender();
  setEmailSenderForTests(sender);
  setNotify(STAFF);
  await seedVenue();
});
afterEach(async () => {
  await settleKickedOutbox();
  setEmailSenderForTests(null);
  vi.unstubAllEnvs();
  resetEnvForTests();
});

const hold = () => createHold({ ...guestN(1), seatCount: 2, holdMinutes: 30 });
const emails = (id: string) => db.select().from(emailOutbox).where(eq(emailOutbox.bookingId, id));
const submit = (accessToken: string, utr = UTR) =>
  upiSubmitRoute(new Request("http://localhost/api/payments/upi", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ accessToken, utr }),
  }));

test("submitting a payment emails staff, not the guest, with the details and the dashboard link", async () => {
  const h = await hold();
  expect((await submit(h.accessToken)).status).toBe(200);
  await settleKickedOutbox();
  expect(sender.sent.map((m) => m.to)).toEqual([STAFF]);
  expect(sender.sent[0].subject).toContain(h.publicCode);
  for (const s of [UTR, "guest1@example.com", "http://localhost:3000/admin/payments"]) expect(sender.sent[0].html).toContain(s);
  expect(sender.sent[0].html).not.toContain(h.accessToken);
});

test("a refused or repeated submission sends nothing more", async () => {
  const h = await hold();
  expect((await submit(h.accessToken, "123")).status).toBe(400);
  expect((await submit(h.accessToken)).status).toBe(200);
  expect((await submit(h.accessToken)).status).toBe(409);
  await settleKickedOutbox();
  expect(sender.sent).toHaveLength(1);
});

test("off when no staff address is set", async () => {
  setNotify(undefined);
  const h = await hold();
  expect((await submit(h.accessToken)).status).toBe(200);
  expect(await emails(h.bookingId)).toEqual([]);
});

test("a mail failure does not fail the payment, and shows in the admin Emails page", async () => {
  const h = await hold();
  sender.failNext(1);
  expect((await submit(h.accessToken)).status).toBe(200);
  await settleKickedOutbox();
  expect(await listEmailProblems()).toMatchObject([{ kind: "admin_payment_review", publicCode: h.publicCode }]);
});

test("the payment is still accepted when the email cannot even be queued", async () => {
  const h = await hold();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await db.execute(sql`ALTER TABLE email_outbox ADD CONSTRAINT block_admin CHECK (kind::text <> 'admin_payment_review')`);
  try {
    expect(await submitUpiPayment({ accessToken: h.accessToken, utr: UTR })).toMatchObject({ status: "verifying", seatsSecured: true });
  } finally {
    await db.execute(sql`ALTER TABLE email_outbox DROP CONSTRAINT block_admin`);
  }
  expect(log).toHaveBeenCalled();
  log.mockRestore();
  expect((await db.select().from(bookings).where(eq(bookings.id, h.bookingId)))[0]).toMatchObject({ status: "verifying", upiRef: UTR });
  expect(await emails(h.bookingId)).toEqual([]);
});

test.each(["approve", "reject"] as const)("an unsent staff email is dropped after %s", async (decision) => {
  const [u] = await db.insert(adminUsers).values({ email: "boss@example.com", role: "admin", passwordHash: "x" }).returning();
  const h = await hold();
  await submitUpiPayment({ accessToken: h.accessToken, utr: UTR });
  if (decision === "approve") await approveUpiPayment(h.bookingId, u.id);
  else await rejectUpiPayment(h.bookingId, u.id, "No payment with this UTR");
  expect(await processOutbox()).toEqual({ sent: 1, failed: 0 });
  expect(sender.sent.map((m) => m.to)).toEqual(["guest1@example.com"]);
  expect((await emails(h.bookingId)).find((e) => e.kind === "admin_payment_review"))
    .toMatchObject({ status: "failed", lastError: "No longer waiting for verification" });
  expect(await listEmailProblems()).toEqual([]);
});
