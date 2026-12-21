/**
 * PostgreSQL connection pools for SiteGate (DESIGN.md §2).
 * Pools live on globalThis so Next.js route bundles share one pool per process.
 */
import { Pool, type PoolClient, type QueryResultRow } from 'pg';

type Pools = { runtime?: Pool; owner?: Pool };
const KEY = Symbol.for('sitegate.db.pools');
const g = globalThis as unknown as Record<symbol, Pools | undefined>;
const pools: Pools = (g[KEY] ??= {});

function makePool(url: string | undefined, applicationName: string): Pool {
  if (!url) {
    throw new Error('DATABASE_URL is not set');
  }
  const p = new Pool({
    connectionString: url,
    max: Number(process.env.DB_POOL_MAX ?? 15),
    application_name: applicationName,
  });
  p.on('error', (err) => {
    console.error('[db] idle client error:', err.message);
  });
  return p;
}

export function pool(): Pool {
  return (pools.runtime ??= makePool(
    process.env.DATABASE_URL,
    process.env.DB_APPLICATION_NAME ?? 'sitegate-web',
  ));
}

export function ownerPool(): Pool {
  return (pools.owner ??= makePool(
    process.env.DATABASE_OWNER_URL || process.env.DATABASE_URL,
    'sitegate-owner',
  ));
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const r = await pool().query<T>(text, params);
  return r.rows;
}

/** Run fn inside BEGIN ... COMMIT (ROLLBACK on error). */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
  p: Pool = pool(),
): Promise<T> {
  const client = await p.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* connection already broken */
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePools(): Promise<void> {
  const runtime = pools.runtime;
  const owner = pools.owner;
  pools.runtime = undefined;
  pools.owner = undefined;
  if (runtime) await runtime.end();
  if (owner && owner !== runtime) await owner.end();
}
