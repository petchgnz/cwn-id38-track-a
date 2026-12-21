'use client';

import { useRef, useState } from 'react';

interface Done {
  count: number;
  urgent: boolean;
  batchId: string;
}

export default function SubmitForm() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formEl = e.currentTarget;
    const input = fileRef.current;
    const urgent = (formEl.elements.namedItem('urgent') as HTMLInputElement | null)?.checked ?? false;
    const fd = new FormData();
    for (const f of Array.from(input?.files ?? [])) fd.append('files', f, f.name);
    fd.append('urgent', urgent ? 'true' : 'false');
    setBusy(true);
    setError('');
    setDone(null);
    try {
      const res = await fetch('/api/submit', { method: 'POST', body: fd, credentials: 'same-origin' });
      if (res.status === 401) {
        window.location.href = '/login';
        return;
      }
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        count?: number;
        batch_id?: string;
        urgent?: boolean;
        retry_after?: number;
      };
      if (!res.ok) {
        const ra = res.headers.get('Retry-After') ?? (body.retry_after != null ? String(body.retry_after) : '');
        setError(
          (body.error || `ส่งไม่สำเร็จ (HTTP ${res.status})`) + (res.status === 429 && ra ? ` · ลองใหม่ใน ${ra} วินาที` : ''),
        );
        return;
      }
      setDone({ count: body.count ?? 0, urgent: !!body.urgent, batchId: body.batch_id ?? '' });
      formEl.reset();
    } catch {
      setError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 max-w-xl space-y-4 rounded-lg border border-slate-800 bg-slate-900/60 p-6">
      <label className="block text-sm">
        <span className="text-slate-300">เลือกภาพ</span>
        <input
          ref={fileRef}
          data-testid="submit-files"
          type="file"
          name="files"
          multiple
          accept="image/jpeg,image/png"
          className="mt-1 block w-full text-sm text-slate-300 file:mr-3 file:rounded file:border-0 file:bg-slate-700 file:px-3 file:py-1.5 file:text-slate-100"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input data-testid="submit-urgent" type="checkbox" name="urgent" className="h-4 w-4 accent-orange-500" />
        <span>งานด่วน (ตรวจก่อน)</span>
      </label>
      {error ? (
        <p data-testid="submit-error" role="alert" className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      ) : null}
      {done ? (
        <p data-testid="submit-success" role="status" className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">
          รับงาน {done.count} ภาพ{done.urgent ? ' (ด่วน)' : ''} เข้าคิวแล้ว ·{' '}
          <a href="/results" className="underline">
            ดูผลการตรวจ
          </a>
        </p>
      ) : null}
      <button
        data-testid="submit-send"
        type="submit"
        disabled={busy}
        className="rounded bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
      >
        {busy ? 'กำลังส่ง…' : 'ส่งตรวจ'}
      </button>
    </form>
  );
}
