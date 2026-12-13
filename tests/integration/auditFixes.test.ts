import { inflateSync } from "node:zlib";
import { eq, sql } from "drizzle-orm";
import { beforeEach, expect, test } from "vitest";
import { db } from "@/db/client";
import { adminUsers, auditLog, bookings, seats as seatTable, tickets } from "@/db/schema";
import type { Seat } from "@/db/schema";
import { getBookingDetail } from "@/server/admin/bookings";
import { issueCashSale, issueComp } from "@/server/admin/seats";
import { cancellationEmail, ticketsEmail } from "@/server/email/templates";
import { createHold } from "@/server/holds/createHold";
import { releaseBooking } from "@/server/holds/releaseBooking";
import { cancelBooking } from "@/server/payments/cancelBooking";
import { approveUpiPayment, rejectUpiPayment, submitUpiPayment } from "@/server/payments/upiManual";
import { scanTicket } from "@/server/scan/scanTicket";
import { loadBookingWithTickets } from "@/server/tickets/loadBooking";
import { generateInvoicePdf } from "@/server/tickets/pdf";
import { seedVenue } from "../helpers/db";
import { guestN, statusOf } from "../helpers/holds";

const buyer = { name: "Door Sale", email: "door@example.com", phone: "9876543210" };
let adminId: string;
let seats: Seat[];

beforeEach(async () => {
  const [u] = await db.insert(adminUsers).values({ email: "boss@example.com", role: "admin", passwordHash: "x" }).returning();
  adminId = u.id;
  seats = (await seedVenue()).seats;
});

async function upiBooking(seatIds: string[], utr: string, n = 1) {
  const h = await createHold({ seatIds, ...guestN(n), holdMinutes: 30 });
  await submitUpiPayment({ accessToken: h.accessToken, utr });
  return h;
}

/** The text drawn in a pdfkit PDF: inflates each stream and decodes its hex strings. */
function pdfText(pdf: Buffer): string {
  let out = "";
  for (let at = pdf.indexOf("stream\n"); at !== -1; at = pdf.indexOf("stream\n", at + 7)) {
    if (pdf.subarray(at - 3, at).toString() === "end") continue;
    try {
      const body = inflateSync(pdf.subarray(at + 7, pdf.indexOf("endstream", at))).toString("latin1");
      for (const line of body.split("\n")) {
        const hex = [...line.matchAll(/<([0-9a-f]+)>/g)].map((m) => m[1]).join("");
        if (hex) out += Buffer.from(hex, "hex").toString("latin1") + "\n";
      }
    } catch {
      // not a deflated text stream
    }
  }
  return out;
}

test("releasing a hold never frees seats once the guest has submitted a UTR", async () => {
  // cancelHold checks "pending", then releases: the UTR can land between the two steps.
  const h = await upiBooking([seats[0].id], "412345678901");
  await releaseBooking(h.bookingId);
  expect(await statusOf(seats[0].id)).toBe("held");
  const [b] = await db.select().from(bookings).where(eq(bookings.id, h.bookingId));
  expect(b.status).toBe("verifying");
});

test("admin can cancel a cash sale: seats freed, ticket void, refund recorded by hand", async () => {
  const sale = await issueCashSale({ seatIds: [seats[0].id], ...buyer }, adminId);
  const [t] = await db.select().from(tickets).where(eq(tickets.bookingId, sale.bookingId));
  expect((await getBookingDetail(sale.bookingId))!.refundByHand).toBe("cash");

  expect(await cancelBooking(sale.bookingId, adminId)).toBe("cancelled");
  expect(await statusOf(seats[0].id)).toBe("available");
  expect(await scanTicket({ token: t.token, adminUserId: adminId, gate: "A" })).toEqual({ result: "invalid" });
  const [b] = await db.select().from(bookings).where(eq(bookings.id, sale.bookingId));
  expect(b).toMatchObject({ status: "cancelled", refundAmountPaise: sale.amountPaise });
  expect((await db.select().from(auditLog)).map((a) => a.action)).toContain("cancel_cash_sale");
});

test("cancellation email tells a guest who paid by UPI about the refund; a comp guest gets no refund line", async () => {
  const h = await upiBooking([seats[0].id], "412345678901");
  await approveUpiPayment(h.bookingId, adminId);
  expect((await getBookingDetail(h.bookingId))!.refundByHand).toBe("upi");
  await cancelBooking(h.bookingId, adminId);
  const paid = cancellationEmail((await loadBookingWithTickets(h.bookingId))!).html;
  expect(paid).toContain("1,500.00");
  expect(paid).toMatch(/refund/i);

  const comp = await issueComp({ seatIds: [seats[1].id], ...buyer }, adminId);
  await cancelBooking(comp.bookingId, adminId);
  expect(cancellationEmail((await loadBookingWithTickets(comp.bookingId))!).html).not.toMatch(/refund/i);
});

test("tickets email for a complimentary booking does not claim a payment was received", async () => {
  const comp = await issueComp({ seatIds: [seats[0].id], ...buyer }, adminId);
  const { html } = ticketsEmail((await loadBookingWithTickets(comp.bookingId))!);
  expect(html).not.toMatch(/received your payment|Total paid/);
  expect(html).toContain("complimentary");
});

test("receipt names how the booking was really paid", async () => {
  const upi = await upiBooking([seats[0].id], "412345678901");
  await approveUpiPayment(upi.bookingId, adminId);
  const upiText = pdfText((await generateInvoicePdf(upi.accessToken))!);
  expect(upiText).toContain("412345678901");
  expect(upiText).not.toMatch(/cash/i);

  const cash = await issueCashSale({ seatIds: [seats[1].id], ...buyer }, adminId);
  expect(pdfText((await generateInvoicePdf(cash.accessToken))!)).toMatch(/cash/i);

  const comp = await issueComp({ seatIds: [seats[2].id], ...buyer }, adminId);
  const compText = pdfText((await generateInvoicePdf(comp.accessToken))!);
  expect(compText).toMatch(/Complimentary/);
  expect(compText).not.toMatch(/cash/i);
});

test("receipt date is the Indian date, whatever timezone the server runs in", async () => {
  const cash = await issueCashSale({ seatIds: [seats[0].id], ...buyer }, adminId);
  // 20:00 UTC on 31 Dec is 01:30 on 1 Jan in India.
  await db.execute(sql`UPDATE bookings SET created_at = '2026-12-31T20:00:00Z' WHERE id = ${cash.bookingId}`);
  const tz = process.env.TZ;
  process.env.TZ = "UTC";
  try {
    expect(pdfText((await generateInvoicePdf(cash.accessToken))!)).toContain("2027");
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
});

test("two admins approving at once issue one set of tickets and one email", async () => {
  const h = await upiBooking([seats[0].id, seats[1].id], "412345678901");
  const r = await Promise.allSettled([approveUpiPayment(h.bookingId, adminId), approveUpiPayment(h.bookingId, adminId)]);
  expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
  expect(await db.select().from(tickets).where(eq(tickets.bookingId, h.bookingId))).toHaveLength(2);
  const { rows } = await db.execute(sql`SELECT 1 FROM email_outbox WHERE booking_id = ${h.bookingId}`);
  expect(rows).toHaveLength(1);
});

test("approve and reject racing leave one consistent outcome", async () => {
  const h = await upiBooking([seats[0].id], "412345678901");
  const r = await Promise.allSettled([
    approveUpiPayment(h.bookingId, adminId),
    rejectUpiPayment(h.bookingId, adminId, "Not in the bank"),
  ]);
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  const [b] = await db.select().from(bookings).where(eq(bookings.id, h.bookingId));
  const t = await db.select().from(tickets).where(eq(tickets.bookingId, h.bookingId));
  expect([b.status, await statusOf(seats[0].id), t.length]).toEqual(
    b.status === "paid" ? ["paid", "sold", 1] : ["rejected", "available", 0],
  );
});

test("the same UTR sent for two bookings at once is accepted only once", async () => {
  const a = await createHold({ seatIds: [seats[0].id], ...guestN(1) });
  const b = await createHold({ seatIds: [seats[1].id], ...guestN(2) });
  const r = await Promise.allSettled([a, b].map((h) => submitUpiPayment({ accessToken: h.accessToken, utr: "412345678901" })));
  expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  expect(r.find((x) => x.status === "rejected")).toMatchObject({ reason: { code: "UTR_IN_USE" } });
});

test("every table has row level security on, so the public Supabase key can read nothing", async () => {
  const { rows } = await db.execute<{ relname: string }>(sql`
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`);
  expect(rows.map((r) => r.relname)).toEqual([]);
  // The app connects as the table owner, which RLS does not restrict.
  expect((await db.select().from(seatTable)).length).toBe(seats.length);
});
