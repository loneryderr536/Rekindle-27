import { afterEach, expect, test, vi } from "vitest";
import { isDatabaseDown } from "@/db/isDatabaseDown";
import { AppError, jsonError } from "@/lib/errors";

afterEach(() => vi.restoreAllMocks());
const coded = (code: string, message = "x") => Object.assign(new Error(message), { code });

test.each(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "ECONNRESET", "57P01", "57P03", "53300", "08006", "08P01"])(
  "%s means the database is down, also when wrapped", (code) => {
    expect(isDatabaseDown(coded(code))).toBe(true);
    expect(isDatabaseDown(new Error("Failed query: select 1", { cause: coded(code) }))).toBe(true);
  });

test.each(["timeout exceeded when trying to connect", "Connection terminated unexpectedly", "Connection terminated due to connection timeout", "Tenant or user not found", "Query read timeout"])(
  "the message %j means the database is down", (message) => {
    expect(isDatabaseDown(new Error("Failed query", { cause: new Error(message) }))).toBe(true);
  });

test("Node's combined connection error counts (localhost tries IPv4 and IPv6)", () => {
  expect(isDatabaseDown(new AggregateError([coded("ECONNREFUSED"), coded("ECONNREFUSED")]))).toBe(true);
});

test("ordinary errors do not", () => {
  const loop = new Error("loop");
  loop.cause = loop;
  for (const e of [new AppError("NOT_FOUND", "x", 404), coded("23505"), coded("25006"), new Error("boom"), loop, null, "ECONNREFUSED"]) {
    expect(isDatabaseDown(e)).toBe(false);
  }
});

test("API routes answer 503 with a clear message; other errors are unchanged", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const down = new Error("Failed query: select secret", { cause: coded("ECONNREFUSED") });
  const res = jsonError(down);
  expect(res.status).toBe(503);
  expect(await res.json()).toEqual({ error: {
    code: "SERVICE_UNAVAILABLE",
    message: "We can't reach our booking system right now. Please try again in a few minutes. If you have already paid, please don't pay again.",
  } });
  expect(log).toHaveBeenCalledWith(down);

  const other = jsonError(new Error("boom"));
  expect(other.status).toBe(500);
  expect(await other.json()).toEqual({ error: { code: "internal_error", message: "Something went wrong" } });
  expect(jsonError(new AppError("X", "y", 409)).status).toBe(409);
});
