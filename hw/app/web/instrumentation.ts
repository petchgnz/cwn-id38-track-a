/**
 * Server boot hook (Next.js instrumentation). In the Node runtime only:
 * migrate + seed (retrying until PostgreSQL is reachable), then start the Outbox Dispatcher
 * (DESIGN.md §6 — the Dispatcher runs inside the `web` process).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const { ensureMigrated } = await import('./db/migrate');
  const { startDispatcher } = await import('./dispatcher');
  for (let i = 1; ; i++) {
    try {
      await ensureMigrated();
      break;
    } catch (err) {
      console.error(`[boot] migrate attempt ${i} failed:`, (err as Error).message);
      await new Promise((r) => setTimeout(r, Math.min(5000, 500 * i)));
    }
  }
  startDispatcher();
}
