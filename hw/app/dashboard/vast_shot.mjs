#!/usr/bin/env node
// SiteGate · Vast.ai Instances screenshot for panel 1 of the Live Training Dashboard (block B12).
//
// Opens https://cloud.vast.ai/instances/ with the Playwright storageState in $VAST_STATE (a file kept OUTSIDE
// the repository — never committed, never copied to the rented machine), injects the privacy blur
// (email · account balance · API key) into every page before any capture, scrolls to the row with the
// machine tag, and writes an atomic PNG to $DASH_CACHE/vast.png (default app/dashboard/.cache/vast.png).
//
//   node dashboard/vast_shot.mjs            one shot
//   node dashboard/vast_shot.mjs --loop     every VAST_EVERY seconds (default 30) — server.mjs starts this itself
//   node dashboard/vast_shot.mjs --out /tmp/x.png --headed
//
// env: VAST_STATE (required) · STUDENT_TAG · VAST_INSTANCE_ID · VAST_URL · VAST_EVERY · VAST_BLUR_SELECTORS · VAST_BLUR_REGEX
import fs from 'node:fs';
import path from 'node:path';
import { CFG, env, log, loadPlaywright, requireVastState, blurInitScript, focusText, sleep } from './common.mjs';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const arg = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };

const STATE = requireVastState();
const URL_ = env('VAST_URL', 'https://cloud.vast.ai/instances/');
const OUT = path.resolve(arg('--out', path.join(CFG.cacheDir, 'vast.png')));
const EVERY = Math.max(10, Number(env('VAST_EVERY', '30'))) * 1000;
fs.mkdirSync(path.dirname(OUT), { recursive: true });

const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: !has('--headed') });
const ctx = await browser.newContext({
  storageState: STATE, viewport: { width: 1280, height: 760 }, deviceScaleFactor: 1, colorScheme: 'dark',
});
await ctx.addInitScript(blurInitScript(env('VAST_BLUR_SELECTORS', ''), env('VAST_BLUR_REGEX', '')));
const page = await ctx.newPage();

async function shot() {
  const t0 = Date.now();
  if (page.url() === 'about:blank') await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 45000 });
  else await page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  if (/login|signin|sign-in/i.test(page.url())) throw new Error(`not logged in (redirected to ${page.url()}) — refresh VAST_STATE`);
  const found = await focusText(page, [CFG.tag, CFG.vastInstanceId]);
  // blur must be applied right before the capture (SPA may have re-rendered)
  await page.evaluate(() => window.__sgBlurScan && window.__sgBlurScan());
  await sleep(300);
  const tmp = `${OUT}.tmp.png`;
  await page.screenshot({ path: tmp, type: 'png', fullPage: false });
  fs.renameSync(tmp, OUT);
  log('vast', `saved ${OUT} (${Math.round(fs.statSync(OUT).size / 1024)} KB, ${Date.now() - t0} ms)` +
    (found ? ` · row "${found}" highlighted` : ` · WARNING: tag ${CFG.tag} not found on page`));
}

async function main() {
  if (!has('--loop')) { await shot(); return; }
  for (;;) {
    const t = Date.now();
    try { await shot(); } catch (e) { log('vast', 'shot failed:', e.message); }
    await sleep(Math.max(1000, EVERY - (Date.now() - t)));
  }
}

let code = 0;
try { await main(); } catch (e) { log('vast', 'ERROR', e.message); code = 1; }
await browser.close().catch(() => {});
process.exit(code);
