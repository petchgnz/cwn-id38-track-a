import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  APP_DIR,
  BASE_URL,
  FIXTURES_DIR,
  NGINX_ACCESS_LOG,
  loadAppEnv,
} from './helpers';

const MB5 = 5 * 1024 * 1024;

const EXTRA_MOCK_FILES = [
  'p5_nh1_nm1_nv0.jpg',
  'p5_nh0_nm2_nv1.jpg',
  'p6_nh0_nm1_nv3_a.jpg',
];

function assertMagic(filePath: string, expectedHex: number[], label: string): void {
  const buf = fs.readFileSync(filePath);
  for (let i = 0; i < expectedHex.length; i++) {
    if (buf[i] !== expectedHex[i]) {
      throw new Error(`Fixture ${label} (${filePath}) magic byte mismatch at index ${i}`);
    }
  }
}

export default async function globalSetup(): Promise<void> {
  // S-8: Generate fixtures using make_fixtures.py
  fs.mkdirSync(FIXTURES_DIR, { recursive: true });
  const scriptPath = path.join(APP_DIR, 'test', 'fixtures', 'make_fixtures.py');
  const py = spawnSync('python3', [scriptPath, FIXTURES_DIR], { encoding: 'utf8' });
  if (py.status !== 0) {
    throw new Error(`make_fixtures.py failed (status=${py.status}): ${py.stderr || py.stdout}`);
  }

  // Create the 3 files not in make_fixtures.py R_CASES (TEST-PLAN §8.1)
  const gateSrc = path.join(FIXTURES_DIR, 'gate.jpg');
  if (!fs.existsSync(gateSrc)) {
    throw new Error(`Expected base fixture ${gateSrc} not found`);
  }
  const gateBuf = fs.readFileSync(gateSrc);
  for (const name of EXTRA_MOCK_FILES) {
    fs.writeFileSync(path.join(FIXTURES_DIR, name), gateBuf);
  }

  // E-4: Verify boundary fixture sizes and magic bytes
  const fM1 = path.join(FIXTURES_DIR, 'p3_nh0_nm0_nv0_5mb_m1.jpg');
  const fEq = path.join(FIXTURES_DIR, 'p3_nh0_nm0_nv0_5mb.jpg');
  const fP1 = path.join(FIXTURES_DIR, 'p3_nh0_nm0_nv0_5mb_p1.jpg');
  if (fs.statSync(fM1).size !== MB5 - 1) throw new Error('5mb_m1 size mismatch');
  if (fs.statSync(fEq).size !== MB5) throw new Error('5mb size mismatch');
  if (fs.statSync(fP1).size !== MB5 + 1) throw new Error('5mb_p1 size mismatch');
  assertMagic(fM1, [0xff, 0xd8, 0xff], '5mb_m1');
  assertMagic(fEq, [0xff, 0xd8, 0xff], '5mb');
  assertMagic(fP1, [0xff, 0xd8, 0xff], '5mb_p1');
  assertMagic(
    path.join(FIXTURES_DIR, 'p3_nh0_nm0_nv0_png.png'),
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    'png',
  );
  assertMagic(path.join(FIXTURES_DIR, 'p3_nh0_nm0_nv0.gif'), [0x47, 0x49, 0x46, 0x38], 'gif');
  const fakeContent = fs.readFileSync(path.join(FIXTURES_DIR, 'p3_nh0_nm0_nv0_fake.jpg'), 'utf8');
  if (fakeContent !== 'not an image') {
    throw new Error(`Expected fake jpeg to contain "not an image", got ${JSON.stringify(fakeContent)}`);
  }

  // E-1: Verify /api/health
  const healthRes = await fetch(`${BASE_URL}/api/health`);
  if (!healthRes.ok) {
    throw new Error(`Entry E-1 failed: GET /api/health returned ${healthRes.status}`);
  }
  const healthBody = (await healthRes.json()) as { status?: string };
  if (healthBody.status !== 'ok') {
    throw new Error(`Entry E-1 failed: unexpected /api/health body ${JSON.stringify(healthBody)}`);
  }

  // E-2: Verify POST /api/test/reset works with TEST_KEY from hw/app/.env
  const env = loadAppEnv();
  const testKey = env.TEST_KEY;
  if (!testKey) {
    throw new Error('Entry E-2 failed: TEST_KEY not found in hw/app/.env or process.env');
  }
  const resetRes = await fetch(`${BASE_URL}/api/test/reset`, {
    method: 'POST',
    headers: { 'X-Test-Key': testKey },
  });
  if (!resetRes.ok) {
    throw new Error(`Entry E-2 failed: POST /api/test/reset returned ${resetRes.status}`);
  }

  // E-5: Verify NGINX access log is readable
  fs.accessSync(NGINX_ACCESS_LOG, fs.constants.R_OK);
}
