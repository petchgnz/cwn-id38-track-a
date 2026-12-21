/** /telemetry — admin only (FR-09): telemetry-pending + upstream-row, refreshed every 2 s. */
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ensureMigrated } from '@/db/migrate';
import { pool } from '@/lib/db';
import { can, LOGIN_PATH } from '@/lib/access';
import { computeTelemetry } from '../api/_lib/telemetry';
import { Shell } from '../_components/chrome';
import { loadUser } from '../_components/session';
import TelemetryView from './TelemetryView';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'สถานะระบบ · SiteGate' };

export default async function TelemetryPage() {
  const user = await loadUser();
  if (!user || !can(user, 'telemetry')) redirect(LOGIN_PATH);
  await ensureMigrated();
  const initial = await computeTelemetry(pool());
  return (
    <Shell user={user} current="/telemetry">
      <TelemetryView initial={initial} />
    </Shell>
  );
}
