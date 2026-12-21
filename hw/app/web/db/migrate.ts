/**
 * Idempotent PostgreSQL schema migration & test-account seeding for SiteGate.
 * Safe to call on startup (via ensureMigrated()) or directly via `npx tsx db/migrate.ts`.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Pool, PoolClient } from 'pg';
import { closePools, ownerPool } from '../lib/db';

export const SEED_PASSWORD = 'Hw-test-pass';

export const SEED_UNITS = [
  { code: 'U1', name: 'ไซต์ 1' },
  { code: 'U2', name: 'ไซต์ 2' },
] as const;

export const SEED_USERS = [
  { username: 'staff1', role: 'staff', unit_code: 'U1' },
  { username: 'staff2', role: 'staff', unit_code: 'U2' },
  { username: 'reviewer1', role: 'reviewer', unit_code: null },
  { username: 'admin1', role: 'admin', unit_code: null },
] as const;

export function schemaPath(): string {
  return process.env.SCHEMA_SQL_PATH || path.join(process.cwd(), 'db', 'schema.sql');
}

/**
 * Apply web/db/schema.sql (all DDL + idempotent seed rows).
 * Uses an advisory lock so concurrent workers starting up do not race on DDL.
 */
export async function applySchema(db: Pool | PoolClient = ownerPool()): Promise<void> {
  const sql = await fs.readFile(schemaPath(), 'utf8');
  const isPool = 'connect' in db && typeof db.connect === 'function';
  if (isPool) {
    const client = await (db as Pool).connect();
    try {
      await client.query('SELECT pg_advisory_lock(7003)');
      try {
        await client.query(sql);
      } finally {
        await client.query('SELECT pg_advisory_unlock(7003)');
      }
    } finally {
      client.release();
    }
  } else {
    await db.query(sql);
  }
}

/**
 * Ensure units, test accounts (bcrypt of Hw-test-pass), and dispatcher_state(id=1) exist.
 * Idempotent: existing rows are preserved.
 */
export async function seedDatabase(db: Pool | PoolClient = ownerPool()): Promise<void> {
  for (const unit of SEED_UNITS) {
    await db.query(
      `INSERT INTO units (code, name) VALUES ($1, $2) ON CONFLICT (code) DO NOTHING`,
      [unit.code, unit.name],
    );
  }

  for (const user of SEED_USERS) {
    await db.query(
      `INSERT INTO users (username, password_hash, role, unit_code)
       VALUES ($1, crypt($2, gen_salt('bf', 10)), $3, $4)
       ON CONFLICT (username) DO NOTHING`,
      [user.username, SEED_PASSWORD, user.role, user.unit_code],
    );
  }

  await db.query(
    `INSERT INTO dispatcher_state (id, paused, consecutive_urgent, next_seq)
     VALUES (1, false, 0, 0)
     ON CONFLICT (id) DO NOTHING`,
  );
}

const MIGRATE_KEY = Symbol.for('sitegate.db.migrated');
type MigrateState = { promise?: Promise<void> };
const g = globalThis as unknown as Record<symbol, MigrateState | undefined>;

/**
 * Run applySchema + seedDatabase once per process (retries if a prior attempt failed).
 * Intended to be called on server boot / first request / health check.
 */
export function ensureMigrated(): Promise<void> {
  const state: MigrateState = (g[MIGRATE_KEY] ??= {});
  if (!state.promise) {
    state.promise = (async () => {
      const db = ownerPool();
      await applySchema(db);
      await seedDatabase(db);
    })().catch((err) => {
      state.promise = undefined;
      throw err;
    });
  }
  return state.promise;
}

const isCli =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  /migrate\.(ts|js|mjs|cjs)$/.test(process.argv[1]);

if (isCli) {
  ensureMigrated()
    .then(() => {
      console.log('[migrate] schema applied and seed accounts verified');
    })
    .catch((err) => {
      console.error('[migrate] failed:', err);
      process.exitCode = 1;
    })
    .finally(() => closePools());
}
