import { expect, test } from '@playwright/test';
import {
  apiLogin,
  bangkokDate,
  countAllItems,
  getItems,
  loadFixtureUpload,
  loginUI,
  makeJpegUpload,
  readReportRow,
  resetSystem,
  setDispatcherPaused,
  submitViaUI,
  waitForFinalStatuses,
  withPausedDispatcher,
} from './helpers';

test.describe('6.2 ส่งงานและ Outbox', () => {
  test.beforeEach(async () => {
    await resetSystem();
  });

  test('TC-G1-01 ค่าขอบล่างขนาดชุด 0 (ปฏิเสธ) · 1 (รับ) · 2 (รับ)', async ({ page }) => {
    await loginUI(page, 'staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      // 0 files -> 400 + submit-error +0
      const before0 = await countAllItems(reviewerApi);
      const r0 = await submitViaUI(page, [], false);
      expect(r0.status).toBe(400);
      await expect(page.getByTestId('submit-error')).toBeVisible();
      expect((await page.getByTestId('submit-error').innerText()).trim().length).toBeGreaterThan(0);
      expect((await countAllItems(reviewerApi)) - before0).toBe(0);

      // 1 file -> 201 + submit-success +1
      const before1 = await countAllItems(reviewerApi);
      const r1 = await submitViaUI(page, [makeJpegUpload('p3_nh0_nm0_nv0_g1_01.jpg')], false);
      expect(r1.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - before1).toBe(1);

      // 2 files -> 201 + submit-success +2
      const before2 = await countAllItems(reviewerApi);
      const r2 = await submitViaUI(
        page,
        [
          makeJpegUpload('p3_nh0_nm0_nv0_g1_01.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_g1_02.jpg'),
        ],
        false,
      );
      expect(r2.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - before2).toBe(2);

      // S-5 -> 3 rows OK
      const finalItems = await waitForFinalStatuses(reviewerApi, 3);
      expect(finalItems).toHaveLength(3);
      expect(finalItems.every((it) => it.status === 'OK')).toBe(true);

      await page.goto('/results');
      await expect(page.getByTestId('result-row')).toHaveCount(3);
    } finally {
      await reviewerApi.dispose();
    }
  });

  test('TC-G1-02 ค่าขอบบนขนาดชุด 29 (รับ) · 30 (รับ) · 31 (ปฏิเสธทั้งชุด)', async ({ page }) => {
    await loginUI(page, 'staff1');
    const reviewerApi = await apiLogin('reviewer1');
    const makeBatch = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        makeJpegUpload(`p3_nh0_nm0_nv0_g1_${String(i + 1).padStart(2, '0')}.jpg`),
      );

    try {
      // 29 files -> 201 +29
      const b29 = await countAllItems(reviewerApi);
      const r29 = await submitViaUI(page, makeBatch(29), false);
      expect(r29.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b29).toBe(29);

      // 30 files -> 201 +30
      const b30 = await countAllItems(reviewerApi);
      const r30 = await submitViaUI(page, makeBatch(30), false);
      expect(r30.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b30).toBe(30);

      // 31 files -> 400 +0
      const b31 = await countAllItems(reviewerApi);
      const r31 = await submitViaUI(page, makeBatch(31), false);
      expect(r31.status).toBe(400);
      await expect(page.getByTestId('submit-error')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b31).toBe(0);

      // S-5 -> 59 rows OK
      const finalItems = await waitForFinalStatuses(reviewerApi, 59);
      expect(finalItems).toHaveLength(59);
      expect(finalItems.every((it) => it.status === 'OK')).toBe(true);

      await page.goto('/results');
      await expect(page.getByTestId('result-row')).toHaveCount(59);
    } finally {
      await reviewerApi.dispose();
    }
  });

  test('TC-G2-01 ค่าขอบขนาดไฟล์ 5,242,879 · 5,242,880 (รับ) · 5,242,881 ไบต์ (ปฏิเสธ)', async ({
    page,
  }) => {
    await loginUI(page, 'staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      // 5,242,879 -> 201 +1
      const b1 = await countAllItems(reviewerApi);
      const r1 = await submitViaUI(
        page,
        [loadFixtureUpload('p3_nh0_nm0_nv0_5mb_m1.jpg', 'image/jpeg')],
        false,
      );
      expect(r1.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b1).toBe(1);

      // 5,242,880 -> 201 +1
      const b2 = await countAllItems(reviewerApi);
      const r2 = await submitViaUI(
        page,
        [loadFixtureUpload('p3_nh0_nm0_nv0_5mb.jpg', 'image/jpeg')],
        false,
      );
      expect(r2.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b2).toBe(1);

      // 5,242,881 -> 400 +0
      const b3 = await countAllItems(reviewerApi);
      const r3 = await submitViaUI(
        page,
        [loadFixtureUpload('p3_nh0_nm0_nv0_5mb_p1.jpg', 'image/jpeg')],
        false,
      );
      expect(r3.status).toBe(400);
      await expect(page.getByTestId('submit-error')).toBeVisible();
      expect((await page.getByTestId('submit-error').innerText()).trim().length).toBeGreaterThan(0);
      expect((await countAllItems(reviewerApi)) - b3).toBe(0);

      const finalItems = await waitForFinalStatuses(reviewerApi, 2);
      expect(finalItems).toHaveLength(2);
      expect(finalItems.every((it) => it.status === 'OK')).toBe(true);
    } finally {
      await reviewerApi.dispose();
    }
  });

  test('TC-G2-02 ชนิดไฟล์ PNG (รับ) · GIF (ปฏิเสธ) · ไฟล์ปลอมปน JPEG จริง (ปฏิเสธแบบ atomic)', async ({
    page,
  }) => {
    await loginUI(page, 'staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      // (a) Real PNG -> 201 +1 -> OK
      const b1 = await countAllItems(reviewerApi);
      const r1 = await submitViaUI(
        page,
        [loadFixtureUpload('p3_nh0_nm0_nv0_png.png', 'image/png')],
        false,
      );
      expect(r1.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b1).toBe(1);

      // (b) GIF -> 400 +0
      const b2 = await countAllItems(reviewerApi);
      const r2 = await submitViaUI(
        page,
        [loadFixtureUpload('p3_nh0_nm0_nv0.gif', 'image/gif')],
        false,
      );
      expect(r2.status).toBe(400);
      await expect(page.getByTestId('submit-error')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b2).toBe(0);

      // (c) Fake .jpg + 2 valid JPEGs -> 400 +0 (atomic rejection)
      const b3 = await countAllItems(reviewerApi);
      const r3 = await submitViaUI(
        page,
        [
          loadFixtureUpload('p3_nh0_nm0_nv0_fake.jpg', 'image/jpeg'),
          makeJpegUpload('p3_nh0_nm0_nv0_g2a.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_g2b.jpg'),
        ],
        false,
      );
      expect(r3.status).toBe(400);
      await expect(page.getByTestId('submit-error')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b3).toBe(0);

      const finalItems = await waitForFinalStatuses(reviewerApi, 1);
      expect(finalItems).toHaveLength(1);
      expect(finalItems[0].filename).toBe('p3_nh0_nm0_nv0_png.png');
      expect(finalItems[0].status).toBe('OK');
    } finally {
      await reviewerApi.dispose();
    }
  });

  test('TC-G3-01 ค่าขอบชุดด่วน 4 (รับ) · 5 (รับ) · 6 (ปฏิเสธ) และชุดปกติ 6 (รับ) พร้อมรีเซ็ต checkbox ทุกชุด', async ({
    page,
  }) => {
    await loginUI(page, 'staff1');
    const reviewerApi = await apiLogin('reviewer1');
    const makeUrgentFiles = (n: number) =>
      Array.from({ length: n }, (_, i) => makeJpegUpload(`p3_nh0_nm0_nv0_u${i + 1}.jpg`));

    try {
      // Batch 1: urgent 4 -> 201 +4
      const b1 = await countAllItems(reviewerApi);
      const r1 = await submitViaUI(page, makeUrgentFiles(4), true);
      expect(r1.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b1).toBe(4);

      // Batch 2: urgent 5 -> 201 +5
      const b2 = await countAllItems(reviewerApi);
      const r2 = await submitViaUI(page, makeUrgentFiles(5), true);
      expect(r2.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b2).toBe(5);

      // Batch 3: urgent 6 -> 400 +0 (submit-urgent remains checked after 400)
      const b3 = await countAllItems(reviewerApi);
      const r3 = await submitViaUI(page, makeUrgentFiles(6), true);
      expect(r3.status).toBe(400);
      await expect(page.getByTestId('submit-error')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b3).toBe(0);

      // Batch 4: normal 6 -> explicitly uncheck submit-urgent and assert unchecked before submit
      const b4 = await countAllItems(reviewerApi);
      const r4 = await submitViaUI(page, makeUrgentFiles(6), false);
      expect(r4.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();
      expect((await countAllItems(reviewerApi)) - b4).toBe(6);

      await waitForFinalStatuses(reviewerApi, 15);
      await page.goto('/results');
      await expect(page.locator('[data-testid="result-row"][data-urgent="true"]')).toHaveCount(9);
      await expect(page.locator('[data-testid="result-row"][data-urgent="false"]')).toHaveCount(6);
    } finally {
      await reviewerApi.dispose();
    }
  });

  test('TC-OUTBOX-01 ตรวจสถานะ QUEUED ขณะหยุด Dispatcher (รายงาน total=0 · pending=3) และเปลี่ยนเป็น OK หลังเปิด', async ({
    page,
  }) => {
    const today = bangkokDate(0);

    await withPausedDispatcher(async () => {
      await loginUI(page, 'staff1');

      const rNormal = await submitViaUI(
        page,
        [
          makeJpegUpload('p3_nh0_nm0_nv0_q1.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_q2.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_q3.jpg'),
        ],
        false,
      );
      expect(rNormal.status).toBe(201);

      const rUrgent = await submitViaUI(
        page,
        [
          makeJpegUpload('p3_nh0_nm0_nv0_qu1.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_qu2.jpg'),
        ],
        true,
      );
      expect(rUrgent.status).toBe(201);

      // Inspect /results while paused
      await page.goto('/results');
      const rows = page.getByTestId('result-row');
      await expect(rows).toHaveCount(5);

      let urgentCount = 0;
      let normalCount = 0;
      for (let i = 0; i < 5; i++) {
        const row = rows.nth(i);
        await expect(row).toHaveAttribute('data-status', 'QUEUED');
        await expect(row).toHaveAttribute('data-seq', '');
        await expect(row).toHaveAttribute('data-original-status', '');
        await expect(row).toHaveAttribute('data-attempts', '0');
        await expect(row).toHaveAttribute('data-unit', 'U1');
        const urg = await row.getAttribute('data-urgent');
        if (urg === 'true') urgentCount++;
        else if (urg === 'false') normalCount++;
      }
      expect(urgentCount).toBe(2);
      expect(normalCount).toBe(3);

      // Check submit_date via GET /api/items
      const apiItems = await getItems(page.request);
      expect(apiItems).toHaveLength(5);
      for (const it of apiItems) {
        expect(it.submit_date).toBe(today);
      }

      // reviewer1 /report while all 5 QUEUED -> U1 total=0, NA, none
      await loginUI(page, 'reviewer1');
      await page.goto('/report');
      const u1Report = await readReportRow(page, 'U1');
      expect(u1Report.total).toBe('0');
      expect(u1Report.okRate).toBe('NA');
      expect(u1Report.alertLevel).toBe('none');

      // admin1 /telemetry while paused -> pending = 3 (urgent excluded)
      await loginUI(page, 'admin1');
      await expect(page.getByTestId('telemetry-pending')).toHaveText('3');
    });

    // Dispatcher resumed by withPausedDispatcher finally (S-12)
    const reviewerApi = await apiLogin('reviewer1');
    try {
      await waitForFinalStatuses(reviewerApi, 5);
    } finally {
      await reviewerApi.dispose();
    }

    // Verify admin1 telemetry pending = 0
    await expect(page.getByTestId('telemetry-pending')).toHaveText('0', { timeout: 10_000 });

    // Verify /results shows 5 OK rows with unique seq 1..5
    await loginUI(page, 'staff1');
    await page.goto('/results');
    const rowsAfter = page.getByTestId('result-row');
    await expect(rowsAfter).toHaveCount(5);

    const seqs: number[] = [];
    for (let i = 0; i < 5; i++) {
      const row = rowsAfter.nth(i);
      await expect(row).toHaveAttribute('data-status', 'OK');
      await expect(row).toHaveAttribute('data-original-status', 'OK');
      await expect(row).toHaveAttribute('data-attempts', '1');
      seqs.push(Number(await row.getAttribute('data-seq')));
    }
    seqs.sort((a, b) => a - b);
    expect(seqs).toEqual([1, 2, 3, 4, 5]);

    // Explicit guard to ensure dispatcher stays unpaused
    await setDispatcherPaused(false);
  });
});
