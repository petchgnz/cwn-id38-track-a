/** POST /api/auth/logout — deletes the session row and clears the cookie (FR-01). */
import type { NextRequest } from 'next/server';
import { destroySession, SESSION_COOKIE, sessionCookieOptions } from '@/lib/auth';
import { db, json, serverError } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get(SESSION_COOKIE)?.value;
    if (token) await destroySession(await db(), token);
    const res = json({ ok: true });
    res.cookies.set(SESSION_COOKIE, '', sessionCookieOptions(0));
    return res;
  } catch (err) {
    return serverError('logout', err);
  }
}
