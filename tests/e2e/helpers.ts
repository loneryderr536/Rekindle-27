import path from "node:path";
import { config } from "dotenv";
import pg from "pg";
import { expect, type Page } from "@playwright/test";

config({ path: path.resolve(import.meta.dirname, "../../.env.test"), override: true, quiet: true });

export const ADMIN = { email: "admin@example.com", password: "admin-password-123", role: "admin" } as const;
export const SCANNER = { email: "gate@example.com", password: "scanner-password-123", role: "scanner" } as const;

/** A seat on the admin seat map. Seeded by global-setup: Silver S-A-1..6 (Rs 500) and Regular R-A-1..6 (Rs 300). */
export const seatButton = (page: Page, label: string, tier: string, status = "available") =>
  page.getByRole("button", { name: `${label}, ${tier}, ${status}` });

/** Runs one query against booking_test. */
export async function query<T extends object>(sqlText: string, params: unknown[] = []): Promise<T[]> {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    return (await pool.query<T>(sqlText, params)).rows;
  } finally {
    await pool.end();
  }
}

/** Signs the page's context in as a guest through the fake sign-in (GUEST_AUTH=fake), so it carries the guest cookie. */
export async function signInGuest(page: Page, email: string, name?: string): Promise<void> {
  const res = await page.request.post("/api/dev/guest-sign-in", { data: { email, name } });
  if (!res.ok()) throw new Error(`guest sign-in failed for ${email}: ${res.status()}`);
}

/** Step 1 on /register (no sign-in): who is coming and how many of each pass, then on to the confirm step. */
export async function startBooking(
  page: Page,
  who: { name: string; email: string; phone: string },
  passes: { Silver?: number; Regular?: number },
): Promise<void> {
  await page.goto("/register");
  await page.getByLabel("Full name").fill(who.name);
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Mobile number").fill(who.phone);
  // The form starts with one Regular pass: empty both counters, then add what was asked for.
  for (const name of ["Silver", "Regular"] as const) {
    const fewer = page.getByRole("button", { name: `Fewer ${name} passes` });
    while (await fewer.isEnabled()) await fewer.click();
  }
  for (const name of ["Silver", "Regular"] as const) {
    const want = passes[name] ?? 0;
    for (let i = 0; i < want; i++) await page.getByRole("button", { name: `More ${name} passes` }).click();
    await expect(page.getByRole("group", { name: `${name} passes` }).getByRole("status")).toHaveText(String(want));
  }
  await page.getByRole("button", { name: "Continue to payment" }).click();
  await page.waitForURL(/\/register\/seats$/);
}

/** Reserves the seats from the confirm step; in UPI mode a successful hold opens the booking page. */
export async function confirmAndPay(page: Page): Promise<void> {
  await page.getByRole("button", { name: /^Pay / }).click();
}

/** Signs in through the API so the context carries the session cookie. */
export async function login(page: Page, user: { email: string; password: string }, baseURL: string): Promise<void> {
  const res = await page.request.post("/api/admin/login", {
    headers: { origin: new URL(baseURL).origin },
    data: { email: user.email, password: user.password },
  });
  if (!res.ok()) throw new Error(`login failed for ${user.email}: ${res.status()}`);
}
