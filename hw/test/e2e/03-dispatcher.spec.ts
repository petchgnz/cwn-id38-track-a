import { expect, test, type APIRequestContext } from '@playwright/test';
import {
  apiLogin,
  countAllItems,
  getItems,
  getNginxLogOffset,
  getStudentTag,
  loginUI,
  makeJpegUpload,
  readNginxDetectEntriesSince,
  resetSystem,
  setDispatcherPaused,
  submitViaApi,
  submitViaUI,
  waitForFinalStatuses,
  waitNoProcessing,
  withPausedDispatcher,
} from './helpers';

/** Helper to fill the normal queue to `target` items while Dispatcher is paused (S-4). */
async function fillNormalQueue(
  staff1Api: APIRequestContext,
  staff2Api: APIRequestContext,
  target: number,
  prefix: string,
): Promise<void> {
  const makeFiles = (tag: string, n: number) =>
    Array.from({ length: n }, (_, i) =>
      makeJpegUpload(`p3_nh0_nm0_nv0_${prefix}_${tag}_${String(i + 1).padStart(2, '0')}.jpg`),
    );

  // 30 x 3 from staff1 (= 90), 30 x 3 from staff2 (= 180)
  for (let b = 1; b <= 3; b++) {
    const r = await submitViaApi(staff1Api, makeFiles(`s1b${b}`, 30), false);
    expect(r.status, `staff1 batch ${b}`).toBe(201);
  }
  for (let b = 1; b <= 3; b++) {
    const r = await submitViaApi(staff2Api, makeFiles(`s2b${b}`, 30), false);
    expect(r.status, `staff2 batch ${b}`).toBe(201);
  }
  const rem = target - 180;
  if (rem > 0) {
    const r = await submitViaApi(staff1Api, makeFiles('rem', rem), false);
    expect(r.status, `staff1 remaining ${rem}`).toBe(201);
  }
}

test.describe('6.3 Dispatcher: ลำดับ 4 : 1 · ลองซ้ำ 3 ครั้ง · เพดาน 429', () => {
  test.beforeEach(async () => {
    await resetSystem();
  });

  test.afterEach(async () => {
    // S-12: Always restore Dispatcher even on failure
    await setDispatcherPaused(false);
  });

  test('TC-G4-01 ลำดับด่วน 4 : ปกติ 1 (ปกติ 10 · ด่วน 5 + 5) ตรวจ data-seq 1-20 ตามลำดับ', async ({
    page,
  }) => {
    const staff1Api = await apiLogin('staff1');
    try {
      await withPausedDispatcher(async () => {
        const normals = Array.from({ length: 10 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_n${String(i + 1).padStart(2, '0')}.jpg`),
        );
        const urgent1 = Array.from({ length: 5 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_u${String(i + 1).padStart(2, '0')}.jpg`),
        );
        const urgent2 = Array.from({ length: 5 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_u${String(i + 6).padStart(2, '0')}.jpg`),
        );

        // S-4 sequential batches so created_at order is deterministic
        expect((await submitViaApi(staff1Api, normals, false)).status).toBe(201);
        expect((await submitViaApi(staff1Api, urgent1, true)).status).toBe(201);
        expect((await submitViaApi(staff1Api, urgent2, true)).status).toBe(201);
      });

      await waitForFinalStatuses(staff1Api, 20);

      await loginUI(page, 'staff1');
      await page.goto('/results');
      const rows = page.getByTestId('result-row');
      await expect(rows).toHaveCount(20);

      const collected: Array<{ seq: number; item: string; urgent: boolean }> = [];
      for (let i = 0; i < 20; i++) {
        const row = rows.nth(i);
        collected.push({
          seq: Number(await row.getAttribute('data-seq')),
          item: (await row.getAttribute('data-item')) ?? '',
          urgent: (await row.getAttribute('data-urgent')) === 'true',
        });
      }
      collected.sort((a, b) => a.seq - b.seq);

      expect(collected.map((r) => r.seq)).toEqual(
        Array.from({ length: 20 }, (_, i) => i + 1),
      );

      const expectedOrder = [
        'p3_nh0_nm0_nv0_u01.jpg',
        'p3_nh0_nm0_nv0_u02.jpg',
        'p3_nh0_nm0_nv0_u03.jpg',
        'p3_nh0_nm0_nv0_u04.jpg',
        'p3_nh0_nm0_nv0_n01.jpg',
        'p3_nh0_nm0_nv0_u05.jpg',
        'p3_nh0_nm0_nv0_u06.jpg',
        'p3_nh0_nm0_nv0_u07.jpg',
        'p3_nh0_nm0_nv0_u08.jpg',
        'p3_nh0_nm0_nv0_n02.jpg',
        'p3_nh0_nm0_nv0_u09.jpg',
        'p3_nh0_nm0_nv0_u10.jpg',
        'p3_nh0_nm0_nv0_n03.jpg',
        'p3_nh0_nm0_nv0_n04.jpg',
        'p3_nh0_nm0_nv0_n05.jpg',
        'p3_nh0_nm0_nv0_n06.jpg',
        'p3_nh0_nm0_nv0_n07.jpg',
        'p3_nh0_nm0_nv0_n08.jpg',
        'p3_nh0_nm0_nv0_n09.jpg',
        'p3_nh0_nm0_nv0_n10.jpg',
      ];
      expect(collected.map((r) => r.item)).toEqual(expectedOrder);

      // Verify max consecutive urgent while normal is waiting <= 4 and all urgent before n03 (seq 13)
      const n03Seq = collected.find((r) => r.item === 'p3_nh0_nm0_nv0_n03.jpg')!.seq;
      expect(n03Seq).toBe(13);
      for (const r of collected.filter((x) => x.urgent)) {
        expect(r.seq).toBeLessThan(n03Seq);
      }
    } finally {
      await staff1Api.dispose();
    }
  });

  test('TC-G4-02 ไม่มีปกติรอ รายการด่วนหยิบติดกันได้ไม่จำกัด (ด่วน 5 + 3 -> seq 1-8)', async ({
    page,
  }) => {
    const staff1Api = await apiLogin('staff1');
    try {
      await withPausedDispatcher(async () => {
        const u1 = Array.from({ length: 5 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_u${String(i + 1).padStart(2, '0')}.jpg`),
        );
        const u2 = Array.from({ length: 3 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_u${String(i + 6).padStart(2, '0')}.jpg`),
        );
        expect((await submitViaApi(staff1Api, u1, true)).status).toBe(201);
        expect((await submitViaApi(staff1Api, u2, true)).status).toBe(201);
      });

      await waitForFinalStatuses(staff1Api, 8);

      await loginUI(page, 'staff1');
      await page.goto('/results');
      const rows = page.getByTestId('result-row');
      await expect(rows).toHaveCount(8);

      const collected: Array<{ seq: number; item: string; urgent: boolean }> = [];
      for (let i = 0; i < 8; i++) {
        const row = rows.nth(i);
        collected.push({
          seq: Number(await row.getAttribute('data-seq')),
          item: (await row.getAttribute('data-item')) ?? '',
          urgent: (await row.getAttribute('data-urgent')) === 'true',
        });
      }
      collected.sort((a, b) => a.seq - b.seq);

      expect(collected.map((r) => r.seq)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
      expect(collected.every((r) => r.urgent)).toBe(true);
      expect(collected.map((r) => r.item)).toEqual(
        Array.from({ length: 8 }, (_, i) => `p3_nh0_nm0_nv0_u${String(i + 1).padStart(2, '0')}.jpg`),
      );
    } finally {
      await staff1Api.dispose();
    }
  });

  test('TC-G5-01 ลองซ้ำ 3 ครั้ง: ok (1) · fail2 (3 -> OK) · poison (3 -> ERROR) และตรวจล็อก NGINX', async ({
    page,
  }) => {
    const tag = getStudentTag();
    const reviewerApi = await apiLogin('reviewer1');
    try {
      await waitNoProcessing(reviewerApi);
      const logOffset = getNginxLogOffset();

      await loginUI(page, 'staff1');
      const started = Date.now();
      const sub = await submitViaUI(
        page,
        [
          makeJpegUpload('p3_nh0_nm0_nv0_ok.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_fail2.jpg'),
          makeJpegUpload('p3_nh0_nm0_nv0_poison.jpg'),
        ],
        false,
      );
      expect(sub.status).toBe(201);

      await waitForFinalStatuses(reviewerApi, 3, 60_000);
      expect(Date.now() - started).toBeLessThanOrEqual(60_000);

      await page.goto('/results');
      const okRow = page.locator('[data-testid="result-row"][data-item="p3_nh0_nm0_nv0_ok.jpg"]');
      const fail2Row = page.locator(
        '[data-testid="result-row"][data-item="p3_nh0_nm0_nv0_fail2.jpg"]',
      );
      const poisonRow = page.locator(
        '[data-testid="result-row"][data-item="p3_nh0_nm0_nv0_poison.jpg"]',
      );

      await expect(okRow).toHaveAttribute('data-status', 'OK');
      await expect(okRow).toHaveAttribute('data-attempts', '1');

      await expect(fail2Row).toHaveAttribute('data-status', 'OK');
      await expect(fail2Row).toHaveAttribute('data-attempts', '3');

      await expect(poisonRow).toHaveAttribute('data-status', 'ERROR');
      await expect(poisonRow).toHaveAttribute('data-original-status', 'ERROR');
      await expect(poisonRow).toHaveAttribute('data-attempts', '3');

      // S-9: Verify NGINX /v1/detect log entries since byte offset
      const entries = readNginxDetectEntriesSince(logOffset);
      const count500 = entries.filter((e) => e.status === 500).length;
      const count200 = entries.filter((e) => e.status === 200).length;
      expect(count500).toBe(5); // fail2 (2) + poison (3)
      expect(count200).toBe(2); // ok (1) + fail2 (1)
      expect(entries.length).toBeGreaterThanOrEqual(7);
      for (const e of entries) {
        expect(e.tag).toBe(tag);
      }
    } finally {
      await reviewerApi.dispose();
    }
  });

  test('TC-G5-02 ส่งไฟล์ poison ซ้ำ 2 ครั้งแยกชุด ได้ 2 รายการต่าง id เป็น ERROR attempts=3 และล็อก 500 = 6 บรรทัด', async ({
    page,
  }) => {
    const reviewerApi = await apiLogin('reviewer1');
    try {
      await waitNoProcessing(reviewerApi);
      const logOffset = getNginxLogOffset();

      await loginUI(page, 'staff1');

      // First poison submission
      const b1 = await countAllItems(reviewerApi);
      const r1 = await submitViaUI(page, [makeJpegUpload('p3_nh0_nm0_nv0_poison.jpg')], false);
      expect(r1.status).toBe(201);
      await waitForFinalStatuses(reviewerApi, 1);
      expect((await countAllItems(reviewerApi)) - b1).toBe(1);

      // Second poison submission (new batch)
      const b2 = await countAllItems(reviewerApi);
      const r2 = await submitViaUI(page, [makeJpegUpload('p3_nh0_nm0_nv0_poison.jpg')], false);
      expect(r2.status).toBe(201);
      await waitForFinalStatuses(reviewerApi, 2);
      expect((await countAllItems(reviewerApi)) - b2).toBe(1);

      await page.goto('/results');
      const rows = page.locator('[data-testid="result-row"][data-item="p3_nh0_nm0_nv0_poison.jpg"]');
      await expect(rows).toHaveCount(2);

      const id0 = await rows.nth(0).getAttribute('data-id');
      const id1 = await rows.nth(1).getAttribute('data-id');
      expect(id0).toBeTruthy();
      expect(id1).toBeTruthy();
      expect(id0).not.toBe(id1);

      for (let i = 0; i < 2; i++) {
        await expect(rows.nth(i)).toHaveAttribute('data-status', 'ERROR');
        await expect(rows.nth(i)).toHaveAttribute('data-attempts', '3');
      }

      // S-9: 3 failures x 2 submissions = 6 lines with status 500 (no 4th attempt)
      const entries = readNginxDetectEntriesSince(logOffset);
      expect(entries.filter((e) => e.status === 500)).toHaveLength(6);
    } finally {
      await reviewerApi.dispose();
    }
  });

  test('TC-G6-01 ค่าขอบเพดานคิวปกติ 199 (รับ) · 200 (รับ) · 201 (HTTP 429 Retry-After: 60)', async ({
    page,
  }) => {
    const staff1Api = await apiLogin('staff1');
    const staff2Api = await apiLogin('staff2');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      await withPausedDispatcher(async () => {
        // 180 + 19 = 199 -> 201
        await fillNormalQueue(staff1Api, staff2Api, 199, 'g6a');
        expect(await countAllItems(reviewerApi)).toBe(199);

        // +1 = 200 -> 201
        const r200 = await submitViaApi(
          staff1Api,
          [makeJpegUpload('p3_nh0_nm0_nv0_g6a_200.jpg')],
          false,
        );
        expect(r200.status).toBe(201);
        expect(await countAllItems(reviewerApi)).toBe(200);

        // admin1 verifies telemetry-pending = 200 (across both units)
        await loginUI(page, 'admin1');
        await expect(page.getByTestId('telemetry-pending')).toHaveText('200');

        // staff1 UI submits 1 normal file -> 200 + 1 = 201 -> HTTP 429 + Retry-After: 60
        await loginUI(page, 'staff1');
        const beforeOverflow = await countAllItems(reviewerApi);
        const r201 = await submitViaUI(
          page,
          [makeJpegUpload('p3_nh0_nm0_nv0_g6x.jpg')],
          false,
        );
        expect(r201.status).toBe(429);
        expect(r201.retryAfter).toBe('60');
        await expect(page.getByTestId('submit-error')).toBeVisible();
        expect((await countAllItems(reviewerApi)) - beforeOverflow).toBe(0);

        // pending still 200
        await loginUI(page, 'admin1');
        await expect(page.getByTestId('telemetry-pending')).toHaveText('200');
      });
    } finally {
      await staff1Api.dispose();
      await staff2Api.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-G6-02 สูตร Retry-After (เกิน 8/9/16/17 -> 60/120/120/180) และชุดด่วน 5 ยังรับได้ขณะคิวปกติเต็ม', async ({
    page,
  }) => {
    const staff1Api = await apiLogin('staff1');
    const staff2Api = await apiLogin('staff2');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      await withPausedDispatcher(async () => {
        // Independent setup: fill queue to 200
        await fillNormalQueue(staff1Api, staff2Api, 200, 'g6b');
        expect(await countAllItems(reviewerApi)).toBe(200);

        const cases: Array<{ n: number; expectedRetryAfter: string }> = [
          { n: 8, expectedRetryAfter: '60' },
          { n: 9, expectedRetryAfter: '120' },
          { n: 16, expectedRetryAfter: '120' },
          { n: 17, expectedRetryAfter: '180' },
        ];

        for (const c of cases) {
          const files = Array.from({ length: c.n }, (_, i) =>
            makeJpegUpload(`p3_nh0_nm0_nv0_r${c.n}_${i + 1}.jpg`),
          );
          const before = await countAllItems(reviewerApi);
          const res = await submitViaApi(staff1Api, files, false);
          expect(res.status, `batch size ${c.n}`).toBe(429);
          expect(res.retryAfter, `Retry-After for excess ${c.n}`).toBe(c.expectedRetryAfter);
          expect((await countAllItems(reviewerApi)) - before).toBe(0);
        }

        // Urgent batch of 5 via UI -> 201 +5 (not blocked by G6)
        await loginUI(page, 'staff1');
        const beforeUrgent = await countAllItems(reviewerApi);
        const urgentFiles = Array.from({ length: 5 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_u${i + 1}.jpg`),
        );
        const urgRes = await submitViaUI(page, urgentFiles, true);
        expect(urgRes.status).toBe(201);
        await expect(page.getByTestId('submit-success')).toBeVisible();
        expect((await countAllItems(reviewerApi)) - beforeUrgent).toBe(5);

        const items = await getItems(reviewerApi);
        expect(items.filter((it) => it.urgent)).toHaveLength(5);

        // pending still 200 (urgent excluded)
        await loginUI(page, 'admin1');
        await expect(page.getByTestId('telemetry-pending')).toHaveText('200');
      });
    } finally {
      await staff1Api.dispose();
      await staff2Api.dispose();
      await reviewerApi.dispose();
    }
  });

  test('TC-G6-03 ส่งพร้อมกัน 2 ชุดขนาด 5 ที่ P_queue = 195 ต้องรับได้เพียง 1 ชุด (201 x1 · 429 x1) และ pending = 200 พอดี', async ({
    page,
  }) => {
    const staff1Api = await apiLogin('staff1');
    const staff2Api = await apiLogin('staff2');
    const reviewerApi = await apiLogin('reviewer1');
    try {
      await withPausedDispatcher(async () => {
        await fillNormalQueue(staff1Api, staff2Api, 195, 'g6c');
        expect(await countAllItems(reviewerApi)).toBe(195);

        const race1 = Array.from({ length: 5 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_race1_${i + 1}.jpg`),
        );
        const race2 = Array.from({ length: 5 }, (_, i) =>
          makeJpegUpload(`p3_nh0_nm0_nv0_race2_${i + 1}.jpg`),
        );

        const [res1, res2] = await Promise.all([
          submitViaApi(staff1Api, race1, false),
          submitViaApi(staff2Api, race2, false),
        ]);

        const statuses = [res1.status, res2.status].sort((a, b) => a - b);
        expect(statuses).toEqual([201, 429]);

        const rejected = res1.status === 429 ? res1 : res2;
        expect(rejected.retryAfter).toBe('60');

        expect(await countAllItems(reviewerApi)).toBe(200);

        await loginUI(page, 'admin1');
        await expect(page.getByTestId('telemetry-pending')).toHaveText('200');
      });
    } finally {
      await staff1Api.dispose();
      await staff2Api.dispose();
      await reviewerApi.dispose();
    }
  });
});
