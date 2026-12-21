import { cookies } from 'next/headers';
import { ensureMigrated } from '@/db/migrate';
import { pool } from '@/lib/db';
import { getSessionUser, SESSION_COOKIE, type SessionUser } from '@/lib/auth';

/** Current user from the sg_session cookie (server components only). */
export async function loadUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  await ensureMigrated();
  return getSessionUser(pool(), token);
}
