// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { CheckoutForm } from "@/components/CheckoutForm";
import { SeatMap } from "@/components/SeatMap";
import type { SeatView, TierView } from "@/server/seats/listSeats";

const tiers: TierView[] = [
  { id: "t-gold", name: "Gold", pricePaise: 150000, color: "#d4a017" },
  { id: "t-silver", name: "Silver", pricePaise: 80000, color: "#9ca3af" },
];

function seat(n: number, tierId = "t-gold", status: SeatView["status"] = "available"): SeatView {
  const section = tierId === "t-gold" ? "G" : "S";
  return { id: `${section}${n}`, label: `${section}-A-${n}`, section, row: "A", number: n, x: n * 30, y: 20, tierId, status };
}

/** SeatMap is controlled; this harness owns the selection like the page does. */
function Harness({ seats, onToggle, max = 6, limitMessage }: {
  seats: SeatView[]; onToggle?: (id: string) => void; max?: number; limitMessage?: string;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <SeatMap
      seats={seats}
      tiers={tiers}
      selected={selected}
      maxSelectable={max}
      limitMessage={limitMessage}
      onToggle={(id) => {
        onToggle?.(id);
        setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
      }}
    />
  );
}

test("clicking available seat selects it", async () => {
  render(<Harness seats={[seat(1)]} />);
  const btn = screen.getByRole("button", { name: "G-A-1, Gold, available" });
  expect(btn.getAttribute("aria-pressed")).toBe("false");
  await userEvent.click(btn);
  expect(btn.getAttribute("aria-pressed")).toBe("true");
});

test("sold seat is not clickable", async () => {
  const onToggle = vi.fn();
  render(<Harness seats={[seat(1, "t-gold", "sold")]} onToggle={onToggle} />);
  const btn = screen.getByRole("button", { name: "G-A-1, Gold, sold" });
  await userEvent.click(btn);
  btn.focus();
  await userEvent.keyboard("{Enter}");
  expect(onToggle).not.toHaveBeenCalled();
  expect(btn.getAttribute("aria-pressed")).toBe("false");
});

test("7th selection is blocked with message 'Maximum 6 seats per booking'", async () => {
  const onToggle = vi.fn();
  render(<Harness seats={[1, 2, 3, 4, 5, 6, 7].map((n) => seat(n))} onToggle={onToggle} />);
  for (let n = 1; n <= 6; n++) {
    await userEvent.click(screen.getByRole("button", { name: `G-A-${n}, Gold, available` }));
  }
  expect(screen.queryByText("Maximum 6 seats per booking")).toBeNull();
  const seventh = screen.getByRole("button", { name: "G-A-7, Gold, available" });
  await userEvent.click(seventh);
  expect(onToggle).toHaveBeenCalledTimes(6);
  expect(seventh.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByText("Maximum 6 seats per booking")).toBeTruthy();
});

test("total shows ₹2,300.00 for 2 seats at ₹1,150.00 each", () => {
  render(
    <CheckoutForm
      lines={[{ name: "Gold", count: 2, pricePaise: 115000 }]}
      attendee={{ name: "Asha Rao", email: "asha@example.com", phone: "9876543210" }}
      onSubmit={async () => {}}
    />,
  );
  expect(screen.getByTestId("checkout-total").textContent).toBe("₹2,300.00");
});

test("mixed passes: one line per pass, total adds them up", () => {
  render(
    <CheckoutForm
      lines={[{ name: "Silver", count: 1, pricePaise: 50000 }, { name: "Regular", count: 2, pricePaise: 30000 }]}
      attendee={{ name: "Asha Rao", email: "asha@example.com", phone: "9876543210" }}
      onSubmit={async () => {}}
    />,
  );
  expect(screen.getByText("1 × Silver")).toBeTruthy();
  expect(screen.getByText("2 × Regular")).toBeTruthy();
  expect(screen.getByTestId("checkout-total").textContent).toBe("₹1,100.00");
});

test("adminMode: blocked seats are selectable, held and sold are not; public mode never selects blocked", async () => {
  const onToggle = vi.fn();
  const seats = [seat(1, "t-gold", "blocked"), seat(2, "t-gold", "held"), seat(3, "t-gold", "sold")];
  const { unmount } = render(
    <SeatMap seats={seats} tiers={tiers} selected={[]} maxSelectable={50} adminMode onToggle={onToggle} />,
  );
  await userEvent.click(screen.getByRole("button", { name: "G-A-1, Gold, blocked" }));
  await userEvent.click(screen.getByRole("button", { name: "G-A-2, Gold, held" }));
  await userEvent.click(screen.getByRole("button", { name: "G-A-3, Gold, sold" }));
  expect(onToggle.mock.calls).toEqual([["G1"]]);
  unmount();
  const pub = vi.fn();
  render(<SeatMap seats={seats} tiers={tiers} selected={[]} maxSelectable={50} onToggle={pub} />);
  await userEvent.click(screen.getByRole("button", { name: "G-A-1, Gold, blocked" }));
  expect(pub).not.toHaveBeenCalled();
});

test("a booking for 2 participants stops at 2 seats with the custom message", async () => {
  render(<Harness seats={[seat(1), seat(2), seat(3)]} max={2} limitMessage="You're booking 2 seats." />);
  await userEvent.click(screen.getByRole("button", { name: "G-A-1, Gold, available" }));
  await userEvent.click(screen.getByRole("button", { name: "G-A-2, Gold, available" }));
  const third = screen.getByRole("button", { name: "G-A-3, Gold, available" });
  await userEvent.click(third);
  expect(third.getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByText("You're booking 2 seats.")).toBeTruthy();
});

test("an applied discount code lowers the checkout total", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ code: "REKINDLE20", percent: 20 })));
  render(
    <CheckoutForm
      lines={[{ name: "Gold", count: 2, pricePaise: 115000 }]}
      attendee={{ name: "Asha Rao", email: "asha@example.com", phone: "9876543210" }}
      onSubmit={async () => {}}
    />,
  );
  await userEvent.type(screen.getByLabelText("Discount code"), "rekindle 20");
  await userEvent.click(screen.getByRole("button", { name: "Apply" }));
  expect(await screen.findByText("REKINDLE20 applied")).toBeTruthy();
  expect(screen.getByTestId("checkout-total").textContent).toBe("₹1,840.00");
  vi.unstubAllGlobals();
});

test("rows are laid out front to back with aisles, and the dearest tier gets the gold rim", () => {
  const at = (row: string, n: number, y: number, tierId: string): SeatView => ({
    id: `${row}${n}`, label: `${row}${n}`, section: "M", row, number: n, x: n * 30 + (n > 2 ? 30 : 0), y, tierId, status: "available",
  });
  const seats = [at("B", 1, 140, "t-silver"), at("B", 2, 140, "t-silver"), at("B", 3, 140, "t-silver"),
    at("A", 1, 20, "t-gold"), at("A", 2, 20, "t-gold"), at("A", 3, 20, "t-gold")];
  render(<SeatMap seats={seats} tiers={tiers} selected={[]} maxSelectable={2} onToggle={() => {}} />);
  const labels = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
  expect(labels.slice(0, 3)).toEqual(["A1, Gold, available", "A2, Gold, available", "A3, Gold, available"]);
  const map = screen.getByRole("group", { name: "Seat map" });
  const firstRow = map.firstElementChild!;
  expect(firstRow.querySelectorAll(":scope > div").length).toBe(2); // two blocks split by the aisle
  expect(screen.getByText(/Gold ·/)).toBeTruthy();
  expect(screen.getByText(/Silver ·/)).toBeTruthy();
});
