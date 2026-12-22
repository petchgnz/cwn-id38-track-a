import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { getStudentTag, HW_DIR, loadAppEnv } from './helpers';

const RESULTS_DIR = path.join(HW_DIR, 'results');

interface CheckRow {
  item: string;
  expected: string;
  actual: string;
  pass: boolean;
}

function escapeHtml(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function renderSummaryPage(page: Page, title: string, rows: CheckRow[]): Promise<void> {
  const trs = rows
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.item)}</td><td>${escapeHtml(r.expected)}</td><td>${escapeHtml(
          r.actual,
        )}</td><td style="color:${r.pass ? '#34d399' : '#f87171'};font-weight:700">${
          r.pass ? 'PASS' : 'FAIL'
        }</td></tr>`,
    )
    .join('');

  await page.setContent(`<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { margin: 0; padding: 20px; background: #0f172a; color: #e2e8f0; font-family: ui-sans-serif, system-ui, sans-serif; }
    h1 { font-size: 18px; margin: 0 0 12px; color: #fbbf24; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #334155; padding: 6px 8px; text-align: left; }
    th { background: #1e293b; color: #94a3b8; }
  </style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <table>
    <thead><tr><th>รายการตรวจ</th><th>ค่าที่คาดหวัง</th><th>ค่าที่พบ</th><th>ผล</th></tr></thead>
    <tbody>${trs}</tbody>
  </table>
</body>
</html>`);
  // ให้วิดีโอมีเฟรมนิ่งพอสำหรับสร้าง GIF
  await page.waitForTimeout(800);
}

test.describe('6.7 ไฟล์ผลของระยะ M/C (FR-14 · FR-15)', () => {
  test('TC-ART-01: ตรวจความครบและรูปแบบไฟล์ผลระยะ M ใน hw/results/train/', async ({ page }) => {
    const trainDir = path.join(RESULTS_DIR, 'train');
    const tag = getStudentTag();
    const checks: CheckRow[] = [];

    // 1. train-config.json
    const cfgPath = path.join(trainDir, 'train-config.json');
    expect(fs.existsSync(cfgPath), 'train-config.json must exist').toBe(true);
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      seed?: number;
      base_model?: string;
      epochs?: number;
      classes?: string[];
    };

    const requiredClasses = ['Person', 'NO-Hardhat', 'NO-Mask', 'NO-Safety Vest'];
    const hasRequiredClasses =
      Array.isArray(cfg.classes) &&
      cfg.classes.length === 10 &&
      requiredClasses.every((c) => cfg.classes!.includes(c));

    checks.push({
      item: 'train-config.json (seed / base_model / epochs)',
      expected: 'seed=2880341677 · yolo11s.pt · epochs>=10',
      actual: `seed=${cfg.seed} · ${cfg.base_model} · epochs=${cfg.epochs}`,
      pass: cfg.seed === 2880341677 && cfg.base_model === 'yolo11s.pt' && (cfg.epochs ?? 0) >= 10,
    });
    checks.push({
      item: 'train-config.json classes',
      expected: '10 คลาส มี Person, NO-Hardhat, NO-Mask, NO-Safety Vest',
      actual: `${Array.isArray(cfg.classes) ? cfg.classes.length : 0} คลาส`,
      pass: hasRequiredClasses,
    });

    // 2. split.json (K6)
    const splitPath = path.join(trainDir, 'split.json');
    expect(fs.existsSync(splitPath), 'split.json must exist').toBe(true);
    const split = JSON.parse(fs.readFileSync(splitPath, 'utf8')) as Record<
      string,
      Array<{ id: string; sha256: string }>
    >;
    const splitKeys = Object.keys(split).sort();
    const trainRows = split.train ?? [];
    const valRows = split.val ?? [];
    const trainIds = new Set(trainRows.map((r) => r.id));
    const trainHashes = new Set(trainRows.map((r) => r.sha256));
    const idOverlap = valRows.filter((r) => trainIds.has(r.id)).length;
    const shaOverlap = valRows.filter((r) => trainHashes.has(r.sha256)).length;

    checks.push({
      item: 'split.json keys & counts',
      expected: 'keys=[train,val] · train=2605 · val=114',
      actual: `keys=[${splitKeys.join(',')}] · train=${trainRows.length} · val=${valRows.length}`,
      pass:
        splitKeys.length === 2 &&
        splitKeys[0] === 'train' &&
        splitKeys[1] === 'val' &&
        trainRows.length === 2605 &&
        valRows.length === 114,
    });
    checks.push({
      item: 'split.json train ∩ val (K6)',
      expected: 'id overlap = 0 · sha256 overlap = 0',
      actual: `id=${idOverlap} · sha256=${shaOverlap}`,
      pass: idOverlap === 0 && shaOverlap === 0,
    });

    // 3. train-log.csv
    const trainLogPath = path.join(trainDir, 'train-log.csv');
    expect(fs.existsSync(trainLogPath), 'train-log.csv must exist').toBe(true);
    const logLines = fs
      .readFileSync(trainLogPath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const header = logLines[0].split(',');
    const tagIdx = header.indexOf('tag');
    const tsIdx = header.indexOf('ts_utc');
    const dataRows = logLines.slice(1).map((l) => l.split(','));
    const badTagCount = dataRows.filter((cols) => cols[tagIdx] !== tag).length;
    const firstTs = Date.parse(dataRows[0]?.[tsIdx] ?? '');
    const lastTs = Date.parse(dataRows[dataRows.length - 1]?.[tsIdx] ?? '');
    const durationSec = (lastTs - firstTs) / 1000;

    checks.push({
      item: 'train-log.csv tag & duration',
      expected: `ทุกแถว tag=${tag} · ระยะเวลา <= 3600s`,
      actual: `rows=${dataRows.length} · badTag=${badTagCount} · ${durationSec.toFixed(1)}s`,
      pass:
        dataRows.length > 0 &&
        badTagCount === 0 &&
        Number.isFinite(durationSec) &&
        durationSec >= 0 &&
        durationSec <= 3600,
    });

    // 4. ไฟล์ที่เหลือ 4 ไฟล์ต้องมีอยู่และไม่ว่าง
    const otherFiles = ['DATA-CARD.md', 'val-log.csv', 'val_predictions.jsonl', 'data.yaml'];
    const otherStatuses = otherFiles.map((f) => {
      const p = path.join(trainDir, f);
      const ok = fs.existsSync(p) && fs.statSync(p).size > 0;
      return { f, ok, size: ok ? fs.statSync(p).size : 0 };
    });
    checks.push({
      item: 'ไฟล์เสริม 4 ไฟล์ (DATA-CARD, val-log, val_predictions, data.yaml)',
      expected: 'มีครบ 4 ไฟล์และขนาด > 0',
      actual: otherStatuses.map((s) => `${s.f}:${s.size}B`).join(' · '),
      pass: otherStatuses.every((s) => s.ok),
    });

    await renderSummaryPage(page, 'TC-ART-01 · ตรวจไฟล์ผลระยะ M (hw/results/train/)', checks);

    for (const c of checks) {
      expect(c.pass, `${c.item}: expected ${c.expected}, got ${c.actual}`).toBe(true);
    }
  });

  test('TC-ART-02: ตรวจความครบและรูปแบบไฟล์ผลระยะ C ใน hw/results/quality/ และ serving/', async ({
    page,
  }) => {
    const qualityDir = path.join(RESULTS_DIR, 'quality');
    const servingDir = path.join(RESULTS_DIR, 'serving');
    const tag = getStudentTag();
    const env = loadAppEnv();
    const checks: CheckRow[] = [];

    // 1. manifest.csv
    const manifestPath = path.join(qualityDir, 'manifest.csv');
    expect(fs.existsSync(manifestPath), 'manifest.csv must exist').toBe(true);
    const manifestLines = fs
      .readFileSync(manifestPath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const mHeader = manifestLines[0].split(',');
    const idIdx = mHeader.indexOf('id');
    const manifestIds = new Set(manifestLines.slice(1).map((l) => l.split(',')[idIdx]));

    // 2. predictions.jsonl & baseline_predictions.jsonl
    const parseJsonlIds = (filename: string): { count: number; ids: Set<string>; parseOk: boolean } => {
      const p = path.join(qualityDir, filename);
      if (!fs.existsSync(p)) return { count: 0, ids: new Set(), parseOk: false };
      const lines = fs
        .readFileSync(p, 'utf8')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const ids = new Set<string>();
      for (const l of lines) {
        try {
          const obj = JSON.parse(l) as { id?: string };
          if (typeof obj.id === 'string' && obj.id.length > 0) ids.add(obj.id);
        } catch {
          return { count: lines.length, ids, parseOk: false };
        }
      }
      return { count: lines.length, ids, parseOk: true };
    };

    const pred = parseJsonlIds('predictions.jsonl');
    const base = parseJsonlIds('baseline_predictions.jsonl');
    const setsEqual = (a: Set<string>, b: Set<string>) =>
      a.size === b.size && [...a].every((x) => b.has(x));

    checks.push({
      item: 'predictions.jsonl & baseline_predictions.jsonl vs manifest.csv',
      expected: '82 บรรทัด · JSON ถูก · id ไม่ซ้ำ 82 ค่า ตรง manifest.csv',
      actual: `manifest=${manifestIds.size} · pred=${pred.count}/${pred.ids.size} · base=${base.count}/${base.ids.size}`,
      pass:
        manifestIds.size === 82 &&
        pred.parseOk &&
        base.parseOk &&
        pred.count === 82 &&
        base.count === 82 &&
        setsEqual(pred.ids, manifestIds) &&
        setsEqual(base.ids, manifestIds),
    });

    // 3. summary.json
    const summaryPath = path.join(servingDir, 'summary.json');
    expect(fs.existsSync(summaryPath), 'summary.json must exist').toBe(true);
    const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8')) as {
      slo?: { p95_latency_ms?: number; error_rate_pct_lt?: number };
      c1?: { capacity?: number; levels?: Array<Record<string, unknown>> };
      c2?: { capacity?: number; levels?: Array<Record<string, unknown>> };
      c3?: { capacity?: number; levels?: Array<Record<string, unknown>> };
      failover?: { errors_40_90?: number };
    };

    const sloOk =
      summary.slo?.p95_latency_ms === 500 && summary.slo?.error_rate_pct_lt === 1;
    const validCfg = (c?: { capacity?: number; levels?: Array<Record<string, unknown>> }) =>
      typeof c?.capacity === 'number' &&
      Array.isArray(c.levels) &&
      c.levels.length > 0 &&
      c.levels.every(
        (lv) =>
          typeof lv.n === 'number' &&
          typeof lv.p95_ms === 'number' &&
          typeof lv.error_rate_pct === 'number' &&
          typeof lv.pass === 'boolean',
      );
    const configsOk = validCfg(summary.c1) && validCfg(summary.c2) && validCfg(summary.c3);
    const failoverOk = summary.failover?.errors_40_90 === 0;

    checks.push({
      item: 'summary.json (slo · c1/c2/c3 · failover)',
      expected: 'slo(500ms,<1%) · c1/c2/c3 ครบ · failover.errors_40_90===0',
      actual: `slo=${sloOk} · c1=${summary.c1?.capacity}/c2=${summary.c2?.capacity}/c3=${summary.c3?.capacity} · err40_90=${summary.failover?.errors_40_90}`,
      pass: sloOk && configsOk && failoverOk,
    });

    // 4. failover_timeline.json
    const tlPath = path.join(servingDir, 'failover_timeline.json');
    expect(fs.existsSync(tlPath), 'failover_timeline.json must exist').toBe(true);
    const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8')) as {
      tag?: string;
      t0_utc?: string;
      stop_utc?: string;
      restart_utc?: string;
      stopped_upstreams?: string[];
      n_users?: number;
    };
    const expectedStoppedPorts = ['8201', '8202', '8203', '8204'];
    const stoppedOk =
      Array.isArray(tl.stopped_upstreams) &&
      tl.stopped_upstreams.length === 4 &&
      expectedStoppedPorts.every((port) =>
        tl.stopped_upstreams!.some((u) => u.endsWith(`:${port}`)),
      );
    const tlOk =
      tl.tag === tag &&
      Boolean(tl.t0_utc) &&
      Boolean(tl.stop_utc) &&
      Boolean(tl.restart_utc) &&
      typeof tl.n_users === 'number' &&
      tl.n_users > 0 &&
      stoppedOk;

    checks.push({
      item: 'failover_timeline.json',
      expected: `tag=${tag} · t0/stop/restart · stopped 8201–8204 · n_users`,
      actual: `tag=${tl.tag} · stopped=${tl.stopped_upstreams?.length ?? 0} · n_users=${tl.n_users}`,
      pass: tlOk,
    });

    // 5. nginx_c1.conf · nginx_c2.conf · loadgen_raw.jsonl(.gz)
    const hasC1 =
      fs.existsSync(path.join(servingDir, 'nginx_c1.conf')) &&
      fs.statSync(path.join(servingDir, 'nginx_c1.conf')).size > 0;
    const hasC2 =
      fs.existsSync(path.join(servingDir, 'nginx_c2.conf')) &&
      fs.statSync(path.join(servingDir, 'nginx_c2.conf')).size > 0;
    const hasLoadgen =
      (fs.existsSync(path.join(servingDir, 'loadgen_raw.jsonl')) &&
        fs.statSync(path.join(servingDir, 'loadgen_raw.jsonl')).size > 0) ||
      (fs.existsSync(path.join(servingDir, 'loadgen_raw.jsonl.gz')) &&
        fs.statSync(path.join(servingDir, 'loadgen_raw.jsonl.gz')).size > 0);

    checks.push({
      item: 'ไฟล์ serving เสริม (nginx_c1/c2 · loadgen_raw)',
      expected: 'มี nginx_c1.conf · nginx_c2.conf · loadgen_raw.jsonl(.gz)',
      actual: `c1=${hasC1} · c2=${hasC2} · loadgen_raw=${hasLoadgen}`,
      pass: hasC1 && hasC2 && hasLoadgen,
    });

    // 6. nginx.conf
    const nginxPath = path.join(servingDir, 'nginx.conf');
    expect(fs.existsSync(nginxPath), 'serving/nginx.conf must exist').toBe(true);
    const nginxConf = fs.readFileSync(nginxPath, 'utf8');
    const expectedPorts = ['8101', '8102', '8103', '8104', '8201', '8202', '8203', '8204'];
    const all8Ports = expectedPorts.every((p) => nginxConf.includes(`127.0.0.1:${p}`));
    const hasDirectives =
      nginxConf.includes('least_conn') &&
      nginxConf.includes('proxy_next_upstream error timeout non_idempotent') &&
      nginxConf.includes('log_format hw');
    const hasRealBearerKey =
      /Bearer\s+(?!<AI_API_KEY>)[A-Za-z0-9._-]{4,}/.test(nginxConf) ||
      (Boolean(env.AI_API_KEY) && nginxConf.includes(env.AI_API_KEY));

    checks.push({
      item: 'serving/nginx.conf (least_conn · failover · 8 upstream · ไม่มี key)',
      expected: 'directives ครบ · 8 upstream 8101–8104/8201–8204 · ไม่มี key จริง',
      actual: `directives=${hasDirectives} · 8ports=${all8Ports} · leakedKey=${hasRealBearerKey}`,
      pass: hasDirectives && all8Ports && !hasRealBearerKey,
    });

    await renderSummaryPage(
      page,
      'TC-ART-02 · ตรวจไฟล์ผลระยะ C (hw/results/quality/ & serving/)',
      checks,
    );

    for (const c of checks) {
      expect(c.pass, `${c.item}: expected ${c.expected}, got ${c.actual}`).toBe(true);
    }
  });
});
