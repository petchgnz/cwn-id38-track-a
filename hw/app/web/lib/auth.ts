/**
 * Authentication helpers (FR-01 · NFR-05): scrypt or pgcrypto bcrypt password hashes, random
 * session tokens stored as SHA-256 hashes, HttpOnly + SameSite=Lax cookie.
 *
 * Database access is injected (`Queryable` = pg Pool / PoolClient) so this
 * module does not depend on a particular db.ts. Node runtime only.
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { isRole, type Principal, type Role } from './access';

export const SESSION_COOKIE = 'sg_session';
export const SESSION_TTL_SEC = 12 * 60 * 60;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 32;

export interface Queryable {
  query<R = any>(text: string, params?: unknown[]): Promise<{ rows: R[] }>;
}

export interface SessionUser extends Principal {
  id: number;
  username: string;
  role: Role;
  unitCode: string | null;
}

/** Format: scrypt$N$r$p$<salt b64>$<hash b64> */
export function hashPassword(password: string, salt: Buffer = randomBytes(16)): string {
  const key = scryptSync(password, salt, KEY_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
  return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('base64'), key.toString('base64')].join('$');
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (typeof password !== 'string' || !stored) return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (![N, r, p].every((v) => Number.isInteger(v) && v > 0)) return false;
  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  if (expected.length === 0) return false;
  try {
    const actual = scryptSync(password, salt, expected.length, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 });
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Only the hash of the token is stored in `sessions.token_hash`. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sessionCookieOptions(maxAgeSec: number = SESSION_TTL_SEC) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    path: '/',
    secure: process.env.COOKIE_SECURE === '1',
    maxAge: maxAgeSec,
  };
}

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  role: string;
  unit_code: string | null;
}

function toSessionUser(row: Omit<UserRow, 'password_hash'>): SessionUser | null {
  if (!isRole(row.role)) return null;
  return { id: Number(row.id), username: row.username, role: row.role, unitCode: row.unit_code ?? null };
}

/** bcrypt hashes produced by PostgreSQL pgcrypto `crypt(pw, gen_salt('bf'))` ($2a$/$2b$/$2y$). */
export function isBcryptHash(stored: string | null | undefined): stored is string {
  return typeof stored === 'string' && /^\$2[aby]?\$\d{2}\$[./A-Za-z0-9]{53}$/.test(stored);
}

/**
 * Verifies a password against either format used in `users.password_hash`:
 * `scrypt$...` (hashPassword) in Node, or pgcrypto bcrypt via the database.
 */
export async function verifyStoredPassword(db: Queryable, password: string, stored: string | null | undefined): Promise<boolean> {
  if (typeof password !== 'string' || !stored) return false;
  if (stored.startsWith('scrypt$')) return verifyPassword(password, stored);
  if (isBcryptHash(stored)) {
    try {
      const { rows } = await db.query<{ ok: boolean }>('SELECT crypt($1, $2) = $2 AS ok', [password, stored]);
      return rows[0]?.ok === true;
    } catch {
      return false;
    }
  }
  return false;
}

/** Checks username/password; returns the user or null (same result for unknown user and wrong password). */
export async function authenticate(db: Queryable, username: unknown, password: unknown): Promise<SessionUser | null> {
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) return null;
  const { rows } = await db.query<UserRow>(
    'SELECT id, username, password_hash, role, unit_code FROM users WHERE username = $1',
    [username.trim()],
  );
  const row = rows[0];
  if (!row || !(await verifyStoredPassword(db, password, row.password_hash))) return null;
  return toSessionUser(row);
}

/** Creates a session row and returns the raw token to put in the cookie. */
export async function createSession(db: Queryable, userId: number, ttlSec: number = SESSION_TTL_SEC): Promise<string> {
  const token = newSessionToken();
  await db.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + ($3 || ' seconds')::interval)",
    [hashToken(token), userId, String(ttlSec)],
  );
  return token;
}

export async function getSessionUser(db: Queryable, token: string | null | undefined): Promise<SessionUser | null> {
  if (!token) return null;
  const { rows } = await db.query<Omit<UserRow, 'password_hash'>>(
    `SELECT u.id, u.username, u.role, u.unit_code
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ? toSessionUser(rows[0]) : null;
}

export async function destroySession(db: Queryable, token: string | null | undefined): Promise<void> {
  if (!token) return;
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}
