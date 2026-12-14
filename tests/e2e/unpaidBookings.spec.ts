import { expect, test } from "@playwright/test";
import { ADMIN, confirmAndPay, login, query, startBooking } from "./helpers";

const who = { name: "Retry Guest", email: "retry.e2e@example.com", phone: "9811122233" };

test("a guest who starts again is not blocked; admin sees one booking and can delete the rest", async ({ browser, baseURL }) => {
  // Two visits without any saved state, as after closing the tab or switching phones.
  for (let visit = 0; visit < 2; visit++) {
    const ctx = await browser.newContext({ baseURL });
    const page = await ctx.newPage();
    await startBooking(page, who, { Silver: 1 });
    await confirmAndPay(page);
    await page.waitForURL(/\/booking\/[^/]+$/);
    await expect(page.getByText(/Seats held for/)).toBeVisible();
    await ctx.close();
  }
  // The first attempt's 30 minutes have also run out by the time the admin looks.
  await query("UPDATE bookings SET hold_expires_at = now() - interval '1 minute' WHERE email = $1 AND status = 'expired'", [who.email]);

  const ctx = await browser.newContext({ baseURL });
  const admin = await ctx.newPage();
  await login(admin, ADMIN, baseURL!);
  await admin.goto(`/admin/bookings?q=${who.phone}`);
  const rows = admin.getByRole("row").filter({ hasText: who.name });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("pending");
  await admin.getByRole("link", { name: "Show 1 older unpaid attempt" }).click();
  await expect(rows).toHaveCount(2);
  if (process.env.SHOT) await admin.screenshot({ path: process.env.SHOT });

  // Delete the old one from the list, then the open one from its own page.
  admin.on("dialog", (d) => void d.accept());
  await rows.filter({ hasText: "expired" }).getByRole("button", { name: /^Delete booking/ }).click();
  await expect(rows).toHaveCount(1);
  await rows.getByRole("link").click();
  // The list has a Delete button too: wait for the booking's own page before using the one there.
  await expect(admin.getByRole("heading", { name: /^Booking / })).toBeVisible();
  await admin.getByRole("button", { name: /^Delete booking/ }).click();
  await admin.waitForURL(/\/admin\/bookings$/);
  expect(await query("SELECT 1 FROM bookings WHERE email = $1", [who.email])).toHaveLength(0);
  await ctx.close();
});
