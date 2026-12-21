'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface ApiRow {
  unit: string;
  total: number;
  ok: number;
  warn: number;
  alert: number;
  invalid: number;
  error: number;
  ok_rate: string;
  alert_level: 'red' | 'none';
}

const REFRESH_MS = 2000;

export default function ReportView({ initialDate, initialRows }: { initialDate: string; initialRows: ApiRow[] }) {
  const [date, setDate] = useState(initialDate);
  const [rows, setRows] = useState<ApiRow[]>(initialRows);
  const [err, setErr] = useState('');
  const dateRef = useRef(date);
  dateRef.current = date;

  const load = useCallback(async (d: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    try {
      const res = await fetch(`/api/report?date=${encodeURIComponent(d)}`, { cache: 'no-store', credentials: 'same-origin' });
      if (res.status === 401 || res.status === 403) {
        window.location.href = '/login';
        return;
      }
      const body = (await res.json()) as { date?: string; rows?: ApiRow[]; error?: string };
      if (!res.ok) {
        setErr(body.error || `HTTP ${res.status}`);
        return;
      }
      if (d === dateRef.current) {
        setRows(body.rows ?? []);
        setErr('');
      }
    } catch {
      setErr('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
    }
  }, []);

  useEffect(() => {
    const t = setInterval(() => void load(dateRef.current), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  function onDate(v: string) {
    setDate(v);
    dateRef.current = v;
    const url = new URL(window.location.href);
    url.searchParams.set('date', v);
    window.history.replaceState(null, '', url.toString());
    void load(v);
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">รายงานรายวัน</h1>
          <p className="mt-1 text-sm text-slate-400">
            อัตราปกติ = OK ÷ (OK + WARN + ALERT) · ไม่นับ INVALID และ ERROR · ต่ำกว่า 90.0% แสดงสีแดง · วันตามเวลาไทย
          </p>
        </div>
        <div className="flex items-end gap-3">
          <label className="text-sm">
            <span className="block text-slate-300">วันที่</span>
            <input
              data-testid="report-date"
              type="date"
              value={date}
              onChange={(e) => onDate(e.target.value)}
              className="mt-1 rounded border border-slate-700 bg-slate-950 px-3 py-1.5 [color-scheme:dark]"
            />
          </label>
          <a
            data-testid="report-export-csv"
            href={`/api/report/csv?date=${encodeURIComponent(date)}`}
            download={`sitegate-report-${date}.csv`}
            className="rounded bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
          >
            ดาวน์โหลด CSV
          </a>
        </div>
      </div>
      {err ? <p className="mt-3 text-sm text-red-300">{err}</p> : null}
      <div className="mt-6 overflow-x-auto rounded-lg border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
            <tr>
              <th className="px-3 py-2">หน่วยงาน</th>
              <th className="px-3 py-2 text-right">ทั้งหมด</th>
              <th className="px-3 py-2 text-right">OK</th>
              <th className="px-3 py-2 text-right">WARN</th>
              <th className="px-3 py-2 text-right">ALERT</th>
              <th className="px-3 py-2 text-right">INVALID</th>
              <th className="px-3 py-2 text-right">ERROR</th>
              <th className="px-3 py-2 text-right">อัตราปกติ (%)</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.unit}
                data-testid="report-row"
                data-unit={r.unit}
                data-ok-rate={r.ok_rate}
                data-alert={r.alert_level}
                data-total={r.total}
                data-n-ok={r.ok}
                data-n-warn={r.warn}
                data-n-alert={r.alert}
                data-n-invalid={r.invalid}
                data-n-error={r.error}
                className={`border-b border-slate-800 ${r.alert_level === 'red' ? 'bg-red-500/15' : ''}`}
              >
                <td className="px-3 py-2 font-semibold">{r.unit}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.total}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.ok}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.warn}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.alert}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.invalid}</td>
                <td className="px-3 py-2 text-right tabular-nums">{r.error}</td>
                <td className={`px-3 py-2 text-right font-semibold tabular-nums ${r.alert_level === 'red' ? 'text-red-400' : 'text-emerald-300'}`}>
                  {r.ok_rate}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
