/** /login — FR-01 · login-username / login-password / login-submit / login-error. */
import type { Metadata } from 'next';
import { Shell } from '../_components/chrome';
import LoginForm from './LoginForm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'เข้าสู่ระบบ · SiteGate' };

export default function LoginPage() {
  return (
    <Shell user={null} current="/login">
      <div className="mx-auto mt-10 max-w-sm rounded-lg border border-slate-800 bg-slate-900/60 p-6">
        <h1 className="text-xl font-semibold">เข้าสู่ระบบ</h1>
        <p className="mt-1 text-sm text-slate-400">ระบบตรวจอุปกรณ์ความปลอดภัยหน้าประตูไซต์</p>
        <LoginForm />
      </div>
    </Shell>
  );
}
