// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const router = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/scan" }));
let onScan: (text: string) => void = () => {};
vi.mock("@/components/QrScanner", () => ({
  QrScanner: ({ onResult }: { onResult: (t: string) => void }) => {
    onScan = onResult;
    return null;
  },
}));

import { CancelBookingButton } from "@/components/CancelBookingButton";
import { FindBookingForm } from "@/components/FindBookingForm";
import { PaymentDecision } from "@/components/PaymentDecision";
import { RetryEmailButton } from "@/components/RetryEmailButton";
import { ScanStation } from "@/components/ScanStation";
import { UpiPayPanel } from "@/components/UpiPayPanel";

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const confirm = vi.fn(() => true);
const err = (code: string, message: string, status = 409) => Response.json({ error: { code, message } }, { status });
const bodyOf = (i = 0) => JSON.parse(String(fetchMock.mock.calls[i][1]?.body));

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  confirm.mockReset().mockReturnValue(true);
  Object.values(router).forEach((f) => f.mockReset());
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("confirm", confirm);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const panel = (holdExpiresAt: string | null = new Date(Date.now() + 600_000).toISOString()) =>
  render(<UpiPayPanel accessToken="tok" publicCode="ABC123" amountPaise={80000} holdExpiresAt={holdExpiresAt} qrDataUrl="data:,amount" bankQrDataUrl="data:,bank" />);

async function fillUtr(utr: string) {
  await userEvent.type(screen.getByLabelText(/^UTR/), utr);
  await userEvent.click(screen.getByRole("checkbox"));
  await userEvent.click(screen.getByRole("button", { name: "Submit for verification" }));
}

test("UPI: the QR and app buttons carry the total; after an app error both switch to no amount", async () => {
  panel();
  const hrefs = () => ["GPay", "PhonePe", "Paytm", "Other UPI app"].map((name) => screen.getByRole("link", { name }).getAttribute("href"));
  const qr = () => screen.getByAltText(/UPI QR code/).getAttribute("src");
  for (const h of hrefs()) expect(h).toMatch(/pa=WL0508540A0040589%40unionbank&.*&am=800\.00&/);
  expect(qr()).toBe("data:,amount");
  await userEvent.click(screen.getByRole("button", { name: /App shows an error/ }));
  for (const h of hrefs()) expect(h).not.toMatch(/&am=/);
  expect(qr()).toBe("data:,bank");
  expect(screen.getByText(/Enter exactly ₹800/)).toBeTruthy();
});

test("UPI: a wrong-length UTR is caught before anything is sent", async () => {
  panel();
  await fillUtr("12345");
  expect(screen.getByRole("alert").textContent).toMatch(/12-digit/);
  expect(fetchMock).not.toHaveBeenCalled();
});

test("UPI: a spaced UTR is sent clean, then the page refreshes and the hold token is dropped", async () => {
  localStorage.setItem("activeHold", "tok");
  fetchMock.mockResolvedValue(Response.json({ status: "verifying" }));
  panel();
  await fillUtr("4123 5678 9012");
  await waitFor(() => expect(router.refresh).toHaveBeenCalled());
  expect(bodyOf()).toEqual({ accessToken: "tok", utr: "412356789012" });
  expect(localStorage.getItem("activeHold")).toBeNull();
});

test("UPI: a refused UTR shows why; submitting twice counts as success", async () => {
  fetchMock.mockResolvedValueOnce(err("UTR_IN_USE", "Already used")).mockResolvedValueOnce(err("ALREADY_SUBMITTED", "x"));
  panel();
  await fillUtr("412356789012");
  expect((await screen.findByRole("alert")).textContent).toBe("Already used");
  expect(router.refresh).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Submit for verification" }));
  await waitFor(() => expect(router.refresh).toHaveBeenCalled());
});

test("UPI: after the hold runs out the UTR can still be sent, but there is nothing to release", () => {
  panel(null);
  expect(screen.getByText(/seat hold has run out/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /release my seats/ })).toBeNull();
});

test("UPI: once the hold is over, the ways to pay are gone but the UTR form stays", () => {
  panel(null);
  expect(screen.queryByAltText(/UPI QR code/)).toBeNull();
  expect(screen.queryByRole("link", { name: "GPay" })).toBeNull();
  expect(screen.queryByText("Copy UPI ID")).toBeNull();
  expect(screen.getByText(/Please don't pay now/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "Start a new booking" }).getAttribute("href")).toBe("/register");
  expect(screen.getByLabelText(/^UTR/)).toBeTruthy();
});

test("UPI: the hold ending while the page is open hides the QR and keeps the typed UTR", () => {
  vi.useFakeTimers();
  try {
    panel(new Date(Date.now() + 2000).toISOString());
    fireEvent.change(screen.getByLabelText(/^UTR/), { target: { value: "412356" } });
    expect(screen.getByAltText(/UPI QR code/)).toBeTruthy();
    expect(router.refresh).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(3000));
    expect(screen.queryByAltText(/UPI QR code/)).toBeNull();
    expect((screen.getByLabelText(/^UTR/) as HTMLInputElement).value).toBe("412356");
    expect(router.refresh).toHaveBeenCalledTimes(1); // the text above the panel catches up
  } finally {
    vi.useRealTimers();
  }
});

test("UPI: a phone whose clock is an hour fast can still pay during the hold", () => {
  const serverNow = Date.now() - 3_600_000;
  render(<UpiPayPanel accessToken="tok" publicCode="ABC123" amountPaise={80000} holdExpiresAt={new Date(serverNow + 600_000).toISOString()}
    serverNow={new Date(serverNow).toISOString()} qrDataUrl="data:,amount" bankQrDataUrl="data:,bank" />);
  expect(screen.getByAltText(/UPI QR code/)).toBeTruthy();
  expect(screen.getByText(/Seats held for/)).toBeTruthy();
});

test("UPI: coming back to the page does not restart the countdown", () => {
  vi.useFakeTimers();
  try {
    const serverNow = new Date(Date.now()).toISOString();
    const page = (
      <UpiPayPanel accessToken="tok" publicCode="ABC123" amountPaise={80000} serverNow={serverNow}
        holdExpiresAt={new Date(Date.now() + 1_800_000).toISOString()} qrDataUrl="data:,amount" bankQrDataUrl="data:,bank" />
    );
    const first = render(page);
    expect(screen.getByText("30:00")).toBeTruthy();
    first.unmount();
    vi.advanceTimersByTime(1_740_000); // 29 minutes on another page; Back shows the same saved page data
    const second = render(page);
    expect(screen.getByText("01:00")).toBeTruthy();
    second.unmount();
    vi.advanceTimersByTime(120_000);
    render(page);
    expect(screen.queryByAltText(/UPI QR code/)).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

const decision = () => render(<PaymentDecision bookingId="b1" publicCode="ABC123" amount="₹800.00" utr="412356789012" />);

test("admin: approving asks first, and declining sends nothing", async () => {
  confirm.mockReturnValue(false);
  decision();
  await userEvent.click(screen.getByRole("button", { name: "✓ Received" }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("412356789012"));
  expect(fetchMock).not.toHaveBeenCalled();
});

test("admin: approve and reject call their routes; a server refusal is shown", async () => {
  fetchMock.mockResolvedValueOnce(err("NO_SEATS", "Lost its seats")).mockResolvedValueOnce(Response.json({ ok: true }));
  decision();
  await userEvent.click(screen.getByRole("button", { name: "✓ Received" }));
  expect((await screen.findByRole("status")).textContent).toBe("Lost its seats");
  expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/payments/b1/approve");
  await userEvent.click(screen.getByRole("button", { name: "✕ Not received" }));
  await userEvent.click(screen.getByRole("button", { name: "Reject & notify guest" }));
  await screen.findByText("Rejected. Guest notified.");
  expect(fetchMock.mock.calls[1][0]).toBe("/api/admin/payments/b1/reject");
  expect(bodyOf(1).reason.length).toBeGreaterThan(3);
});

test("admin: cancelling a cash sale says the cash must be returned by hand", async () => {
  fetchMock.mockResolvedValue(Response.json({ ok: true, status: "cancelled" }));
  render(<CancelBookingButton bookingId="b1" publicCode="ABC123" comp={false} refundByHand="cash" />);
  await userEvent.click(screen.getByRole("button", { name: "Cancel booking" }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("in cash"));
  expect((await screen.findByRole("status")).textContent).toMatch(/refund them in cash/);
});

test("gate: no scan is sent until the gate is named", async () => {
  render(<ScanStation />);
  onScan("RKT1:x");
  expect((await screen.findByRole("alert")).textContent).toBe("Enter the gate name first");
  expect(fetchMock).not.toHaveBeenCalled();
});

test.each([
  [{ result: "ok", firstName: "Asha", tierName: "Silver" }, /Valid.*Asha.*Silver.*Front seating/, "bg-green-700"],
  [{ result: "already", checkedInAt: "2027-01-26T12:00:00Z", gate: "Gate B" }, /Already scanned.*Gate B/, "bg-red-700"],
  [{ result: "invalid" }, /Invalid ticket/, "bg-red-700"],
])("gate: %o shows the right screen", async (result, text, colour) => {
  localStorage.setItem("scan-gate", "Gate A");
  fetchMock.mockResolvedValue(Response.json(result));
  render(<ScanStation />);
  onScan("RKT1:x");
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toMatch(text);
  expect(alert.className).toContain(colour);
  expect(bodyOf()).toEqual({ payload: "RKT1:x", gate: "Gate A" });
});

test("gate: losing the connection is red, never green", async () => {
  localStorage.setItem("scan-gate", "Gate A");
  fetchMock.mockRejectedValue(new TypeError("offline"));
  render(<ScanStation />);
  onScan("RKT1:x");
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toBe("No connection. Try again.");
  expect(alert.className).toContain("bg-red-700");
});

test("find booking: opens the booking, or explains a miss and a rate limit", async () => {
  fetchMock
    .mockResolvedValueOnce(err("NOT_FOUND", "x", 404))
    .mockResolvedValueOnce(err("RATE_LIMITED", "x", 429))
    .mockResolvedValueOnce(Response.json({ accessToken: "tok" }));
  render(<FindBookingForm />);
  await userEvent.type(screen.getByLabelText(/^Booking code/), "K7MQ2X");
  await userEvent.type(screen.getByLabelText(/^Mobile number/), "9876543210");
  const go = screen.getByRole("button", { name: "Find my tickets" });
  await userEvent.click(go);
  expect((await screen.findByRole("alert")).textContent).toMatch(/No booking matches/);
  await userEvent.click(go);
  await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/Too many attempts/));
  await userEvent.click(go);
  await waitFor(() => expect(router.push).toHaveBeenCalledWith("/booking/tok"));
});

test("admin: trying an email again refreshes the list; a refusal shows the reason", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ ok: true }));
  render(<RetryEmailButton id="e1" />);
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(fetchMock.mock.calls[0]).toEqual(["/api/admin/emails/e1/retry", { method: "POST" }]);
  await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1));

  fetchMock.mockResolvedValueOnce(err("NOT_RETRYABLE", "This email has already been sent."));
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("This email has already been sent.")).toBeTruthy();
  expect(router.refresh).toHaveBeenCalledTimes(1);
});
