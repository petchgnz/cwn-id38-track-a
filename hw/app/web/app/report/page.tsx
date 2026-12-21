/** /report — reviewer only · daily report per unit (G9 · G10) + CSV (G11). Same numbers as /api/report (lib/report.ts). */
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ensureMigrated } from '@/db/migrate';
import { pool } from '@/lib/db';
import { can, LOGIN_PATH } from '@/lib/access';
import { bangkokDate, fetchReport, isValidDate } from '@/lib/report';
import { Shell } from '../_components/chrome';
import { loadUser } from '../_components/session';
import ReportView, { type ApiRow } from './ReportView';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'รายงานรายวัน · SiteGate' };

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ date?: string | string[] }> }) {
  const user = await loadUser();
  if (!user || !can(user, 'report')) redirect(LOGIN_PATH);
  const sp = await searchParams;
  const q = Array.isArray(sp.date) ? sp.date[0] : sp.date;
  const date = isValidDate(q) ? q : bangkokDate();
  await ensureMigrated();
  const rows: ApiRow[] = (await fetchReport(pool(), date)).map((r) => ({
    unit: r.unit,
    total: r.total,
    ok: r.ok,
    warn: r.warn,
    alert: r.alert,
    invalid: r.invalid,
    error: r.error,
    ok_rate: r.okRate,
    alert_level: r.alertLevel,
  }));
  return (
    <Shell user={user} current="/report">
      <ReportView initialDate={date} initialRows={rows} />
    </Shell>
  );
}
