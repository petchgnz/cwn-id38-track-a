/**
 * Shared helpers for the Web API route handlers (DESIGN.md §7–§8).
 * Lives in a private `_lib` folder so the App Router never exposes it as a route.
 * Every route enforces G12 itself (401 not logged in · 403 wrong role) even when
 * middleware also checks, so API permissions never depend on middleware alone.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { ensureMigrated } from '@/db/migrate';
import { pool } from '@/lib/db';
import { can, type Action } from '@/lib/access';
import { getSessionUser, SESSION_COOKIE, type SessionUser } from '@/lib/auth';

export const UPLOADS_DIR = process.env.UPLOADS_DIR || '/data/uploads';

/** Same advisory lock key as DESIGN.md §6.2 (G6). */
export const SUBMIT_LOCK_KEY = 7006;

/** P_queue of G6 and telemetry-pending (DESIGN.md §6.2 step 2/6). */
export const PENDING_NORMAL_SQL =
  "SELECT count(*)::int AS n FROM items WHERE urgent = false AND status IN ('QUEUED','PROCESSING')";

export function json(body: unknown, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store', ...(headers ?? {}) } });
}

export function jsonError(status: number, error: string, extra?: Record<string, unknown>, headers?: Record<string, string>) {
  return json({ error, ...(extra ?? {}) }, status, headers);
}

/** Migrate + seed once per process (idempotent), then return the runtime pool. */
export async function db() {
  await ensureMigrated();
  return pool();
}

export async function currentUser(req: NextRequest): Promise<SessionUser | null> {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return getSessionUser(await db(), token);
}

export type Guard = { ok: true; user: SessionUser } | { ok: false; res: NextResponse };

/** 401 when not logged in, 403 when the role lacks the action (G12). */
export async function requireAction(req: NextRequest, action: Action | null): Promise<Guard> {
  const user = await currentUser(req);
  if (!user) return { ok: false, res: jsonError(401, 'กรุณาเข้าสู่ระบบ') };
  if (action && !can(user, action)) return { ok: false, res: jsonError(403, 'ไม่มีสิทธิ์') };
  return { ok: true, user };
}

/**
 * Test API guard (DESIGN.md §7 ส่วนที่ 3): disabled → 404 · wrong/missing X-Test-Key → 403.
 */
export function testApiGuard(req: NextRequest): NextResponse | null {
  if ((process.env.ENABLE_TEST_API ?? '').trim() !== '1') return jsonError(404, 'not found');
  const expected = process.env.TEST_KEY || 'hw-test-key';
  if (req.headers.get('x-test-key') !== expected) return jsonError(403, 'forbidden');
  return null;
}

/** Logs and converts unexpected errors to 500 JSON. */
export function serverError(where: string, err: unknown) {
  console.error(`[api] ${where}:`, err);
  return jsonError(500, 'เกิดข้อผิดพลาดภายในระบบ');
}

export function userView(u: SessionUser) {
  return { id: u.id, username: u.username, role: u.role, unit: u.unitCode };
}
