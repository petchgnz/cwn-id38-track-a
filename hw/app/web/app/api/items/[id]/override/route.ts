/**
 * POST /api/items/:id/override — reviewer only (G8 · G12).
 * Body {status: OK|WARN|ALERT|INVALID, reason: ≥ 10 code points after trim}.
 * Appends to `overrides` and updates items.status; items.original_status is never changed.
 * 200 · 400 (short reason / bad status / item not final or ERROR) · 403 · 404.
 */
import type { NextRequest } from 'next/server';
import { checkOverride } from '@/lib/rules';
import { db, json, jsonError, requireAction, serverError } from '../../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readBody(req: NextRequest): Promise<{ status: unknown; reason: unknown }> {
  const type = req.headers.get('content-type') ?? '';
  if (type.includes('form')) {
    const form = await req.formData().catch(() => null);
    return { status: form?.get('status'), reason: form?.get('reason') };
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  return { status: body?.status, reason: body?.reason };
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  let g;
  try {
    g = await requireAction(req, 'override');
  } catch (err) {
    return serverError('override auth', err);
  }
  if (!g.ok) return g.res;

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return jsonError(404, 'ไม่พบรายการ');
  const { status, reason } = await readBody(req);

  const client = await (await db()).connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ status: string; original_status: string | null }>(
      'SELECT status, original_status FROM items WHERE id = $1 FOR UPDATE',
      [id],
    );
    const item = rows[0];
    if (!item) {
      await client.query('ROLLBACK');
      return jsonError(404, 'ไม่พบรายการ');
    }
    const check = checkOverride(item.status, status, reason);
    if (!check.ok) {
      await client.query('ROLLBACK');
      return jsonError(400, check.error);
    }
    const newStatus = status as string;
    const cleanReason = (reason as string).trim();
    await client.query(
      `INSERT INTO overrides (item_id, edited_by, status_before, status_after, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, g.user.id, item.status, newStatus, cleanReason],
    );
    await client.query('UPDATE items SET status = $2 WHERE id = $1', [id, newStatus]);
    await client.query('COMMIT');
    return json({
      ok: true,
      id,
      status_before: item.status,
      status: newStatus,
      original_status: item.original_status,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    return serverError('override', err);
  } finally {
    client.release();
  }
}
