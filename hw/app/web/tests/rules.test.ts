import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_FILE_BYTES,
  MAX_URGENT_BATCH,
  QUEUE_CAP,
  checkBatchSize,
  checkFile,
  checkOverride,
  checkQueueCap,
  canRetry,
  detectImageType,
  evaluateStatus,
  formatRateTenths,
  isRedRate,
  isValidReason,
  isWithinTimeout,
  maxUrgentBatch,
  nextConsecutiveUrgent,
  okRateTenths,
  parseAnswer,
  pickGroup,
  reasonLength,
  retryAfterSeconds,
  validateBatch,
  type FileInfo,
  type PickGroup,
} from '@/lib/rules';

const ans = (P: number, NH: number, NM: number, NV: number) => ({ P, NH, NM, NV });

describe('BUG_MODE unset -> rules are correct', () => {
  it('module constants', () => {
    expect(process.env.BUG_MODE ?? '0').not.toBe('1');
    expect(maxUrgentBatch).toBe(5);
    expect(MAX_URGENT_BATCH).toBe(5);
    expect(MAX_FILE_BYTES).toBe(5_242_880);
    expect(QUEUE_CAP).toBe(200);
  });
});

// TEST-DATA.md section 2 (18 TCs + TC-MOCK-1)
const TC_TABLE: Array<[string, number, number, number, number, string]> = [
  ['TC-R1-1', 5, 0, 0, 0, 'OK'],
  ['TC-R1-2', 5, 1, 0, 0, 'ALERT'],
  ['TC-R1-3', 5, 2, 0, 0, 'ALERT'],
  ['TC-R2-1', 5, 0, 0, 0, 'OK'],
  ['TC-R2-2', 5, 0, 1, 0, 'WARN'],
  ['TC-R2-3', 5, 0, 2, 0, 'ALERT'],
  ['TC-R2-4', 5, 0, 3, 0, 'ALERT'],
  ['TC-R3-1', 4, 0, 0, 1, 'WARN'],
  ['TC-R3-2', 4, 0, 0, 2, 'WARN'],
  ['TC-R3-3', 4, 0, 0, 3, 'ALERT'],
  ['TC-R4-1', 0, 0, 0, 0, 'INVALID'],
  ['TC-R4-2', 1, 0, 0, 0, 'OK'],
  ['TC-R4-3', 2, 0, 0, 0, 'OK'],
  ['TC-R4-4', 15, 0, 0, 0, 'OK'],
  ['TC-R4-5', 16, 0, 0, 0, 'INVALID'],
  ['TC-R4-6', 17, 0, 0, 0, 'INVALID'],
  ['TC-PRI-1', 16, 1, 0, 0, 'INVALID'],
  ['TC-PRI-2', 5, 0, 1, 3, 'ALERT'],
  ['TC-MOCK-1 (gate.jpg -> p3_nh0_nm0_nv0)', 3, 0, 0, 0, 'OK'],
];

describe('R1–R4 + G7 boundaries (TEST-DATA §2)', () => {
  it.each(TC_TABLE)('%s: P=%i NH=%i NM=%i NV=%i -> %s', (_id, P, NH, NM, NV, expected) => {
    expect(evaluateStatus(ans(P, NH, NM, NV))).toBe(expected);
  });

  it('R3 integer comparison with other P values', () => {
    expect(evaluateStatus(ans(5, 0, 0, 2))).toBe('WARN'); // 40%
    expect(evaluateStatus(ans(5, 0, 0, 3))).toBe('ALERT'); // 60%
    expect(evaluateStatus(ans(2, 0, 0, 1))).toBe('WARN'); // 50%
    expect(evaluateStatus(ans(1, 0, 0, 1))).toBe('ALERT'); // 100%
    expect(evaluateStatus(ans(0, 0, 0, 1))).toBe('INVALID'); // R4 first, no division by zero
    expect(evaluateStatus(ans(3, 0, 0, 1))).toBe('WARN'); // 33.3%
    expect(evaluateStatus(ans(3, 0, 0, 2))).toBe('ALERT'); // 66.7%
  });

  it('G7 examples (TEST-DATA §3)', () => {
    expect(evaluateStatus(ans(16, 1, 0, 0))).toBe('INVALID');
    expect(evaluateStatus(ans(5, 0, 1, 3))).toBe('ALERT');
    expect(evaluateStatus(ans(5, 0, 1, 1))).toBe('WARN');
    expect(evaluateStatus(ans(20, 3, 3, 3))).toBe('INVALID');
    expect(evaluateStatus(ans(5, 1, 1, 1))).toBe('ALERT'); // R1 ALERT beats R2/R3 WARN
    expect(evaluateStatus(ans(5, 0, 2, 1))).toBe('ALERT'); // R2 ALERT beats R3 WARN
  });

  it('parseAnswer validates the upstream answer', () => {
    expect(parseAnswer({ P: 3, NH: 0, NM: 0, NV: 0 })).toEqual(ans(3, 0, 0, 0));
    expect(parseAnswer({ P: 3, NH: 0, NM: 0 })).toBeNull();
    expect(parseAnswer({ P: -1, NH: 0, NM: 0, NV: 0 })).toBeNull();
    expect(parseAnswer({ P: 1.5, NH: 0, NM: 0, NV: 0 })).toBeNull();
    expect(parseAnswer({ P: '3', NH: 0, NM: 0, NV: 0 })).toBeNull();
    expect(parseAnswer(null)).toBeNull();
  });
});

const JPEG_HEAD = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46];
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const GIF_HEAD = [...Buffer.from('GIF89a\x00\x00', 'latin1')];
const TEXT_HEAD = [...Buffer.from('not an image', 'utf8')];
const jpg = (name: string, size = 15_000): FileInfo => ({ name, size, head: JPEG_HEAD });
const batch = (n: number) => Array.from({ length: n }, (_, i) => jpg(`p3_nh0_nm0_nv0_g1_${String(i + 1).padStart(2, '0')}.jpg`));

describe('G1 batch size', () => {
  it.each([
    [0, false],
    [1, true],
    [2, true],
    [29, true],
    [30, true],
    [31, false],
  ])('normal batch of %i -> accepted=%s', (n, ok) => {
    expect(checkBatchSize(n, false).ok).toBe(ok);
    expect(validateBatch(batch(n), false).ok).toBe(ok);
  });
});

describe('G2 type (magic bytes) and size', () => {
  it('detects JPEG/PNG by magic bytes, not extension', () => {
    expect(detectImageType(JPEG_HEAD)).toBe('image/jpeg');
    expect(detectImageType(PNG_HEAD)).toBe('image/png');
    expect(detectImageType(GIF_HEAD)).toBeNull();
    expect(detectImageType(TEXT_HEAD)).toBeNull();
    expect(detectImageType([0xff, 0xd8])).toBeNull();
    expect(detectImageType(new Uint8Array(JPEG_HEAD))).toBe('image/jpeg');
  });

  it.each([
    [5_242_879, true],
    [5_242_880, true],
    [5_242_881, false],
  ])('JPEG of %i bytes -> accepted=%s', (size, ok) => {
    expect(checkFile(jpg('p3_nh0_nm0_nv0_5mb.jpg', size)).ok).toBe(ok);
    expect(validateBatch([jpg('p3_nh0_nm0_nv0_5mb.jpg', size)], false).ok).toBe(ok);
  });

  it('PNG accepted', () => {
    expect(validateBatch([{ name: 'p3_nh0_nm0_nv0_png.png', size: 8000, head: PNG_HEAD }], false).ok).toBe(true);
  });

  it('fake .jpg mixed with 2 valid JPEGs rejects the whole batch', () => {
    const files = [jpg('a.jpg'), { name: 'p3_nh0_nm0_nv0_fake.jpg', size: 12, head: TEXT_HEAD }, jpg('b.jpg')];
    const r = validateBatch(files, false);
    expect(r.ok).toBe(false);
  });

  it('GIF rejects the batch', () => {
    expect(validateBatch([{ name: 'p3_nh0_nm0_nv0.gif', size: 900, head: GIF_HEAD }], false).ok).toBe(false);
  });

  it('empty file rejected', () => {
    expect(checkFile({ name: 'x.jpg', size: 0, head: JPEG_HEAD }).ok).toBe(false);
  });
});

describe('G3 urgent batch', () => {
  it.each([
    [0, false],
    [1, true],
    [4, true],
    [5, true],
    [6, false],
    [7, false],
  ])('urgent batch of %i -> accepted=%s', (n, ok) => {
    expect(checkBatchSize(n, true).ok).toBe(ok);
    expect(validateBatch(batch(n), true).ok).toBe(ok);
  });

  it('normal batch of 6 (not urgent) accepted', () => {
    expect(validateBatch(batch(6), false).ok).toBe(true);
  });
});

describe('G6 queue cap 200 and Retry-After', () => {
  it.each([
    [199, true, undefined],
    [200, true, undefined],
    [201, false, 60],
    [208, false, 60],
    [209, false, 120],
    [216, false, 120],
    [217, false, 180],
  ])('P_queue + n = %i -> accepted=%s Retry-After=%s', (total, ok, retry) => {
    const n = total > 200 ? total - 200 : total - 180;
    const pQueue = total - n;
    const r = checkQueueCap(pQueue, n, false);
    expect(r.ok).toBe(ok);
    if (!r.ok) {
      expect(r.status).toBe(429);
      expect(r.retryAfter).toBe(retry);
    }
  });

  it('TEST-DATA G6 sequence: P stays 200, batches 1/8/9/16/17 -> 60/60/120/120/180', () => {
    expect([1, 8, 9, 16, 17].map((n) => retryAfterSeconds(200, n))).toEqual([60, 60, 120, 120, 180]);
  });

  it('Retry-After never below 60', () => {
    expect(retryAfterSeconds(0, 1)).toBe(60);
    expect(retryAfterSeconds(190, 30)).toBe(180); // excess 20 -> ceil(2.5) = 3
  });

  it('urgent batch of 5 accepted while P_queue = 200', () => {
    expect(checkQueueCap(200, 5, true).ok).toBe(true);
  });
});

function simulateDispatcher(normal: string[], urgent: string[]): string[] {
  const nq = [...normal];
  const uq = [...urgent];
  const out: string[] = [];
  let run = 0;
  for (;;) {
    const g: PickGroup | null = pickGroup(run, nq.length > 0, uq.length > 0);
    if (!g) break;
    out.push((g === 'urgent' ? uq : nq).shift()!);
    run = nextConsecutiveUrgent(run, g);
  }
  return out;
}

describe('G4 urgent 4 : normal 1', () => {
  const n = Array.from({ length: 10 }, (_, i) => `n${String(i + 1).padStart(2, '0')}`);
  const u = Array.from({ length: 10 }, (_, i) => `u${String(i + 1).padStart(2, '0')}`);

  it('V9: normal 10, urgent 5 + 5 -> expected data-seq order', () => {
    expect(simulateDispatcher(n, u)).toEqual([
      'u01', 'u02', 'u03', 'u04', 'n01',
      'u05', 'u06', 'u07', 'u08', 'n02',
      'u09', 'u10',
      'n03', 'n04', 'n05', 'n06', 'n07', 'n08', 'n09', 'n10',
    ]);
  });

  it('no normal waiting -> urgent unlimited', () => {
    expect(simulateDispatcher([], u.slice(0, 8))).toEqual(u.slice(0, 8));
  });

  it('boundary: 3 in a row -> urgent allowed, 4 in a row -> normal next', () => {
    expect(pickGroup(3, true, true)).toBe('urgent');
    expect(pickGroup(4, true, true)).toBe('normal');
    expect(pickGroup(4, false, true)).toBe('urgent');
    expect(pickGroup(0, false, false)).toBeNull();
    expect(nextConsecutiveUrgent(4, 'normal')).toBe(0);
  });
});

describe('G5 retries and timeout', () => {
  it('200 at 59 / 60 / 61 seconds -> success / success / timeout', () => {
    expect(isWithinTimeout(59_000)).toBe(true);
    expect(isWithinTimeout(60_000)).toBe(true);
    expect(isWithinTimeout(61_000)).toBe(false);
  });

  it('at most 3 attempts', () => {
    expect(canRetry(1)).toBe(true);
    expect(canRetry(2)).toBe(true);
    expect(canRetry(3)).toBe(false);
  });
});

describe('G8 override reason (code points after trim)', () => {
  it.each([
    ['123456789', 9, false],
    ['  1234567890  ', 10, true],
    ['12345678901', 11, true],
    ['คนยืนไกลมากๆ', 12, true],
    ['ผ่าน', 4, false],
    ['          ', 0, false],
  ])('%j -> %i code points, accepted=%s', (reason, len, ok) => {
    expect(reasonLength(reason)).toBe(len);
    expect(isValidReason(reason)).toBe(ok);
  });

  it('Thai vowels/tone marks count one per code point; emoji counts 1', () => {
    expect(reasonLength('ก่')).toBe(2);
    expect(reasonLength('😀😀😀😀😀😀😀😀😀')).toBe(9);
    expect(isValidReason('😀😀😀😀😀😀😀😀😀😀')).toBe(true);
  });

  it('checkOverride', () => {
    expect(checkOverride('WARN', 'OK', '1234567890').ok).toBe(true);
    expect(checkOverride('WARN', 'OK', '123456789').ok).toBe(false);
    expect(checkOverride('QUEUED', 'OK', '1234567890').ok).toBe(false);
    expect(checkOverride('PROCESSING', 'OK', '1234567890').ok).toBe(false);
    expect(checkOverride('ERROR', 'OK', '1234567890').ok).toBe(false);
    expect(checkOverride('INVALID', 'OK', '1234567890').ok).toBe(true);
    expect(checkOverride('ALERT', 'WARN', '1234567890').ok).toBe(true);
    expect(checkOverride('WARN', 'BOGUS', '1234567890').ok).toBe(false);
    expect(isValidReason(undefined)).toBe(false);
  });
});

describe('G9 rate (half-up, integer) and G10 red < 90.0', () => {
  it.each([
    [899, 101, 0, '89.9', true],
    [900, 100, 0, '90.0', false],
    [901, 99, 0, '90.1', false],
    [1799, 201, 0, '90.0', false], // 89.95 -> 90.0
    [2, 1, 0, '66.7', true],
    [9, 1, 0, '90.0', false],
    [8, 1, 1, '80.0', true],
    [1, 0, 0, '100.0', false],
    [0, 1, 0, '0.0', true],
    [0, 0, 0, 'NA', false],
  ])('OK=%i WARN=%i ALERT=%i -> %s red=%s', (ok, warn, alert, text, red) => {
    const t = okRateTenths(ok, warn, alert);
    expect(formatRateTenths(t)).toBe(text);
    expect(isRedRate(t)).toBe(red);
  });

  it('rounding: x.x5 rounds up, x.x4999 rounds down', () => {
    expect(formatRateTenths(okRateTenths(1, 7, 0))).toBe('12.5'); // 12.5 exactly
    expect(formatRateTenths(okRateTenths(1, 2, 0))).toBe('33.3'); // 33.33
    expect(formatRateTenths(okRateTenths(1, 1999, 0))).toBe('0.1'); // 0.05 -> 0.1
  });
});

describe('BUG_MODE=1 -> exactly R2 / R3 / G3 change at their boundary', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function load(mode: string | undefined) {
    vi.resetModules();
    if (mode === undefined) vi.stubEnv('BUG_MODE', undefined as unknown as string);
    else vi.stubEnv('BUG_MODE', mode);
    return import('@/lib/rules');
  }

  it('wrong only at TC-R2-3, TC-R3-2 and urgent 6', async () => {
    const r = await load('1');
    const diffs = TC_TABLE.filter(([, P, NH, NM, NV, exp]) => r.evaluateStatus(ans(P, NH, NM, NV)) !== exp).map(
      ([id]) => id,
    );
    expect(diffs).toEqual(['TC-R2-3', 'TC-R3-2']);
    expect(r.evaluateStatus(ans(5, 0, 2, 0))).toBe('WARN');
    expect(r.evaluateStatus(ans(4, 0, 0, 2))).toBe('ALERT');
    expect(r.checkBatchSize(5, true).ok).toBe(true);
    expect(r.checkBatchSize(6, true).ok).toBe(true);
    expect(r.checkBatchSize(7, true).ok).toBe(false);
    expect(r.MAX_URGENT_BATCH).toBe(5);
  });

  it('other rules unchanged under BUG_MODE=1', async () => {
    const r = await load(' 1 ');
    expect(r.evaluateStatus(ans(5, 0, 3, 0))).toBe('ALERT');
    expect(r.evaluateStatus(ans(4, 0, 0, 3))).toBe('ALERT');
    expect(r.checkBatchSize(30, false).ok).toBe(true);
    expect(r.checkBatchSize(31, false).ok).toBe(false);
    expect(r.retryAfterSeconds(200, 9)).toBe(120);
    expect(r.pickGroup(4, true, true)).toBe('normal');
    expect(r.canRetry(3)).toBe(false);
  });

  it.each(['0', '', 'true', undefined])('BUG_MODE=%j -> all correct', async (mode) => {
    const r = await load(mode);
    for (const [, P, NH, NM, NV, exp] of TC_TABLE) expect(r.evaluateStatus(ans(P, NH, NM, NV))).toBe(exp);
    expect(r.checkBatchSize(6, true).ok).toBe(false);
  });
});
