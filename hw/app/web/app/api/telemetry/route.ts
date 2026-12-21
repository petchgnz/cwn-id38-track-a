/**
 * GET /api/telemetry — admin only (FR-09 · G12).
 * pending = normal items QUEUED + PROCESSING (same query as G6).
 * upstreams = UPSTREAM_LIST ∪ addresses seen in X-Upstream (DESIGN.md §6.5):
 *   count = response_count since reset
 *   state = down when the latest request to it failed (last_fail_at > last_ok_at)
 *           or it has no response in the last 30 s while another upstream has; else up.
 * Names in UPSTREAM_LIST (e.g. mock-ai-0:8101) are resolved to the ip:port that NGINX
 * reports in X-Upstream, so each upstream appears once (last good lookup is cached,
 * e.g. while a container is stopped).
 */
import type { NextRequest } from 'next/server';
import { db, json, requireAction, serverError } from '../_lib/http';
import { computeTelemetry } from '../_lib/telemetry';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const guard = await requireAction(req, 'telemetry');
    if (!guard.ok) return guard.res;
    return json(await computeTelemetry(await db()));
  } catch (err) {
    return serverError('telemetry', err);
  }
}
