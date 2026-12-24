import { Pool, type PoolClient, type QueryResultRow } from "pg";

// One connection pool per server process. In dev, Next.js hot-reloads modules,
// so we keep the pool on globalThis to avoid opening a new pool on every reload.
const globalForDb = globalThis as unknown as { pgPool?: Pool };

function createPool(): Pool {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const isLocal = /localhost|127\.0\.0\.1/.test(connectionString);
  return new Pool({
    connectionString,
    ssl: isLocal ? undefined : true, // hosted Postgres (Neon) needs TLS with a verified certificate
    max: 5,
  });
}

export function pool(): Pool {
  if (!globalForDb.pgPool) globalForDb.pgPool = createPool();
  return globalForDb.pgPool;
}

/** Either the pool or a client inside a transaction: both have .query(). */
export type Queryable = Pool | PoolClient;

/** Run one parameterised query. Always use $1, $2… placeholders, never string concatenation. */
export async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  const res = await pool().query<T>(text, params);
  return res.rows;
}

/** Run several queries atomically: all succeed, or none are applied. */
export async function transaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {}); // keep the original error
    throw err;
  } finally {
    client.release();
  }
}
