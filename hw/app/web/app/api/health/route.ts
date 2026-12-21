/** GET /api/health — 200 {"status":"ok"} once the web process and PostgreSQL are ready (FR-11). */
import { NextResponse } from 'next/server';
import { ensureMigrated } from '@/db/migrate';
import { pool } from '@/lib/db';
import { startDispatcher } from '@/dispatcher';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await ensureMigrated();
    await pool().query('SELECT 1');
    startDispatcher(); // no-op when instrumentation already started it
    return NextResponse.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[health]', (err as Error).message);
    return NextResponse.json({ status: 'error' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
