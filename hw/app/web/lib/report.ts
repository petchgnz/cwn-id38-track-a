/**
 * Daily report (G9 · G10 · G11). The /report page, GET /api/report and
 * GET /api/report/csv all use these functions so the numbers always match.
 * Rate math comes from rules.ts (integer tenths of a percent).
 */
import { FINAL_STATUSES, formatRateTenths, isRedRate, okRateTenths, type FinalStatus } from './rules';
import type { Queryable } from './auth';

export const REPORT_TZ = 'Asia/Bangkok';
export const CSV_COLUMNS = ['date', 'unit', 'total', 'ok', 'warn', 'alert', 'invalid', 'error', 'ok_rate'] as const;
export const CSV_HEADER = CSV_COLUMNS.join(',');

export interface UnitCounts {
  unit: string;
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
}

export interface ReportRow extends UnitCounts {
  date: string;
  /** ok + warn + alert + invalid + error (final items only) */
  total: number;
  /** tenths of a percent, null = NA */
  rateTenths: number | null;
  /** '90.0' or 'NA' */
  okRate: string;
  /** data-alert value */
  alertLevel: 'red' | 'none';
}

/** YYYY-MM-DD of `now` in Asia/Bangkok. */
export function bangkokDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: REPORT_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isValidDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function emptyCounts(unit: string): UnitCounts {
  return { unit, ok: 0, warn: 0, alert: 0, invalid: 0, error: 0 };
}

export function buildReportRow(date: string, c: UnitCounts): ReportRow {
  const rateTenths = okRateTenths(c.ok, c.warn, c.alert);
  return {
    ...c,
    date,
    total: c.ok + c.warn + c.alert + c.invalid + c.error,
    rateTenths,
    okRate: formatRateTenths(rateTenths),
    alertLevel: isRedRate(rateTenths) ? 'red' : 'none',
  };
}

const KEY: Record<FinalStatus, keyof Omit<UnitCounts, 'unit'>> = {
  OK: 'ok',
  WARN: 'warn',
  ALERT: 'alert',
  INVALID: 'invalid',
  ERROR: 'error',
};

export interface StatusCountRow {
  unit_code: string;
  status: string;
  n: number | string;
}

/**
 * Builds one row per unit (every unit in `units` appears, even with zero items)
 * from grouped (unit, status, count) rows. Non-final statuses are ignored.
 */
export function buildReport(date: string, units: readonly string[], counts: readonly StatusCountRow[]): ReportRow[] {
  const map = new Map<string, UnitCounts>();
  for (const u of units) map.set(u, emptyCounts(u));
  for (const r of counts) {
    if (!(FINAL_STATUSES as readonly string[]).includes(r.status)) continue;
    const c = map.get(r.unit_code) ?? emptyCounts(r.unit_code);
    c[KEY[r.status as FinalStatus]] += Number(r.n);
    map.set(r.unit_code, c);
  }
  return [...map.values()].sort((a, b) => a.unit.localeCompare(b.unit)).map((c) => buildReportRow(date, c));
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsvLine(r: ReportRow): string {
  return [r.date, r.unit, r.total, r.ok, r.warn, r.alert, r.invalid, r.error, r.okRate].map(csvCell).join(',');
}

/** G11: header line + one line per unit, LF line endings. */
export function toCsv(rows: readonly ReportRow[]): string {
  return [CSV_HEADER, ...rows.map(toCsvLine)].join('\n') + '\n';
}

/** Uses the status after override (items.status); the day is items.submit_date (Asia/Bangkok). */
export const REPORT_COUNTS_SQL = `
  SELECT unit_code, status, count(*)::int AS n
    FROM items
   WHERE submit_date = $1::date
     AND status IN ('OK','WARN','ALERT','INVALID','ERROR')
   GROUP BY unit_code, status`;

export const REPORT_UNITS_SQL = 'SELECT code FROM units ORDER BY code';

export async function fetchReport(db: Queryable, date: string): Promise<ReportRow[]> {
  const units = await db.query<{ code: string }>(REPORT_UNITS_SQL);
  const counts = await db.query<StatusCountRow>(REPORT_COUNTS_SQL, [date]);
  return buildReport(
    date,
    units.rows.map((u) => u.code),
    counts.rows,
  );
}
