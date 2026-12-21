/** / — send logged-in users to their home page, everyone else to /login. */
import { redirect } from 'next/navigation';
import { HOME_PATH, LOGIN_PATH } from '@/lib/access';
import { loadUser } from './_components/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const user = await loadUser();
  redirect(user ? HOME_PATH[user.role] : LOGIN_PATH);
}
