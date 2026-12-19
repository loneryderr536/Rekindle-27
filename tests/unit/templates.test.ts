import { expect, test } from "vitest";
import { adminPaymentEmail, refundNoticeEmail, ticketCid, ticketsEmail } from "@/server/email/templates";
import type { BookingWithTickets } from "@/server/tickets/loadBooking";

const TOKEN = "T".repeat(43);

function booking(over: Partial<BookingWithTickets> = {}): BookingWithTickets {
  return {
    id: "b1", publicCode: "ABC123", accessToken: "acc_token_1", name: "Asha Rao", email: "asha@example.com",
    status: "paid", amountPaise: 230000, refundAmountPaise: null, seatCount: 2, paidAt: null,
    phone: "+919876543210", upiRef: null, paymentSubmittedAt: null, rejectionReason: null,
    holdExpiresAt: new Date("2027-01-01T00:00:00Z"),
    tickets: [
      { seatLabel: "G-A-1", tierName: "Gold", pricePaise: 150000, token: TOKEN },
      { seatLabel: "S-A-1", tierName: "Silver", pricePaise: 80000, token: "U".repeat(43) },
    ],
    ...over,
  };
}

test("ticketsEmail contains booking link and seat labels, no QR token in text", () => {
  const { subject, html } = ticketsEmail(booking());
  expect(subject).toBe("Your tickets – ABC123");
  expect(html).toContain("http://localhost:3000/booking/acc_token_1");
  expect(html).toContain("G-A-1");
  expect(html).toContain("S-A-1");
  expect(html).toContain('<img src="cid:ticket-G-A-1"');
  expect(html).toContain('<img src="cid:ticket-S-A-1"');
  expect(html).toContain("₹2,300.00");
  expect(html).not.toContain(TOKEN);
  expect(html).not.toContain("RKT1");
});

test("ticketsEmail HTML-escapes the guest name", () => {
  const { html } = ticketsEmail(booking({ name: "<script>x</script>" }));
  expect(html).not.toContain("<script>");
  expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
});

test("refundNoticeEmail has subject, escaped name and refund amount", () => {
  const { subject, html } = refundNoticeEmail(
    booking({ name: "<b>Eve</b>", status: "refund_due", refundAmountPaise: 150000 }),
  );
  expect(subject).toBe("Refund for booking ABC123");
  expect(html).toContain("₹1,500.00");
  expect(html).toContain("&lt;b&gt;Eve&lt;/b&gt;");
  expect(html).not.toContain("<b>Eve");
});

test("ticketCid keeps plain labels and encodes anything a mail client could mangle", () => {
  expect(ticketCid("G-A-1")).toBe("ticket-G-A-1");
  expect(ticketCid("Box 1/A")).toBe("ticket-Box_20_1_2f_A");
  expect(ticketCid("A_B")).not.toBe(ticketCid("A B"));
});

test("adminPaymentEmail lists what to check, escapes guest text and links to the Payments page", () => {
  const { subject, html } = adminPaymentEmail(booking({
    name: "<b>Eve</b>", status: "verifying", upiRef: "412356789012", paymentSubmittedAt: new Date("2026-12-19T06:00:00Z"),
  }));
  expect(subject).toBe("Payment to verify – ABC123 – ₹2,300.00");
  for (const text of ["412356789012", "₹2,300.00", "&lt;b&gt;Eve&lt;/b&gt;", "asha@example.com", "+919876543210",
    "1 × Gold, 1 × Silver", "19 Dec", "http://localhost:3000/admin/payments"]) expect(html).toContain(text);
  expect(html).not.toContain("<b>Eve");
  expect(html).not.toContain("acc_token_1");
});
