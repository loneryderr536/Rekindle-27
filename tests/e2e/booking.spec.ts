import { expect, test } from "@playwright/test";
import { ADMIN, confirmAndPay, login, query, SCANNER, startBooking } from "./helpers";

const UTR = "412345678901";

test("guest books 2 passes, pays by UPI, admin approves, gate scan green then red", async ({ browser, baseURL }) => {
  const guestCtx = await browser.newContext({ baseURL });
  const page = await guestCtx.newPage();

  await startBooking(page, { name: "Asha Rao", email: "asha.e2e@example.com", phone: "9876543210" }, { Silver: 1, Regular: 1 });
  const order = page.getByRole("list", { name: "Order summary" });
  await expect(order).toContainText("1 × Silver");
  await expect(order).toContainText("1 × Regular");
  await expect(page.getByTestId("checkout-total")).toContainText("800");
  await expect(page.getByText("asha.e2e@example.com")).toBeVisible();
  await confirmAndPay(page);

  // The hold opens the booking page, which takes the payment: QR, then the UTR.
  await page.waitForURL(/\/booking\/[^/]+$/);
  await expect(page.getByText(/Seats held for/)).toBeVisible();
  await expect(page.getByRole("img", { name: /^UPI QR code to pay .*800/ })).toBeVisible();
  const submit = page.getByRole("button", { name: "Submit for verification" });
  await page.getByLabel("UTR / UPI reference number").fill("12345");
  await expect(submit).toBeDisabled();
  await page.getByLabel(/^I have paid/).check();
  await submit.click();
  await expect(page.getByText(/The UTR is the 12-digit number/)).toBeVisible();
  await page.getByLabel("UTR / UPI reference number").fill(UTR);
  await submit.click();
  await expect(page.getByText(/We've received your payment details/)).toBeVisible();
  await expect(page.getByRole("img", { name: /^QR code for / })).toHaveCount(0);

  const [{ public_code: code }] = await query<{ public_code: string }>(
    "SELECT public_code FROM bookings WHERE upi_ref = $1 AND status = 'verifying'",
    [UTR],
  );

  // An admin finds the UTR in the bank statement and approves it.
  const adminCtx = await browser.newContext({ baseURL });
  const admin = await adminCtx.newPage();
  await login(admin, ADMIN, baseURL!);
  await admin.goto("/admin/payments");
  const row = admin.getByRole("listitem").filter({ hasText: code });
  await expect(row).toContainText(UTR);
  admin.once("dialog", (d) => void d.accept());
  await row.getByRole("button", { name: /Received$/ }).first().click();
  await expect(admin.getByRole("row").filter({ hasText: code })).toContainText("Received");
  await adminCtx.close();

  // The guest's page now has one gate QR per person.
  await page.reload();
  await expect(page.getByRole("img", { name: /^QR code for / })).toHaveCount(2);

  // The tickets email is queued (the running app cannot reach a real mail provider; its content is covered by integration tests).
  const outbox = await query<{ kind: string }>(
    `SELECT o.kind FROM email_outbox o JOIN bookings b ON b.id = o.booking_id WHERE b.public_code = $1`,
    [code],
  );
  expect(outbox.map((r) => r.kind)).toEqual(["tickets"]);

  // Gate: manual check-in shows the green screen, and the same ticket scanned again is rejected.
  const gateCtx = await browser.newContext({ baseURL });
  const gate = await gateCtx.newPage();
  await login(gate, SCANNER, baseURL!);
  await gate.goto("/scan");
  await gate.getByLabel("Gate name").fill("Gate A");
  await gate.getByLabel("Booking code or phone").fill(code);
  await gate.getByRole("button", { name: "Search" }).click();
  await gate.getByRole("button", { name: "Check in" }).first().click();
  const flash = gate.getByRole("alert").filter({ hasText: "Valid" });
  await expect(flash).toBeVisible();
  await expect(flash).toHaveClass(/bg-green-700/);
  await expect(flash).toContainText(/Silver|Regular/);
  await expect(flash).toContainText("Asha");

  const [ticket] = await query<{ token: string }>(
    `SELECT t.token FROM tickets t JOIN bookings b ON b.id = t.booking_id
      WHERE b.public_code = $1 AND t.checked_in_at IS NOT NULL`,
    [code],
  );
  const again = await gate.request.post("/api/scan", {
    headers: { origin: new URL(baseURL!).origin },
    data: { payload: `RKT1:${ticket.token}`, gate: "Gate A" },
  });
  expect((await again.json()).result).toBe("already");

  await gateCtx.close();
  await guestCtx.close();
});

test("two browsers race for the last passes: one holds them, the other is told they sold out", async ({ browser, baseURL }) => {
  const ctxA = await browser.newContext({ baseURL });
  const a = await ctxA.newPage();
  const ctxB = await browser.newContext({ baseURL });
  const b = await ctxB.newPage();

  // Both ask for every Regular pass left, and both reach the confirm step while they are still on sale.
  const pricing = (await (await a.request.get("/api/pricing")).json()) as { tiers: { name: string; available: number }[] };
  const left = pricing.tiers.find((t) => t.name === "Regular")!.available;
  expect(left).toBeGreaterThan(0);
  await startBooking(a, { name: "Racer One", email: "racer1.e2e@example.com", phone: "9876543211" }, { Regular: left });
  await startBooking(b, { name: "Racer Two", email: "racer2.e2e@example.com", phone: "9876543212" }, { Regular: left });

  await confirmAndPay(a);
  await expect(a.getByText(/Seats held for/)).toBeVisible();

  await confirmAndPay(b);
  await expect(b.getByText(/Regular passes are sold out/)).toBeVisible();

  const held = await query<{ email: string; n: number }>(
    `SELECT b.email, count(*)::int AS n FROM seats s JOIN bookings b ON b.id = s.booking_id
      WHERE s.status = 'held' AND b.email LIKE 'racer%' GROUP BY b.email`,
  );
  expect(held).toEqual([{ email: "racer1.e2e@example.com", n: left }]);

  await ctxA.close();
  await ctxB.close();
});
