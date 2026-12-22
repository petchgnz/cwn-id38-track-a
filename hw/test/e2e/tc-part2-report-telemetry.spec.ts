import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  APP_DIR,
  apiLogin,
  bangkokDate,
  BASE_URL,
  dockerCompose,
  getItems,
  getNginxLogOffset,
  getStudentTag,
  getTestKey,
  loadAppEnv,
  loadFixtureUpload,
  loginUI,
  makeJpegUpload,
  readNginxDetectEntriesSince,
  readReportRow,
  resetSystem,
  runPsql,
  setDispatcherPaused,
  submitViaApi,
  waitForFinalStatuses,
  waitNoProcessing,
  withPausedDispatcher,
} from './helpers';

function makeG9BaseFiles() {
  return [
    ...Array.from({ length: 9 }, (_, i) => makeJpegUpload(`p3_nh0_nm0_nv0_r${i + 1}.jpg`)),
    makeJpegUpload('p5_nh0_nm1_nv0_r.jpg'),
    makeJpegUpload('p0_nh0_nm0_nv0_r.jpg'),
    makeJpegUpload('p3_nh0_nm0_nv0_poison_r.jpg'),
  ];
}

async function readDownloadText(download: import('@playwright/test').Download): Promise<string> {
  const filePath = await download.path();
  if (filePath) {
    return fs.readFileSync(filePath, 'utf8');
  }
  const stream = await download.createReadStream();
  if (!stream) throw new Error('Download stream unavailable');
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function waitForMockAi1Healthy(timeoutMs = 30_000): Promise<void> {
  await expect
    .poll(
      () => {
        const res = dockerCompose([
          'exec',
          '-T',
          'nginx',
          'wget',
          '-qO-',
          'http://mock-ai-1:8201/health',
        ]);
        return res.status === 0 && (res.stdout || '').includes('ok');
      },
      {
        timeout: timeoutMs,
        intervals: [500],
        message: 'mock-ai-1:8201/health did not respond OK within timeout',
      },
    )
    .toBe(true);
}

test.describe('6.6 รายงาน CSV /telemetry ความพร้อมใช้ และ Test API (FR-08 · FR-09 · FR-12 · FR-13 · G9–G11)', () => {
  test.beforeEach(async () => {
    await resetSystem();
  });

  test('TC-G9-01: รายงานรายวันไม่นับ INVALID/ERROR (9/10 = 90.0 ไม่แดง · U2 เป็น NA)', async ({
    page,
  }) => {
    const staffApi = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      const sub = await submitViaApi(staffApi, makeG9BaseFiles(), false);
      expect(sub.status).toBe(201);
      await waitForFinalStatuses(reviewerApi, 12);

      await loginUI(page, 'reviewer1');
      await page.goto('/report');

      await expect(page.getByTestId('report-date')).toHaveValue(bangkokDate(0));
      await expect(page.getByTestId('report-row')).toHaveCount(2);

      const u1 = await readReportRow(page, 'U1');
      expect(u1).toEqual({
        unit: 'U1',
        total: '12',
        ok: '9',
        warn: '1',
        alert: '0',
        invalid: '1',
        error: '1',
        okRate: '90.0',
        alertLevel: 'none',
      });

      const u2 = await readReportRow(page, 'U2');
      expect(u2.total).toBe('0');
      expect(u2.okRate).toBe('NA');
      expect(u2.alertLevel).toBe('none');
    } finally {
      await staffApi.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-G9-02: รายงานใช้สถานะหลังแก้ผล (OK → ALERT ทำให้ U1 เป็น 80.0 สีแดง)', async ({
    page,
  }) => {
    const staffApi = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      // อิสระจาก TC อื่น: สร้างชุด 12 ไฟล์ใหม่ใน TC นี้
      const sub = await submitViaApi(staffApi, makeG9BaseFiles(), false);
      expect(sub.status).toBe(201);
      await waitForFinalStatuses(reviewerApi, 12);

      await loginUI(page, 'reviewer1');
      const row = page.locator('[data-testid="result-row"][data-item="p3_nh0_nm0_nv0_r1.jpg"]');
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute('data-status', 'OK');

      await row.getByTestId('override-open').click();
      await page.getByTestId('override-status').selectOption('ALERT');
      await page.getByTestId('override-reason').fill('ทดสอบรายงานหลังแก้ผล');
      await page.getByTestId('override-submit').click();

      await expect(page.getByTestId('override-error')).toBeHidden();
      await expect(row).toHaveAttribute('data-status', 'ALERT');

      await page.goto('/report');
      const u1 = await readReportRow(page, 'U1');
      expect(u1).toEqual({
        unit: 'U1',
        total: '12',
        ok: '8',
        warn: '1',
        alert: '1',
        invalid: '1',
        error: '1',
        okRate: '80.0',
        alertLevel: 'red',
      });
    } finally {
      await staffApi.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-G10-01: ค่าขอบสีแดง 3 จุด (89.9 แดง · 90.0 ไม่แดง · 90.1 ไม่แดง)', async ({ page }) => {
    test.setTimeout(240_000);

    const staff1Api = await apiLogin('staff1');
    const staff2Api = await apiLogin('staff2');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      // ระยะ A: U1 = 62 OK + 7 WARN (62/69 = 89.855... → 89.9 red)
      //         U2 = 64 OK + 7 WARN (64/71 = 90.140... → 90.1 none)
      const u1Files = [
        ...Array.from({ length: 62 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_a${String(i + 1).padStart(2, '0')}.jpg`),
        ),
        ...Array.from({ length: 7 }, (_, i) =>
          makeJpegUpload(`p5_nh0_nm1_nv0_a${String(i + 1).padStart(2, '0')}.jpg`),
        ),
      ];
      const u2Files = [
        ...Array.from({ length: 64 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_b${String(i + 1).padStart(2, '0')}.jpg`),
        ),
        ...Array.from({ length: 7 }, (_, i) =>
          makeJpegUpload(`p5_nh0_nm1_nv0_b${String(i + 1).padStart(2, '0')}.jpg`),
        ),
      ];

      // ส่งชุดละไม่เกิน 30 ไฟล์ตามลำดับ
      for (let i = 0; i < u1Files.length; i += 30) {
        const res = await submitViaApi(staff1Api, u1Files.slice(i, i + 30), false);
        expect(res.status).toBe(201);
      }
      for (let i = 0; i < u2Files.length; i += 30) {
        const res = await submitViaApi(staff2Api, u2Files.slice(i, i + 30), false);
        expect(res.status).toBe(201);
      }

      await waitForFinalStatuses(reviewerApi, 140, 120_000);

      await loginUI(page, 'reviewer1');
      await page.goto('/report');

      const u1A = await readReportRow(page, 'U1');
      expect(u1A.total).toBe('69');
      expect(u1A.ok).toBe('62');
      expect(u1A.warn).toBe('7');
      expect(u1A.okRate).toBe('89.9');
      expect(u1A.alertLevel).toBe('red');

      const u2A = await readReportRow(page, 'U2');
      expect(u2A.total).toBe('71');
      expect(u2A.ok).toBe('64');
      expect(u2A.warn).toBe('7');
      expect(u2A.okRate).toBe('90.1');
      expect(u2A.alertLevel).toBe('none');

      // ระยะ B: reset แล้วส่ง U1 = 9 OK + 1 WARN (9/10 = 90.0 none)
      await resetSystem();
      const bFiles = [
        ...Array.from({ length: 9 }, (_, i) => makeJpegUpload(`p3_nh0_nm0_nv0_eq${i + 1}.jpg`)),
        makeJpegUpload('p5_nh0_nm1_nv0_eq1.jpg'),
      ];
      const bRes = await submitViaApi(staff1Api, bFiles, false);
      expect(bRes.status).toBe(201);
      await waitForFinalStatuses(reviewerApi, 10);

      await page.reload();
      const u1B = await readReportRow(page, 'U1');
      expect(u1B.total).toBe('10');
      expect(u1B.ok).toBe('9');
      expect(u1B.warn).toBe('1');
      expect(u1B.okRate).toBe('90.0');
      expect(u1B.alertLevel).toBe('none');
    } finally {
      await staff1Api.dispose();
      await staff2Api.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-G9-03: ปัดครึ่งขึ้นจำนวนเต็ม 1,799/2,000 = 89.95% → 90.0 ไม่แดง และตรง CSV', async ({
    page,
  }) => {
    test.setTimeout(240_000);

    // SQL seed หัวข้อ 8.2 ของ TEST-PLAN
    runPsql(`
      WITH u AS (SELECT id FROM users WHERE username = 'staff1'),
      b AS (
        INSERT INTO batches (unit_code, submitted_by, urgent, item_count)
        SELECT 'U1', u.id, false, 2000 FROM u RETURNING id
      )
      INSERT INTO items (batch_id, unit_code, original_filename, mime_type, size_bytes, storage_path,
                         urgent, status, original_status, attempts, p, nh, nm, nv, finished_at)
      SELECT b.id, 'U1', 'seed_g9_' || g || '.jpg', 'image/jpeg', 1, 'seed/none', false,
             CASE WHEN g <= 1799 THEN 'OK' ELSE 'WARN' END,
             CASE WHEN g <= 1799 THEN 'OK' ELSE 'WARN' END,
             1, 3, 0, CASE WHEN g <= 1799 THEN 0 ELSE 1 END, 0, now()
      FROM b, generate_series(1, 2000) AS g;
    `);

    await loginUI(page, 'reviewer1');
    await page.goto('/report');

    const u1 = await readReportRow(page, 'U1');
    expect(u1.total).toBe('2000');
    expect(u1.ok).toBe('1799');
    expect(u1.warn).toBe('201');
    expect(u1.okRate).toBe('90.0');
    expect(u1.alertLevel).toBe('none');

    // ดาวน์โหลด CSV และตรวจแถว U1 ok_rate = 90.0
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('report-export-csv').click(),
    ]);
    const csvText = await readDownloadText(download);
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    expect(lines[0]).toBe('date,unit,total,ok,warn,alert,invalid,error,ok_rate');
    const u1Csv = lines.find((l) => l.includes(',U1,'));
    expect(u1Csv).toBe(`${bangkokDate(0)},U1,2000,1799,201,0,0,0,90.0`);
  });

  test('TC-G9-04: ปัดทศนิยม 2/3 = 66.7 (แดง) และ D=0 (INVALID+ERROR) = NA ไม่แดง', async ({
    page,
  }) => {
    const staff1Api = await apiLogin('staff1');
    const staff2Api = await apiLogin('staff2');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      const sub1 = await submitViaApi(
        staff1Api,
        [
          makeJpegUpload('p3_nh0_nm0_nv0_x1.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_x2.jpg'),
          makeJpegUpload('p5_nh0_nm1_nv0_x.jpg'),
        ],
        false,
      );
      expect(sub1.status).toBe(201);

      const sub2 = await submitViaApi(
        staff2Api,
        [
          makeJpegUpload('p0_nh0_nm0_nv0_y.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_poison_y.jpg'),
        ],
        false,
      );
      expect(sub2.status).toBe(201);

      await waitForFinalStatuses(reviewerApi, 5);

      await loginUI(page, 'reviewer1');
      await page.goto('/report');

      const u1 = await readReportRow(page, 'U1');
      expect(u1.total).toBe('3');
      expect(u1.ok).toBe('2');
      expect(u1.warn).toBe('1');
      expect(u1.okRate).toBe('66.7');
      expect(u1.alertLevel).toBe('red');

      const u2 = await readReportRow(page, 'U2');
      expect(u2.total).toBe('2');
      expect(u2.invalid).toBe('1');
      expect(u2.error).toBe('1');
      expect(u2.okRate).toBe('NA');
      expect(u2.alertLevel).toBe('none');
    } finally {
      await staff1Api.dispose();
      await staff2Api.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-RPT-01: สลับวันที่รายงาน (เมื่อวาน/วันนี้) แยกตามวันเวลาไทย Asia/Bangkok', async ({
    page,
  }) => {
    const staff1Api = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      const today = bangkokDate(0);
      const yesterday = bangkokDate(-1);

      const sub = await submitViaApi(
        staff1Api,
        [makeJpegUpload('p3_nh0_nm0_nv0_d1.jpg'), makeJpegUpload('p3_nh0_nm0_nv0_d2.jpg')],
        false,
      );
      expect(sub.status).toBe(201);
      await waitForFinalStatuses(reviewerApi, 2);

      // SQL seed หัวข้อ 8.3 ของ TEST-PLAN: 1 แถว OK ของ U1 ที่ submit_date = yesterday
      runPsql(`
        WITH u AS (SELECT id FROM users WHERE username = 'staff1'),
        b AS (INSERT INTO batches (unit_code, submitted_by, urgent, item_count)
              SELECT 'U1', u.id, false, 1 FROM u RETURNING id)
        INSERT INTO items (batch_id, unit_code, original_filename, mime_type, size_bytes, storage_path,
                           urgent, status, original_status, attempts, p, nh, nm, nv, finished_at, submit_date)
        SELECT b.id, 'U1', 'seed_rpt_yesterday.jpg', 'image/jpeg', 1, 'seed/none', false,
               'OK', 'OK', 1, 3, 0, 0, 0, now(),
               ((now() AT TIME ZONE 'Asia/Bangkok')::date - 1)
        FROM b;
      `);

      await loginUI(page, 'reviewer1');
      await page.goto('/report');

      const dateInput = page.getByTestId('report-date');
      const u1RowEl = page.locator('[data-testid="report-row"][data-unit="U1"]');

      // เปลี่ยนเป็นเมื่อวาน
      await dateInput.fill(yesterday);
      await expect(u1RowEl).toHaveAttribute('data-total', '1');
      const u1Yest = await readReportRow(page, 'U1');
      expect(u1Yest.total).toBe('1');
      expect(u1Yest.ok).toBe('1');
      expect(u1Yest.okRate).toBe('100.0');
      expect(u1Yest.alertLevel).toBe('none');

      const u2Yest = await readReportRow(page, 'U2');
      expect(u2Yest.total).toBe('0');
      expect(u2Yest.okRate).toBe('NA');
      expect(u2Yest.alertLevel).toBe('none');

      // กลับเป็นวันนี้
      await dateInput.fill(today);
      await expect(u1RowEl).toHaveAttribute('data-total', '2');
      const u1Today = await readReportRow(page, 'U1');
      expect(u1Today.total).toBe('2');
      expect(u1Today.ok).toBe('2');
      expect(u1Today.okRate).toBe('100.0');
      expect(u1Today.alertLevel).toBe('none');

      // ตรวจ submit_date ใน GET /api/items
      const items = await getItems(reviewerApi);
      const d1 = items.find((it) => it.filename === 'p3_nh0_nm0_nv0_d1.jpg');
      const d2 = items.find((it) => it.filename === 'p3_nh0_nm0_nv0_d2.jpg');
      expect(d1?.submit_date).toBe(today);
      expect(d2?.submit_date).toBe(today);
    } finally {
      await staff1Api.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-G11-01: ดาวน์โหลด CSV ตรงลำดับ 9 คอลัมน์ ตัวเลขตรง report-row และ Content-Type text/csv', async ({
    page,
  }) => {
    const staff1Api = await apiLogin('staff1');
    const staff2Api = await apiLogin('staff2');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      const today = bangkokDate(0);

      const sub1 = await submitViaApi(staff1Api, makeG9BaseFiles(), false);
      expect(sub1.status).toBe(201);

      const sub2 = await submitViaApi(
        staff2Api,
        [
          makeJpegUpload('p0_nh0_nm0_nv0_y.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_poison_y.jpg'),
        ],
        false,
      );
      expect(sub2.status).toBe(201);

      await waitForFinalStatuses(reviewerApi, 14);

      await loginUI(page, 'reviewer1');
      await page.goto('/report');

      const u1 = await readReportRow(page, 'U1');
      const u2 = await readReportRow(page, 'U2');

      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByTestId('report-export-csv').click(),
      ]);
      const csvText = await readDownloadText(download);
      const lines = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      expect(lines).toHaveLength(3);
      expect(lines[0]).toBe('date,unit,total,ok,warn,alert,invalid,error,ok_rate');
      expect(lines[1]).toBe(`${today},U1,12,9,1,0,1,1,90.0`);
      expect(lines[2]).toBe(`${today},U2,2,0,0,0,1,1,NA`);

      // ตรวจทุกช่องตรง report-row และ total = ผลรวม 5 สถานะ
      for (const [line, row] of [
        [lines[1], u1],
        [lines[2], u2],
      ] as const) {
        const [d, unit, total, ok, warn, alert, invalid, error, okRate] = line.split(',');
        expect(d).toBe(today);
        expect(unit).toBe(row.unit);
        expect(total).toBe(row.total);
        expect(ok).toBe(row.ok);
        expect(warn).toBe(row.warn);
        expect(alert).toBe(row.alert);
        expect(invalid).toBe(row.invalid);
        expect(error).toBe(row.error);
        expect(okRate).toBe(row.okRate);
        expect(Number(total)).toBe(
          Number(ok) + Number(warn) + Number(alert) + Number(invalid) + Number(error),
        );
      }

      // เรียก API ตรงเพื่อตรวจ Content-Type
      const apiRes = await reviewerApi.get(`/api/report/csv?date=${encodeURIComponent(today)}`);
      expect(apiRes.status()).toBe(200);
      expect((apiRes.headers()['content-type'] ?? '').toLowerCase()).toMatch(/^text\/csv/);
    } finally {
      await staff1Api.dispose();
      await staff2Api.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-TEL-01: หน้า /telemetry อัปเดต pending อัตโนมัติโดยไม่รีโหลด ไม่นับงานด่วน และแสดง 2 upstream', async ({
    page,
  }) => {
    const staffApi = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      await loginUI(page, 'admin1');
      await expect(page).toHaveURL(/\/telemetry(\?|$)/);
      const pendingEl = page.getByTestId('telemetry-pending');
      await expect(pendingEl).toBeVisible();

      // ปักหมุดใน window เพื่อตรวจว่าหน้าไม่รีโหลด
      await page.evaluate(() => {
        (window as unknown as Record<string, unknown>).__tcMark = 1;
      });

      await withPausedDispatcher(async () => {
        const normalFiles = Array.from({ length: 7 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_t${i + 1}.jpg`),
        );
        const urgentFiles = Array.from({ length: 3 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_tu${i + 1}.jpg`),
        );
        expect((await submitViaApi(staffApi, normalFiles, false)).status).toBe(201);
        expect((await submitViaApi(staffApi, urgentFiles, true)).status).toBe(201);

        // ภายใน 2 รอบอัปเดต (≤ 4–5 วินาที) telemetry-pending ต้องเป็น 7 (ไม่นับด่วน 3)
        await expect(pendingEl).toHaveText('7', { timeout: 5_000 });
      });

      // หลังเปิด Dispatcher คืน → ประมวลผลครบ 10 รายการ และ pending กลับเป็น 0
      await waitForFinalStatuses(reviewerApi, 10, 60_000);
      await expect(pendingEl).toHaveText('0', { timeout: 6_000 });

      // ตรวจ upstream-row 2 แถว (:8101 และ :8201) ทั้งคู่ up และผลรวม data-count = 10
      const upRows = page.getByTestId('upstream-row');
      await expect(upRows).toHaveCount(2);

      await expect
        .poll(
          async () => {
            const list = await upRows.evaluateAll((els) =>
              els.map((el) => ({
                upstream: el.getAttribute('data-upstream') ?? '',
                state: el.getAttribute('data-state') ?? '',
                count: Number(el.getAttribute('data-count') ?? '0'),
              })),
            );
            const sum = list.reduce((acc, x) => acc + x.count, 0);
            const has8101 = list.some((x) => x.upstream.endsWith(':8101') && x.state === 'up');
            const has8201 = list.some((x) => x.upstream.endsWith(':8201') && x.state === 'up');
            return sum === 10 && has8101 && has8201;
          },
          { timeout: 6_000, intervals: [500] },
        )
        .toBe(true);

      // หน้าต้องไม่ถูกรีโหลด
      const mark = await page.evaluate(() => (window as unknown as Record<string, unknown>).__tcMark);
      expect(mark).toBe(1);
    } finally {
      await staffApi.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-LB-01: ส่ง 30 ไฟล์กระจายโหลด 2 upstream ครบใน 60 วินาทีและตรงล็อก NGINX', async ({
    page,
  }) => {
    const staffApi = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      await waitNoProcessing(reviewerApi);
      const logOffset = getNginxLogOffset();

      const files = Array.from({ length: 30 }, (_, i) =>
        loadFixtureUpload(`p3_nh0_nm0_nv0_lb${String(i + 1).padStart(2, '0')}.jpg`),
      );
      const sub = await submitViaApi(staffApi, files, false);
      expect(sub.status).toBe(201);
      const tStart = Date.now();

      const items = await waitForFinalStatuses(reviewerApi, 30, 60_000);
      const elapsedMs = Date.now() - tStart;
      expect(elapsedMs).toBeLessThanOrEqual(60_000);
      expect(items).toHaveLength(30);
      expect(items.every((it) => it.status === 'OK')).toBe(true);

      await loginUI(page, 'admin1');
      const upRows = page.getByTestId('upstream-row');
      await expect(upRows).toHaveCount(2);

      const upStats = await upRows.evaluateAll((els) =>
        els.map((el) => ({
          upstream: el.getAttribute('data-upstream') ?? '',
          state: el.getAttribute('data-state') ?? '',
          count: Number(el.getAttribute('data-count') ?? '0'),
        })),
      );
      expect(upStats.every((u) => u.count > 0)).toBe(true);
      expect(upStats.reduce((a, b) => a + b.count, 0)).toBe(30);

      // S-9: ตรวจล็อก NGINX
      const entries = readNginxDetectEntriesSince(logOffset);
      const okEntries = entries.filter((e) => e.status === 200);
      expect(okEntries).toHaveLength(30);
      const distinctUpstreams = new Set(okEntries.map((e) => e.upstream_addr));
      expect(distinctUpstreams.size).toBe(2);
      expect([...distinctUpstreams].some((u) => u.endsWith(':8101'))).toBe(true);
      expect([...distinctUpstreams].some((u) => u.endsWith(':8201'))).toBe(true);
    } finally {
      await staffApi.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-FO-01: หยุด mock-ai-1 แล้วส่ง 20 ไฟล์ไม่เกิด ERROR และคืนสภาพกลับมา up รับงานจริง', async ({
    page,
  }) => {
    test.setTimeout(240_000);

    const staffApi = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    let restarted = false;

    try {
      // S-10: หยุด mock-ai-1 แล้วรอ 10 วินาที
      const stopRes = dockerCompose(['stop', 'mock-ai-1']);
      expect(stopRes.status, `docker compose stop mock-ai-1 failed: ${stopRes.stderr}`).toBe(0);
      await page.waitForTimeout(10_000);

      const foFiles = Array.from({ length: 20 }, (_, i) =>
        loadFixtureUpload(`p3_nh0_nm0_nv0_fo${String(i + 1).padStart(2, '0')}.jpg`),
      );
      const sub = await submitViaApi(staffApi, foFiles, false);
      expect(sub.status).toBe(201);

      const items = await waitForFinalStatuses(reviewerApi, 20, 60_000);
      expect(items).toHaveLength(20);
      expect(items.filter((it) => it.status === 'ERROR')).toHaveLength(0);
      expect(items.every((it) => it.status === 'OK')).toBe(true);
      expect(items.every((it) => it.attempts <= 3)).toBe(true);

      await loginUI(page, 'admin1');
      const row8101 = page.locator('[data-testid="upstream-row"][data-upstream$=":8101"]');
      const row8201 = page.locator('[data-testid="upstream-row"][data-upstream$=":8201"]');
      await expect(row8101).toBeVisible();
      await expect(row8201).toBeVisible();
      await expect(row8201).toHaveAttribute('data-state', 'down', { timeout: 10_000 });
      await expect(row8101).toHaveAttribute('data-state', 'up');
      await expect(row8101).toHaveAttribute('data-count', '20');

      // คืนสภาพ mock-ai-1 → รอ /health บน :8201 ตอบ OK → รอพ้น fail_timeout ≥ 10 วินาที
      const startRes = dockerCompose(['start', 'mock-ai-1']);
      expect(startRes.status, `docker compose start mock-ai-1 failed: ${startRes.stderr}`).toBe(0);
      await waitForMockAi1Healthy(30_000);
      restarted = true;

      await page.waitForTimeout(11_000);

      // ส่ง 2 ไฟล์ยืนยันหลังคืนสภาพ
      const offsetBack = getNginxLogOffset();
      const backFiles = [
        makeJpegUpload('p3_nh0_nm0_nv0_fo_back1.jpg'),
        makeJpegUpload('p3_nh0_nm0_nv0_fo_back2.jpg'),
      ];
      expect((await submitViaApi(staffApi, backFiles, false)).status).toBe(201);
      let totalExpected = 22;
      const afterBack = await waitForFinalStatuses(reviewerApi, totalExpected, 60_000);
      for (const fn of ['p3_nh0_nm0_nv0_fo_back1.jpg', 'p3_nh0_nm0_nv0_fo_back2.jpg']) {
        expect(afterBack.find((it) => it.filename === fn)?.status).toBe('OK');
      }

      // ตรวจว่า :8201 กลับเป็น up และรับงานจริง (data-count >= 1) ถ้ายังไม่ถึง ส่งเพิ่มชุดละ 10 ไม่เกิน 3 รอบ
      let recovered = false;
      for (let round = 0; round <= 3; round++) {
        // รอให้ /telemetry รีเฟรช 1 รอบ (2s)
        await page.waitForTimeout(2_500);
        const state8201 = await row8201.getAttribute('data-state');
        const count8201 = Number((await row8201.getAttribute('data-count')) ?? '0');
        if (state8201 === 'up' && count8201 >= 1) {
          recovered = true;
          break;
        }
        if (round < 3) {
          const extraFiles = Array.from({ length: 10 }, (_, idx) =>
            makeJpegUpload(`p3_nh0_nm0_nv0_fo_r${round + 1}_${idx + 1}.jpg`),
          );
          expect((await submitViaApi(staffApi, extraFiles, false)).status).toBe(201);
          totalExpected += 10;
          await waitForFinalStatuses(reviewerApi, totalExpected, 60_000);
        }
      }

      expect(recovered, ':8201 should return to state=up with data-count >= 1').toBe(true);
      await expect(row8201).toHaveAttribute('data-state', 'up');
      expect(Number((await row8201.getAttribute('data-count')) ?? '0')).toBeGreaterThanOrEqual(1);

      // S-9: ตรวจล็อก NGINX หลังคืนสภาพต้องพบ upstream_addr ลงท้าย :8201 สถานะ 200
      const backEntries = readNginxDetectEntriesSince(offsetBack);
      expect(
        backEntries.some((e) => e.upstream_addr.endsWith(':8201') && e.status === 200),
      ).toBe(true);
    } finally {
      if (!restarted) {
        dockerCompose(['start', 'mock-ai-1']);
        await waitForMockAi1Healthy(30_000).catch(() => undefined);
      }
      await staffApi.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-TAPI-01: Test API ปฏิเสธเมื่อไม่มี key หรือ key ผิด (403) และ reset คืน seq=1 เมื่อ key ถูก', async ({
    page,
  }) => {
    const adminApi = await apiLogin('admin1');
    const staffApi = await apiLogin('staff1');
    try {
      // (ก) ไม่มี X-Test-Key → 403 ทั้ง 2 API
      const noKeyReset = await fetch(`${BASE_URL}/api/test/reset`, { method: 'POST' });
      expect(noKeyReset.status).toBe(403);
      const noKeyDisp = await fetch(`${BASE_URL}/api/test/dispatcher`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paused: true }),
      });
      expect(noKeyDisp.status).toBe(403);

      // (ข) X-Test-Key ผิด → 403 ทั้ง 2 API
      const badKeyReset = await fetch(`${BASE_URL}/api/test/reset`, {
        method: 'POST',
        headers: { 'X-Test-Key': 'wrong-key' },
      });
      expect(badKeyReset.status).toBe(403);
      const badKeyDisp = await fetch(`${BASE_URL}/api/test/dispatcher`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Test-Key': 'wrong-key' },
        body: JSON.stringify({ paused: true }),
      });
      expect(badKeyDisp.status).toBe(403);

      // ยืนยันว่า Dispatcher ไม่ถูกหยุดจากคำขอที่ถูกปฏิเสธ
      const telRes = await adminApi.get('/api/telemetry');
      expect(telRes.status()).toBe(200);
      const telBody = (await telRes.json()) as { paused?: boolean };
      expect(telBody.paused).toBe(false);

      // (ค) key ถูก: หยุดและเปิดคืน Dispatcher ได้ (ครอบ S-12) และ reset ได้ 200 {"ok":true}
      const key = getTestKey();
      try {
        const pauseRes = await fetch(`${BASE_URL}/api/test/dispatcher`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Test-Key': key },
          body: JSON.stringify({ paused: true }),
        });
        expect(pauseRes.status).toBe(200);
        expect((await pauseRes.json()) as { paused?: boolean }).toEqual({ paused: true });
      } finally {
        await setDispatcherPaused(false);
      }

      const resetRes = await fetch(`${BASE_URL}/api/test/reset`, {
        method: 'POST',
        headers: { 'X-Test-Key': key },
      });
      expect(resetRes.status).toBe(200);
      expect((await resetRes.json()) as { ok?: boolean }).toEqual({ ok: true });

      // หลัง reset /results มี 0 แถว และไฟล์แรกได้ data-seq="1"
      await loginUI(page, 'staff1');
      await page.goto('/results');
      await expect(page.getByTestId('result-row')).toHaveCount(0);

      const sub = await submitViaApi(staffApi, [loadFixtureUpload('gate.jpg')], false);
      expect(sub.status).toBe(201);
      await waitForFinalStatuses(staffApi, 1);

      const row = page.locator('[data-testid="result-row"][data-item="gate.jpg"]');
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute('data-status', 'OK');
      await expect(row).toHaveAttribute('data-seq', '1');
    } finally {
      await adminApi.dispose();
      await staffApi.dispose();
    }
  });

  test('TC-SEC-01: NGINX ปฏิเสธคำขอ /v1/detect ที่ไม่มีหรือผิด Bearer key (401) และไม่มี key ใน nginx.conf', async ({
    page,
  }) => {
    // (ก) ไม่มี Authorization
    const resNoAuth = dockerCompose([
      'exec',
      '-T',
      'nginx',
      'wget',
      '-S',
      '-O-',
      '--post-data={}',
      '--header=Content-Type: application/json',
      'http://127.0.0.1:8080/v1/detect',
    ]);
    const outNoAuth = `${resNoAuth.stdout ?? ''}\n${resNoAuth.stderr ?? ''}`;
    expect(outNoAuth).toContain('401');

    // (ข) Authorization: Bearer wrong-key
    const resWrongAuth = dockerCompose([
      'exec',
      '-T',
      'nginx',
      'wget',
      '-S',
      '-O-',
      '--post-data={}',
      '--header=Content-Type: application/json',
      '--header=Authorization: Bearer wrong-key',
      'http://127.0.0.1:8080/v1/detect',
    ]);
    const outWrongAuth = `${resWrongAuth.stdout ?? ''}\n${resWrongAuth.stderr ?? ''}`;
    expect(outWrongAuth).toContain('401');

    // ตรวจ hw/app/nginx/nginx.conf ไม่มี key จริง
    const nginxConfPath = path.join(APP_DIR, 'nginx', 'nginx.conf');
    const confText = fs.readFileSync(nginxConfPath, 'utf8');
    const aiApiKey = loadAppEnv().AI_API_KEY;
    if (aiApiKey) {
      expect(confText).not.toContain(aiApiKey);
    }
    expect(confText).not.toMatch(/Bearer\s+(?!<AI_API_KEY>)[A-Za-z0-9._-]{4,}/);
    expect(confText.includes('include') || confText.includes('<AI_API_KEY>')).toBe(true);

    // แสดงตารางสรุปบนหน้าเพื่ออัด GIF
    await page.setContent(`<!doctype html>
<html lang="th"><head><meta charset="utf-8" /><title>TC-SEC-01</title>
<style>body{margin:0;padding:24px;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif}
h1{color:#fbbf24;font-size:18px}table{width:100%;border-collapse:collapse;font-size:13px}
th,td{border:1px solid #334155;padding:8px;text-align:left}th{background:#1e293b}
.ok{color:#34d399;font-weight:700}</style></head>
<body><h1>TC-SEC-01 · ตรวจความปลอดภัย NGINX /v1/detect และ nginx.conf</h1>
<table><thead><tr><th>รายการ</th><th>ผลลัพธ์</th><th>สถานะ</th></tr></thead><tbody>
<tr><td>POST /v1/detect (ไม่มี Authorization)</td><td>HTTP/1.1 401</td><td class="ok">PASS</td></tr>
<tr><td>POST /v1/detect (Bearer wrong-key)</td><td>HTTP/1.1 401</td><td class="ok">PASS</td></tr>
<tr><td>hw/app/nginx/nginx.conf ไม่มี key จริง</td><td>ใช้ include api_key.conf</td><td class="ok">PASS</td></tr>
</tbody></table></body></html>`);
    await page.waitForTimeout(800);
  });

  test('TC-BUG-01: ไม่เปิดเผยสถานะ BUG_MODE บนหน้าเว็บทั้ง 5 หน้าและ /api/health', async ({
    page,
  }) => {
    const tag = getStudentTag();

    const checkCurrentPage = async (label: string) => {
      const stamp = page.getByTestId('build-stamp');
      await expect(stamp, `${label}: build-stamp visible`).toBeVisible();
      const stampText = await stamp.innerText();
      expect(stampText, `${label}: build-stamp has tag`).toContain(tag);
      expect(stampText, `${label}: build-stamp has AI_MODE`).toMatch(/AI_MODE=/);
      expect(stampText, `${label}: build-stamp has UTC`).toContain('UTC');
      expect(stampText, `${label}: build-stamp must not leak BUG_MODE`).not.toMatch(
        /bug_mode|bug mode/i,
      );

      const html = await page.content();
      const bodyText = await page.locator('body').innerText();
      expect(html, `${label}: HTML must not leak BUG_MODE`).not.toMatch(/bug_mode|bug mode/i);
      expect(bodyText, `${label}: text must not leak BUG_MODE`).not.toMatch(/bug_mode|bug mode/i);
    };

    // 1. /login (ไม่ล็อกอิน)
    await page.context().clearCookies();
    await page.goto('/login');
    await checkCurrentPage('/login');

    // 2. /submit (staff1)
    await loginUI(page, 'staff1');
    await checkCurrentPage('/submit');

    // 3 & 4. /results และ /report (reviewer1)
    await loginUI(page, 'reviewer1');
    await checkCurrentPage('/results');
    await page.goto('/report');
    await checkCurrentPage('/report');

    // 5. /telemetry (admin1)
    await loginUI(page, 'admin1');
    await checkCurrentPage('/telemetry');

    // ตรวจ GET /api/health มีคีย์ status เท่านั้น
    const healthRes = await fetch(`${BASE_URL}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthBody = (await healthRes.json()) as Record<string, unknown>;
    expect(Object.keys(healthBody)).toEqual(['status']);
    expect(healthBody.status).toBe('ok');
  });
});
