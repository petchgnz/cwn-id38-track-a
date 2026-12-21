/**
 * SiteGate rule module (single source of truth).
 *
 * Every rule constant (R1–R4, G1–G12) lives here and is exported so that the
 * API routes, the Dispatcher, the report and the unit tests all share the same
 * values. Percentages and decimal thresholds are compared with integers only.
 *
 * This file must stay free of Node-only imports so it can be used from server
 * components, route handlers, the Dispatcher and middleware alike.
 */

const MODE: 0 | 1 = process.env.BUG_MODE?.trim() === '1' ? 1 : 0;

// ---------------------------------------------------------------------------
// Status and priority (G7)
// ---------------------------------------------------------------------------

export const FINAL_STATUSES = ['OK', 'WARN', 'ALERT', 'INVALID', 'ERROR'] as const;
export const ALL_STATUSES = ['QUEUED', 'PROCESSING', ...FINAL_STATUSES] as const;

export type ItemStatus = (typeof ALL_STATUSES)[number];
export type FinalStatus = (typeof FINAL_STATUSES)[number];
/** Statuses produced by evaluateStatus(). */
export type Status = 'OK' | 'WARN' | 'ALERT' | 'INVALID';

/** G7: INVALID > ALERT > WARN > OK */
export const STATUS_PRIORITY: Readonly<Record<Status, number>> = {
  OK: 0,
  WARN: 1,
  ALERT: 2,
  INVALID: 3,
};

export function maxStatus(a: Status, b: Status): Status {
  return STATUS_PRIORITY[b] > STATUS_PRIORITY[a] ? b : a;
}

export function isFinalStatus(s: string): s is FinalStatus {
  return (FINAL_STATUSES as readonly string[]).includes(s);
}

// ---------------------------------------------------------------------------
// R1–R4 (status from answer = {P, NH, NM, NV})
// ---------------------------------------------------------------------------

export interface Answer {
  P: number;
  NH: number;
  NM: number;
  NV: number;
}

/** R1: NH >= 1 -> ALERT */
export const HARDHAT_ALERT_MIN = 1;

/** R2: NM = 1 -> WARN, NM >= 2 -> ALERT */
export const MASK_WARN_MIN = 1;
export const MASK_ALERT_MIN = 2;
const maskAlertMin = MASK_ALERT_MIN + MODE;

/** R3: NV >= 1 and NV*100 <= 50*P -> WARN, NV*100 > 50*P -> ALERT */
export const VEST_MIN = 1;
export const VEST_WARN_MAX_PCT = 50;
const vestIsWarn = (nv: number, p: number): boolean =>
  MODE ? nv * 100 < VEST_WARN_MAX_PCT * p : nv * 100 <= VEST_WARN_MAX_PCT * p;

/** R4: P = 0 or P >= 16 -> INVALID (valid people count is 1..15) */
export const PERSON_MIN = 1;
export const PERSON_INVALID_MIN = 16;

function isCount(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

/**
 * Validates an upstream `answer` object. Returns a clean Answer or null when
 * any of P/NH/NM/NV is missing or not a non-negative integer.
 */
export function parseAnswer(x: unknown): Answer | null {
  if (!x || typeof x !== 'object') return null;
  const o = x as Record<string, unknown>;
  if (!isCount(o.P) || !isCount(o.NH) || !isCount(o.NM) || !isCount(o.NV)) return null;
  return { P: o.P, NH: o.NH, NM: o.NM, NV: o.NV };
}

/** R1–R4 combined with the G7 priority order. */
export function evaluateStatus(a: Answer): Status {
  // R4 has the highest priority (G7) and also prevents division by zero in R3.
  if (a.P < PERSON_MIN || a.P >= PERSON_INVALID_MIN) return 'INVALID';

  let s: Status = 'OK';

  // R1
  if (a.NH >= HARDHAT_ALERT_MIN) s = maxStatus(s, 'ALERT');

  // R2
  if (a.NM >= maskAlertMin) s = maxStatus(s, 'ALERT');
  else if (a.NM >= MASK_WARN_MIN) s = maxStatus(s, 'WARN');

  // R3 (integer comparison)
  if (a.NV >= VEST_MIN) s = maxStatus(s, vestIsWarn(a.NV, a.P) ? 'WARN' : 'ALERT');

  return s;
}

// ---------------------------------------------------------------------------
// G1 · G2 · G3 (validated before anything is stored; any failure rejects the batch)
// ---------------------------------------------------------------------------

/** G1: 1..30 items per batch */
export const MIN_BATCH = 1;
export const MAX_BATCH = 30;

/** G3: urgent batch 1..5 items */
export const MAX_URGENT_BATCH = 5;
export const maxUrgentBatch = MAX_URGENT_BATCH + MODE;

/** G2: JPEG/PNG only (magic bytes), at most 5 MB = 5 * 1024 * 1024 bytes */
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const JPEG_MAGIC = [0xff, 0xd8, 0xff] as const;
export const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
export const MAGIC_BYTES_NEEDED = PNG_MAGIC.length;

export type ImageMime = 'image/jpeg' | 'image/png';

export type Check = { ok: true } | { ok: false; error: string };

const pass: Check = { ok: true };
const fail = (error: string): Check => ({ ok: false, error });

function startsWith(bytes: ArrayLike<number>, magic: readonly number[]): boolean {
  if (bytes.length < magic.length) return false;
  for (let i = 0; i < magic.length; i++) if (bytes[i] !== magic[i]) return false;
  return true;
}

/** Detects JPEG/PNG from the first bytes of a file; anything else -> null. */
export function detectImageType(head: ArrayLike<number>): ImageMime | null {
  if (startsWith(head, JPEG_MAGIC)) return 'image/jpeg';
  if (startsWith(head, PNG_MAGIC)) return 'image/png';
  return null;
}

/** G1 (normal batch) and G3 (urgent batch) size check. */
export function checkBatchSize(n: number, urgent: boolean): Check {
  if (!Number.isInteger(n) || n < MIN_BATCH) return fail('ต้องเลือกภาพอย่างน้อย 1 ภาพ');
  if (urgent) {
    if (n > maxUrgentBatch) return fail(`ชุดด่วนส่งได้ไม่เกิน ${MAX_URGENT_BATCH} ภาพ`);
    return pass;
  }
  if (n > MAX_BATCH) return fail(`ส่งได้ชุดละไม่เกิน ${MAX_BATCH} ภาพ`);
  return pass;
}

export interface FileInfo {
  name: string;
  size: number;
  /** First bytes of the file (at least MAGIC_BYTES_NEEDED when available). */
  head: ArrayLike<number>;
}

/** G2 check for a single file. */
export function checkFile(f: FileInfo): Check {
  if (detectImageType(f.head) === null) return fail(`ไฟล์ ${f.name} ไม่ใช่ภาพ JPG หรือ PNG`);
  if (!Number.isInteger(f.size) || f.size < 1) return fail(`ไฟล์ ${f.name} ว่างเปล่า`);
  if (f.size > MAX_FILE_BYTES) return fail(`ไฟล์ ${f.name} มีขนาดเกิน 5 MB`);
  return pass;
}

/** G1 + G3 + G2 over a whole batch; the first failure rejects the entire batch. */
export function validateBatch(files: readonly FileInfo[], urgent: boolean): Check {
  const size = checkBatchSize(files.length, urgent);
  if (!size.ok) return size;
  for (const f of files) {
    const c = checkFile(f);
    if (!c.ok) return c;
  }
  return pass;
}

// ---------------------------------------------------------------------------
// G6 · normal queue cap 200 and HTTP 429
// ---------------------------------------------------------------------------

export const QUEUE_CAP = 200;
export const RETRY_AFTER_MIN_SEC = 60;
export const RETRY_AFTER_STEP_ITEMS = 8;
export const RETRY_AFTER_STEP_SEC = 60;

/** Retry-After = max(60, ceil((P + n - 200) / 8) * 60) seconds (integer math). */
export function retryAfterSeconds(pQueue: number, n: number): number {
  const excess = pQueue + n - QUEUE_CAP;
  const steps = excess > 0 ? Math.floor((excess + RETRY_AFTER_STEP_ITEMS - 1) / RETRY_AFTER_STEP_ITEMS) : 0;
  return Math.max(RETRY_AFTER_MIN_SEC, steps * RETRY_AFTER_STEP_SEC);
}

export type QueueCheck = { ok: true } | { ok: false; status: 429; retryAfter: number; error: string };

/**
 * G6: a normal batch of n is accepted when P_queue + n <= 200.
 * Urgent batches are neither counted nor rejected by this rule.
 */
export function checkQueueCap(pQueue: number, n: number, urgent: boolean): QueueCheck {
  if (urgent || pQueue + n <= QUEUE_CAP) return { ok: true };
  return { ok: false, status: 429, retryAfter: retryAfterSeconds(pQueue, n), error: 'คิวงานปกติเต็ม' };
}

// ---------------------------------------------------------------------------
// G4 · urgent 4 : normal 1
// ---------------------------------------------------------------------------

export const URGENT_RUN_MAX = 4;

export type PickGroup = 'urgent' | 'normal';

/**
 * Chooses which group the Dispatcher should try first.
 * With normal items waiting, at most URGENT_RUN_MAX urgent picks in a row.
 */
export function preferredGroup(consecutiveUrgent: number, normalWaiting: boolean): PickGroup {
  return normalWaiting && consecutiveUrgent >= URGENT_RUN_MAX ? 'normal' : 'urgent';
}

/** Full pick decision given which queues are non-empty (null = nothing to pick). */
export function pickGroup(consecutiveUrgent: number, normalWaiting: boolean, urgentWaiting: boolean): PickGroup | null {
  if (preferredGroup(consecutiveUrgent, normalWaiting) === 'normal') return 'normal';
  if (urgentWaiting) return 'urgent';
  return normalWaiting ? 'normal' : null;
}

/** consecutive_urgent after a pick from the given group. */
export function nextConsecutiveUrgent(consecutiveUrgent: number, picked: PickGroup): number {
  return picked === 'urgent' ? consecutiveUrgent + 1 : 0;
}

// ---------------------------------------------------------------------------
// G5 · at most 3 attempts, 60 s timeout each
// ---------------------------------------------------------------------------

export const MAX_ATTEMPTS = 3;
export const ATTEMPT_TIMEOUT_SEC = 60;
export const ATTEMPT_TIMEOUT_MS = ATTEMPT_TIMEOUT_SEC * 1000;
export const RETRY_DELAY_MS = 200;

/** A 200 response that arrives after elapsedMs counts as success up to and including 60 s. */
export function isWithinTimeout(elapsedMs: number): boolean {
  return elapsedMs <= ATTEMPT_TIMEOUT_MS;
}

/** After a failed attempt number `attempts`, may another attempt be sent? */
export function canRetry(attempts: number): boolean {
  return attempts < MAX_ATTEMPTS;
}

// ---------------------------------------------------------------------------
// G8 · override
// ---------------------------------------------------------------------------

export const REASON_MIN_CHARS = 10;
export const OVERRIDE_STATUSES: readonly Status[] = ['OK', 'WARN', 'ALERT', 'INVALID'];

/** Unicode code points after trimming leading/trailing whitespace. */
export function reasonLength(reason: string): number {
  return [...reason.trim()].length;
}

export function isValidReason(reason: unknown): boolean {
  return typeof reason === 'string' && reasonLength(reason) >= REASON_MIN_CHARS;
}

export function isOverrideStatus(s: unknown): s is Status {
  return typeof s === 'string' && (OVERRIDE_STATUSES as readonly string[]).includes(s);
}

/** Only items whose final status is OK/WARN/ALERT/INVALID can be overridden (not ERROR, not pending). */
export function canOverrideFrom(current: string): boolean {
  return isOverrideStatus(current);
}

export function checkOverride(currentStatus: string, newStatus: unknown, reason: unknown): Check {
  if (!canOverrideFrom(currentStatus)) {
    return fail(currentStatus === 'ERROR' ? 'แก้ผลรายการที่เป็น ERROR ไม่ได้' : 'รายการนี้ยังไม่มีผลสุดท้าย');
  }
  if (!isOverrideStatus(newStatus)) return fail('สถานะไม่ถูกต้อง');
  if (!isValidReason(reason)) return fail(`เหตุผลต้องมีอย่างน้อย ${REASON_MIN_CHARS} ตัวอักษร`);
  return pass;
}

// ---------------------------------------------------------------------------
// G9 · G10 · daily OK rate (tenths of a percent, integer math)
// ---------------------------------------------------------------------------

/** G10: red when the rounded rate is below 90.0 (900 tenths). */
export const OK_RATE_RED_BELOW_TENTHS = 900;

/**
 * G9: OK / (OK + WARN + ALERT) * 100 rounded half-up to one decimal,
 * returned in tenths: floor((2000 * OK + D) / (2 * D)). null when D = 0.
 */
export function okRateTenths(ok: number, warn: number, alert: number): number | null {
  const d = ok + warn + alert;
  if (d <= 0) return null;
  return Math.floor((2000 * ok + d) / (2 * d));
}

/** '90.0' style text, or 'NA' when there is no denominator. */
export function formatRateTenths(tenths: number | null): string {
  if (tenths === null) return 'NA';
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

/** G10: NA is never red. */
export function isRedRate(tenths: number | null): boolean {
  return tenths !== null && tenths < OK_RATE_RED_BELOW_TENTHS;
}
