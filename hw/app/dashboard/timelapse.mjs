#!/usr/bin/env node
// SiteGate · timelapse of the Live Training Dashboard (block B12 · README "ระบบหลักฐาน" ขั้นที่ 4).
//
// Every 20 s: Playwright captures the dashboard page (1280×720) as JPEG quality 70 (≤ 150 KB),
// names it <phase>_0001.jpg, <phase>_0002.jpg, … and immediately copies it with scp to
// ~/evidence/evidence/live/timelapse/frames/ on the rented machine (upload to a .part name, then mv,
// so recorder.py never hashes a half-written frame). A frame that lands > 60 s after its capture time
// is outside the chain, so the upload latency is logged and flagged.
//
//   node dashboard/timelapse.mjs                    follow the remote phase: capture only in train / eval
//   node dashboard/timelapse.mjs --phase train      force the phase name used in file names
//   node dashboard/timelapse.mjs video train        build train.mp4 ON THE RENTED MACHINE (1 fps, H.264, ≤ 10 MB)
//
// env: NONCE · SSH_HOST SSH_PORT SSH_USER SSH_KEY · DASH_URL (default http://127.0.0.1:8787/) · REMOTE_EVIDENCE
//      TIMELAPSE_EVERY (s, default 20) · TIMELAPSE_PHASES (default train,eval) · TIMELAPSE_DIR (local copy)
import fs from 'node:fs';
import path from 'node:path';
import { CFG, DASH_DIR, env, homeRel, log, loadPlaywright, remoteExec, requireNonce, requireSsh, scpTo, shq, sleep } from './common.mjs';

requireNonce();
requireSsh();
const argv = process.argv.slice(2);
const arg = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const has = (f) => argv.includes(f);

const LIVE_REL = `${homeRel(CFG.remoteEvidence)}/evidence/live/timelapse`;   // relative to remote $HOME
const FRAMES_REL = `${LIVE_REL}/frames`;
const MAX_BYTES = 150 * 1024;

if (argv[0] === 'video') { await video(argv[1] || 'train'); process.exit(0); }

const EVERY = Number(arg('--every', env('TIMELAPSE_EVERY', '20'))) * 1000;
const FORCED = arg('--phase', 'auto');
const PHASES = env('TIMELAPSE_PHASES', 'train,eval').split(',').map((s) => s.trim());
const LOCAL = path.resolve(arg('--out', env('TIMELAPSE_DIR', path.join(DASH_DIR, '.frames'))));
const UPLOAD = !has('--no-upload');
fs.mkdirSync(LOCAL, { recursive: true });

// ---------------------------------------------------------------- numbering (resume-safe: local ∪ remote)
const counters = {};
async function nextIndex(phase) {
  if (counters[phase] === undefined) {
    const re = new RegExp(`^${phase}_(\\d{4})\\.jpg$`);
    let max = 0;
    for (const f of fs.readdirSync(LOCAL)) { const m = f.match(re); if (m) max = Math.max(max, +m[1]); }
    if (UPLOAD) {
      const r = await remoteExec(`ls -1 ${shq(FRAMES_REL)} 2>/dev/null || true`);
      for (const f of r.out.split('\n')) { const m = f.trim().match(re); if (m) max = Math.max(max, +m[1]); }
    }
    counters[phase] = max;
  }
  counters[phase] += 1;
  return counters[phase];
}

async function dashState() {
  try { return await (await fetch(new URL('/api/state', CFG.dashUrl), { cache: 'no-store' })).json(); } catch { return null; }
}

// ---------------------------------------------------------------- upload queue (never blocks the 20 s clock)
let chain = Promise.resolve();
function upload(file, capturedAt) {
  chain = chain.then(async () => {
    const name = path.basename(file);
    const part = `${FRAMES_REL}/.${name}.part`;
    let r = await scpTo(file, part);
    if (r.code === 0) r = await remoteExec(`mv -f ${shq(part)} ${shq(`${FRAMES_REL}/${name}`)}`);
    const lat = (Date.now() - capturedAt) / 1000;
    if (r.code !== 0) log('tl', `UPLOAD FAILED ${name}: ${(r.err || '').trim().slice(0, 200)} — will not retry automatically`);
    else log('tl', `uploaded ${name} → ~/${FRAMES_REL}/ (${lat.toFixed(1)} s after capture${lat > 60 ? ' · LATE >60 s: outside the chain!' : lat > 45 ? ' · warning: close to 60 s' : ''})`);
  });
  return chain;
}

// ---------------------------------------------------------------- capture
const { chromium } = await loadPlaywright();
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await page.goto(CFG.dashUrl, { waitUntil: 'load' });

if (UPLOAD) {
  const r = await remoteExec(`mkdir -p ${shq(FRAMES_REL)}`);
  if (r.code !== 0) { log('tl', 'cannot create remote frames dir:', r.err.trim()); process.exit(1); }
}
log('tl', `capturing ${CFG.dashUrl} every ${EVERY / 1000} s · phase ${FORCED} (${PHASES.join('/')}) · local ${LOCAL}` +
  (UPLOAD ? ` · scp → ${CFG.sshHost}:~/${FRAMES_REL}/` : ' · upload disabled'));

async function captureOnce() {
  const st = await dashState();
  const phase = FORCED === 'auto' ? st?.phase : FORCED;
  if (!phase || (FORCED === 'auto' && !PHASES.includes(phase))) {
    log('tl', `phase=${phase ?? 'unknown'} → not capturing`); return;
  }
  if (!st || !st.last_ok || Date.now() - Date.parse(st.last_ok) > 15000) log('tl', 'warning: dashboard data is stale (ssh poll failing?) — frame still captured');
  await page.waitForTimeout(150);
  const capturedAt = Date.now();
  let q = 70; let buf = await page.screenshot({ type: 'jpeg', quality: q });
  while (buf.length > MAX_BYTES && q > 40) {          // ceiling 150 KB per frame (hw_checker)
    q -= 10; buf = await page.screenshot({ type: 'jpeg', quality: q });
  }
  const idx = await nextIndex(phase);
  const name = `${phase}_${String(idx).padStart(4, '0')}.jpg`;
  const file = path.join(LOCAL, name);
  fs.writeFileSync(file, buf);
  log('tl', `${name} ${(buf.length / 1024).toFixed(0)} KB q${q}${q !== 70 ? ' (reduced to stay ≤150 KB)' : ''}${buf.length > MAX_BYTES ? ' · STILL >150 KB' : ''}` +
    (phase === 'train' && idx > 180 ? ' · WARNING: >180 train frames means train phase >60 min' : ''));
  if (UPLOAD) upload(file, capturedAt);
}

let stop = false;
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stop = true; });
const start = Date.now();
for (let k = 0; !stop; k++) {
  try { await captureOnce(); } catch (e) { log('tl', 'capture failed:', e.message); }
  if (has('--once')) break;
  // fixed 20 s grid (no drift); skip slots that were missed
  let next = start + (k + 1) * EVERY;
  while (next < Date.now()) { next += EVERY; k++; }
  while (!stop && Date.now() < next) await sleep(Math.min(500, next - Date.now()));
}
await chain;
await browser.close();
log('tl', 'stopped');
process.exit(0);

// ---------------------------------------------------------------- video (runs ffmpeg on the rented machine)
async function video(phase) {
  if (!/^[a-z]+$/.test(phase)) { log('tl', 'bad phase'); process.exit(2); }
  const cmd = `set -e; cd ${shq(LIVE_REL)}; n=$(ls frames/${phase}_*.jpg 2>/dev/null | wc -l); echo "frames: $n";
    [ "$n" -gt 0 ] || { echo "no frames"; exit 3; }
    enc() { ffmpeg -hide_banner -loglevel error -y -framerate 1 -i frames/${phase}_%04d.jpg -vf scale=$1:-2 -c:v libx264 -crf $2 -preset slow -pix_fmt yuv420p ${phase}.mp4; }
    enc 1280 28; s=$(stat -c %s ${phase}.mp4)
    if [ "$s" -gt 10485760 ]; then echo "size $s > 10MB → crf 32"; enc 1280 32; s=$(stat -c %s ${phase}.mp4); fi
    if [ "$s" -gt 10485760 ]; then echo "size $s > 10MB → width 960"; enc 960 32; s=$(stat -c %s ${phase}.mp4); fi
    echo "${phase}.mp4 $s bytes"; ffprobe -v error -show_entries format=duration -of csv=p=0 ${phase}.mp4 | sed 's/^/duration s: /'`;
  const r = await remoteExec(cmd, { timeoutMs: 600000 });
  process.stdout.write(r.out); process.stderr.write(r.err);
  if (r.code !== 0) process.exit(r.code || 1);
}
