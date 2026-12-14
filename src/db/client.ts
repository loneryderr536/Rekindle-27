import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { assertDatabaseAllowed } from "./guard";
import * as schema from "./schema";

type Db = NodePgDatabase<typeof schema>;

let _pool: pg.Pool | undefined;
let _db: Db | undefined;

/**
 * Gives up on a single statement after `ms`, so a frozen database ends in a clear message instead of a page
 * that loads for ever. `pool.query` then closes that connection. Transactions take their own client with
 * `pool.connect` and are deliberately not limited: pg stops waiting but the statement runs on, so a cut-off
 * payment could go back to the pool half done and be committed by the next guest's request.
 * Timed in this process, never with a session setting, because the live pooler shares sessions.
 */
function limitSingleStatements(p: pg.Pool, ms: number): void {
  const query = p.query.bind(p) as (config: object, ...rest: unknown[]) => unknown;
  const limited = (config: string | object, ...rest: unknown[]) =>
    query({ ...(typeof config === "string" ? { text: config } : config), query_timeout: ms }, ...rest);
  p.query = limited as typeof p.query;
}

function getPool(): pg.Pool {
  if (!_pool) {
    assertDatabaseAllowed(process.env.DATABASE_URL, process.env);
    _pool = new pg.Pool({
      connectionString: process.env.DATABASE_URL,
      max: Number(process.env.DB_POOL_MAX ?? 20),
      connectionTimeoutMillis: Number(process.env.DB_CONNECTION_TIMEOUT_MS ?? 5000),
    });
    limitSingleStatements(_pool, Number(process.env.DB_QUERY_TIMEOUT_MS ?? 15_000));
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
