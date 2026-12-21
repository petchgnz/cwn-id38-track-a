/**
 * GET /api/telemetry — admin only (FR-09 · G12).
 * pending = normal items QUEUED + PROCESSING (same query as G6).
 * upstreams = UPSTREAM_LIST ∪ addresses seen in X-Upstream (DESIGN.md §6.5):
 *   count = response_count since reset
 *   state = down when the latest request to it failed (last_fail_at > last_ok_at)
 *           or it has no response in the last 30 s while another upstream has; else up.
 * Names in UPSTREAM_LIST (e.g. mock-ai-0:8101) are resolved to the ip:port that NGINX
 * reports in X-Upstream, so each upstream appears once (last good lookup is cached,
 * e.g. while a container is stopped).
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import type { Pool } from 'pg';
import { PENDING_NORMAL_SQL } from './http';

const STALE_MS = Number(process.env.TELEMETRY_STALE_MS) || 30_000; // โหมด GPU ตั้งสั้นลงได้ เพื่อให้ฉาก failover เห็น down เร็วขึ้น

interface StatsRow {
  upstream: string;
  response_count: number;
  last_response_at: Date | null;
  last_ok_at: Date | null;
  last_fail_at: Date | null;
}

interface Agg {
  upstream: string;
  count: number;
  lastResponse: number | null;
  lastOk: number | null;
  lastFail: number | null;
}

const CACHE_KEY = Symbol.for('sitegate.telemetry.dns');
const g = globalThis as unknown as Record<symbol, Map<string, string[]> | undefined>;
const dnsCache: Map<string, string[]> = (g[CACHE_KEY] ??= new Map());

const ms = (d: Date | null): number | null => (d ? new Date(d).getTime() : null);
const maxT = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));
const iso = (t: number | null): string | null => (t === null ? null : new Date(t).toISOString());

function splitHostPort(addr: string): { host: string; port: string } | null {
  const m = /^\[?([^\]]+?)\]?:(\d+)$/.exec(addr.trim());
  return m ? { host: m[1], port: m[2] } : null;
}

/** host:port → ip:port list (cached); empty list when unresolvable and never resolved before. */
async function resolveAddr(addr: string): Promise<string[]> {
  const hp = splitHostPort(addr);
  if (!hp || isIP(hp.host)) return [addr];
  try {
    const found = await lookup(hp.host, { all: true, family: 4 });
    const out = found.map((f) => `${f.address}:${hp.port}`);
    if (out.length) dnsCache.set(addr, out);
    return out.length ? out : (dnsCache.get(addr) ?? []);
  } catch {
    return dnsCache.get(addr) ?? [];
  }
}

export interface TelemetryUpstream {
  upstream: string;
  state: 'up' | 'down';
  count: number;
  last_response_at: string | null;
  last_ok_at: string | null;
  last_fail_at: string | null;
}

export interface Telemetry {
  pending: number;
  paused: boolean;
  ai_mode: string;
  upstreams: TelemetryUpstream[];
  now: string;
}

export async function computeTelemetry(pg: Pool): Promise<Telemetry> {

  const [pending, stats, state, clock] = await Promise.all([
    pg.query<{ n: number }>(PENDING_NORMAL_SQL),
    pg.query<StatsRow>(
      'SELECT upstream, response_count, last_response_at, last_ok_at, last_fail_at FROM upstream_stats',
    ),
    pg.query<{ paused: boolean }>('SELECT paused FROM dispatcher_state WHERE id = 1'),
    pg.query<{ now: Date }>('SELECT now() AS now'),
  ]);
  const now = ms(clock.rows[0]?.now ?? new Date()) ?? Date.now();

  // Aggregate stats per single address ("a, b" = failover inside one request: b answered).
  const agg = new Map<string, Agg>();
  const get = (u: string): Agg => {
    let a = agg.get(u);
    if (!a) agg.set(u, (a = { upstream: u, count: 0, lastResponse: null, lastOk: null, lastFail: null }));
    return a;
  };
  for (const r of stats.rows) {
    const parts = r.upstream.split(/\s*,\s*/).map((s) => s.trim()).filter(Boolean);
    parts.forEach((addr, i) => {
      const a = get(addr);
      if (i === parts.length - 1) {
        a.count += Number(r.response_count) || 0;
        a.lastResponse = maxT(a.lastResponse, ms(r.last_response_at));
        a.lastOk = maxT(a.lastOk, ms(r.last_ok_at));
        a.lastFail = maxT(a.lastFail, ms(r.last_fail_at));
      } else {
        a.lastFail = maxT(a.lastFail, ms(r.last_response_at) ?? ms(r.last_fail_at));
      }
    });
  }

  // Configured upstreams (UPSTREAM_LIST) that have not been seen yet.
  const listed = (process.env.UPSTREAM_LIST ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const name of listed) {
    const addrs = await resolveAddr(name);
    if (addrs.some((a) => agg.has(a))) continue;
    // Unresolvable now (e.g. container stopped before it was ever looked up): match a seen ip:port by port.
    const port = splitHostPort(name)?.port;
    if (!addrs.length && port && [...agg.keys()].some((k) => splitHostPort(k)?.port === port)) continue;
    get(addrs[0] ?? name);
  }

  const all = [...agg.values()];
  const fresh = (a: Agg) => a.lastResponse !== null && now - a.lastResponse <= STALE_MS;
  const upstreams = all
    .map((a) => {
      const failedLast = a.lastFail !== null && (a.lastOk === null || a.lastFail > a.lastOk);
      const silent = !fresh(a) && all.some((o) => o !== a && fresh(o));
      return {
        upstream: a.upstream,
        state: failedLast || silent ? ('down' as const) : ('up' as const),
        count: a.count,
        last_response_at: iso(a.lastResponse),
        last_ok_at: iso(a.lastOk),
        last_fail_at: iso(a.lastFail),
      };
    })
    .sort((x, y) => x.upstream.localeCompare(y.upstream, 'en', { numeric: true }));

  return {
    pending: Number(pending.rows[0]?.n ?? 0),
    paused: state.rows[0]?.paused ?? false,
    ai_mode: process.env.AI_MODE || 'mock',
    upstreams,
    now: new Date(now).toISOString(),
  };
}
