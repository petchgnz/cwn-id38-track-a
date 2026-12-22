import { expect, test } from '@playwright/test';
import {
  apiLogin,
  getItems,
  getNginxLogOffset,
  getStudentTag,
  loadFixtureUpload,
  loginUI,
  makeJpegUpload,
  readNginxDetectEntriesSince,
  resetSystem,
  runPsql,
  submitViaApi,
  submitViaUI,
  waitForFinalStatuses,
  waitNoProcessing,
  withPausedDispatcher,
} from './helpers';

test.describe('6.5 หน้าผลและการแก้ผล (FR-06 · FR-07 · G8)', () => {
  test.beforeEach(async () => {
    await resetSystem();
  });

  test('TC-RES-01: หน้า /results แสดง 305 แถวในหน้าเดียว ไม่แบ่งหน้า ใหม่อยู่บนสุด', async ({
    page,
  }) => {
    test.setTimeout(240_000);

    const staffApi = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      // ส่ง 10 ชุด × 30 ไฟล์ (S-5 คั่นทุก 5 ชุด เพื่อไม่ชนเพดานคิวปกติ 200)
      for (let b = 1; b <= 10; b++) {
        const bTag = String(b).padStart(2, '0');
        const files = Array.from({ length: 30 }, (_, idx) => {
          const iTag = String(idx + 1).padStart(2, '0');
          return makeJpegUpload(`p3_nh0_nm0_nv0_v${bTag}_${iTag}.jpg`);
        });
        const res = await submitViaApi(staffApi, files, false);
        expect(res.status, `batch ${b} should be accepted`).toBe(201);

        if (b % 5 === 0) {
          await waitForFinalStatuses(reviewerApi, b * 30, 120_000);
        }
      }

      // ชุดสุดท้าย 5 ไฟล์
      const lastFiles = Array.from({ length: 5 }, (_, idx) => {
        const iTag = String(idx + 1).padStart(2, '0');
        return makeJpegUpload(`p3_nh0_nm0_nv0_last_${iTag}.jpg`);
      });
      const lastRes = await submitViaApi(staffApi, lastFiles, false);
      expect(lastRes.status).toBe(201);

      await waitForFinalStatuses(reviewerApi, 305, 120_000);

      // reviewer1 เปิด /results ครั้งเดียว ไม่เลื่อน/ไม่เปลี่ยนหน้า
      await loginUI(page, 'reviewer1');
      await expect(page).toHaveURL(/\/results(\?|$)/);

      const rows = page.getByTestId('result-row');
      await expect(rows).toHaveCount(305);

      const summary = await rows.evaluateAll((els) => ({
        count: els.length,
        firstItem: els[0]?.getAttribute('data-item') ?? '',
        lastItem: els[els.length - 1]?.getAttribute('data-item') ?? '',
        nonOkCount: els.filter((el) => el.getAttribute('data-status') !== 'OK').length,
      }));

      expect(summary.count).toBe(305);
      expect(summary.firstItem).toMatch(/^p3_nh0_nm0_nv0_last_0[1-5]\.jpg$/);
      expect(summary.lastItem).toMatch(/^p3_nh0_nm0_nv0_v01_\d{2}\.jpg$/);
      expect(summary.nonOkCount).toBe(0);
    } finally {
      await staffApi.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-RES-02: ตรวจ data-* ครบทุกช่องและร่องรอย request_id/upstream ตรงล็อก NGINX', async ({
    page,
  }) => {
    const staffApi = await apiLogin('staff1');
    try {
      await waitNoProcessing(staffApi);
      const logOffset = getNginxLogOffset();

      await loginUI(page, 'staff1');
      const files = [
        loadFixtureUpload('gate.jpg'),
        loadFixtureUpload('p6_nh0_nm1_nv3_a.jpg'),
      ];
      const submitRes = await submitViaUI(page, files, false);
      expect(submitRes.status).toBe(201);
      await expect(page.getByTestId('submit-success')).toBeVisible();

      await waitForFinalStatuses(staffApi, 2);

      await page.goto('/results');
      await expect(page.getByTestId('result-row')).toHaveCount(2);

      const tag = getStudentTag();
      const logEntries = readNginxDetectEntriesSince(logOffset);

      const expectedRows = [
        { filename: 'gate.jpg', status: 'OK', countsText: 'P3 H0 M0 V0' },
        { filename: 'p6_nh0_nm1_nv3_a.jpg', status: 'WARN', countsText: 'P6 H0 M1 V3' },
      ];

      for (const exp of expectedRows) {
        const row = page.locator(`[data-testid="result-row"][data-item="${exp.filename}"]`);
        await expect(row).toBeVisible();
        await expect(row).toHaveAttribute('data-status', exp.status);
        await expect(row).toHaveAttribute('data-original-status', exp.status);
        await expect(row).toHaveAttribute('data-unit', 'U1');
        await expect(row).toHaveAttribute('data-urgent', 'false');
        await expect(row).toHaveAttribute('data-attempts', '1');
        await expect(row).toContainText(exp.countsText);

        const seqStr = (await row.getAttribute('data-seq')) ?? '';
        expect(Number.isInteger(Number(seqStr)) && Number(seqStr) >= 1).toBe(true);

        const upstream = (await row.getAttribute('data-upstream')) ?? '';
        expect(upstream).toMatch(/:(8101|8201)$/);

        const requestId = (await row.getAttribute('data-request-id')) ?? '';
        expect(requestId).toMatch(/^[0-9a-f]{32}$/);

        // S-9: ตรวจล็อก NGINX จับคู่ด้วย request_id
        const matched = logEntries.filter((e) => e.request_id === requestId);
        expect(matched).toHaveLength(1);
        expect(matched[0].upstream_addr).toBe(upstream);
        expect(matched[0].status).toBe(200);
        expect(matched[0].tag).toBe(tag);
      }
    } finally {
      await staffApi.dispose();
    }
  });

  test('TC-G8-01: แก้ผลด้วยเหตุผลต่ำกว่าเส้น 10 ตัวอักษร (4 · 9 ASCII · 9 ไทย) ต้องปฏิเสธ', async ({
    page,
  }) => {
    const staffApi = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      const sub = await submitViaApi(staffApi, [loadFixtureUpload('p5_nh0_nm1_nv0.jpg')], false);
      expect(sub.status).toBe(201);
      const items = await waitForFinalStatuses(reviewerApi, 1);
      expect(items[0].status).toBe('WARN');

      await loginUI(page, 'reviewer1');
      const row = page.locator('[data-testid="result-row"][data-item="p5_nh0_nm1_nv0.jpg"]');
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute('data-status', 'WARN');
      const itemId = (await row.getAttribute('data-id')) ?? '';
      expect(itemId).toBeTruthy();

      // เหตุผล < 10 code point: 4, 9 (ASCII), 9 (ไทย = 27 ไบต์ UTF-8)
      const invalidReasons = ['ผ่าน', '123456789', 'คนยืนไกลม'];

      await row.getByTestId('override-open').click();
      await expect(page.getByTestId('override-status')).toBeVisible();

      for (const reason of invalidReasons) {
        await page.getByTestId('override-status').selectOption('OK');
        await page.getByTestId('override-reason').fill(reason);
        await page.getByTestId('override-submit').click();

        const errEl = page.getByTestId('override-error');
        await expect(errEl).toBeVisible();
        expect(((await errEl.innerText()) ?? '').trim().length).toBeGreaterThan(0);

        // เรียก API ตรงด้วยค่าเดียวกัน ต้องตอบ 400
        const apiRes = await reviewerApi.post(`/api/items/${itemId}/override`, {
          data: { status: 'OK', reason },
        });
        expect(apiRes.status()).toBe(400);
      }

      // ปิดกล่องโต้ตอบและยืนยันว่าสถานะไม่เปลี่ยน และ override_count = 0
      await page.locator('[data-sg-ov-cancel]').click();
      await expect(row).toHaveAttribute('data-status', 'WARN');
      await expect(row).toHaveAttribute('data-original-status', 'WARN');

      const afterItems = await getItems(reviewerApi);
      const item = afterItems.find((it) => it.id === itemId);
      expect(item).toBeDefined();
      expect(item?.status).toBe('WARN');
      expect(item?.original_status).toBe('WARN');
      expect(item?.override_count).toBe(0);
    } finally {
      await staffApi.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-G8-02: แก้ผลด้วยเหตุผล 10 และ 11 ตัวอักษร รักษา original_status และบันทึกประวัติแบบ append-only', async ({
    page,
  }) => {
    const staffApi = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      const sub = await submitViaApi(staffApi, [loadFixtureUpload('p5_nh0_nm1_nv0.jpg')], false);
      expect(sub.status).toBe(201);
      await waitForFinalStatuses(reviewerApi, 1);

      await loginUI(page, 'reviewer1');
      const row = page.locator('[data-testid="result-row"][data-item="p5_nh0_nm1_nv0.jpg"]');
      await expect(row).toBeVisible();
      await expect(row).toHaveAttribute('data-status', 'WARN');
      const itemId = (await row.getAttribute('data-id')) ?? '';
      expect(itemId).toBeTruthy();

      // (ก) เท่ากับเส้น 10 หลังตัดช่องว่างหัวท้าย → OK
      await row.getByTestId('override-open').click();
      await page.getByTestId('override-status').selectOption('OK');
      await page.getByTestId('override-reason').fill('  1234567890  ');
      await page.getByTestId('override-submit').click();

      // override-error ต้อง hidden (ยังมีอยู่ใน DOM ด้วย hidden attribute ห้ามใช้ toHaveCount(0))
      await expect(page.getByTestId('override-error')).toBeHidden();
      await expect(page.locator('#sg-ov-dialog')).toBeHidden();
      await expect(row).toHaveAttribute('data-status', 'OK');
      await expect(row).toHaveAttribute('data-original-status', 'WARN');

      // (ข) สูงกว่าเส้น 11 code point ภาษาไทย → ALERT
      await row.getByTestId('override-open').click();
      await page.getByTestId('override-status').selectOption('ALERT');
      await page.getByTestId('override-reason').fill('คนยืนไกลมาก');
      await page.getByTestId('override-submit').click();

      await expect(page.getByTestId('override-error')).toBeHidden();
      await expect(page.locator('#sg-ov-dialog')).toBeHidden();
      await expect(row).toHaveAttribute('data-status', 'ALERT');
      await expect(row).toHaveAttribute('data-original-status', 'WARN');

      // ตรวจจาก GET /api/items
      const afterItems = await getItems(reviewerApi);
      const item = afterItems.find((it) => it.id === itemId);
      expect(item?.status).toBe('ALERT');
      expect(item?.original_status).toBe('WARN');
      expect(item?.override_count).toBe(2);

      // ตรวจเสริมด้วย SQL อ่านอย่างเดียวว่าตาราง overrides เก็บครบ 2 แถวแบบ append-only
      const sqlOut = runPsql(
        `SELECT o.status_before, o.status_after, u.username, o.reason, (o.edited_at IS NOT NULL)
           FROM overrides o
           JOIN users u ON u.id = o.edited_by
          WHERE o.item_id = '${itemId}'
          ORDER BY o.id ASC;`,
      );
      const lines = sqlOut.split(/\r?\n/).filter((l) => l.trim().length > 0);
      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe('WARN|OK|reviewer1|1234567890|t');
      expect(lines[1]).toBe('OK|ALERT|reviewer1|คนยืนไกลมาก|t');
    } finally {
      await staffApi.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-G8-03: ห้ามแก้ผลรายการสถานะ ERROR และรายการที่ยัง QUEUED', async ({ page }) => {
    const staffApi = await apiLogin('staff1');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      // (ก) รายการ ERROR (poison)
      const subPoison = await submitViaApi(
        staffApi,
        [loadFixtureUpload('p3_nh0_nm0_nv0_poison.jpg')],
        false,
      );
      expect(subPoison.status).toBe(201);
      await waitForFinalStatuses(reviewerApi, 1);

      await loginUI(page, 'reviewer1');
      const poisonRow = page.locator(
        '[data-testid="result-row"][data-item="p3_nh0_nm0_nv0_poison.jpg"]',
      );
      await expect(poisonRow).toBeVisible();
      await expect(poisonRow).toHaveAttribute('data-status', 'ERROR');
      const poisonId = (await poisonRow.getAttribute('data-id')) ?? '';
      expect(poisonId).toBeTruthy();

      const openBtn = poisonRow.getByTestId('override-open');
      if (await openBtn.isVisible()) {
        await openBtn.click();
        await page.getByTestId('override-status').selectOption('OK');
        await page.getByTestId('override-reason').fill('ตรวจซ้ำแล้วภาพนี้ปกติดี');
        await page.getByTestId('override-submit').click();

        const errEl = page.getByTestId('override-error');
        await expect(errEl).toBeVisible();
        expect(((await errEl.innerText()) ?? '').trim().length).toBeGreaterThan(0);
        await page.locator('[data-sg-ov-cancel]').click();
      }

      const poisonApiRes = await reviewerApi.post(`/api/items/${poisonId}/override`, {
        data: { status: 'OK', reason: 'ตรวจซ้ำแล้วภาพนี้ปกติดี' },
      });
      expect(poisonApiRes.status()).toBe(400);

      await expect(poisonRow).toHaveAttribute('data-status', 'ERROR');
      const afterPoison = (await getItems(reviewerApi)).find((it) => it.id === poisonId);
      expect(afterPoison?.override_count).toBe(0);

      // (ข) รายการ QUEUED (หยุด Dispatcher ตาม S-12)
      let queuedId = '';
      await withPausedDispatcher(async () => {
        const subQ = await submitViaApi(
          staffApi,
          [makeJpegUpload('p5_nh0_nm0_nv0_q.jpg')],
          false,
        );
        expect(subQ.status).toBe(201);

        const qItems = await getItems(reviewerApi);
        const qItem = qItems.find((it) => it.filename === 'p5_nh0_nm0_nv0_q.jpg');
        expect(qItem).toBeDefined();
        expect(qItem?.status).toBe('QUEUED');
        queuedId = qItem!.id;

        const qOverrideRes = await reviewerApi.post(`/api/items/${queuedId}/override`, {
          data: { status: 'ALERT', reason: 'แก้ก่อนได้ผลสุดท้าย' },
        });
        expect(qOverrideRes.status()).toBe(400);
      });

      // หลังเปิด Dispatcher คืน รายการต้องได้สถานะสุดท้าย OK / original OK
      const finalItems = await waitForFinalStatuses(reviewerApi, 2);
      const qFinal = finalItems.find((it) => it.id === queuedId);
      expect(qFinal?.status).toBe('OK');
      expect(qFinal?.original_status).toBe('OK');
      expect(qFinal?.override_count).toBe(0);

      const qRow = page.locator('[data-testid="result-row"][data-item="p5_nh0_nm0_nv0_q.jpg"]');
      await expect(qRow).toHaveAttribute('data-status', 'OK');
      await expect(qRow).toHaveAttribute('data-original-status', 'OK');
    } finally {
      await staffApi.dispose();
      await reviewerApi.dispose();
    }
  });
});
