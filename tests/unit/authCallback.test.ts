import { beforeEach, expect, test, vi } from "vitest";

const exchange = vi.fn();
vi.mock("@/server/guestAuth/supabaseServer", () => ({
  createSupabaseServer: async () => ({ auth: { exchangeCodeForSession: exchange } }),
}));
import { GET } from "@/app/auth/callback/route";

const ORIGIN = "http://localhost:3000";
const go = async (qs: string) => (await GET(new Request(`${ORIGIN}/auth/callback?${qs}`))).headers.get("location");

beforeEach(() => {
  exchange.mockReset().mockResolvedValue({ error: null });
});

test("a good code signs in and continues to next", async () => {
  expect(await go("code=abc&next=/my-bookings")).toBe(`${ORIGIN}/my-bookings`);
  expect(exchange).toHaveBeenCalledWith("abc");
});

test.each(["https://evil.example", "//evil.example", "/\\evil.example", "/%09/evil.example"])("never redirects off-site: %s", async (next) => {
  const to = await go(`code=abc&next=${next.includes("%") ? next : encodeURIComponent(next)}`);
  expect(new URL(to!).origin).toBe(ORIGIN);
});

test("missing, refused or crashing code goes to sign-in with the error", async () => {
  expect(await go("next=/my-bookings")).toContain("/sign-in?error=google");
  exchange.mockResolvedValue({ error: new Error("bad code") });
  expect(await go("code=x")).toContain("/sign-in?error=google");
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  exchange.mockImplementation(async () => {
    throw new Error("down");
  });
  expect(await go("code=x")).toContain("/sign-in?error=google");
  expect(logged).toHaveBeenCalledWith("auth callback failed", expect.any(Error));
  logged.mockRestore();
});
