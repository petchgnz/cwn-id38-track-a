/**
 * POST /api/test/dispatcher body {"paused": true|false} — ENABLE_TEST_API=1 + X-Test-Key.
 * Pauses or resumes the Dispatcher via dispatcher_state.paused → 200 {"paused": ...}.
 */
import type { NextRequest } from 'next/server';
import { wakeDispatcher } from '@/dispatcher';
import { db, json, jsonError, serverError, testApiGuard } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const denied = testApiGuard(req);
  if (denied) return denied;

  const body = (await req.json().catch(() => null)) as { paused?: unknown } | null;
  if (!body || typeof body.paused !== 'boolean') {
    return jsonError(400, 'body ต้องเป็น {"paused": true} หรือ {"paused": false}');
  }
  try {
    const { rows } = await (await db()).query<{ paused: boolean }>(
      `INSERT INTO dispatcher_state (id, paused, consecutive_urgent, next_seq)
       VALUES (1, $1, 0, 0)
       ON CONFLICT (id) DO UPDATE SET paused = EXCLUDED.paused
       RETURNING paused`,
      [body.paused],
    );
    if (!body.paused) wakeDispatcher();
    return json({ paused: rows[0]?.paused ?? body.paused });
  } catch (err) {
    return serverError('test dispatcher', err);
  }
}
