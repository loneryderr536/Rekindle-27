const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

type GuardEnv = { NODE_ENV?: string; VERCEL?: string; ALLOW_LIVE_DB?: string };

/**
 * Stops the dev server and scripts on a developer's machine from touching live bookings by accident.
 * The deployed site returns before any check. Errors never include the connection string.
 */
export function assertDatabaseAllowed(url: string | undefined, env: GuardEnv): void {
  if (env.VERCEL || env.NODE_ENV === "production" || env.ALLOW_LIVE_DB === "1") return;
  if (!url) throw new Error("DATABASE_URL is not set. Copy the local address from .env.example into .env.local.");
  const host = URL.canParse(url) ? new URL(url).hostname : "";
  if (!host) throw new Error("DATABASE_URL is not a valid connection string.");
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(
      "Refusing to use a remote database from this machine: DATABASE_URL may be the live database. " +
        "Use the local one, or set ALLOW_LIVE_DB=1 if you really mean it.",
    );
  }
}
