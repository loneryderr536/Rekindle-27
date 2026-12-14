// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { ServiceProblem } from "@/components/ServiceProblem";

afterEach(cleanup);

test("tells people who paid not to pay again, and how to reach the team", async () => {
  const onRetry = vi.fn();
  render(<ServiceProblem onRetry={onRetry} />);
  expect(screen.getByRole("heading", { name: "We can't load this page right now" })).toBeTruthy();
  expect(screen.getByText(/Please try again in a few minutes/)).toBeTruthy();
  expect(screen.getByText("Already paid?")).toBeTruthy();
  expect(screen.getByText(/Please don't pay again\. Keep your UTR number/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "+91 79091 91060" }).getAttribute("href")).toBe("tel:+917909191060");
  expect(screen.getByRole("link", { name: "Go to the home page" }).getAttribute("href")).toBe("/");
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(onRetry).toHaveBeenCalledTimes(1);
});
