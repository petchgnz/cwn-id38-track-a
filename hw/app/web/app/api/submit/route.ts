/**
 * POST /api/submit — staff only (G12). multipart/form-data: `files[]` (or `files`), `urgent`.
 *
 * DESIGN.md §6.1–§6.2:
 *  1. G1 · G3 batch size, G2 magic bytes + size ≤ 5 MB for every file (rules.ts)
 *     → any failure: 400 {"error"} and nothing is written (no rows, no files).
 *  2. BEGIN · pg_advisory_xact_lock(7006) · normal batch: P_queue + n ≤ 200 (G6)
 *     → otherwise ROLLBACK, 429 + Retry-After, body {"error","retry_after"}.
 *     Urgent batches skip G6.
 *  3. Store files, INSERT batches + items (QUEUED, attempts 0, seq NULL,
 *     enqueue_order in file order, unit_code of the sender), COMMIT → 201.
 */
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import { wakeDispatcher } from '@/dispatcher';
import {
  checkQueueCap,
  detectImageType,
  MAGIC_BYTES_NEEDED,
  validateBatch,
  type FileInfo,
} from '@/lib/rules';
import {
  db,
  json,
  jsonError,
  PENDING_NORMAL_SQL,
  requireAction,
  serverError,
  SUBMIT_LOCK_KEY,
  UPLOADS_DIR,
} from '../_lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const TRUE_VALUES = new Set(['true', '1', 'on', 'yes']);

function parseUrgent(v: FormDataEntryValue | null): boolean {
  return typeof v === 'string' && TRUE_VALUES.has(v.trim().toLowerCase());
}

/** File name without any client-side path (mock-ai decides by this name). */
function baseName(name: string): string {
  const b = name.split(/[\\/]/).pop()?.trim() ?? '';
  return b || 'image';
}

function isFile(v: FormDataEntryValue): v is File {
  return typeof v === 'object' && v !== null && typeof (v as File).arrayBuffer === 'function';
}

interface Upload extends FileInfo {
  file: File;
}

export async function POST(req: NextRequest) {
  let guard;
  try {
    guard = await requireAction(req, 'submit');
  } catch (err) {
    return serverError('submit auth', err);
  }
  if (!guard.ok) return guard.res;
  const user = guard.user;
  const unitCode = user.unitCode;
  if (!unitCode) return jsonError(403, 'ไม่มีสิทธิ์');

  // ---- parse multipart -----------------------------------------------------
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return jsonError(400, 'รูปแบบคำขอไม่ถูกต้อง (ต้องเป็น multipart/form-data)');
  }
  const urgent = parseUrgent(form.get('urgent'));
  const entries = [...form.getAll('files[]'), ...form.getAll('files')].filter(isFile);
  // An empty <input type="file"> posts one nameless 0-byte part: that is "no file".
  const files = entries.filter((f) => !(f.size === 0 && !f.name));

  // ---- G1 · G2 · G3 (whole batch, before any write) ---------------------
  const uploads: Upload[] = [];
  for (const f of files) {
    const head = new Uint8Array(await f.slice(0, MAGIC_BYTES_NEEDED).arrayBuffer());
    uploads.push({ file: f, name: baseName(f.name), size: f.size, head });
  }
  const check = validateBatch(uploads, urgent);
  if (!check.ok) return jsonError(400, check.error);

  // ---- G6 + INSERT in one transaction -------------------------------------
  const n = uploads.length;
  const batchId = randomUUID();
  const batchDir = path.join(UPLOADS_DIR, batchId);
  let wroteFiles = false;
  const pg = await db();
  const client = await pg.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [SUBMIT_LOCK_KEY]);

    if (!urgent) {
      const { rows } = await client.query<{ n: number }>(PENDING_NORMAL_SQL);
      const pQueue = Number(rows[0]?.n ?? 0);
      const cap = checkQueueCap(pQueue, n, urgent);
      if (!cap.ok) {
        await client.query('ROLLBACK');
        return jsonError(
          cap.status,
          cap.error,
          { retry_after: cap.retryAfter },
          { 'Retry-After': String(cap.retryAfter) },
        );
      }
    }

    await fs.mkdir(batchDir, { recursive: true });
    wroteFiles = true;

    await client.query(
      'INSERT INTO batches (id, unit_code, submitted_by, urgent, item_count) VALUES ($1, $2, $3, $4, $5)',
      [batchId, unitCode, user.id, urgent, n],
    );

    const items: { id: string; filename: string }[] = [];
    for (let i = 0; i < n; i++) {
      const u = uploads[i];
      const id = randomUUID();
      const mime = detectImageType(u.head) ?? 'image/jpeg';
      const ext = mime === 'image/png' ? '.png' : '.jpg';
      const storagePath = path.join(batchDir, `${String(i + 1).padStart(2, '0')}_${id}${ext}`);
      await fs.writeFile(storagePath, Buffer.from(await u.file.arrayBuffer()));
      // One INSERT per file, in file order → enqueue_order follows the order of files[].
      await client.query(
        `INSERT INTO items
           (id, batch_id, unit_code, submit_date, original_filename, mime_type, size_bytes,
            storage_path, urgent, status, attempts, seq)
         VALUES ($1, $2, $3, (now() AT TIME ZONE 'Asia/Bangkok')::date, $4, $5, $6,
                 $7, $8, 'QUEUED', 0, NULL)`,
        [id, batchId, unitCode, u.name, mime, u.size, storagePath, urgent],
      );
      items.push({ id, filename: u.name });
    }

    await client.query('COMMIT');
    wakeDispatcher();
    return json({ ok: true, batch_id: batchId, unit: unitCode, urgent, count: n, items }, 201);
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* connection already broken */
    }
    if (wroteFiles) await fs.rm(batchDir, { recursive: true, force: true }).catch(() => undefined);
    return serverError('submit', err);
  } finally {
    client.release();
  }
}
