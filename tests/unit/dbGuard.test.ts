import { assertDatabaseAllowed } from "@/db/guard";

const LIVE = "postgres://u:s3cret@db.example.com:6543/postgres";
const LOCAL = "postgres://postgres:postgres@127.0.0.1:5434/booking";

test("a remote database is refused outside production", () => {
  expect(() => assertDatabaseAllowed(LIVE, {})).toThrow(/live database/i);
  expect(() => assertDatabaseAllowed(LIVE, { NODE_ENV: "development" })).toThrow(/ALLOW_LIVE_DB=1/);
});

test("local, production, Vercel and explicit opt-in are allowed", () => {
  expect(() => assertDatabaseAllowed(LOCAL, {})).not.toThrow();
  expect(() => assertDatabaseAllowed(LOCAL.replace("127.0.0.1", "localhost"), {})).not.toThrow();
  expect(() => assertDatabaseAllowed(LOCAL.replace("127.0.0.1", "[::1]"), {})).not.toThrow();
  expect(() => assertDatabaseAllowed(LIVE, { NODE_ENV: "production" })).not.toThrow();
  expect(() => assertDatabaseAllowed(LIVE, { VERCEL: "1" })).not.toThrow();
  expect(() => assertDatabaseAllowed(LIVE, { ALLOW_LIVE_DB: "1" })).not.toThrow();
});

test("a refusal never shows the connection string", () => {
  expect.assertions(1);
  try {
    assertDatabaseAllowed(LIVE, {});
  } catch (e) {
    expect(String(e)).not.toMatch(/s3cret|example\.com/);
  }
});

test.each([undefined, "", "not a url s3cret"])("a missing or bad URL gives a clear error without the value", (url) => {
  expect.assertions(2);
  expect(() => assertDatabaseAllowed(url, {})).toThrow(/DATABASE_URL/);
  try {
    assertDatabaseAllowed(url, {});
  } catch (e) {
    expect(String(e)).not.toContain("s3cret");
  }
});
