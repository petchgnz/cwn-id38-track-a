import { expect, test } from '@playwright/test';
import {
  apiLogin,
  loadFixtureUpload,
  loginUI,
  resetSystem,
  submitViaApi,
  waitForFinalStatuses,
} from './helpers';

interface RuleCaseFile {
  filename: string;
  counts: string; // e.g. "P5 H0 M0 V0"
  expectedStatus: 'OK' | 'WARN' | 'ALERT' | 'INVALID';
}

interface RuleTestCase {
  id: string;
  desc: string;
  files: RuleCaseFile[];
}

// 21 TCs · 28 unique files (TEST-PLAN.md §6.4 — includes all 18 mandatory TCs + 3 supplementary)
const RULE_CASES: RuleTestCase[] = [
  {
    id: 'TC-R1-1',
    desc: 'R1 เส้น NH=1 ต่ำกว่าเส้น (NH=0) -> OK',
    files: [{ filename: 'p5_nh0_nm0_nv0.jpg', counts: 'P5 H0 M0 V0', expectedStatus: 'OK' }],
  },
  {
    id: 'TC-R1-2',
    desc: 'R1 เส้น NH=1 เท่ากับเส้น (NH=1) -> ALERT',
    files: [{ filename: 'p5_nh1_nm0_nv0.jpg', counts: 'P5 H1 M0 V0', expectedStatus: 'ALERT' }],
  },
  {
    id: 'TC-R1-3',
    desc: 'R1 เส้น NH=1 สูงกว่าเส้น (NH=2) -> ALERT',
    files: [{ filename: 'p5_nh2_nm0_nv0.jpg', counts: 'P5 H2 M0 V0', expectedStatus: 'ALERT' }],
  },
  {
    id: 'TC-R2-1',
    desc: 'R2 เส้น NM=1 ต่ำกว่าเส้น (NM=0 มีข้อความต่อท้าย) -> OK',
    files: [{ filename: 'p5_nh0_nm0_nv0_r2.jpg', counts: 'P5 H0 M0 V0', expectedStatus: 'OK' }],
  },
  {
    id: 'TC-R2-2',
    desc: 'R2 เส้น NM=1 เท่ากับเส้น / NM=2 ต่ำกว่าเส้น (NM=1) -> WARN',
    files: [{ filename: 'p5_nh0_nm1_nv0.jpg', counts: 'P5 H0 M1 V0', expectedStatus: 'WARN' }],
  },
  {
    id: 'TC-R2-3',
    desc: 'R2 เส้น NM=2 เท่ากับเส้น (NM=2) -> ALERT',
    files: [{ filename: 'p5_nh0_nm2_nv0.jpg', counts: 'P5 H0 M2 V0', expectedStatus: 'ALERT' }],
  },
  {
    id: 'TC-R2-4',
    desc: 'R2 เส้น NM=2 สูงกว่าเส้น (NM=3) -> ALERT',
    files: [{ filename: 'p5_nh0_nm3_nv0.jpg', counts: 'P5 H0 M3 V0', expectedStatus: 'ALERT' }],
  },
  {
    id: 'TC-R3-1',
    desc: 'R3 เส้น 50% ต่ำกว่าเส้น (1/4 = 25%) -> WARN',
    files: [{ filename: 'p4_nh0_nm0_nv1.jpg', counts: 'P4 H0 M0 V1', expectedStatus: 'WARN' }],
  },
  {
    id: 'TC-R3-2',
    desc: 'R3 เส้น 50% เท่ากับเส้น (2/4 = 50%) -> WARN',
    files: [{ filename: 'p4_nh0_nm0_nv2.jpg', counts: 'P4 H0 M0 V2', expectedStatus: 'WARN' }],
  },
  {
    id: 'TC-R3-3',
    desc: 'R3 เส้น 50% สูงกว่าเส้น (3/4 = 75%) -> ALERT',
    files: [{ filename: 'p4_nh0_nm0_nv3.jpg', counts: 'P4 H0 M0 V3', expectedStatus: 'ALERT' }],
  },
  {
    id: 'TC-R3-4',
    desc: 'R3 ยืนยันการเทียบจำนวนเต็มกับ P อื่น (40%/60%/50%/100%/P=0)',
    files: [
      { filename: 'p5_nh0_nm0_nv2.jpg', counts: 'P5 H0 M0 V2', expectedStatus: 'WARN' },
      { filename: 'p5_nh0_nm0_nv3.jpg', counts: 'P5 H0 M0 V3', expectedStatus: 'ALERT' },
      { filename: 'p2_nh0_nm0_nv1.jpg', counts: 'P2 H0 M0 V1', expectedStatus: 'WARN' },
      { filename: 'p1_nh0_nm0_nv1.jpg', counts: 'P1 H0 M0 V1', expectedStatus: 'ALERT' },
      { filename: 'p0_nh0_nm0_nv1.jpg', counts: 'P0 H0 M0 V1', expectedStatus: 'INVALID' },
    ],
  },
  {
    id: 'TC-R4-1',
    desc: 'R4 เส้น P=1 ต่ำกว่าเส้น (P=0) -> INVALID',
    files: [{ filename: 'p0_nh0_nm0_nv0.jpg', counts: 'P0 H0 M0 V0', expectedStatus: 'INVALID' }],
  },
  {
    id: 'TC-R4-2',
    desc: 'R4 เส้น P=1 เท่ากับเส้น (P=1) -> OK',
    files: [{ filename: 'p1_nh0_nm0_nv0.jpg', counts: 'P1 H0 M0 V0', expectedStatus: 'OK' }],
  },
  {
    id: 'TC-R4-3',
    desc: 'R4 เส้น P=1 สูงกว่าเส้น (P=2) -> OK',
    files: [{ filename: 'p2_nh0_nm0_nv0.jpg', counts: 'P2 H0 M0 V0', expectedStatus: 'OK' }],
  },
  {
    id: 'TC-R4-4',
    desc: 'R4 เส้น P=16 ต่ำกว่าเส้น (P=15) -> OK',
    files: [{ filename: 'p15_nh0_nm0_nv0.jpg', counts: 'P15 H0 M0 V0', expectedStatus: 'OK' }],
  },
  {
    id: 'TC-R4-5',
    desc: 'R4 เส้น P=16 เท่ากับเส้น (P=16) -> INVALID',
    files: [{ filename: 'p16_nh0_nm0_nv0.jpg', counts: 'P16 H0 M0 V0', expectedStatus: 'INVALID' }],
  },
  {
    id: 'TC-R4-6',
    desc: 'R4 เส้น P=16 สูงกว่าเส้น (P=17) -> INVALID',
    files: [{ filename: 'p17_nh0_nm0_nv0.jpg', counts: 'P17 H0 M0 V0', expectedStatus: 'INVALID' }],
  },
  {
    id: 'TC-PRI-1',
    desc: 'G7 ลำดับสถานะ R4 INVALID ชนะ R1 ALERT',
    files: [{ filename: 'p16_nh1_nm0_nv0.jpg', counts: 'P16 H1 M0 V0', expectedStatus: 'INVALID' }],
  },
  {
    id: 'TC-PRI-2',
    desc: 'G7 ลำดับสถานะ R3 ALERT ชนะ R2 WARN',
    files: [{ filename: 'p5_nh0_nm1_nv3.jpg', counts: 'P5 H0 M1 V3', expectedStatus: 'ALERT' }],
  },
  {
    id: 'TC-PRI-3',
    desc: 'G7 Decision Table (WARN+WARN · R1+R2 · R2 ALERT+R3 WARN · R4+ALL)',
    files: [
      { filename: 'p5_nh0_nm1_nv1.jpg', counts: 'P5 H0 M1 V1', expectedStatus: 'WARN' },
      { filename: 'p5_nh1_nm1_nv0.jpg', counts: 'P5 H1 M1 V0', expectedStatus: 'ALERT' },
      { filename: 'p5_nh0_nm2_nv1.jpg', counts: 'P5 H0 M2 V1', expectedStatus: 'ALERT' },
      { filename: 'p20_nh3_nm3_nv3.jpg', counts: 'P20 H3 M3 V3', expectedStatus: 'INVALID' },
    ],
  },
  {
    id: 'TC-MOCK-1',
    desc: 'ค่าตั้งต้น mock (ชื่อไฟล์ gate.jpg ไม่ตรงรูปแบบ -> P3 H0 M0 V0 -> OK)',
    files: [{ filename: 'gate.jpg', counts: 'P3 H0 M0 V0', expectedStatus: 'OK' }],
  },
];

// Exception per TEST-PLAN.md §6.4 (PR-02): single beforeAll batch of 28 files; NO S-1 in beforeEach.
test.describe('6.4 กติกาสถานะ R1–R4 · G7 · ค่าตั้งต้น mock', () => {
  test.beforeAll(async () => {
    await resetSystem();
    const staff1Api = await apiLogin('staff1');
    try {
      const allUploads = RULE_CASES.flatMap((tc) =>
        tc.files.map((f) => loadFixtureUpload(f.filename, 'image/jpeg')),
      );
      expect(allUploads).toHaveLength(28);

      const res = await submitViaApi(staff1Api, allUploads, false);
      expect(res.status).toBe(201);
      await waitForFinalStatuses(staff1Api, 28, 60_000);
    } finally {
      await staff1Api.dispose();
    }
  });

  for (const tc of RULE_CASES) {
    test(`${tc.id} ${tc.desc}`, async ({ page }) => {
      await loginUI(page, 'staff1');
      await page.goto('/results');
      await expect(page.getByTestId('result-row')).toHaveCount(28);

      for (const f of tc.files) {
        const row = page.locator(`[data-testid="result-row"][data-item="${f.filename}"]`);
        await expect(row).toHaveCount(1);
        await row.scrollIntoViewIfNeeded();
        // Highlight row visually for GIF evidence (>= 1s per TEST-PLAN §6.4)
        await row.evaluate((el) => {
          (el as HTMLElement).style.outline = '3px solid #f59e0b';
          (el as HTMLElement).style.backgroundColor = 'rgba(245, 158, 11, 0.18)';
        });

        await expect(row).toHaveAttribute('data-status', f.expectedStatus);
        await expect(row).toHaveAttribute('data-original-status', f.expectedStatus);
        await expect(row).toHaveAttribute('data-attempts', '1');
        await expect(row).toContainText(f.counts);
      }

      // Keep highlighted row(s) visible >= 1s for GIF evidence (TEST-PLAN §6.4)
      await page.waitForTimeout(1100);
    });
  }
});
