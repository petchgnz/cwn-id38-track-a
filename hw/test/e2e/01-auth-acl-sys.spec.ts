import { expect, request as playwrightRequest, test } from '@playwright/test';
import {
  BASE_URL,
  ROLE_HOME,
  apiLogin,
  bangkokDate,
  countAllItems,
  getItems,
  getStudentTag,
  getTestPassword,
  loginUI,
  makeJpegUpload,
  resetSystem,
  submitViaApi,
  submitViaUI,
  waitForFinalStatuses,
  type AccountName,
} from './helpers';

test.describe('6.1 เข้าสู่ระบบ สิทธิ์ และ build-stamp', () => {
  test.beforeEach(async () => {
    await resetSystem();
  });

  test('TC-AUTH-01 ล็อกอินครบ 4 บัญชี ตรวจหน้าแรกตามบทบาท cookie sg_session และ /api/auth/me', async ({
    page,
  }) => {
    const accounts: AccountName[] = ['staff1', 'staff2', 'reviewer1', 'admin1'];

    for (const acc of accounts) {
      await page.context().clearCookies();
      expect(await page.context().cookies()).toHaveLength(0);

      await loginUI(page, acc);
      expect(new URL(page.url()).pathname).toBe(ROLE_HOME[acc]);

      const cookies = await page.context().cookies();
      const sessionCookie = cookies.find((c) => c.name === 'sg_session');
      expect(sessionCookie, `sg_session cookie missing for ${acc}`).toBeDefined();
      expect(sessionCookie?.httpOnly).toBe(true);
      expect(sessionCookie?.sameSite).toBe('Lax');

      const meRes = await page.request.get('/api/auth/me');
      expect(meRes.status()).toBe(200);
    }
  });

  test('TC-AUTH-02 ล็อกอินไม่สำเร็จ (รหัสผิดและบัญชีไม่มีอยู่) ต้องแสดง login-error เหมือนกันและไม่ได้ cookie', async ({
    page,
  }) => {
    const cases = [
      { username: 'staff1', password: 'wrong-pass' },
      { username: 'nobody', password: getTestPassword() },
    ];
    const messages: string[] = [];

    for (const c of cases) {
      await page.context().clearCookies();
      await page.goto('/login');
      await page.getByTestId('login-username').fill(c.username);
      await page.getByTestId('login-password').fill(c.password);

      const [res] = await Promise.all([
        page.waitForResponse(
          (r) => r.url().includes('/api/auth/login') && r.request().method() === 'POST',
        ),
        page.getByTestId('login-submit').click(),
      ]);

      expect(res.status()).toBeGreaterThanOrEqual(400);
      expect(res.status()).toBeLessThan(500);

      const errEl = page.getByTestId('login-error');
      await expect(errEl).toBeVisible();
      const text = (await errEl.innerText()).trim();
      expect(text.length).toBeGreaterThan(0);
      messages.push(text);

      expect(new URL(page.url()).pathname).toBe('/login');
      const cookies = await page.context().cookies();
      expect(cookies.find((ck) => ck.name === 'sg_session')).toBeUndefined();
    }

    expect(messages[0]).toBe(messages[1]);
  });

  test('TC-AUTH-03 ออกจากระบบแล้ว cookie เดิมต้องถูกเพิกถอนฝั่งเซิร์ฟเวอร์', async ({ page }) => {
    await loginUI(page, 'staff1');

    const sessionCookie = (await page.context().cookies()).find((c) => c.name === 'sg_session');
    expect(sessionCookie).toBeDefined();
    const rawCookieHeader = `sg_session=${sessionCookie!.value}`;

    // Control check before logout
    const meBefore = await page.request.get('/api/auth/me');
    expect(meBefore.status()).toBe(200);

    const logoutRes = await page.request.post('/api/auth/logout');
    expect(logoutRes.status()).toBe(200);

    // Replay old cookie in a fresh APIRequestContext
    const replayCtx = await playwrightRequest.newContext({
      baseURL: BASE_URL,
      extraHTTPHeaders: { Cookie: rawCookieHeader },
    });
    try {
      const meAfter = await replayCtx.get('/api/auth/me');
      expect(meAfter.status()).toBe(401);

      const itemsAfter = await replayCtx.get('/api/items');
      expect(itemsAfter.status()).toBe(401);
    } finally {
      await replayCtx.dispose();
    }

    await page.goto('/results');
    await expect(page).toHaveURL(/\/login(\?|$)/);
  });

  test('TC-ACL-01 ไม่ล็อกอินเข้าหน้าเว็บและเรียก 7 API ต้องถูกกันและไม่เพิ่มรายการ', async ({
    page,
  }) => {
    const today = bangkokDate(0);
    await page.context().clearCookies();

    // 4 protected pages -> redirect /login or HTTP 403
    for (const p of ['/submit', '/results', '/report', '/telemetry']) {
      const resp = await page.goto(p);
      const finalPath = new URL(page.url()).pathname;
      const status = resp?.status() ?? 0;
      expect(
        finalPath === '/login' || status === 403,
        `Unauthenticated ${p} ended at ${finalPath} (HTTP ${status})`,
      ).toBe(true);
    }

    // 7 protected APIs -> HTTP 401 and no item data leaked
    const anon = await playwrightRequest.newContext({ baseURL: BASE_URL });
    try {
      const getEndpoints = [
        '/api/auth/me',
        '/api/items',
        `/api/report?date=${today}`,
        `/api/report/csv?date=${today}`,
        '/api/telemetry',
      ];
      for (const ep of getEndpoints) {
        const res = await anon.get(ep);
        expect(res.status(), `GET ${ep}`).toBe(401);
        const txt = await res.text();
        expect(txt).not.toContain('"items"');
      }

      const submitRes = await submitViaApi(anon, [makeJpegUpload('p3_nh0_nm0_nv0_anon.jpg')], false);
      expect(submitRes.status).toBe(401);

      const overrideRes = await anon.post(
        '/api/items/00000000-0000-4000-8000-000000000001/override',
        { data: { status: 'OK', reason: 'ทดสอบไม่ล็อกอินแก้ผล' } },
      );
      expect(overrideRes.status()).toBe(401);
    } finally {
      await anon.dispose();
    }

    expect(await countAllItems()).toBe(0);
  });

  test('TC-ACL-02 แยกสิทธิ์ตามหน่วยงาน staff1 (U1) และ staff2 (U2) เห็นเฉพาะไซต์ตัวเองและไม่เห็นปุ่มแก้ผล', async ({
    page,
  }) => {
    await loginUI(page, 'staff1');
    const r1 = await submitViaUI(page, [makeJpegUpload('p3_nh0_nm0_nv0_s1.jpg')], false);
    expect(r1.status).toBe(201);

    await loginUI(page, 'staff2');
    const r2 = await submitViaUI(page, [makeJpegUpload('p3_nh0_nm0_nv0_s2.jpg')], false);
    expect(r2.status).toBe(201);

    const reviewerApi = await apiLogin('reviewer1');
    try {
      await waitForFinalStatuses(reviewerApi, 2);
    } finally {
      await reviewerApi.dispose();
    }

    // staff2 sees only U2
    await page.goto('/results');
    const rows2 = page.getByTestId('result-row');
    await expect(rows2).toHaveCount(1);
    await expect(rows2.first()).toHaveAttribute('data-unit', 'U2');
    await expect(rows2.first()).toHaveAttribute('data-item', 'p3_nh0_nm0_nv0_s2.jpg');
    await expect(page.locator('[data-testid="result-row"][data-unit="U1"]')).toHaveCount(0);
    await expect(page.getByTestId('override-open')).toHaveCount(0);

    const api2 = await getItems(page.request);
    expect(api2).toHaveLength(1);
    expect(api2[0].unit).toBe('U2');

    // staff1 sees only U1
    await loginUI(page, 'staff1');
    await page.goto('/results');
    const rows1 = page.getByTestId('result-row');
    await expect(rows1).toHaveCount(1);
    await expect(rows1.first()).toHaveAttribute('data-unit', 'U1');
    await expect(rows1.first()).toHaveAttribute('data-item', 'p3_nh0_nm0_nv0_s1.jpg');
    await expect(page.locator('[data-testid="result-row"][data-unit="U2"]')).toHaveCount(0);
    await expect(page.getByTestId('override-open')).toHaveCount(0);

    const api1 = await getItems(page.request);
    expect(api1).toHaveLength(1);
    expect(api1[0].unit).toBe('U1');
  });

  test('TC-ACL-03 staff1 ห้ามเข้า /report /telemetry และห้ามเรียก API รายงาน telemetry หรือแก้ผล', async ({
    page,
  }) => {
    const today = bangkokDate(0);

    await loginUI(page, 'staff1');
    const sub = await submitViaUI(page, [makeJpegUpload('p3_nh0_nm0_nv0_s1.jpg')], false);
    expect(sub.status).toBe(201);

    const itemsBefore = await waitForFinalStatuses(page.request, 1);
    const s1 = itemsBefore[0];
    expect(s1.status).toBe('OK');

    // Pages -> /login or 403
    for (const p of ['/report', '/telemetry']) {
      const resp = await page.goto(p);
      const finalPath = new URL(page.url()).pathname;
      const status = resp?.status() ?? 0;
      expect(
        finalPath === '/login' || status === 403,
        `staff1 accessing ${p} ended at ${finalPath} (HTTP ${status})`,
      ).toBe(true);
    }

    // 4 APIs -> 403
    const repRes = await page.request.get(`/api/report?date=${today}`);
    expect(repRes.status()).toBe(403);

    const csvRes = await page.request.get(`/api/report/csv?date=${today}`);
    expect(csvRes.status()).toBe(403);

    const telRes = await page.request.get('/api/telemetry');
    expect(telRes.status()).toBe(403);

    const ovRes = await page.request.post(`/api/items/${s1.id}/override`, {
      data: { status: 'WARN', reason: 'ทดสอบสิทธิ์หัวหน้ากะ' },
    });
    expect(ovRes.status()).toBe(403);

    // Verify s1 unchanged
    await page.goto('/results');
    const row = page.locator(`[data-testid="result-row"][data-id="${s1.id}"]`);
    await expect(row).toHaveAttribute('data-status', 'OK');
    await expect(row).toHaveAttribute('data-original-status', 'OK');

    const itemsAfter = await getItems(page.request);
    expect(itemsAfter[0].override_count).toBe(0);
  });

  test('TC-ACL-04 admin1 เข้าได้เฉพาะ /telemetry ห้ามส่งงาน ดูรายการ ดูรายงาน หรือแก้ผล', async ({
    page,
  }) => {
    const today = bangkokDate(0);

    // Prepare 1 item as staff1
    await loginUI(page, 'staff1');
    const sub = await submitViaUI(page, [makeJpegUpload('p3_nh0_nm0_nv0_s1.jpg')], false);
    expect(sub.status).toBe(201);
    const s1Items = await waitForFinalStatuses(page.request, 1);
    const s1Id = s1Items[0].id;

    // Switch to admin1
    await loginUI(page, 'admin1');

    for (const p of ['/submit', '/results', '/report']) {
      const resp = await page.goto(p);
      const finalPath = new URL(page.url()).pathname;
      const status = resp?.status() ?? 0;
      expect(
        finalPath === '/login' || status === 403,
        `admin1 accessing ${p} ended at ${finalPath} (HTTP ${status})`,
      ).toBe(true);
    }

    await page.goto('/telemetry');
    await expect(page).toHaveURL(/\/telemetry(\?|$)/);
    await expect(page.getByTestId('telemetry-pending')).toBeVisible();

    const submitRes = await submitViaApi(
      page.request,
      [makeJpegUpload('p3_nh0_nm0_nv0_adm.jpg')],
      false,
    );
    expect(submitRes.status).toBe(403);

    const ovRes = await page.request.post(`/api/items/${s1Id}/override`, {
      data: { status: 'ALERT', reason: 'ผู้ดูแลระบบลองแก้ผล' },
    });
    expect(ovRes.status()).toBe(403);

    expect((await page.request.get('/api/items')).status()).toBe(403);
    expect((await page.request.get(`/api/report?date=${today}`)).status()).toBe(403);
    expect((await page.request.get(`/api/report/csv?date=${today}`)).status()).toBe(403);

    // Verify zero rows added and s1 unchanged
    const reviewerApi = await apiLogin('reviewer1');
    try {
      const all = await getItems(reviewerApi);
      expect(all).toHaveLength(1);
      expect(all[0].id).toBe(s1Id);
      expect(all[0].status).toBe('OK');
    } finally {
      await reviewerApi.dispose();
    }
  });

  test('TC-ACL-05 reviewer1 เห็นทั้ง U1 และ U2 เรียงใหม่อยู่บน มีปุ่มแก้ผล ดูรายงานได้ แต่ห้ามส่งงานหรือดู telemetry', async ({
    page,
  }) => {
    await loginUI(page, 'staff1');
    expect((await submitViaUI(page, [makeJpegUpload('p3_nh0_nm0_nv0_s1.jpg')], false)).status).toBe(
      201,
    );

    await loginUI(page, 'staff2');
    expect((await submitViaUI(page, [makeJpegUpload('p3_nh0_nm0_nv0_s2.jpg')], false)).status).toBe(
      201,
    );

    await loginUI(page, 'reviewer1');
    await waitForFinalStatuses(page.request, 2);

    await page.goto('/results');
    const rows = page.getByTestId('result-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toHaveAttribute('data-unit', 'U2');
    await expect(rows.nth(1)).toHaveAttribute('data-unit', 'U1');
    await expect(page.getByTestId('override-open')).toHaveCount(2);

    await page.goto('/report');
    await expect(page.getByTestId('report-row')).toHaveCount(2);
    await expect(page.locator('[data-testid="report-row"][data-unit="U1"]')).toHaveCount(1);
    await expect(page.locator('[data-testid="report-row"][data-unit="U2"]')).toHaveCount(1);

    for (const p of ['/submit', '/telemetry']) {
      const resp = await page.goto(p);
      const finalPath = new URL(page.url()).pathname;
      const status = resp?.status() ?? 0;
      expect(
        finalPath === '/login' || status === 403,
        `reviewer1 accessing ${p} ended at ${finalPath} (HTTP ${status})`,
      ).toBe(true);
    }

    const submitRes = await submitViaApi(
      page.request,
      [makeJpegUpload('p3_nh0_nm0_nv0_rev.jpg')],
      false,
    );
    expect(submitRes.status).toBe(403);
    expect((await page.request.get('/api/telemetry')).status()).toBe(403);
  });

  test('TC-SYS-01 ตรวจ build-stamp ครบทั้ง 5 หน้าและ /api/health ตอบ 200 ok', async ({ page }) => {
    const tag = getStudentTag();

    const checkStamp = async (pageLabel: string) => {
      const stamp = page.getByTestId('build-stamp');
      await expect(stamp, `build-stamp count on ${pageLabel}`).toHaveCount(1);
      await expect(stamp).toBeVisible();

      const text = await stamp.innerText();
      expect(text, `tag in build-stamp on ${pageLabel}`).toContain(tag);
      expect(text, `AI_MODE in build-stamp on ${pageLabel}`).toContain('AI_MODE=mock');

      await expect(stamp).toHaveAttribute('data-student-tag', tag);
      await expect(stamp).toHaveAttribute('data-ai-mode', 'mock');
      const commit = (await stamp.getAttribute('data-commit')) ?? '';
      expect(commit.trim().length, `data-commit non-empty on ${pageLabel}`).toBeGreaterThan(0);

      const m = text.match(/(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) UTC/);
      expect(m, `UTC timestamp format on ${pageLabel}: ${text}`).not.toBeNull();
      const parsedMs = Date.parse(m![1].replace(' ', 'T') + 'Z');
      const driftSec = Math.abs(Date.now() - parsedMs) / 1000;
      expect(driftSec, `UTC drift on ${pageLabel}`).toBeLessThanOrEqual(120);
    };

    // 1. /login (unauthenticated)
    await page.context().clearCookies();
    await page.goto('/login');
    await checkStamp('/login');

    // 2. /submit (staff1)
    await loginUI(page, 'staff1');
    await checkStamp('/submit');

    // 3 & 4. /results and /report (reviewer1)
    await loginUI(page, 'reviewer1');
    await checkStamp('/results');
    await page.goto('/report');
    await checkStamp('/report');

    // 5. /telemetry (admin1)
    await loginUI(page, 'admin1');
    await checkStamp('/telemetry');

    // /api/health
    const healthRes = await page.request.get('/api/health');
    expect(healthRes.status()).toBe(200);
    expect(await healthRes.json()).toEqual({ status: 'ok' });
  });

  test('TC-SYS-02 ตรวจ data-commit ของ build-stamp ต้องเป็นรหัส commit สั้น 7-12 ตัวเลขฐาน 16 ตาม FR-11', async ({
    page,
  }) => {
    await page.context().clearCookies();
    await page.goto('/login');
    const stamp = page.getByTestId('build-stamp');
    await expect(stamp).toBeVisible();
    const commit = (await stamp.getAttribute('data-commit')) ?? '';
    expect(commit).toMatch(/^[0-9a-f]{7,12}$/);
  });
});
