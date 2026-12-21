'use client';

import { useEffect, useState } from 'react';
import type { Telemetry } from '../api/_lib/telemetry';

const REFRESH_MS = 2000;

function bkk(iso: string | null): string {
  if (!iso) return '–';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '–'
    : new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Bangkok',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }).format(d);
}

export default function TelemetryView({ initial }: { initial: Telemetry }) {
  const [t, setT] = useState<Telemetry>(initial);
  const [err, setErr] = useState('');

  useEffect(() => {
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        const res = await fetch('/api/telemetry', { cache: 'no-store', credentials: 'same-origin' });
        if (res.status === 401 || res.status === 403) {
          window.location.href = '/login';
          return;
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        setT((await res.json()) as Telemetry);
        setErr('');
      } catch {
        setErr('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่…');
      } finally {
        busy = false;
      }
    };
    const id = setInterval(tick, REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  return (
    <div>
      <h1 className="text-2xl font-semibold">สถานะระบบ</h1>
      <p className="mt-1 text-sm text-slate-400">
        AI_MODE={t.ai_mode} · Dispatcher {t.paused ? 'หยุดชั่วคราว' : 'ทำงาน'} · อัปเดตทุก 2 วินาที
        {err ? <span className="ml-2 text-red-300">{err}</span> : null}
      </p>

      <div className="mt-6 grid max-w-md gap-4">
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-5">
          <div className="text-sm text-slate-400">งานปกติที่รอ/กำลังตรวจ (เพดาน 200)</div>
          <div data-testid="telemetry-pending" data-pending={t.pending} className="mt-1 text-4xl font-semibold tabular-nums">
            {t.pending}
          </div>
        </div>
      </div>

      <h2 className="mt-8 text-lg font-semibold">Upstream</h2>
      <div className="mt-3 overflow-x-auto rounded-lg border border-slate-800">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
            <tr>
              <th className="px-3 py-2">Upstream</th>
              <th className="px-3 py-2">สถานะ</th>
              <th className="px-3 py-2 text-right">จำนวนคำตอบ</th>
              <th className="px-3 py-2">ตอบล่าสุด</th>
              <th className="px-3 py-2">ล้มเหลวล่าสุด</th>
            </tr>
          </thead>
          <tbody>
            {t.upstreams.map((u) => (
              <tr
                key={u.upstream}
                data-testid="upstream-row"
                data-upstream={u.upstream}
                data-state={u.state}
                data-count={u.count}
                className="border-b border-slate-800"
              >
                <td className="px-3 py-2 font-mono">{u.upstream}</td>
                <td className="px-3 py-2">
                  <span
                    className={`rounded px-2 py-0.5 text-xs font-semibold ${
                      u.state === 'up' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/20 text-red-300'
                    }`}
                  >
                    {u.state}
                  </span>
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{u.count}</td>
                <td className="px-3 py-2 font-mono text-xs text-slate-400">{bkk(u.last_response_at)}</td>
                <td className="px-3 py-2 font-mono text-xs text-slate-400">{bkk(u.last_fail_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
