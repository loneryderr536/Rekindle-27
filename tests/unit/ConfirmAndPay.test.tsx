// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const router = { push: vi.fn(), replace: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

import { ConfirmAndPay, PRICING_RETRY_MS } from "@/components/ConfirmAndPay";

const attendee = { name: "Asha Rao", email: "asha@example.com", phone: "9876543210", participants: 2 };
const priced = () => Response.json({ pricePaise: 30000, tiers: [] });
const fetchMock = vi.fn<() => Promise<Response>>();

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
