import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Page,
} from '@playwright/test';

export const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3430';
export const E2E_DIR = __dirname;
export const HW_DIR = path.resolve(E2E_DIR, '..', '..');
export const APP_DIR = path.join(HW_DIR, 'app');
export const FIXTURES_DIR = path.join(E2E_DIR, 'fixtures-out');
export const NGINX_ACCESS_LOG = path.join(APP_DIR, 'logs', 'nginx_access.log');

export const FINAL_STATUSES = new Set(['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR']);

export type AccountName = 'staff1' | 'staff2' | 'reviewer1' | 'admin1';

export const ROLE_HOME: Record<AccountName, string> = {
  staff1: '/submit',
  staff2: '/submit',
  reviewer1: '/results',
  admin1: '/telemetry',
};

export interface UploadFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export interface ApiItem {
  id: string;
  batch_id: string;
  filename: string;
  unit: string;
  urgent: boolean;
  status: string;
  original_status: string | null;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  p: number | null;
  nh: number | null;
  nm: number | null;
  nv: number | null;
  last_error: string | null;
  submit_date: string;
  created_at: string;
  finished_at: string | null;
  override_count: number;
}

export interface NginxLogEntry {
  request_id: string;
  msec: string;
  upstream_addr: string;
  upstream_response_time: string;
  request_time: string;
  status: number;
  method: string;
  uri: string;
  tag: string;
  raw: string;
}

let cachedEnv: Record<string, string> | null = null;
let cachedBaseJpeg: Buffer | null = null;

/** Parse hw/app/.env without hardcoding secrets in test files. */
export function loadAppEnv(): Record<string, string> {
  if (cachedEnv) return cachedEnv;
  const out: Record<string, string> = {};
  const envPath = path.join(APP_DIR, '.env');
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      out[k] = v;
    }
  }
  for (const key of ['TEST_KEY', 'AI_API_KEY', 'STUDENT_TAG', 'AI_MODE', 'POSTGRES_USER', 'POSTGRES_DB']) {
    if (process.env[key]) out[key] = process.env[key] as string;
  }
  cachedEnv = out;
  return out;
}

export function getTestKey(): string {
  const key = loadAppEnv().TEST_KEY;
  if (!key) throw new Error('TEST_KEY is not configured in hw/app/.env or environment');
  return key;
}

export function getStudentTag(): string {
  return loadAppEnv().STUDENT_TAG || 'hw-38a-6aagwb';
}

export function getTestPassword(): string {
  return process.env.SG_PASSWORD || 'Hw-test-pass';
}

/** S-11: Current date (or offset days) in Asia/Bangkok as YYYY-MM-DD. */
export function bangkokDate(offsetDays = 0): string {
  const now = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(now);
}

/** S-8: Cached 640x640 JPEG buffer from fixtures-out/gate.jpg. */
export function baseJpegBuffer(): Buffer {
  if (!cachedBaseJpeg) {
    cachedBaseJpeg = fs.readFileSync(path.join(FIXTURES_DIR, 'gate.jpg'));
  }
  return cachedBaseJpeg;
}

/** S-8: Create an in-memory JPEG upload with any mock filename. */
export function makeJpegUpload(filename: string): UploadFile {
  return {
    name: filename,
    mimeType: 'image/jpeg',
    buffer: baseJpegBuffer(),
  };
}

/** S-8: Load a generated fixture file from fixtures-out/. */
export function loadFixtureUpload(filename: string, mimeType?: string): UploadFile {
  const fullPath = path.join(FIXTURES_DIR, filename);
  const ext = path.extname(filename).toLowerCase();
  const inferred =
    mimeType ??
    (ext === '.png' ? 'image/png' : ext === '.gif' ? 'image/gif' : 'image/jpeg');
  return {
    name: filename,
    mimeType: inferred,
    buffer: fs.readFileSync(fullPath),
  };
}

/** S-1: Reset DB, uploads, dispatcher state and seq via POST /api/test/reset. */
export async function resetSystem(): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/test/reset`, {
    method: 'POST',
    headers: { 'X-Test-Key': getTestKey() },
  });
  if (!res.ok) {
    throw new Error(`S-1 reset failed: HTTP ${res.status} ${await res.text()}`);
  }
  const body = (await res.json()) as { ok?: boolean };
  if (body.ok !== true) {
    throw new Error(`S-1 reset returned unexpected body: ${JSON.stringify(body)}`);
  }
}

/** S-12: Pause or resume Dispatcher via POST /api/test/dispatcher. */
export async function setDispatcherPaused(paused: boolean): Promise<void> {
  const res = await fetch(`${BASE_URL}/api/test/dispatcher`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Test-Key': getTestKey(),
    },
    body: JSON.stringify({ paused }),
  });
  if (!res.ok) {
    throw new Error(`Dispatcher paused=${paused} failed: HTTP ${res.status} ${await res.text()}`);
  }
  const body = (await res.json()) as { paused?: boolean };
  if (body.paused !== paused) {
    throw new Error(`Dispatcher paused mismatch: expected ${paused}, got ${JSON.stringify(body)}`);
  }
}

/** S-12: Run a block with Dispatcher paused and always resume in finally. */
export async function withPausedDispatcher<T>(fn: () => Promise<T>): Promise<T> {
  await setDispatcherPaused(true);
  try {
    return await fn();
  } finally {
    await setDispatcherPaused(false);
  }
}

/** S-2: Login through /login UI on a clean cookie context. */
export async function loginUI(
  page: Page,
  username: AccountName,
  password = getTestPassword(),
): Promise<void> {
  await page.context().clearCookies();
  await page.goto('/login');
  await page.getByTestId('login-username').fill(username);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(new RegExp(`${ROLE_HOME[username]}(\\?|$)`));
}

/** S-2 (API): Create a standalone authenticated APIRequestContext for an account. */
export async function apiLogin(
  username: AccountName,
  password = getTestPassword(),
): Promise<APIRequestContext> {
  const ctx = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const res = await ctx.post('/api/auth/login', {
    data: { username, password },
  });
  if (res.status() !== 200) {
    const txt = await res.text();
    await ctx.dispose();
    throw new Error(`API login failed for ${username}: HTTP ${res.status()} ${txt}`);
  }
  return ctx;
}

/** S-3: Submit a batch via /submit UI, explicitly enforcing submit-urgent state every time. */
export async function submitViaUI(
  page: Page,
  files: UploadFile[],
  urgent: boolean,
): Promise<{ status: number; retryAfter: string | null; body: Record<string, unknown> }> {
  if (!page.url().includes('/submit')) {
    await page.goto('/submit');
  }
  const fileInput = page.getByTestId('submit-files');
  await fileInput.setInputFiles(files);

  const urgentBox = page.getByTestId('submit-urgent');
  if (urgent) {
    await urgentBox.check();
  } else {
    await urgentBox.uncheck();
  }
  await expect(urgentBox).toBeChecked({ checked: urgent });

  const [res] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().includes('/api/submit') && r.request().method() === 'POST',
    ),
    page.getByTestId('submit-send').click(),
  ]);

  const status = res.status();
  const retryAfter = res.headers()['retry-after'] ?? null;
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status, retryAfter, body };
}

/** S-4: Submit a batch via POST /api/submit using native multipart FormData. */
export async function submitViaApi(
  req: APIRequestContext,
  files: UploadFile[],
  urgent: boolean,
): Promise<{ status: number; retryAfter: string | null; body: Record<string, unknown> }> {
  const fd = new FormData();
  for (const f of files) {
    fd.append('files', new Blob([new Uint8Array(f.buffer)], { type: f.mimeType }), f.name);
  }
  fd.append('urgent', urgent ? 'true' : 'false');

  const res = await req.post('/api/submit', { multipart: fd });
  const status = res.status();
  const retryAfter = res.headers()['retry-after'] ?? null;
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status, retryAfter, body };
}

/** S-6: Fetch GET /api/items using an authenticated APIRequestContext. */
export async function getItems(req: APIRequestContext): Promise<ApiItem[]> {
  const res = await req.get('/api/items');
  expect(res.status()).toBe(200);
  const body = (await res.json()) as { items: ApiItem[] };
  return body.items;
}

/** S-6: Count total items visible to reviewer1 (all units). */
export async function countAllItems(reviewerReq?: APIRequestContext): Promise<number> {
  if (reviewerReq) {
    return (await getItems(reviewerReq)).length;
  }
  const ctx = await apiLogin('reviewer1');
  try {
    return (await getItems(ctx)).length;
  } finally {
    await ctx.dispose();
  }
}

/** S-5: Poll GET /api/items every 500 ms until all items reach a final status. */
export async function waitForFinalStatuses(
  req: APIRequestContext,
  expectedCount?: number,
  timeoutMs = 60_000,
): Promise<ApiItem[]> {
  let latest: ApiItem[] = [];
  await expect
    .poll(
      async () => {
        latest = await getItems(req);
        if (expectedCount !== undefined && latest.length < expectedCount) {
          return false;
        }
        return latest.length > 0 && latest.every((it) => FINAL_STATUSES.has(it.status));
      },
      {
        timeout: timeoutMs,
        intervals: [500],
        message: `Items did not reach final statuses within ${timeoutMs}ms`,
      },
    )
    .toBe(true);
  return latest;
}

/** Wait until no PROCESSING items remain (safe before capturing S-9 NGINX byte offset). */
export async function waitNoProcessing(req: APIRequestContext, timeoutMs = 15_000): Promise<void> {
  await expect
    .poll(
      async () => {
        const items = await getItems(req);
        return items.filter((it) => it.status === 'PROCESSING').length;
      },
      { timeout: timeoutMs, intervals: [300] },
    )
    .toBe(0);
}

/** S-7: Read report-row attributes for a unit on /report. */
export async function readReportRow(page: Page, unit: 'U1' | 'U2') {
  const row = page.locator(`[data-testid="report-row"][data-unit="${unit}"]`);
  await expect(row).toBeVisible();
  return {
    unit: await row.getAttribute('data-unit'),
    total: await row.getAttribute('data-total'),
    ok: await row.getAttribute('data-n-ok'),
    warn: await row.getAttribute('data-n-warn'),
    alert: await row.getAttribute('data-n-alert'),
    invalid: await row.getAttribute('data-n-invalid'),
    error: await row.getAttribute('data-n-error'),
    okRate: await row.getAttribute('data-ok-rate'),
    alertLevel: await row.getAttribute('data-alert'),
  };
}

/** S-9: Record current byte offset of hw/app/logs/nginx_access.log. */
export function getNginxLogOffset(): number {
  if (!fs.existsSync(NGINX_ACCESS_LOG)) return 0;
  return fs.statSync(NGINX_ACCESS_LOG).size;
}

/** S-9: Read new /v1/detect entries written to nginx_access.log after byte offset. */
export function readNginxDetectEntriesSince(offset: number): NginxLogEntry[] {
  if (!fs.existsSync(NGINX_ACCESS_LOG)) return [];
  const stat = fs.statSync(NGINX_ACCESS_LOG);
  if (stat.size <= offset) return [];
  const fd = fs.openSync(NGINX_ACCESS_LOG, 'r');
  const len = stat.size - offset;
  const buf = Buffer.alloc(len);
  try {
    fs.readSync(fd, buf, 0, len, offset);
  } finally {
    fs.closeSync(fd);
  }
  const text = buf.toString('utf8');
  const entries: NginxLogEntry[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split('|');
    if (parts.length < 9) continue;
    const uri = parts[7];
    if (uri !== '/v1/detect') continue;
    entries.push({
      request_id: parts[0],
      msec: parts[1],
      upstream_addr: parts[2],
      upstream_response_time: parts[3],
      request_time: parts[4],
      status: Number(parts[5]),
      method: parts[6],
      uri,
      tag: parts[8],
      raw: line,
    });
  }
  return entries;
}

/** S-10: Run docker compose command in hw/app. */
export function dockerCompose(args: string[], input?: string): SpawnSyncReturns<string> {
  return spawnSync('docker', ['compose', ...args], {
    cwd: APP_DIR,
    encoding: 'utf8',
    input,
  });
}

/** S-10: Execute SQL via docker compose exec -T db psql (for seed / read-only checks). */
export function runPsql(sql: string): string {
  const env = loadAppEnv();
  const user = env.POSTGRES_USER || 'sitegate';
  const db = env.POSTGRES_DB || 'sitegate';
  const res = dockerCompose(
    ['exec', '-T', 'db', 'psql', '-U', user, '-d', db, '-v', 'ON_ERROR_STOP=1', '-t', '-A'],
    sql,
  );
  if (res.status !== 0) {
    throw new Error(`psql failed (status=${res.status}): ${res.stderr || res.stdout}`);
  }
  return res.stdout.trim();
}
