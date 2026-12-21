/**
 * SiteGate Outbox Dispatcher (DESIGN.md §6.3 G4 · §6.4 G5 · §6.5 upstream_stats).
 *
 * Runs inside the `web` process as N concurrent workers (DISPATCH_CONCURRENCY, default 6).
 * Every worker claims through the same transaction, which first locks
 * `dispatcher_state (id = 1)` FOR UPDATE, so `seq` and the G4 urgent/normal run are
 * serialized across workers while the HTTP calls themselves run concurrently.
 *
 *   startDispatcher()   idempotent, safe to call from instrumentation / route modules
 *   stopDispatcher()    waits for in-flight items to finish their current attempt loop
 *   wakeDispatcher()    cut idle sleep short (e.g. right after POST /api/submit)
 *   getDispatcherTelemetry()  in-process counters for /api/telemetry
 *
 * Direct run (debug): `npx tsx dispatcher/index.ts` (from web/).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PoolClient } from 'pg';
import { pool } from '../lib/db';
import {
  ATTEMPT_TIMEOUT_MS,
  MAX_ATTEMPTS,
  RETRY_DELAY_MS,
  canRetry,
  evaluateStatus,
  isWithinTimeout,
  nextConsecutiveUrgent,
  parseAnswer,
  pickGroup,
  type Answer,
  type PickGroup,
  type Status,
} from '../lib/rules';

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const DEFAULT_CONCURRENCY = 6; // DESIGN.md §6 / .env.example DISPATCH_CONCURRENCY=6
const MAX_CONCURRENCY = 32;
const IDLE_WAIT_MS = 200; // empty queue
const PAUSED_WAIT_MS = 200; // §6.3 step 2
const DB_ERROR_WAIT_MS = 1000;
const RECOVER_AFTER = '3 minutes'; // §6.4 step 6
const DETECT_PATH = '/v1/detect';
const DETECT_MODEL = 'trained'; // web always sends "trained" (§5.2)

function envInt(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim();
  const n = raw ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

function config() {
  return {
    concurrency: envInt('DISPATCH_CONCURRENCY', DEFAULT_CONCURRENCY, 1, MAX_CONCURRENCY),
    baseUrl: (process.env.AI_BASE_URL || 'http://nginx:8080').replace(/\/+$/, ''),
    apiKey: process.env.AI_API_KEY || '',
    uploadsDir: process.env.UPLOADS_DIR || '/data/uploads',
  };
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ClaimedItem {
  id: string;
  original_filename: string;
  storage_path: string;
  urgent: boolean;
  seq: number;
  attempts: number;
  recovered: boolean;
}

interface RawBox {
  cls: string;
  conf: number;
  xyxy: [number, number, number, number];
}

interface DetectSuccess {
  model: string;
  answer: Answer;
  raw: Record<string, unknown>;
  boxes: RawBox[];
  confThreshold: number | null;
}

interface AttemptResult {
  ok: boolean;
  httpStatus: number | null;
  xUpstream: string | null;
  xRequestId: string | null;
  latencyMs: number;
  error: string | null;
  success?: DetectSuccess;
}

export interface DispatcherTelemetry {
  running: boolean;
  concurrency: number;
  workers: number;
  inFlight: number;
  claimed: number;
  recovered: number;
  attemptsSent: number;
  attemptsFailed: number;
  completed: number;
  errored: number;
  lastClaimAt: string | null;
  lastFinishAt: string | null;
  lastError: string | null;
  startedAt: string | null;
}

// ---------------------------------------------------------------------------
// Process-wide singleton (Next.js may load this module in several bundles)
// ---------------------------------------------------------------------------

interface DispatcherRuntime {
  running: boolean;
  stopping: boolean;
  workers: Promise<void>[];
  inFlight: Set<string>;
  wakers: Set<() => void>;
  telemetry: DispatcherTelemetry;
}

const KEY = Symbol.for('sitegate.dispatcher.runtime');
const g = globalThis as unknown as Record<symbol, DispatcherRuntime | undefined>;
const rt: DispatcherRuntime = (g[KEY] ??= {
  running: false,
  stopping: false,
  workers: [],
  inFlight: new Set<string>(),
  wakers: new Set<() => void>(),
  telemetry: {
    running: false,
    concurrency: 0,
    workers: 0,
    inFlight: 0,
    claimed: 0,
    recovered: 0,
    attemptsSent: 0,
    attemptsFailed: 0,
    completed: 0,
    errored: 0,
    lastClaimAt: null,
    lastFinishAt: null,
    lastError: null,
    startedAt: null,
  },
});

function log(msg: string, err?: unknown): void {
  let text = err instanceof Error ? `${msg}: ${err.message}` : err ? `${msg}: ${String(err)}` : msg;
  const key = process.env.AI_API_KEY;
  text = text.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]');
  if (key) text = text.split(key).join('[redacted]');
  if (err) {
    rt.telemetry.lastError = text;
    console.error('[dispatcher]', text);
  } else {
    console.log('[dispatcher]', text);
  }
}

/** Sleep that wakeDispatcher()/stopDispatcher() can cut short. */
function idle(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      rt.wakers.delete(done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    rt.wakers.add(done);
  });
}

/** Plain sleep (G5 retry gap must really be 200 ms). */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// X-Upstream parsing (§6.5)
// ---------------------------------------------------------------------------

/**
 * `$upstream_addr` lists every server NGINX tried: ", " between servers of one group
 * (proxy_next_upstream failover) and " : " between groups. The last address is the one
 * that produced the response; earlier ones failed inside NGINX.
 */
export function splitUpstreams(header: string | null | undefined): string[] {
  if (!header) return [];
  return header
    .split(/\s*,\s*|\s+:\s+/)
    .map((s) => s.trim())
    .filter((s) => s !== '' && s !== '-');
}

async function recordUpstreamStats(
  client: PoolClient,
  xUpstream: string | null,
  httpStatus: number | null,
  ok: boolean,
): Promise<void> {
  const addrs = splitUpstreams(xUpstream);
  if (addrs.length === 0) return;
  const last = addrs[addrs.length - 1];
  // 502/504 from NGINX = the upstream never answered (connect error / timeout).
  const answered = httpStatus !== null && httpStatus !== 502 && httpStatus !== 504;

  for (const addr of addrs.slice(0, -1)) {
    if (addr === last) continue;
    await client.query(
      `INSERT INTO upstream_stats (upstream, response_count, last_fail_at)
       VALUES ($1, 0, now())
       ON CONFLICT (upstream) DO UPDATE SET last_fail_at = now()`,
      [addr],
    );
  }

  await client.query(
    `INSERT INTO upstream_stats (upstream, response_count, last_response_at, last_ok_at, last_fail_at)
     VALUES ($1, $2::int, CASE WHEN $2::int > 0 THEN now() END,
             CASE WHEN $3::boolean THEN now() END, CASE WHEN $3::boolean THEN NULL ELSE now() END)
     ON CONFLICT (upstream) DO UPDATE SET
       response_count   = upstream_stats.response_count + EXCLUDED.response_count,
       last_response_at = COALESCE(EXCLUDED.last_response_at, upstream_stats.last_response_at),
       last_ok_at       = COALESCE(EXCLUDED.last_ok_at, upstream_stats.last_ok_at),
       last_fail_at     = COALESCE(EXCLUDED.last_fail_at, upstream_stats.last_fail_at)`,
    [last, answered ? 1 : 0, ok],
  );
}

// ---------------------------------------------------------------------------
// G4 claim transaction (§6.3)
// ---------------------------------------------------------------------------

type ClaimOutcome = { kind: 'item'; item: ClaimedItem } | { kind: 'paused' } | { kind: 'empty' };

const ITEM_COLS = `id, original_filename, storage_path, urgent, seq, attempts`;

async function claimNext(): Promise<ClaimOutcome> {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    // 1. serialize all workers' claims
    const st = await client.query<{ paused: boolean; consecutive_urgent: number; next_seq: number }>(
      `SELECT paused, consecutive_urgent, next_seq FROM dispatcher_state WHERE id = 1 FOR UPDATE`,
    );
    if (st.rowCount === 0) {
      await client.query(
        `INSERT INTO dispatcher_state (id, paused, consecutive_urgent, next_seq)
         VALUES (1, false, 0, 0) ON CONFLICT (id) DO NOTHING`,
      );
      await client.query('COMMIT');
      return { kind: 'empty' };
    }
    const state = st.rows[0];
    await client.query(`UPDATE dispatcher_state SET heartbeat_at = now() WHERE id = 1`);

    // 2. paused → commit and wait
    if (state.paused) {
      await client.query('COMMIT');
      return { kind: 'paused' };
    }

    // §6.4 step 6: resume PROCESSING items abandoned by a previous process (keeps seq + attempts,
    // not counted in consecutive_urgent). Items owned by this process are excluded.
    const stale = await client.query<Omit<ClaimedItem, 'recovered'>>(
      `SELECT ${ITEM_COLS} FROM items
        WHERE status = 'PROCESSING' AND picked_at < now() - interval '${RECOVER_AFTER}'
          AND NOT (id = ANY($1::uuid[]))
        ORDER BY seq NULLS LAST, enqueue_order
        FOR UPDATE SKIP LOCKED LIMIT 1`,
      [[...rt.inFlight]],
    );
    if (stale.rowCount) {
      const row = stale.rows[0];
      await client.query(`UPDATE items SET picked_at = now() WHERE id = $1`, [row.id]);
      await client.query('COMMIT');
      return { kind: 'item', item: { ...row, attempts: Math.max(1, row.attempts), recovered: true } };
    }

    // 3. which groups are waiting
    const w = await client.query<{ normal_waiting: boolean; urgent_waiting: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM items WHERE status = 'QUEUED' AND urgent = false) AS normal_waiting,
              EXISTS (SELECT 1 FROM items WHERE status = 'QUEUED' AND urgent = true)  AS urgent_waiting`,
    );
    const { normal_waiting, urgent_waiting } = w.rows[0];

    // 4. choose group (rules.ts G4) — fall back to the other group if the row vanished
    const first = pickGroup(state.consecutive_urgent, normal_waiting, urgent_waiting);
    if (!first) {
      await client.query('COMMIT');
      return { kind: 'empty' };
    }
    // If the chosen group's row is locked/removed by a concurrent reset, that group is not
    // really waiting, so taking the other group still satisfies G4.
    const order: PickGroup[] = first === 'urgent' ? ['urgent', 'normal'] : ['normal', 'urgent'];

    let picked: { id: string; group: PickGroup } | null = null;
    for (const group of order) {
      const r = await client.query<{ id: string }>(
        `SELECT id FROM items
          WHERE status = 'QUEUED' AND urgent = $1
          ORDER BY created_at, enqueue_order
          FOR UPDATE SKIP LOCKED LIMIT 1`,
        [group === 'urgent'],
      );
      if (r.rowCount) {
        picked = { id: r.rows[0].id, group };
        break;
      }
    }
    if (!picked) {
      await client.query('COMMIT');
      return { kind: 'empty' };
    }

    // 5. seq only on the first claim; attempts = 1
    const seq = state.next_seq + 1;
    const upd = await client.query<Omit<ClaimedItem, 'recovered'>>(
      `UPDATE items
          SET status = 'PROCESSING', seq = $2, attempts = 1, picked_at = now(), last_error = NULL
        WHERE id = $1 AND status = 'QUEUED'
        RETURNING ${ITEM_COLS}`,
      [picked.id, seq],
    );
    await client.query(
      `UPDATE dispatcher_state SET next_seq = $1, consecutive_urgent = $2, heartbeat_at = now() WHERE id = 1`,
      [seq, nextConsecutiveUrgent(state.consecutive_urgent, picked.group)],
    );
    await client.query('COMMIT');
    return { kind: 'item', item: { ...upd.rows[0], recovered: false } };
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* connection broken */
    }
    throw err;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// HTTP attempt (§5.2–5.3)
// ---------------------------------------------------------------------------

function resolveStoragePath(p: string, uploadsDir: string): string {
  return path.isAbsolute(p) ? p : path.join(uploadsDir, p);
}

function toInt(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null;
}

function parseBoxes(raw: Record<string, unknown>): RawBox[] {
  const boxes = Array.isArray(raw.boxes) ? raw.boxes : [];
  const out: RawBox[] = [];
  for (const b of boxes) {
    if (!b || typeof b !== 'object') continue;
    const o = b as Record<string, unknown>;
    const xy = Array.isArray(o.xyxy) ? o.xyxy.map(toInt) : [];
    if (typeof o.cls !== 'string' || typeof o.conf !== 'number' || !Number.isFinite(o.conf)) continue;
    if (xy.length !== 4 || xy.some((v) => v === null)) continue;
    out.push({ cls: o.cls, conf: o.conf, xyxy: xy as [number, number, number, number] });
  }
  return out;
}

function parseDetectBody(text: string): DetectSuccess | string {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return 'JSON แปลงไม่ได้';
  }
  if (!body || typeof body !== 'object') return 'JSON แปลงไม่ได้';
  const o = body as Record<string, unknown>;
  const answer = parseAnswer(o.answer);
  if (!answer) return 'answer ไม่ครบ 4 ช่อง';
  const raw = o.raw && typeof o.raw === 'object' ? (o.raw as Record<string, unknown>) : {};
  const ct = typeof raw.conf_threshold === 'number' && Number.isFinite(raw.conf_threshold) ? raw.conf_threshold : null;
  return {
    model: typeof o.model === 'string' && o.model ? o.model : DETECT_MODEL,
    answer,
    raw,
    boxes: parseBoxes(raw),
    confThreshold: ct,
  };
}

function headerOrNull(h: Headers, name: string): string | null {
  const v = h.get(name);
  return v && v.trim() !== '' ? v.trim() : null;
}

async function sendAttempt(item: ClaimedItem, attemptNo: number, imageB64: string): Promise<AttemptResult> {
  const cfg = config();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS);
  const started = performance.now();
  let httpStatus: number | null = null;
  let xUpstream: string | null = null;
  let xRequestId: string | null = null;
  const elapsed = () => Math.round(performance.now() - started);
  rt.telemetry.attemptsSent += 1;

  try {
    const res = await fetch(`${cfg.baseUrl}${DETECT_PATH}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        'X-Attempt': String(attemptNo),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ image_b64: imageB64, filename: item.original_filename, model: DETECT_MODEL }),
      signal: controller.signal,
    });
    httpStatus = res.status;
    // recorded exactly as NGINX sent them (NFR-06) — never generated here
    xUpstream = headerOrNull(res.headers, 'x-upstream');
    xRequestId = headerOrNull(res.headers, 'x-request-id');
    const text = await res.text(); // timeout covers the full body (§5.2)
    const latencyMs = elapsed();

    if (res.status !== 200) {
      return { ok: false, httpStatus, xUpstream, xRequestId, latencyMs, error: `HTTP ${res.status}` };
    }
    if (!isWithinTimeout(latencyMs)) {
      return { ok: false, httpStatus, xUpstream, xRequestId, latencyMs, error: 'เกิน 60 วินาที' };
    }
    const parsed = parseDetectBody(text);
    if (typeof parsed === 'string') {
      return { ok: false, httpStatus, xUpstream, xRequestId, latencyMs, error: parsed };
    }
    return { ok: true, httpStatus, xUpstream, xRequestId, latencyMs, error: null, success: parsed };
  } catch (err) {
    const aborted = controller.signal.aborted;
    const msg = aborted
      ? 'เกิน 60 วินาที'
      : `เชื่อมต่อไม่ได้: ${err instanceof Error ? (err.cause instanceof Error ? err.cause.message : err.message) : String(err)}`;
    return { ok: false, httpStatus, xUpstream, xRequestId, latencyMs: elapsed(), error: msg };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// Persisting attempt outcomes (§6.4 steps 2–5)
// ---------------------------------------------------------------------------

/** Lock the item; returns null when it was reset/deleted or is no longer PROCESSING. */
async function lockProcessing(client: PoolClient, id: string): Promise<{ attempts: number } | null> {
  const r = await client.query<{ attempts: number; status: string }>(
    `SELECT attempts, status FROM items WHERE id = $1 FOR UPDATE`,
    [id],
  );
  if (!r.rowCount || r.rows[0].status !== 'PROCESSING') return null;
  return { attempts: r.rows[0].attempts };
}

async function insertAttemptRow(client: PoolClient, id: string, attemptNo: number, a: AttemptResult): Promise<void> {
  await client.query(
    `INSERT INTO attempts (item_id, attempt_no, http_status, x_upstream, x_request_id, latency_ms, error)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, attemptNo, a.httpStatus, a.xUpstream, a.xRequestId, a.latencyMs, a.error],
  );
}

async function inTx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    client.release();
  }
}

/** Success: rules.ts → status, original_status (write-once), counts, detections. */
async function saveSuccess(item: ClaimedItem, attemptNo: number, a: AttemptResult): Promise<Status | null> {
  const s = a.success!;
  const status = evaluateStatus(s.answer);
  return inTx(async (c) => {
    if (!(await lockProcessing(c, item.id))) return null;
    await insertAttemptRow(c, item.id, attemptNo, a);
    await recordUpstreamStats(c, a.xUpstream, a.httpStatus, true);
    await c.query(
      `UPDATE items SET
          status = $2, original_status = COALESCE(original_status, $2),
          p = $3, nh = $4, nm = $5, nv = $6,
          model = $7, conf_threshold = $8,
          x_upstream = $9, x_request_id = $10,
          answer = $11::jsonb, raw = $12::jsonb,
          last_error = NULL, finished_at = now()
        WHERE id = $1`,
      [
        item.id,
        status,
        s.answer.P,
        s.answer.NH,
        s.answer.NM,
        s.answer.NV,
        s.model,
        s.confThreshold,
        a.xUpstream,
        a.xRequestId,
        JSON.stringify(s.answer),
        JSON.stringify(s.raw),
      ],
    );
    await c.query(`DELETE FROM detections WHERE item_id = $1`, [item.id]);
    if (s.boxes.length > 0) {
      await c.query(
        `INSERT INTO detections (item_id, cls, conf, x1, y1, x2, y2)
         SELECT $1, d.cls, d.conf, d.xyxy[1], d.xyxy[2], d.xyxy[3], d.xyxy[4]
           FROM jsonb_to_recordset($2::jsonb) AS d(cls text, conf numeric, xyxy integer[])`,
        [item.id, JSON.stringify(s.boxes)],
      );
    }
    return status;
  });
}

type FailOutcome = { next: number } | { final: true } | { gone: true };

/** Failure: retry (attempts+1 in DB before the next send) or ERROR after the 3rd. */
async function saveFailure(item: ClaimedItem, attemptNo: number, a: AttemptResult): Promise<FailOutcome> {
  return inTx(async (c) => {
    if (!(await lockProcessing(c, item.id))) return { gone: true };
    await insertAttemptRow(c, item.id, attemptNo, a);
    await recordUpstreamStats(c, a.xUpstream, a.httpStatus, false);
    const err = (a.error ?? 'ล้มเหลว').slice(0, 500);
    if (canRetry(attemptNo)) {
      const next = attemptNo + 1;
      await c.query(
        `UPDATE items SET attempts = $2, last_error = $3,
                x_upstream = COALESCE($4, x_upstream), x_request_id = COALESCE($5, x_request_id)
          WHERE id = $1`,
        [item.id, next, err, a.xUpstream, a.xRequestId],
      );
      return { next };
    }
    await c.query(
      `UPDATE items SET status = 'ERROR', original_status = COALESCE(original_status, 'ERROR'),
              last_error = $2, finished_at = now(),
              x_upstream = COALESCE($3, x_upstream), x_request_id = COALESCE($4, x_request_id)
        WHERE id = $1`,
      [item.id, err, a.xUpstream, a.xRequestId],
    );
    return { final: true };
  });
}

/**
 * Recovered item: if attempt `attempts` already has a logged result, the crash happened after
 * logging it — move on (or ERROR at 3) instead of re-sending the same number. Never exceeds 3.
 */
async function resumeAttemptNo(item: ClaimedItem): Promise<number | null> {
  const r = await pool().query<{ n: number }>(
    `SELECT count(*)::int AS n FROM attempts WHERE item_id = $1 AND attempt_no = $2`,
    [item.id, item.attempts],
  );
  if (r.rows[0].n === 0) return item.attempts;
  if (canRetry(item.attempts)) {
    const next = item.attempts + 1;
    await pool().query(`UPDATE items SET attempts = $2 WHERE id = $1 AND status = 'PROCESSING'`, [item.id, next]);
    return next;
  }
  await pool().query(
    `UPDATE items SET status = 'ERROR', original_status = COALESCE(original_status, 'ERROR'),
            last_error = COALESCE(last_error, 'ลองครบ 3 ครั้ง'), finished_at = now()
      WHERE id = $1 AND status = 'PROCESSING'`,
    [item.id],
  );
  return null;
}

// ---------------------------------------------------------------------------
// Per-item G5 loop (§6.4)
// ---------------------------------------------------------------------------

async function processItem(item: ClaimedItem): Promise<void> {
  const cfg = config();
  let attemptNo: number | null = item.recovered ? await resumeAttemptNo(item) : item.attempts;
  if (attemptNo === null) {
    rt.telemetry.errored += 1;
    return;
  }

  let imageB64: string | null = null;
  let readError: string | null = null;
  try {
    imageB64 = (await readFile(resolveStoragePath(item.storage_path, cfg.uploadsDir))).toString('base64');
  } catch (err) {
    readError = `อ่านไฟล์ภาพไม่ได้: ${err instanceof Error ? err.message : String(err)}`;
  }

  while (attemptNo !== null && attemptNo <= MAX_ATTEMPTS) {
    const result: AttemptResult =
      imageB64 !== null
        ? await sendAttempt(item, attemptNo, imageB64)
        : { ok: false, httpStatus: null, xUpstream: null, xRequestId: null, latencyMs: 0, error: readError };

    if (result.ok) {
      const status = await saveSuccess(item, attemptNo, result);
      if (status) {
        rt.telemetry.completed += 1;
        rt.telemetry.lastFinishAt = new Date().toISOString();
      }
      return;
    }

    rt.telemetry.attemptsFailed += 1;
    const out = await saveFailure(item, attemptNo, result);
    if ('gone' in out) return;
    if ('final' in out) {
      rt.telemetry.errored += 1;
      rt.telemetry.lastFinishAt = new Date().toISOString();
      log(`item seq=${item.seq} ERROR after ${attemptNo} attempts (${result.error})`);
      return;
    }
    attemptNo = out.next;
    await sleep(RETRY_DELAY_MS);
  }
}

// ---------------------------------------------------------------------------
// Workers
// ---------------------------------------------------------------------------

async function workerLoop(idx: number): Promise<void> {
  while (!rt.stopping) {
    let outcome: ClaimOutcome;
    try {
      outcome = await claimNext();
    } catch (err) {
      log(`worker ${idx} claim failed`, err);
      await idle(DB_ERROR_WAIT_MS);
      continue;
    }

    if (outcome.kind === 'paused') {
      await idle(PAUSED_WAIT_MS);
      continue;
    }
    if (outcome.kind === 'empty') {
      await idle(IDLE_WAIT_MS);
      continue;
    }

    const item = outcome.item;
    rt.inFlight.add(item.id);
    rt.telemetry.inFlight = rt.inFlight.size;
    rt.telemetry.claimed += 1;
    if (item.recovered) rt.telemetry.recovered += 1;
    rt.telemetry.lastClaimAt = new Date().toISOString();
    try {
      await processItem(item);
    } catch (err) {
      // DB trouble mid-item: leave it PROCESSING; §6.4 step 6 recovery resumes it later.
      log(`worker ${idx} item ${item.id} failed`, err);
      await idle(DB_ERROR_WAIT_MS);
    } finally {
      rt.inFlight.delete(item.id);
      rt.telemetry.inFlight = rt.inFlight.size;
    }
  }
}

/** Start the dispatcher workers once per process. Returns false if already running. */
export function startDispatcher(): boolean {
  if (rt.running) return false;
  const { concurrency, baseUrl } = config();
  rt.running = true;
  rt.stopping = false;
  rt.telemetry.running = true;
  rt.telemetry.concurrency = concurrency;
  rt.telemetry.startedAt = new Date().toISOString();
  rt.workers = Array.from({ length: concurrency }, (_, i) =>
    workerLoop(i).catch((err) => log(`worker ${i} crashed`, err)),
  );
  rt.telemetry.workers = rt.workers.length;
  log(`started ${concurrency} workers → ${baseUrl}${DETECT_PATH}`);
  return true;
}

/** Stop claiming new items and wait for in-flight items to finish. */
export async function stopDispatcher(): Promise<void> {
  if (!rt.running) return;
  rt.stopping = true;
  wakeDispatcher();
  await Promise.allSettled(rt.workers);
  rt.workers = [];
  rt.running = false;
  rt.stopping = false;
  rt.telemetry.running = false;
  rt.telemetry.workers = 0;
  log('stopped');
}

/** Wake idle/paused workers immediately (call after enqueueing or un-pausing). */
export function wakeDispatcher(): void {
  for (const w of [...rt.wakers]) w();
}

/** Pause/resume through dispatcher_state (same effect as POST /api/test/dispatcher). */
export async function setDispatcherPaused(paused: boolean): Promise<boolean> {
  const r = await pool().query<{ paused: boolean }>(
    `INSERT INTO dispatcher_state (id, paused) VALUES (1, $1)
     ON CONFLICT (id) DO UPDATE SET paused = EXCLUDED.paused
     RETURNING paused`,
    [paused],
  );
  if (!paused) wakeDispatcher();
  return r.rows[0].paused;
}

export function getDispatcherTelemetry(): DispatcherTelemetry {
  return { ...rt.telemetry, inFlight: rt.inFlight.size };
}

export function isDispatcherRunning(): boolean {
  return rt.running;
}

// ---------------------------------------------------------------------------
// Direct execution: `tsx dispatcher/index.ts`
// ---------------------------------------------------------------------------

const entry = process.argv[1] ?? '';
if (/dispatcher[\\/]index\.(ts|js|mjs)$/.test(entry) && !process.env.NEXT_RUNTIME) {
  startDispatcher();
  const shutdown = () => {
    void stopDispatcher().finally(() => process.exit(0));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
