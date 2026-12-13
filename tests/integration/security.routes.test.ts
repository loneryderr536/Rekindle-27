import { readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, test } from "vitest";
import { db } from "@/db/client";
import { adminUsers } from "@/db/schema";
import { POST as lookup } from "@/app/api/booking/lookup/route";
import { POST as fakePay } from "@/app/api/dev/fake-pay/route";
import { POST as fakeSignIn } from "@/app/api/dev/guest-sign-in/route";
import { GET as pricing } from "@/app/api/pricing/route";
import { GET as search } from "@/app/api/scan/search/route";
import { createSession } from "@/server/auth/session";
import { createHold } from "@/server/holds/createHold";
import { seedVenue } from "../helpers/db";
import { guestN, holdWithOrder } from "../helpers/holds";

const ORIGIN = "http://localhost:3000";
const ID = "00000000-0000-4000-8000-000000000000";
const API = path.resolve(import.meta.dirname, "../../src/app/api");
type Handler = (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>;

/** Every staff route on disk, so one added later without a role check fails here. */
const staffRoutes = ["admin", "scan"].flatMap((area) =>
  (readdirSync(path.join(API, area), { recursive: true }) as string[])
    .filter((f) => path.basename(f) === "route.ts")
    .map((f) => path.join(area, path.dirname(f)).replace(/\/\.$/, "")),
).filter((r) => r !== "admin/login" && r !== "admin/logout").sort();

const cookies: Record<"admin" | "scanner", string> = { admin: "", scanner: "" };

beforeEach(async () => {
  for (const role of ["admin", "scanner"] as const) {
    const [u] = await db.insert(adminUsers).values({ email: `${role}@example.com`, role, passwordHash: "x" }).returning();
    cookies[role] = `admin_session=${await createSession(u.id)}`;
  }
});

function send(fn: Handler, method: string, headers: Record<string, string>) {
  const body = method === "GET" ? undefined : "{}";
  return fn(new Request(`${ORIGIN}/api/x`, { method, headers, body }), { params: Promise.resolve({ id: ID }) });
}

test("finds the staff routes", () => {
  expect(staffRoutes.length).toBeGreaterThanOrEqual(16);
});

describe.each(staffRoutes)("/api/%s", (route) => {
  test("refuses anonymous, wrong-role and cross-site callers", async () => {
    const mod = (await import(path.join(API, route, "route.ts"))) as Record<string, Handler>;
    const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"].filter((m) => typeof mod[m] === "function");
    expect(methods.length).toBeGreaterThan(0);
    for (const m of methods) {
      expect((await send(mod[m], m, { origin: ORIGIN })).status, `${m} anonymous`).toBe(401);
      expect((await send(mod[m], m, { origin: ORIGIN, cookie: "admin_session=forged" })).status, `${m} forged`).toBe(401);
      if (route.startsWith("admin")) {
        expect((await send(mod[m], m, { origin: ORIGIN, cookie: cookies.scanner })).status, `${m} scanner`).toBe(403);
      }
      if (m !== "GET") {
        const evil = await send(mod[m], m, { origin: "https://evil.example", cookie: cookies.admin });
        expect(evil.status, `${m} cross-site`).toBe(403);
      }
    }
  });
});

test("test-only routes do not exist unless the fake modes are on", async () => {
  const req = () => new Request(`${ORIGIN}/x`, { method: "POST", body: JSON.stringify({ email: "a@example.com", orderId: "o", paymentId: "p" }) });
  expect((await fakePay(req())).status).toBe(404);
  expect((await fakeSignIn(req())).status).toBe(404);
});

test("SQL in lookup and search input is treated as plain text", async () => {
  const { seats } = await seedVenue();
  const h = await holdWithOrder([seats[0].id]);
  for (const bad of ["' OR '1'='1", "x' OR 1=1 --", "'; DROP TABLE bookings; --"]) {
    for (const body of [{ publicCode: bad, contact: "asha@example.com" }, { publicCode: h.publicCode, contact: bad }]) {
      const res = await lookup(new Request(`${ORIGIN}/x`, { method: "POST", body: JSON.stringify(body) }));
      expect(res.status).toBe(404);
    }
    const res = await search(new Request(`${ORIGIN}/x?q=${encodeURIComponent(bad)}`, { headers: { cookie: cookies.scanner } }));
    expect(await res.json()).toEqual({ tickets: [] });
  }
});

test("GET /api/pricing lists passes with seats left and leaks nothing else", async () => {
  expect((await pricing()).status).toBe(503); // nothing set up yet
  const { seats, tiers } = await seedVenue({
    tiers: [{ name: "Regular", pricePaise: 30000 }, { name: "Silver", pricePaise: 50000 }], seatsPerTier: 3,
  });
  await createHold({ seatIds: [seats[0].id], ...guestN(1) });
  // A hold that already ran out counts as free again, even before cleanup.
  await createHold({ seatIds: [seats[1].id], ...guestN(2) }, new Date(Date.now() - 3_600_000));
  const res = await pricing();
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toEqual({
    pricePaise: 30000,
    tiers: [
      { tierId: tiers[1].id, name: "Silver", pricePaise: 50000, available: 3 },
      { tierId: tiers[0].id, name: "Regular", pricePaise: 30000, available: 2 },
    ],
  });
});
