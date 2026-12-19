import { expect, test } from "@playwright/test";
import { ADMIN, login, SCANNER, seatButton } from "./helpers";

test("admin blocks a seat; guests have one fewer pass to buy", async ({ browser, baseURL }) => {
  const adminCtx = await browser.newContext({ baseURL });
  const admin = await adminCtx.newPage();

  await admin.goto("/admin/login");
  await admin.getByLabel("Email").fill(ADMIN.email);
  await admin.getByLabel("Password").fill(ADMIN.password);
  await admin.getByRole("button", { name: "Sign in" }).click();
  await admin.waitForURL(/\/admin$/);

  const pricing = (await (await admin.request.get("/api/pricing")).json()) as { tiers: { name: string; available: number }[] };
  const before = pricing.tiers.find((t) => t.name === "Silver")!.available;

  await admin.goto("/admin/seats");
  await seatButton(admin, "S-A-1", "Silver").click();
  await admin.getByRole("button", { name: "Block", exact: true }).click();
  await expect(admin.getByRole("status").filter({ hasText: "Blocked 1" })).toBeVisible();

  // Guests don't pick seats, so the block shows up as one fewer Silver pass on sale.
  const guestCtx = await browser.newContext({ baseURL });
  const guest = await guestCtx.newPage();
  await guest.goto("/register");
  await expect(guest.getByText(`Only ${before - 1} left`)).toBeVisible();

  await guestCtx.close();
  await adminCtx.close();
});

test("scanner role cannot open /admin", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL });
  const page = await ctx.newPage();
  await login(page, SCANNER, baseURL!);

  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login\?denied=1/);
  await expect(page.getByText("Your account can't open that page.")).toBeVisible();

  const api = await page.request.get("/api/admin/export");
  expect(api.status()).toBe(403);

  await ctx.close();
});

test("the link in the staff payment email opens Payments after signing in", async ({ page }) => {
  await page.goto("/admin/payments");
  await expect(page).toHaveURL(/\/admin\/login\?next=payments$/);
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Password").fill(ADMIN.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin\/payments$/);
  await expect(page.getByRole("heading", { name: "Payment verification" })).toBeVisible();
});
