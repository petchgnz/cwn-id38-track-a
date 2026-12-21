/**
 * GET /api/report/csv?date=YYYY-MM-DD — reviewer only (G11).
 * Columns: date,unit,total,ok,warn,alert,invalid,error,ok_rate — same numbers as report-row (lib/report.ts).
 */
import type { NextRequest } from 'next/server';
import { bangkokDate, fetchReport, isValidDate, toCsv } from '@/lib/report';
import { db, jsonError, requireAction, serverError } from '../../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const g = await requireAction(req, 'report');
    if (!g.ok) return g.res;
    const date = req.nextUrl.searchParams.get('date') || bangkokDate();
    if (!isValidDate(date)) return jsonError(400, 'วันที่ไม่ถูกต้อง (YYYY-MM-DD)');
    const csv = toCsv(await fetchReport(await db(), date));
    return new Response(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="sitegate-report-${date}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return serverError('report csv', err);
  }
}
