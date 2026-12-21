#!/usr/bin/env node
// SiteGate · vast_backcheck.mp4 (block B12 · README "ระบบหลักฐาน" ขั้นที่ 7 ลำดับ 4).
//
// Within 60 min after destroying the instance, record ONE continuous Playwright video (≤ 60 s):
//   Billing page (row of the instance with this machine tag: start · end · amount)  →  empty Instances page
// with a corner overlay (UTC clock to the second + nonce + tag) and the privacy blur (email · remaining
// balance · API key) injected before the first frame. The webm is converted to MP4 H.264 1280×720 ≤ 10 MB.
//
//   node dashboard/backcheck.mjs [--out evidence/live/vast_backcheck.mp4] [--headed]
//
// env: NONCE · VAST_STATE (outside the repo) · STUDENT_TAG · VAST_INSTANCE_ID · BILLING_URL · INSTANCES_URL
//      BILLING_HOLD (s, default 24) · INSTANCES_HOLD (s, default 16) · VAST_BLUR_SELECTORS · VAST_BLUR_REGEX
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CFG, DASH_DIR, env, log, loadPlaywright, requireNonce, requireVastState, blurInitScript, overlayInitScript, focusText, run, sleep } from './common.mjs';

const NONCE = requireNonce();
const STATE = requireVastState();
const argv = process.argv.slice(2);
const arg = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(DASH_DIR, '.out', 'vast_backcheck.mp4')));
const BILLING_URL = env('BILLING_URL', 'https://cloud.vast.ai/billing/');
const INSTANCES_URL = env('INSTANCES_URL', 'https://cloud.vast.ai/instances/');
const BILLING_HOLD = Number(env('BILLING_HOLD', '24')) * 1000;
const INSTANCES_HOLD = Number(env('INSTANCES_HOLD', '16')) * 1000;
const HARD_CAP_MS = 58000;                         // ≤ 60 s video
const MAX_MP4 = 10 * 1024 * 1024;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sg-backcheck-'));

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: !argv.includes('--headed') });
const ctx = await browser.newContext({
  storageState: STATE, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, colorScheme: 'dark',
  recordVideo: { dir: tmpDir, size: { width: 1280, height: 720 } },
});
await ctx.addInitScript(blurInitScript(env('VAST_BLUR_SELECTORS', ''), env('VAST_BLUR_REGEX', '')));
await ctx.addInitScript(overlayInitScript(NONCE, CFG.tag, 'vast backcheck'));
const page = await ctx.newPage();
const t0 = Date.now();
const left = () => HARD_CAP_MS - (Date.now() - t0);
const startedUtc = new Date().toISOString();

async function visit(url, hold, label, texts) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: Math.max(5000, Math.min(30000, left())) });
  await page.waitForLoadState('networkidle', { timeout: Math.max(1000, Math.min(10000, left())) }).catch(() => {});
  if (/login|signin|sign-in/i.test(page.url())) throw new Error(`not logged in at ${label} (${page.url()}) — refresh VAST_STATE`);
  await page.evaluate(() => window.__sgBlurScan && window.__sgBlurScan());
  const found = texts.length ? await focusText(page, texts) : null;
  log('backcheck', `${label}: ${page.url()}${texts.length ? (found ? ` · "${found}" highlighted` : ` · WARNING: ${texts.join('/')} not found`) : ''}`);
  const until = Date.now() + Math.min(hold, Math.max(0, left()));
  while (Date.now() < until) { await page.mouse.wheel(0, 0); await sleep(500); }
}

let ok = true;
try {
  await visit(BILLING_URL, Math.min(BILLING_HOLD, left() - INSTANCES_HOLD - 6000), 'Billing', [CFG.tag, CFG.vastInstanceId]);
  await visit(INSTANCES_URL, INSTANCES_HOLD, 'Instances (should be empty)', []);
  const rows = await page.evaluate((tag) => {
    const o = document.getElementById('sg-overlay'); const txt = document.body.innerText;
    return txt.split(tag).length - 1 - (o && o.innerText.includes(tag) ? 1 : 0);
  }, CFG.tag).catch(() => 0);
  if (rows) log('backcheck', `WARNING: tag ${CFG.tag} still visible on Instances — is the instance really destroyed?`);
} catch (e) { ok = false; log('backcheck', 'ERROR', e.message); }

const video = page.video();
await ctx.close();                                 // flushes the webm
const webm = await video.path();
await browser.close();
log('backcheck', `recorded ${((Date.now() - t0) / 1000).toFixed(1)} s (started ${startedUtc}) → ${webm}`);

async function encode(crf) {
  return run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', webm, '-t', '60',
    '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,fps=25,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-movflags', '+faststart', '-an', OUT], { timeoutMs: 300000 });
}
let crf = 28; let r = await encode(crf);
while (r.code === 0 && fs.statSync(OUT).size > MAX_MP4 && crf < 40) { crf += 4; r = await encode(crf); }
if (r.code !== 0) { log('backcheck', 'ffmpeg failed:', r.err); process.exit(1); }
const pr = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,width,height:format=duration', '-of', 'default=nw=1', OUT]);
const size = fs.statSync(OUT).size;
log('backcheck', `${OUT} ${(size / 1048576).toFixed(2)} MB crf ${crf} · ${pr.out.trim().replace(/\n/g, ' ')}${size > MAX_MP4 ? ' · STILL >10 MB' : ''}`);
fs.rmSync(tmpDir, { recursive: true, force: true });
log('backcheck', 'review the mp4 frame by frame: no email / balance / API key may be readable before you commit it');
process.exit(ok ? 0 : 1);
