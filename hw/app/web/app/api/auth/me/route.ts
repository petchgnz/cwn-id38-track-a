/** GET /api/auth/me — current user (401 when not logged in). */
import type { NextRequest } from 'next/server';
import { HOME_PATH, pagesFor } from '@/lib/access';
import { json, requireAction, serverError, userView } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const g = await requireAction(req, null);
    if (!g.ok) return g.res;
    return json({ user: userView(g.user), home: HOME_PATH[g.user.role], pages: pagesFor(g.user.role) });
  } catch (err) {
    return serverError('me', err);
  }
}
