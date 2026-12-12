import { expect, test } from "@playwright/test";
import { signInGuest } from "./helpers";

test("signed-out /my-bookings goes to sign-in and keeps the destination", async ({ page }) => {
  await page.goto("/my-bookings");
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fmy-bookings$/);
});

test("signed-out /register/seats without details goes back to /register, which needs no sign-in", async ({ page }) => {
  await page.goto("/register/seats");
  await expect(page).toHaveURL(/\/register$/);
  await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeEditable();
});

test("signed-in /my-bookings shows whose bookings they are", async ({ page }) => {
  await signInGuest(page, "nobookings.e2e@example.com", "No Bookings");
  await page.goto("/my-bookings");
  await expect(page.getByText("nobookings.e2e@example.com")).toBeVisible();
  await expect(page.getByText("No bookings yet for this email")).toBeVisible();
});
