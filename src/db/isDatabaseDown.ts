const CODES = new Set([
  "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "ECONNRESET", "EPIPE", // the network
  "57P01", "57P02", "57P03", "53300", // Postgres is stopping, starting, or out of connections
]);
const MESSAGES = /timeout exceeded when trying to connect|Query read timeout|Connection terminated|Tenant or user not found/i;

/** True when an error means the database cannot be reached, as opposed to a query it refused. */
export function isDatabaseDown(e: unknown): boolean {
  // Drizzle wraps driver errors in `cause`; the depth limit stops a cause that points at itself.
  for (let i = 0; i < 5 && e instanceof Error; i++, e = e.cause) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && (CODES.has(code) || /^08\w{3}$/.test(code))) return true;
    if (MESSAGES.test(e.message)) return true;
    if (e instanceof AggregateError && e.errors.some(isDatabaseDown)) return true;
  }
  return false;
}
