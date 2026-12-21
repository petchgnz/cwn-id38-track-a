/** Shared page chrome (logo, header, build-stamp) — same markup as /results. */
import { pagesFor, type Role } from '@/lib/access';
import type { SessionUser } from '@/lib/auth';
import LogoutButton from './LogoutButton';

const PAGE_LABEL: Record<string, string> = {
  '/submit': 'ส่งงาน',
  '/results': 'ผลการตรวจ',
  '/report': 'รายงานรายวัน',
  '/telemetry': 'สถานะระบบ',
};

export function Logo({ size = 36 }: { size?: number }) {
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

function utcStamp(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}

export function BuildStamp() {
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
      {/* นาฬิกา UTC เดินทุกวินาที (เวลาปัจจุบันในทุกฉากที่อัดภาพ) */}
      <script
        dangerouslySetInnerHTML={{
          __html:
            "(function(){if(window.__sgClock)return;window.__sgClock=1;setInterval(function(){var e=document.getElementById('sg-stamp-time');if(e)e.textContent=new Date().toISOString().slice(0,19).replace('T',' ')+' UTC';},1000);})();",
        }}
      />
    </footer>
  );
}

function roleLabel(role: Role, unit: string | null): string {
  if (role === 'staff') return `ผู้ส่งงาน · หน่วยงาน ${unit ?? '-'}`;
  if (role === 'reviewer') return 'ผู้ตรวจทาน · ทุกหน่วยงาน';
  return 'ผู้ดูแลระบบ';
}

export function AppHeader({ user, current }: { user: SessionUser | null; current: string }) {
  const pages = user ? pagesFor(user.role) : [];
  return (
    <header className="border-b border-slate-800 bg-slate-900/70">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-6 py-3">
        <a href={pages[0] ?? '/login'} className="flex items-center gap-3">
          <Logo />
          <span className="text-lg font-semibold tracking-wide">SiteGate</span>
        </a>
        <nav className="flex flex-wrap gap-1 text-sm">
          {pages.map((p) => (
            <a
              key={p}
              href={p}
              className={
                p === current
                  ? 'rounded bg-amber-500/20 px-3 py-1.5 font-semibold text-amber-300'
                  : 'rounded px-3 py-1.5 text-slate-300 hover:bg-slate-800'
              }
            >
              {PAGE_LABEL[p] ?? p}
            </a>
          ))}
        </nav>
        {user ? (
          <div className="ml-auto flex items-center gap-3 text-sm text-slate-400">
            <span>
              <span className="font-medium text-slate-200">{user.username}</span> · {roleLabel(user.role, user.unitCode)}
            </span>
            <LogoutButton />
          </div>
        ) : null}
      </div>
    </header>
  );
}

export function Shell({ user, current, children }: { user: SessionUser | null; current: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader user={user} current={current} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-6">{children}</main>
      <BuildStamp />
    </div>
  );
}
