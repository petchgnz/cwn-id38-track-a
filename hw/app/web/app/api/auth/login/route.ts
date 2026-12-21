/** POST /api/auth/login — JSON or form body {username, password} → HttpOnly session cookie (FR-01). */
import type { NextRequest } from 'next/server';
import { HOME_PATH } from '@/lib/access';
import { authenticate, createSession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth';
import { db, json, jsonError, serverError, userView } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function readCredentials(req: NextRequest): Promise<{ username: unknown; password: unknown }> {
  const type = req.headers.get('content-type') ?? '';
  if (type.includes('application/json')) {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    return { username: body?.username, password: body?.password };
  }
  if (type.includes('form')) {
    const form = await req.formData().catch(() => null);
    return { username: form?.get('username'), password: form?.get('password') };
  }
  return { username: undefined, password: undefined };
}

export async function POST(req: NextRequest) {
  try {
    const { username, password } = await readCredentials(req);
    const pg = await db();
    const user = await authenticate(pg, username, password);
    if (!user) return jsonError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');

    await pg.query('DELETE FROM sessions WHERE expires_at <= now()');
    const token = await createSession(pg, user.id);
    const res = json({ ok: true, user: userView(user), home: HOME_PATH[user.role] });
    res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
    return res;
  } catch (err) {
    return serverError('login', err);
  }
}
