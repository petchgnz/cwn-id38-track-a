'use client';

export default function LogoutButton() {
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
        } catch {
          /* ignore */
        }
        window.location.href = '/login';
      }}
      className="rounded border border-slate-700 px-3 py-1 hover:bg-slate-800"
    >
      ออกจากระบบ
    </button>
  );
}
