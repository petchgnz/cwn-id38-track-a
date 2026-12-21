import { describe, expect, it } from 'vitest';
import { CSV_HEADER, bangkokDate, buildReport, buildReportRow, isValidDate, toCsv } from '@/lib/report';

describe('report rows (G9 · G10 · G11)', () => {
  it('seed cases 899/900/901', () => {
    const rows = [
      [899, 101, '89.9', 'red'],
      [900, 100, '90.0', 'none'],
      [901, 99, '90.1', 'none'],
    ] as const;
    for (const [ok, warn, rate, alert] of rows) {
      const r = buildReportRow('2026-12-21', { unit: 'U1', ok, warn, alert: 0, invalid: 0, error: 0 });
      expect(r.okRate).toBe(rate);
      expect(r.alertLevel).toBe(alert);
      expect(r.total).toBe(1000);
    }
  });

  it('UI case: 9 OK + 1 WARN + 1 INVALID + 1 ERROR -> total 12, 90.0 none; after override -> 80.0 red', () => {
    const r = buildReportRow('2026-12-21', { unit: 'U1', ok: 9, warn: 1, alert: 0, invalid: 1, error: 1 });
    expect([r.total, r.okRate, r.alertLevel]).toEqual([12, '90.0', 'none']);
    const r2 = buildReportRow('2026-12-21', { unit: 'U1', ok: 8, warn: 1, alert: 1, invalid: 1, error: 1 });
    expect([r2.total, r2.okRate, r2.alertLevel]).toEqual([12, '80.0', 'red']);
  });

  it('NA case: only INVALID + ERROR', () => {
    const r = buildReportRow('2026-12-21', { unit: 'U1', ok: 0, warn: 0, alert: 0, invalid: 1, error: 1 });
    expect([r.total, r.okRate, r.alertLevel]).toEqual([2, 'NA', 'none']);
  });

  it('buildReport includes every unit and ignores non-final statuses', () => {
    const rows = buildReport('2026-12-21', ['U1', 'U2'], [
      { unit_code: 'U1', status: 'OK', n: 9 },
      { unit_code: 'U1', status: 'WARN', n: '1' },
      { unit_code: 'U1', status: 'QUEUED', n: 4 },
    ]);
    expect(rows.map((r) => [r.unit, r.total, r.okRate])).toEqual([
      ['U1', 10, '90.0'],
      ['U2', 0, 'NA'],
    ]);
  });

  it('CSV header and row match report-row', () => {
    const rows = buildReport('2026-12-21', ['U1', 'U2'], [
      { unit_code: 'U1', status: 'OK', n: 9 },
      { unit_code: 'U1', status: 'WARN', n: 1 },
      { unit_code: 'U1', status: 'INVALID', n: 1 },
      { unit_code: 'U1', status: 'ERROR', n: 1 },
    ]);
    const lines = toCsv(rows).trimEnd().split('\n');
    expect(lines[0]).toBe('date,unit,total,ok,warn,alert,invalid,error,ok_rate');
    expect(CSV_HEADER).toBe(lines[0]);
    expect(lines[1]).toBe('2026-12-21,U1,12,9,1,0,1,1,90.0');
    expect(lines[2]).toBe('2026-12-21,U2,0,0,0,0,0,0,NA');
  });

  it('Asia/Bangkok date', () => {
    expect(bangkokDate(new Date('2026-12-21T16:59:59Z'))).toBe('2026-12-21');
    expect(bangkokDate(new Date('2026-12-21T17:00:00Z'))).toBe('2026-12-22');
    expect(isValidDate('2026-12-21')).toBe(true);
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('21/12/2026')).toBe(false);
  });
});
