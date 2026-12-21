/**
 * /results — every item the user may see in one page, no paging (>= 300 rows), newest on top,
 * refreshed from GET /api/items every 1 s (DESIGN.md §7 ส่วนที่ 4 · FR-06 · G8 · G12).
 *
 *   staff    → own unit only
 *   reviewer → all units + override dialog (override-open/status/reason/submit/error)
 *   others / not logged in → redirect to /login
 *
 * Server component: checks the session, renders the first set of rows and the build-stamp. A small
 * next/script loop keeps rows live and runs the override dialog. It is idempotent across client-side
 * navigations: it starts once per tab and only acts while #sg-results is on the page.
 */
import type { Metadata } from 'next';
import Script from 'next/script';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ensureMigrated } from '@/db/migrate';
import { pool } from '@/lib/db';
import { can, LOGIN_PATH, pagesFor, unitScope, type Role } from '@/lib/access';
import { getSessionUser, SESSION_COOKIE, type SessionUser } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'ผลการตรวจ · SiteGate',
};

const REFRESH_MS = 1000;
const OVERRIDE_STATUSES = ['OK', 'WARN', 'ALERT', 'INVALID'] as const;

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

interface ItemRow {
  id: string;
  filename: string;
  unit: string;
  urgent: boolean;
  status: string;
  original_status: string | null;
  seq: number | string | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  p: number | null;
  nh: number | null;
  nm: number | null;
  nv: number | null;
  created_at: Date | string;
  override_count: number;
}

/** Same rows and order as GET /api/items. */
const ITEMS_SQL = `
  SELECT i.id, i.original_filename AS filename, i.unit_code AS unit, i.urgent,
         i.status, i.original_status, i.seq, i.attempts,
         i.x_upstream AS upstream, i.x_request_id AS request_id,
         i.p, i.nh, i.nm, i.nv, i.created_at,
         (SELECT count(*)::int FROM overrides o WHERE o.item_id = i.id) AS override_count
    FROM items i
   WHERE ($1::text IS NULL OR i.unit_code = $1)
   ORDER BY i.created_at DESC, i.enqueue_order DESC`;

async function loadUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  await ensureMigrated();
  return getSessionUser(pool(), token);
}

// ---------------------------------------------------------------------------
// Formatting (the inline script below formats the same way)
// ---------------------------------------------------------------------------

const STATUS_TH: Record<string, string> = {
  QUEUED: 'รอคิว',
  PROCESSING: 'กำลังตรวจ',
  OK: 'ผ่าน',
  WARN: 'เตือน',
  ALERT: 'อันตราย',
  INVALID: 'ภาพใช้ไม่ได้',
  ERROR: 'ผิดพลาด',
};

const BADGE_BASE = 'inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold ring-1 ring-inset';
const STATUS_BADGE: Record<string, string> = {
  QUEUED: 'bg-slate-500/15 text-slate-300 ring-slate-500/40',
  PROCESSING: 'bg-sky-500/15 text-sky-300 ring-sky-500/40',
  OK: 'bg-emerald-500/15 text-emerald-300 ring-emerald-500/40',
  WARN: 'bg-amber-500/15 text-amber-300 ring-amber-500/40',
  ALERT: 'bg-red-500/20 text-red-300 ring-red-500/50',
  INVALID: 'bg-violet-500/15 text-violet-300 ring-violet-500/40',
  ERROR: 'bg-fuchsia-500/15 text-fuchsia-300 ring-fuchsia-500/40',
};

const PAGE_LABEL: Record<string, string> = {
  '/submit': 'ส่งงาน',
  '/results': 'ผลการตรวจ',
  '/report': 'รายงานรายวัน',
  '/telemetry': 'สถานะระบบ',
};

const BKK_FMT = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Bangkok',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function bkk(v: Date | string | null): string {
  if (!v) return '–';
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? '–' : BKK_FMT.format(d);
}

function utcStamp(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}

function str(v: unknown): string {
  return v === null || v === undefined ? '' : String(v);
}

function roleLabel(role: Role, unit: string | null): string {
  if (role === 'staff') return `ผู้ส่งงาน · หน่วยงาน ${unit ?? '-'}`;
  if (role === 'reviewer') return 'ผู้ตรวจทาน · ทุกหน่วยงาน';
  return 'ผู้ดูแลระบบ';
}

// ---------------------------------------------------------------------------
// Static pieces
// ---------------------------------------------------------------------------

/** SiteGate logo (B02) inlined so the page does not depend on a public/ file. */
function Logo({ size = 36 }: { size?: number }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width={size} height={size} role="img" aria-label="SiteGate logo">
      <title>SiteGate</title>
      <rect x="2" y="2" width="60" height="60" rx="10" fill="#3A3F44" />
      <path d="M18 30 Q18 12 32 12 Q46 12 46 30 Z" fill="#F5B700" />
      <path d="M24 26 Q24 19 32 18" fill="none" stroke="#FFE28A" strokeWidth="2" strokeLinecap="round" />
      <rect x="31" y="14" width="2" height="16" fill="#D99A00" />
      <rect x="12" y="28" width="40" height="5" rx="2.5" fill="#F5B700" />
      <rect x="12" y="32" width="40" height="1.5" fill="#D99A00" />
      <rect x="10" y="37" width="6" height="19" fill="#6B7177" />
      <rect x="48" y="37" width="6" height="19" fill="#6B7177" />
      <rect x="10" y="37" width="44" height="4" fill="#6B7177" />
      <g stroke="#6B7177" strokeWidth="2">
        <line x1="22" y1="41" x2="22" y2="56" />
        <line x1="28" y1="41" x2="28" y2="56" />
        <line x1="36" y1="41" x2="36" y2="56" />
        <line x1="42" y1="41" x2="42" y2="56" />
      </g>
      <rect x="6" y="56" width="52" height="3" rx="1.5" fill="#F5B700" />
    </svg>
  );
}

function BuildStamp() {
  const tag = (process.env.STUDENT_TAG || 'hw-38a-6aagwb').trim();
  const mode = (process.env.AI_MODE || 'mock').trim();
  const commit = (process.env.GIT_COMMIT || 'dev').trim().slice(0, 7) || 'dev';
  const vast = (process.env.VAST_INSTANCE_ID || '').trim();
  const showVast = mode === 'gpu';
  return (
    <footer
      data-testid="build-stamp"
      data-student-tag={tag}
      data-ai-mode={mode}
      data-commit={commit}
      data-vast-instance={showVast ? vast : ''}
      className="fixed inset-x-0 bottom-0 z-50 border-t border-slate-800 bg-slate-950/95 px-6 py-2 font-mono text-xs text-slate-400"
    >
      SiteGate · <span>{tag}</span> · AI_MODE=<span>{mode}</span> · commit <span>{commit}</span> ·{' '}
      <span id="sg-stamp-time">{utcStamp(new Date())}</span>
      {showVast ? (
        <>
          {' '}· Vast.ai instance <span>{vast || '-'}</span>
        </>
      ) : null}
    </footer>
  );
}

function ResultRow({ it, reviewer }: { it: ItemRow; reviewer: boolean }) {
  const status = str(it.status);
  const orig = str(it.original_status);
  const hasCounts = it.p !== null && it.p !== undefined;
  return (
    <tr
      data-testid="result-row"
      data-id={it.id}
      data-item={str(it.filename)}
      data-unit={str(it.unit)}
      data-urgent={it.urgent ? 'true' : 'false'}
      data-status={status}
      data-original-status={orig}
      data-seq={str(it.seq)}
      data-attempts={str(it.attempts ?? 0)}
      data-upstream={str(it.upstream)}
      data-request-id={str(it.request_id)}
      className="border-b border-slate-800 hover:bg-slate-900/60"
    >
      <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-300">{it.seq === null || it.seq === undefined ? '–' : str(it.seq)}</td>
      <td className="max-w-[18rem] px-3 py-2">
        <span className="break-all">{str(it.filename)}</span>
        {it.urgent ? <span className="ml-2 rounded bg-orange-500/20 px-1.5 py-0.5 text-xs font-semibold text-orange-300">ด่วน</span> : null}
      </td>
      <td className="px-3 py-2">{str(it.unit)}</td>
      <td className="px-3 py-2">
        <span className={`${BADGE_BASE} ${STATUS_BADGE[status] ?? STATUS_BADGE.QUEUED}`}>
          {status} <span className="font-normal">{STATUS_TH[status] ?? ''}</span>
        </span>
        {orig && orig !== status ? <div className="mt-1 text-xs text-slate-400">เดิม: {orig}</div> : null}
        {it.override_count > 0 ? <div className="mt-1 text-xs text-slate-500">แก้ผล {it.override_count} ครั้ง</div> : null}
      </td>
      <td className="px-3 py-2 font-mono text-xs text-slate-300">{hasCounts ? `P${it.p} H${it.nh} M${it.nm} V${it.nv}` : '–'}</td>
      <td className="px-3 py-2 text-center tabular-nums">{str(it.attempts ?? 0)}</td>
      <td className="px-3 py-2 font-mono text-xs text-slate-400">
        <div>{str(it.upstream) || '–'}</div>
        <div className="break-all text-slate-500">{str(it.request_id)}</div>
      </td>
      <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-400">{bkk(it.created_at)}</td>
      {reviewer ? (
        <td className="px-3 py-2">
          <button
            type="button"
            data-testid="override-open"
            data-id={it.id}
            className="rounded border border-slate-600 px-2 py-1 text-xs hover:border-amber-400 hover:text-amber-300"
          >
            แก้ผล
          </button>
        </td>
      ) : null}
    </tr>
  );
}

// ---------------------------------------------------------------------------
// Live refresh + override dialog (plain JS; must render rows exactly like ResultRow)
// ---------------------------------------------------------------------------

const SCRIPT = `
(function () {
  if (window.__sgResultsLoop) return;
  window.__sgResultsLoop = true;
  var REFRESH_MS = ${REFRESH_MS};
  var TH = ${JSON.stringify(STATUS_TH)};
  var BADGE_BASE = ${JSON.stringify(BADGE_BASE)};
  var BADGE = ${JSON.stringify(STATUS_BADGE)};
  var OVERRIDABLE = ${JSON.stringify(OVERRIDE_STATUSES)};
  var REASON_MIN = 10;
  var busy = false, lastSig = '', lastRoot = null, items = [];
  var fmt = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

  function s(v) { return v === null || v === undefined ? '' : String(v); }
  function esc(v) {
    return s(v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function bkk(v) { if (!v) return '–'; var d = new Date(v); return isNaN(d.getTime()) ? '–' : fmt.format(d); }
  function root() { return document.getElementById('sg-results'); }

  function rowHtml(it, reviewer) {
    var st = s(it.status), orig = s(it.original_status), hasCounts = it.p !== null && it.p !== undefined;
    var h = '<tr data-testid="result-row" data-id="' + esc(it.id) + '" data-item="' + esc(it.filename) +
      '" data-unit="' + esc(it.unit) + '" data-urgent="' + (it.urgent ? 'true' : 'false') +
      '" data-status="' + esc(st) + '" data-original-status="' + esc(orig) + '" data-seq="' + esc(it.seq) +
      '" data-attempts="' + esc(it.attempts == null ? 0 : it.attempts) + '" data-upstream="' + esc(it.upstream) +
      '" data-request-id="' + esc(it.request_id) + '" class="border-b border-slate-800 hover:bg-slate-900/60">';
    h += '<td class="px-3 py-2 text-right font-mono tabular-nums text-slate-300">' + (it.seq == null ? '–' : esc(it.seq)) + '</td>';
    h += '<td class="max-w-[18rem] px-3 py-2"><span class="break-all">' + esc(it.filename) + '</span>' +
      (it.urgent ? '<span class="ml-2 rounded bg-orange-500/20 px-1.5 py-0.5 text-xs font-semibold text-orange-300">ด่วน</span>' : '') + '</td>';
    h += '<td class="px-3 py-2">' + esc(it.unit) + '</td>';
    h += '<td class="px-3 py-2"><span class="' + BADGE_BASE + ' ' + (BADGE[st] || BADGE.QUEUED) + '">' + esc(st) +
      ' <span class="font-normal">' + esc(TH[st] || '') + '</span></span>' +
      (orig && orig !== st ? '<div class="mt-1 text-xs text-slate-400">เดิม: ' + esc(orig) + '</div>' : '') +
      (it.override_count > 0 ? '<div class="mt-1 text-xs text-slate-500">แก้ผล ' + esc(it.override_count) + ' ครั้ง</div>' : '') + '</td>';
    h += '<td class="px-3 py-2 font-mono text-xs text-slate-300">' +
      (hasCounts ? 'P' + esc(it.p) + ' H' + esc(it.nh) + ' M' + esc(it.nm) + ' V' + esc(it.nv) : '–') + '</td>';
    h += '<td class="px-3 py-2 text-center tabular-nums">' + esc(it.attempts == null ? 0 : it.attempts) + '</td>';
    h += '<td class="px-3 py-2 font-mono text-xs text-slate-400"><div>' + (esc(it.upstream) || '–') +
      '</div><div class="break-all text-slate-500">' + esc(it.request_id) + '</div></td>';
    h += '<td class="whitespace-nowrap px-3 py-2 font-mono text-xs text-slate-400">' + bkk(it.created_at) + '</td>';
    if (reviewer) {
      h += '<td class="px-3 py-2"><button type="button" data-testid="override-open" data-id="' + esc(it.id) +
        '" class="rounded border border-slate-600 px-2 py-1 text-xs hover:border-amber-400 hover:text-amber-300">แก้ผล</button></td>';
    }
    return h + '</tr>';
  }

  function setText(id, text) { var el = document.getElementById(id); if (el) el.textContent = text; }

  function stampFrom(res) {
    var d = res && res.headers ? new Date(res.headers.get('date') || '') : new Date(NaN);
    if (isNaN(d.getTime())) return;
    setText('sg-stamp-time', d.toISOString().slice(0, 19).replace('T', ' ') + ' UTC');
  }

  function render(r, list) {
    var tbody = document.getElementById('sg-rows');
    if (!tbody) return;
    var reviewer = r.getAttribute('data-role') === 'reviewer';
    var out = [];
    for (var i = 0; i < list.length; i++) out.push(rowHtml(list[i], reviewer));
    tbody.innerHTML = out.join('');
    setText('sg-count', String(list.length));
    var empty = document.getElementById('sg-empty');
    if (empty) empty.hidden = list.length > 0;
  }

  function tick(force) {
    var r = root();
    if (!r) { lastRoot = null; return; }
    if (r !== lastRoot) { lastRoot = r; lastSig = ''; }
    if (busy && !force) return;
    busy = true;
    fetch('/api/items', { cache: 'no-store', credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (res) {
        stampFrom(res);
        if (res.status === 401 || res.status === 403) { window.location.href = '/login'; return null; }
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (body) {
        if (!body) return;
        var list = Array.isArray(body.items) ? body.items : [];
        items = list;
        var sig = JSON.stringify(list);
        var cur = root();
        if (cur && sig !== lastSig) { lastSig = sig; render(cur, list); }
        setText('sg-live', 'อัปเดตล่าสุด ' + fmt.format(new Date()) + ' (เวลาไทย)');
      })
      .catch(function () { setText('sg-live', 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กำลังลองใหม่…'); })
      .then(function () { busy = false; });
  }

  function showError(msg) {
    var el = document.getElementById('sg-ov-error');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
  }

  function findItem(id) {
    for (var i = 0; i < items.length; i++) if (s(items[i].id) === id) return items[i];
    var tr = document.querySelector('tr[data-testid="result-row"][data-id="' + id + '"]');
    return tr ? { id: id, filename: tr.getAttribute('data-item'), status: tr.getAttribute('data-status'), unit: tr.getAttribute('data-unit') } : null;
  }

  function openDialog(id) {
    var dlg = document.getElementById('sg-ov-dialog');
    if (!dlg) return;
    var it = findItem(id) || { id: id };
    dlg.setAttribute('data-item-id', id);
    setText('sg-ov-target', s(it.filename) + ' · หน่วยงาน ' + s(it.unit) + ' · สถานะปัจจุบัน ' + s(it.status));
    var sel = document.getElementById('sg-ov-status');
    if (sel) sel.value = OVERRIDABLE.indexOf(s(it.status)) >= 0 ? s(it.status) : 'OK';
    var reason = document.getElementById('sg-ov-reason');
    if (reason) reason.value = '';
    showError('');
    var btn = document.getElementById('sg-ov-submit');
    if (btn) btn.disabled = false;
    if (typeof dlg.showModal === 'function') { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute('open', '');
    if (reason) reason.focus();
  }

  function closeDialog() {
    var dlg = document.getElementById('sg-ov-dialog');
    if (!dlg) return;
    if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
  }

  function submitOverride() {
    var dlg = document.getElementById('sg-ov-dialog');
    var id = dlg ? dlg.getAttribute('data-item-id') : '';
    var status = (document.getElementById('sg-ov-status') || {}).value || '';
    var reason = (document.getElementById('sg-ov-reason') || {}).value || '';
    if (!id) { showError('ไม่พบรายการที่จะแก้ผล'); return; }
    if (Array.from(reason.trim()).length < REASON_MIN) { showError('เหตุผลต้องมีอย่างน้อย ' + REASON_MIN + ' ตัวอักษร'); return; }
    var btn = document.getElementById('sg-ov-submit');
    if (btn) btn.disabled = true;
    showError('');
    fetch('/api/items/' + encodeURIComponent(id) + '/override', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ status: status, reason: reason }),
    })
      .then(function (res) {
        if (res.status === 401) { window.location.href = '/login'; return null; }
        return res.json().catch(function () { return {}; }).then(function (body) { return { res: res, body: body || {} }; });
      })
      .then(function (r) {
        if (!r) return;
        if (!r.res.ok) { showError(r.body.error || ('แก้ผลไม่สำเร็จ (HTTP ' + r.res.status + ')')); return; }
        closeDialog();
        tick(true);
      })
      .catch(function () { showError('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาลองใหม่'); })
      .then(function () { if (btn) btn.disabled = false; });
  }

  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('[data-testid="override-open"],[data-sg-ov-cancel],[data-sg-logout]') : null;
    if (!t || !root()) return;
    if (t.hasAttribute('data-sg-logout')) {
      e.preventDefault();
      fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' })
        .catch(function () {})
        .then(function () { window.location.href = '/login'; });
      return;
    }
    e.preventDefault();
    if (t.hasAttribute('data-sg-ov-cancel')) closeDialog();
    else openDialog(t.getAttribute('data-id') || '');
  });

  document.addEventListener('submit', function (e) {
    if (!e.target || e.target.id !== 'sg-ov-form') return;
    e.preventDefault();
    submitOverride();
  });

  tick(false);
  setInterval(function () { tick(false); }, REFRESH_MS);
})();
`;

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default async function ResultsPage() {
  const user = await loadUser();
  if (!user || !can(user, 'items:read')) redirect(LOGIN_PATH);

  const scope = unitScope(user);
  const { rows } = await pool().query<ItemRow>(ITEMS_SQL, [scope]);
  const reviewer = can(user, 'override');
  const pages = pagesFor(user.role);

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-800 bg-slate-900/70">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-6 py-3">
          <a href={pages[0] ?? '/results'} className="flex items-center gap-3">
            <Logo />
            <span className="text-lg font-semibold tracking-wide">SiteGate</span>
          </a>
          <nav className="flex flex-wrap gap-1 text-sm">
            {pages.map((p) => (
              <a
                key={p}
                href={p}
                className={
                  p === '/results'
                    ? 'rounded bg-amber-500/20 px-3 py-1.5 font-semibold text-amber-300'
                    : 'rounded px-3 py-1.5 text-slate-300 hover:bg-slate-800'
                }
              >
                {PAGE_LABEL[p] ?? p}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm text-slate-400">
            <span>
              <span className="font-medium text-slate-200">{user.username}</span> · {roleLabel(user.role, user.unitCode)}
            </span>
            <button type="button" data-sg-logout="" className="rounded border border-slate-700 px-3 py-1 hover:bg-slate-800">
              ออกจากระบบ
            </button>
          </div>
        </div>
      </header>

      <main
        id="sg-results"
        data-role={user.role}
        data-unit-scope={scope ?? ''}
        className="mx-auto w-full max-w-7xl flex-1 px-6 py-6"
      >
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h1 className="text-2xl font-semibold">ผลการตรวจ</h1>
            <p className="mt-1 text-sm text-slate-400">
              {scope ? `รายการของหน่วยงาน ${scope}` : 'รายการของทุกหน่วยงาน'} · ทั้งหมด{' '}
              <span id="sg-count" className="font-semibold text-slate-200">
                {rows.length}
              </span>{' '}
              รายการ · รายการใหม่อยู่บนสุด · ไม่แบ่งหน้า
            </p>
          </div>
          <p id="sg-live" className="text-xs text-slate-500" aria-live="polite">
            รีเฟรชอัตโนมัติทุก 1 วินาที
          </p>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-800">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
              <tr>
                <th className="px-3 py-2 text-right" title="ลำดับที่ Dispatcher หยิบครั้งแรก">ลำดับ</th>
                <th className="px-3 py-2">ไฟล์</th>
                <th className="px-3 py-2">หน่วยงาน</th>
                <th className="px-3 py-2">สถานะ</th>
                <th className="px-3 py-2" title="คน หมวก หน้ากาก เสื้อสะท้อนแสง">ผลนับ</th>
                <th className="px-3 py-2 text-center">ครั้งที่ส่ง AI</th>
                <th className="px-3 py-2">Upstream · Request ID</th>
                <th className="px-3 py-2">เวลาส่ง (ไทย)</th>
                {reviewer ? <th className="px-3 py-2">แก้ผล</th> : null}
              </tr>
            </thead>
            <tbody id="sg-rows">
              {rows.map((it) => (
                <ResultRow key={it.id} it={it} reviewer={reviewer} />
              ))}
            </tbody>
          </table>
          <p id="sg-empty" hidden={rows.length > 0} className="px-4 py-10 text-center text-slate-500">
            ยังไม่มีรายการ
          </p>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          ผลนับ: P = คน · H = ไม่สวมหมวก · M = ไม่สวมหน้ากาก · V = ไม่สวมเสื้อสะท้อนแสง
        </p>

        {reviewer ? (
          <dialog
            id="sg-ov-dialog"
            aria-labelledby="sg-ov-title"
            className="w-full max-w-md rounded-lg border border-slate-700 bg-slate-900 p-0 text-slate-100 backdrop:bg-black/60"
          >
            <form id="sg-ov-form" method="dialog" className="space-y-4 p-6">
              <div>
                <h2 id="sg-ov-title" className="text-lg font-semibold">
                  แก้ผลการตรวจ
                </h2>
                <p id="sg-ov-target" className="mt-1 break-all text-sm text-slate-400" />
              </div>
              <label className="block text-sm">
                <span className="mb-1 block text-slate-300">สถานะใหม่</span>
                <select
                  id="sg-ov-status"
                  name="status"
                  data-testid="override-status"
                  defaultValue="OK"
                  className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2"
                >
                  {OVERRIDE_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st} · {STATUS_TH[st]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-slate-300">เหตุผล (อย่างน้อย 10 ตัวอักษร)</span>
                <textarea
                  id="sg-ov-reason"
                  name="reason"
                  data-testid="override-reason"
                  rows={3}
                  className="w-full rounded border border-slate-700 bg-slate-950 px-3 py-2"
                />
              </label>
              <p
                id="sg-ov-error"
                data-testid="override-error"
                role="alert"
                hidden
                className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-300"
              />
              <div className="flex justify-end gap-2">
                <button type="button" data-sg-ov-cancel="" className="rounded border border-slate-700 px-4 py-2 text-sm hover:bg-slate-800">
                  ยกเลิก
                </button>
                <button
                  id="sg-ov-submit"
                  type="submit"
                  data-testid="override-submit"
                  className="rounded bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                >
                  บันทึกการแก้ผล
                </button>
              </div>
            </form>
          </dialog>
        ) : null}
      </main>

      <BuildStamp />
      <Script id="sg-results-live" strategy="afterInteractive">
        {SCRIPT}
      </Script>
    </div>
  );
}
