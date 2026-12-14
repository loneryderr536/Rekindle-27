import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { assertDatabaseAllowed } from "./guard";
import * as schema from "./schema";

type Db = NodePgDatabase<typeof schema>;

let _pool: pg.Pool | undefined;
let _db: Db | undefined;

function getPool(): pg.Pool {
  if (!_pool) {
    assertDatabaseAllowed(process.env.DATABASE_URL, process.env);
    _pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.DB_POOL_MAX ?? 20),
      connectionTimeoutMillis: Number(process.env.DB_CONNECTION_TIMEOUT_MS ?? 5000),
      // Timed by this process, not by a session setting (the pooler shares sessions). Without it, a database
      // that freezes leaves guests on a blank, loading page instead of a clear message.
      query_timeout: Number(process.env.DB_QUERY_TIMEOUT_MS ?? 15_000),
    });
  }
  return _pool;
}

function getDb(): Db {
  if (!_db) _db = drizzle(getPool(), { schema });
  return _db;
}

// Lazy proxies: the pool is created on first use, not at import time.
function lazy<T extends object>(get: () => T): T {
  return new Proxy({} as T, {
    get(_t, prop) {
      const target = get();
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

export const pool: pg.Pool = lazy(getPool);
export const db: Db = lazy(getDb);

export async function closeDb(): Promise<void> {
  const p = _pool;
  _pool = undefined;
  _db = undefined;
  if (p) await p.end();
}
