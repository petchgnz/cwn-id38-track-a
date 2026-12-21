import { describe, expect, it } from 'vitest';
import {
  authenticate,
  hashPassword,
  hashToken,
  isBcryptHash,
  newSessionToken,
  sessionCookieOptions,
  verifyPassword,
  type Queryable,
} from '@/lib/auth';

const PW = 'Hw-test-pass';
// Real bcrypt hash of 'Hw-test-pass' (same shape as pgcrypto crypt(pw, gen_salt('bf', 10))).
const BCRYPT_2B = '$2b$10$abcdefghijklmnopqrstuuMjBa989cwCcfcRpjqApwpwFfZSE6lCK';
const BCRYPT_2A = '$2a$10$abcdefghijklmnopqrstuuMjBa989cwCcfcRpjqApwpwFfZSE6lCK';

/** Fake pg: users table lookup + pgcrypto `crypt($1, $2) = $2` emulated for the known hashes. */
function fakeDb(users: Record<string, { hash: string; role: string; unit: string | null }>) {
  const calls: { text: string; params: unknown[] }[] = [];
  const db: Queryable = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });
      if (/FROM users WHERE username/.test(text)) {
        const u = users[params[0] as string];
        return { rows: u ? [{ id: 7, username: params[0], password_hash: u.hash, role: u.role, unit_code: u.unit }] as any[] : [] };
      }
      if (/crypt\(\$1, \$2\) = \$2/.test(text)) {
        const [pw, h] = params as string[];
        return { rows: [{ ok: pw === PW && (h === BCRYPT_2A || h === BCRYPT_2B) }] as any[] };
      }
      throw new Error('unexpected query ' + text);
    },
  };
  return { db, calls };
}

describe('auth helpers', () => {
  it('scrypt hash verifies only the right password', () => {
    const h = hashPassword('Hw-test-pass');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(h).not.toContain('Hw-test-pass');
    expect(verifyPassword('Hw-test-pass', h)).toBe(true);
    expect(verifyPassword('wrong-pass', h)).toBe(false);
    expect(verifyPassword('Hw-test-pass', 'garbage')).toBe(false);
    expect(verifyPassword('Hw-test-pass', null)).toBe(false);
  });

  it('session token and cookie', () => {
    const t = newSessionToken();
    expect(t).not.toBe(newSessionToken());
    expect(hashToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(sessionCookieOptions()).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });

  it('isBcryptHash recognises pgcrypto bf hashes only', () => {
    expect(isBcryptHash(BCRYPT_2A)).toBe(true);
    expect(isBcryptHash(BCRYPT_2B)).toBe(true);
    expect(isBcryptHash(hashPassword(PW))).toBe(false);
    expect(isBcryptHash('$2a$10$short')).toBe(false);
  });
});

describe('authenticate', () => {
  it('scrypt$ hash: verified in Node without asking the db to crypt', async () => {
    const { db, calls } = fakeDb({ staff1: { hash: hashPassword(PW), role: 'staff', unit: 'U01' } });
    expect(await authenticate(db, 'staff1', PW)).toEqual({ id: 7, username: 'staff1', role: 'staff', unitCode: 'U01' });
    expect(await authenticate(db, 'staff1', 'wrong-pass')).toBeNull();
    expect(calls.some((c) => /crypt\(/.test(c.text))).toBe(false);
  });

  it.each([
    ['$2a$', BCRYPT_2A],
    ['$2b$', BCRYPT_2B],
  ])('pgcrypto bcrypt %s hash: verified via crypt() in PostgreSQL', async (_label, hash) => {
    const { db, calls } = fakeDb({ reviewer1: { hash, role: 'reviewer', unit: null } });
    expect(await authenticate(db, 'reviewer1', PW)).toEqual({ id: 7, username: 'reviewer1', role: 'reviewer', unitCode: null });
    expect(await authenticate(db, 'reviewer1', 'wrong-pass')).toBeNull();
    const cryptCall = calls.find((c) => /crypt\(/.test(c.text));
    expect(cryptCall?.params).toEqual([PW, hash]);
  });

  it('unknown user, empty input, unknown hash format -> null', async () => {
    const { db } = fakeDb({ admin1: { hash: 'md5$whatever', role: 'admin', unit: null } });
    expect(await authenticate(db, 'nobody', PW)).toBeNull();
    expect(await authenticate(db, 'admin1', PW)).toBeNull();
    expect(await authenticate(db, '', PW)).toBeNull();
    expect(await authenticate(db, 'admin1', '')).toBeNull();
  });
});
