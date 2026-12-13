// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { ConfirmAndPay, PRICING_RETRY_MS } from "@/components/ConfirmAndPay";

const attendee = { name: "Asha Rao", email: "asha@example.com", phone: "9876543210", participants: 2 };
const priced = () => Response.json({ pricePaise: 30000, tiers: [] });
const fetchMock = vi.fn<(...a: unknown[]) => Promise<Response>>();

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

test("keeps retrying /api/pricing until it loads, then stops", async () => {
  fetchMock
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(new Response(null, { status: 500 }))
    .mockImplementation(async () => priced());
  render(<ConfirmAndPay attendee={attendee} />);
  await advance(0);
  expect(screen.getByText(/we'll keep trying/)).toBeTruthy();

  await advance(PRICING_RETRY_MS);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/we'll keep trying/)).toBeTruthy();

  await advance(PRICING_RETRY_MS);
  expect(screen.getByTestId("checkout-total").textContent).toContain("600");

  await advance(PRICING_RETRY_MS * 3);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("stops retrying once the page is left", async () => {
  fetchMock.mockRejectedValue(new TypeError("offline"));
  const { unmount } = render(<ConfirmAndPay attendee={attendee} />);
  await advance(0);
  unmount();
  await advance(PRICING_RETRY_MS * 3);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("a dead hold with no saved details goes back to /register instead of an empty page", async () => {
  localStorage.setItem("activeHold", "stale-token");
  router.replace.mockClear();
  fetchMock.mockImplementation(async (...a: unknown[]) =>
    String(a[0]).includes("/api/holds/current") ? new Response("{}", { status: 404 }) : priced());
  render(<ConfirmAndPay attendee={null} />);
  await advance(0);
  expect(router.replace).toHaveBeenCalledWith("/register");
  expect(localStorage.getItem("activeHold")).toBeNull();
});

test("a hold that can't be loaded says so and keeps its token", async () => {
  localStorage.setItem("activeHold", "live-token");
  fetchMock.mockImplementation(async (...a: unknown[]) => {
    if (String(a[0]).includes("/api/holds/current")) throw new TypeError("offline");
    return priced();
  });
  render(<ConfirmAndPay attendee={null} />);
  await advance(0);
  expect(screen.getByRole("alert").textContent).toMatch(/Couldn't load your booking/);
  expect(localStorage.getItem("activeHold")).toBe("live-token");
});
