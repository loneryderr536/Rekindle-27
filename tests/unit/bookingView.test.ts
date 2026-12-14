import { expect, test } from "vitest";
import { holdLapsed, verifyingSeatText } from "@/lib/bookingView";

test("a pending hold lapses at its end time; other statuses never do", () => {
  const end = new Date("2026-12-13T10:00:00Z");
  expect(holdLapsed({ status: "pending", holdExpiresAt: end }, new Date(end.getTime() - 1))).toBe(false);
  expect(holdLapsed({ status: "pending", holdExpiresAt: end }, end)).toBe(true);
  expect(holdLapsed({ status: "verifying", holdExpiresAt: end }, end)).toBe(false);
});

test("seats are called reserved only when all of them are held", () => {
  expect(verifyingSeatText(2, 2)).toBe("Your seats are reserved meanwhile.");
  const lost = "Your hold ran out before we got your payment details, so your seats are not guaranteed. If there are none left, our team will contact you about a refund.";
  expect(verifyingSeatText(1, 2)).toBe(lost);
  expect(verifyingSeatText(0, 1)).toBe(lost);
});
