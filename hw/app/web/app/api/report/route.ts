/** GET /api/report?date=YYYY-MM-DD — reviewer only · daily per-unit report (G9 · G10). Default date = today Asia/Bangkok. */
import type { NextRequest } from 'next/server';
import { bangkokDate, fetchReport, isValidDate } from '@/lib/report';
import { db, json, jsonError, requireAction, serverError } from '../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const g = await requireAction(req, 'report');
    if (!g.ok) return g.res;
    const date = req.nextUrl.searchParams.get('date') || bangkokDate();
    if (!isValidDate(date)) return jsonError(400, 'วันที่ไม่ถูกต้อง (YYYY-MM-DD)');
    const rows = await fetchReport(await db(), date);
    return json({
      date,
      rows: rows.map((r) => ({
        date: r.date,
        unit: r.unit,
        total: r.total,
        ok: r.ok,
        warn: r.warn,
        alert: r.alert,
        invalid: r.invalid,
        error: r.error,
        ok_rate: r.okRate,
        alert_level: r.alertLevel,
      })),
    });
  } catch (err) {
    return serverError('report', err);
  }
}
