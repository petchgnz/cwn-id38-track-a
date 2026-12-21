/**
 * GET /api/items — every item the user may see, newest first, no paging (FR-06, G12).
 * staff → own unit only · reviewer → all units · admin → 403.
 */
import type { NextRequest } from 'next/server';
import { unitScope } from '@/lib/access';
import { db, json, requireAction, serverError } from '../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface ItemRow {
  id: string;
  batch_id: string;
  filename: string;
  unit: string;
  urgent: boolean;
  status: string;
  original_status: string | null;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  p: number | null;
  nh: number | null;
  nm: number | null;
  nv: number | null;
  last_error: string | null;
  submit_date: string;
  created_at: string;
  finished_at: string | null;
  override_count: number;
}

const ITEMS_SQL = `
  SELECT i.id, i.batch_id, i.original_filename AS filename, i.unit_code AS unit, i.urgent,
         i.status, i.original_status, i.seq, i.attempts,
         i.x_upstream AS upstream, i.x_request_id AS request_id,
         i.p, i.nh, i.nm, i.nv, i.last_error,
         to_char(i.submit_date, 'YYYY-MM-DD') AS submit_date, i.created_at, i.finished_at,
         (SELECT count(*)::int FROM overrides o WHERE o.item_id = i.id) AS override_count
    FROM items i
   WHERE ($1::text IS NULL OR i.unit_code = $1)
   ORDER BY i.created_at DESC, i.enqueue_order DESC`;

export async function GET(req: NextRequest) {
  try {
    const g = await requireAction(req, 'items:read');
    if (!g.ok) return g.res;
    const scope = unitScope(g.user);
    const { rows } = await (await db()).query<ItemRow>(ITEMS_SQL, [scope]);
    return json({ unit: scope, count: rows.length, items: rows });
  } catch (err) {
    return serverError('items', err);
  }
}
