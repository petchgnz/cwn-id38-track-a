/**
 * POST /api/test/reset — ENABLE_TEST_API=1 + X-Test-Key (404 when disabled · 403 wrong key).
 * Clears items, batches, detections, attempts, overrides, upstream_stats and uploaded files;
 * keeps users (and their sessions); dispatcher → running, next_seq = 0, consecutive_urgent = 0
 * so the next claimed item gets data-seq = 1 (DESIGN.md §6.3 step 7, §7 ส่วนที่ 3).
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import { db, json, serverError, SUBMIT_LOCK_KEY, testApiGuard, UPLOADS_DIR } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function clearUploads(): Promise<void> {
  const entries = await fs.readdir(UPLOADS_DIR).catch(() => [] as string[]);
  await Promise.all(entries.map((e) => fs.rm(path.join(UPLOADS_DIR, e), { recursive: true, force: true })));
}

export async function POST(req: NextRequest) {
  const denied = testApiGuard(req);
  if (denied) return denied;

  try {
    const client = await (await db()).connect();
    try {
      await client.query('BEGIN');
      // Serialize with submits (G6 lock) and with Dispatcher claims (dispatcher_state row lock).
      await client.query('SELECT pg_advisory_xact_lock($1)', [SUBMIT_LOCK_KEY]);
      await client.query(
        `INSERT INTO dispatcher_state (id, paused, consecutive_urgent, next_seq)
         VALUES (1, false, 0, 0) ON CONFLICT (id) DO NOTHING`,
      );
      await client.query('SELECT id FROM dispatcher_state WHERE id = 1 FOR UPDATE');
      await client.query(
        'TRUNCATE overrides, attempts, detections, items, batches, upstream_stats RESTART IDENTITY',
      );
      await client.query(
        `UPDATE dispatcher_state
            SET paused = false, consecutive_urgent = 0, next_seq = 0, heartbeat_at = now()
          WHERE id = 1`,
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
    await clearUploads();
    return json({ ok: true });
  } catch (err) {
    return serverError('test reset', err);
  }
}
