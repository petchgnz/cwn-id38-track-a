/** /submit — staff only (FR-02 · G1–G3 · G6). The API decides every limit (rules.ts). */
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { can, LOGIN_PATH } from '@/lib/access';
import { Shell } from '../_components/chrome';
import { loadUser } from '../_components/session';
import SubmitForm from './SubmitForm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'ส่งงาน · SiteGate' };

export default async function SubmitPage() {
  const user = await loadUser();
  if (!user || !can(user, 'submit')) redirect(LOGIN_PATH);
  return (
    <Shell user={user} current="/submit">
      <h1 className="text-2xl font-semibold">ส่งภาพตรวจ · หน่วยงาน {user.unitCode}</h1>
      <p className="mt-1 text-sm text-slate-400">
        ส่งได้ครั้งละ 1–30 ภาพ (งานด่วน 1–5 ภาพ) · ภาพ JPG หรือ PNG ไม่เกิน 5 MB ต่อภาพ
      </p>
      <SubmitForm />
    </Shell>
  );
}
