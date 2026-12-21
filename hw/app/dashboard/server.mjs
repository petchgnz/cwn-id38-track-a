#!/usr/bin/env node
// SiteGate · Live Training Dashboard (block B12) — 1280×720, 4 panels + corner (UTC clock · nonce · ~/evidence sha · phase)
//
//   1 top-left     latest Vast.ai Instances screenshot (vast.png written by vast_shot.mjs, blurred PII)
//   2 top-right    nvidia-smi GPU 0 / GPU 1 (util · memory · power · temp) via ssh, every POLL_MS (≤ 5 s)
//   3 bottom-left  train loss + val loss, and val_metric (mAP50) — from ~/hw/results/train/{train,val}-log.csv via ssh
//   4 bottom-right eval progress of quality/baseline_predictions.jsonl + quality/predictions.jsonl
//                  (answered / total · errors · answers per upstream)
//
// Usage:  NONCE=... SSH_HOST=1.2.3.4 SSH_PORT=41234 SSH_KEY=~/.ssh/id_vast [VAST_STATE=/abs/outside/repo/vast.json] \
//         node dashboard/server.mjs           → http://127.0.0.1:8787/
// Dry run without a GPU box: SSH_HOST=local REMOTE_HW=/tmp/fakehw NVIDIA_SMI=/path/fake-smi node dashboard/server.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { CFG, DASH_DIR, env, log, remoteExec, requireNonce, requireSsh, shq } from './common.mjs';

const NONCE = requireNonce();
requireSsh();
const POLL_MS = Math.min(5000, Math.max(1000, Number(env('POLL_MS', '3000'))));
const EVAL_TOTAL = Number(env('EVAL_TOTAL', '82'));            // hidden eval set of problem 7 = 82 images
const MAX_TRAIN_POINTS = 600;
fs.mkdirSync(CFG.cacheDir, { recursive: true });
const VAST_PNG = path.join(CFG.cacheDir, 'vast.png');

// ------------------------------------------------------------------ remote probe (one ssh round-trip per poll)
const PROBE = String.raw`
import json, os, sys, subprocess, time
a = json.loads(sys.argv[1])
X = lambda p: os.path.expanduser(p)
H, E = X(a['hw']), X(a['ev'])
o = {'remote_utc': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
try:
    r = subprocess.run([a['smi'], '--query-gpu=index,name,utilization.gpu,memory.used,memory.total,power.draw,temperature.gpu,uuid',
                        '--format=csv,noheader,nounits'], capture_output=True, text=True, timeout=4)
    g = []
    for line in r.stdout.strip().splitlines():
        c = [x.strip() for x in line.split(',')]
        if len(c) < 8: continue
        num = lambda v: float(v) if v.replace('.', '', 1).isdigit() else None
        g.append({'index': int(c[0]), 'name': c[1], 'util': num(c[2]), 'mem_used': num(c[3]), 'mem_total': num(c[4]),
                  'power': num(c[5]), 'temp': num(c[6]), 'uuid': c[7][-8:]})
    o['gpus'] = g
    if r.returncode != 0: o['gpu_err'] = (r.stderr or 'nvidia-smi rc=%d' % r.returncode).strip()[:200]
except Exception as e:
    o['gpus'] = []; o['gpu_err'] = str(e)[:200]
try:
    o['phase'] = open(os.path.join(H, 'PHASE')).read().strip()[:32]
except Exception:
    o['phase'] = None
try:
    s = subprocess.run(['git', '-C', E, 'log', '-1', '--format=%h|%cI'], capture_output=True, text=True, timeout=4).stdout.strip()
    o['sha'], o['sha_time'] = (s.split('|') + [None])[:2] if s else (None, None)
except Exception:
    o['sha'] = None
logs = {}
for k, rel in (('train', 'results/train/train-log.csv'), ('val', 'results/train/val-log.csv')):
    p = os.path.join(H, rel); off = int(a['off'].get(k, 0)); d = {'exists': os.path.exists(p)}
    if d['exists']:
        size = os.path.getsize(p); d['size'] = size
        if size < off: off = 0; d['reset'] = True
        with open(p, 'rb') as f:
            f.seek(off); chunk = f.read(1 << 20)
        cut = chunk.rfind(b'\n') + 1
        d['data'] = chunk[:cut].decode('utf-8', 'replace'); d['off'] = off + cut; d['from'] = off
    logs[k] = d
o['logs'] = logs
total = None
for m in a['manifests']:
    m = X(m)
    if os.path.exists(m):
        with open(m) as f: total = max(0, sum(1 for l in f if l.strip()) - 1)
        o['manifest'] = m; break
o['total'] = total
ev = {}
for k, rel in (('baseline', 'results/quality/baseline_predictions.jsonl'), ('trained', 'results/quality/predictions.jsonl')):
    p = os.path.join(H, rel); d = {'exists': os.path.exists(p), 'lines': 0, 'ids': 0, 'errors': 0, 'bad_json': 0, 'upstream': {}, 'last': None}
    if d['exists']:
        ids = set()
        with open(p, encoding='utf-8', errors='replace') as f:
            for line in f:
                if not line.strip(): continue
                d['lines'] += 1
                try: j = json.loads(line)
                except Exception: d['bad_json'] += 1; continue
                ids.add(j.get('id'))
                if j.get('status') != 200 or j.get('error') or j.get('answer') is None: d['errors'] += 1
                u = j.get('x_upstream') or 'none'; d['upstream'][u] = d['upstream'].get(u, 0) + 1
                d['last'] = j.get('t_recv') or d['last']
        d['ids'] = len(ids)
    ev[k] = d
o['eval'] = ev
print(json.dumps(o))
`;

// ------------------------------------------------------------------ state
const state = {
  nonce: NONCE, tag: CFG.tag, host: CFG.sshHost, poll_ms: POLL_MS,
  phase: null, sha: null, sha_time: null, gpus: [], gpu_err: null, remote_utc: null,
  last_ok: null, last_err: null, last_err_at: null,
  total: EVAL_TOTAL, manifest: null, eval: null,
};
const logsState = {
  train: { off: 0, header: null, rest: '', rows: [] },   // rows: [step, epoch, train_loss]
  val: { off: 0, header: null, rest: '', rows: [] },     // rows: [step, epoch, val_loss, val_metric]
};

function ingest(kind, d) {
  const L = logsState[kind];
  if (!d || !d.exists) { if (L.off) Object.assign(L, { off: 0, header: null, rows: [] }); return; }
  if (d.reset || d.from === 0) { L.header = null; L.rows = []; }
  if (typeof d.off === 'number') L.off = d.off;
  for (const line of (d.data || '').split('\n')) {
    const t = line.trim();
    if (!t) continue;
    const c = t.split(',');
    if (!L.header || c.includes('tag') && c.includes('ts_utc')) {
      if (c.includes('ts_utc')) { L.header = Object.fromEntries(c.map((h, i) => [h.trim(), i])); continue; }
      L.header = kind === 'train'
        ? { tag: 0, ts_utc: 1, step: 2, epoch: 3, train_loss: 4, lr: 5, gpu_mem_mb: 6 }
        : { tag: 0, ts_utc: 1, epoch: 2, step: 3, val_loss: 4, val_metric: 5 };
    }
    const h = L.header; const num = (k) => (h[k] === undefined ? null : Number(c[h[k]]));
    if (kind === 'train') {
      const r = [num('step'), num('epoch'), num('train_loss'), c[h.ts_utc]];
      if (Number.isFinite(r[0]) && Number.isFinite(r[2])) L.rows.push(r);
    } else {
      const r = [num('step'), num('epoch'), num('val_loss'), num('val_metric'), c[h.ts_utc]];
      if (Number.isFinite(r[1])) L.rows.push(r);
    }
  }
}

function downsample(rows, max) {
  if (rows.length <= max) return rows.map((r) => [r[0], r[1], r[2]]);
  const out = []; const b = rows.length / max;
  for (let i = 0; i < max; i++) {
    const s = rows.slice(Math.floor(i * b), Math.floor((i + 1) * b));
    const m = s.reduce((acc, r) => acc + r[2], 0) / s.length;
    out.push([s[s.length - 1][0], s[s.length - 1][1], m]);
  }
  out[out.length - 1] = [...rows[rows.length - 1].slice(0, 3)];
  return out;
}

let polling = false;
async function poll() {
  if (polling) return; polling = true;
  const args = JSON.stringify({
    hw: CFG.remoteHw, ev: CFG.remoteEvidence, smi: CFG.nvidiaSmi,
    off: { train: logsState.train.off, val: logsState.val.off },
    manifests: env('EVAL_MANIFEST', `${CFG.remoteHw}/hidden_eval/manifest.csv,~/hidden_eval/manifest.csv,${CFG.remoteHw}/data/hidden_eval/manifest.csv`).split(','),
  });
  const r = await remoteExec(`python3 - ${shq(args)}`, { input: PROBE, timeoutMs: Math.max(8000, POLL_MS * 2) });
  try {
    if (r.code !== 0) throw new Error((r.err || `exit ${r.code}`).trim().split('\n').slice(-2).join(' ').slice(0, 240));
    const o = JSON.parse(r.out.trim().split('\n').pop());
    ingest('train', o.logs.train); ingest('val', o.logs.val);
    Object.assign(state, {
      phase: o.phase, sha: o.sha, sha_time: o.sha_time, gpus: o.gpus, gpu_err: o.gpu_err || null,
      remote_utc: o.remote_utc, eval: o.eval, total: o.total ?? EVAL_TOTAL, manifest: o.manifest || null,
      last_ok: new Date().toISOString(),
    });
  } catch (e) {
    state.last_err = String(e.message || e); state.last_err_at = new Date().toISOString();
    log('poll', 'error:', state.last_err);
  } finally { polling = false; }
}

function snapshot() {
  let vast = null;
  try { const st = fs.statSync(VAST_PNG); vast = { mtime: st.mtime.toISOString(), bytes: st.size }; } catch { /* none yet */ }
  return {
    ...state, now: new Date().toISOString(), vast,
    train: downsample(logsState.train.rows, MAX_TRAIN_POINTS),
    train_n: logsState.train.rows.length,
    train_last: logsState.train.rows.at(-1) || null,
    val: logsState.val.rows,
  };
}

// ------------------------------------------------------------------ optional child: vast_shot loop
let vastChild = null;
if (CFG.vastState && env('DASH_VAST', '1') === '1') {
  vastChild = spawn(process.execPath, [path.join(DASH_DIR, 'vast_shot.mjs'), '--loop'], { stdio: 'inherit', env: process.env });
  vastChild.on('exit', (c) => log('vast', `vast_shot exited (${c}) — panel 1 keeps the last image`));
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { vastChild?.kill('SIGTERM'); process.exit(0); });

// ------------------------------------------------------------------ http
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(PAGE);
  }
  if (url.pathname === '/api/state') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify(snapshot()));
  }
  if (url.pathname === '/api/health') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ status: 'ok', last_ok: state.last_ok, phase: state.phase }));
  }
  if (url.pathname === '/vast.png') {
    return fs.readFile(VAST_PNG, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('no vast.png yet'); }
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); res.end(buf);
    });
  }
  res.writeHead(404); res.end('not found');
});

// ------------------------------------------------------------------ page (1280×720, no external assets)
const PAGE = /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>SiteGate · Live Training Dashboard</title>
<meta name="viewport" content="width=1280,height=720">
<style>
:root{--surface-0:#0f0f0f;--surface-1:#191919;--line:#2c2c2c;--grid:#262626;--text-primary:#efefef;--text-secondary:#9c9c9c;
  --series-1:#338ced;--series-2:#e76624;--series-3:#00a888;--good:#0aac23;--bad:#eb6263;--warn:#d28e05}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1280px;height:720px;overflow:hidden;background:var(--surface-0);color:var(--text-primary);
  font:13px/1.35 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.mono{font-family:ui-monospace,Menlo,Consolas,monospace}
header{height:40px;display:flex;align-items:center;justify-content:space-between;padding:0 12px;border-bottom:1px solid var(--line)}
header .title{font-weight:700;font-size:15px}
header .title small{color:var(--text-secondary);font-weight:400;margin-left:8px}
#corner{display:flex;gap:14px;align-items:center;font-size:13px}
#corner b{color:var(--text-secondary);font-weight:400;margin-right:4px}
#clock{font-size:17px;font-weight:700;letter-spacing:.3px}
.phase{padding:2px 8px;border-radius:4px;background:#1b64be;font-weight:700}
main{display:grid;grid-template-columns:640px 640px;grid-template-rows:340px 340px;gap:0;height:680px}
section{border-right:1px solid var(--line);border-bottom:1px solid var(--line);padding:8px 10px;position:relative;overflow:hidden;background:var(--surface-1)}
section h2{font-size:12px;font-weight:600;color:var(--text-secondary);text-transform:uppercase;letter-spacing:.6px;margin-bottom:6px;display:flex;justify-content:space-between}
section h2 span{text-transform:none;letter-spacing:0}
#vastbox{height:302px;display:flex;align-items:center;justify-content:center;background:#111;border-radius:4px;overflow:hidden}
#vastimg{max-width:100%;max-height:100%;object-fit:contain;display:none}
.empty{color:var(--text-secondary)}
.gpu{border:1px solid var(--line);border-radius:6px;padding:8px 10px;margin-bottom:8px}
.gpu .top{display:flex;justify-content:space-between;margin-bottom:6px}
.gpu .name{font-weight:700}
.bar{height:16px;background:#262626;border-radius:4px;position:relative;overflow:hidden;margin:3px 0 6px}
.bar i{position:absolute;left:0;top:0;bottom:0;border-radius:4px;background:var(--series-1)}
.bar.mem i{background:var(--series-3)}
.bar em{position:absolute;right:6px;top:0;font-style:normal;font-size:12px;line-height:16px}
.kv{display:flex;gap:16px;color:var(--text-secondary)} .kv b{color:var(--text-primary);font-weight:600}
canvas{display:block}
.legend{display:flex;gap:14px;font-size:12px;color:var(--text-secondary);margin:-2px 0 2px}
.sw{display:inline-block;width:14px;height:3px;border-radius:2px;vertical-align:middle;margin-right:5px}
.ev{border:1px solid var(--line);border-radius:6px;padding:8px 10px;margin-bottom:8px}
.ev .top{display:flex;justify-content:space-between;align-items:baseline}
.ev .big{font-size:22px;font-weight:700}
.ev .bar{height:14px}
.ups{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12px;color:var(--text-secondary)} .ups b{color:var(--text-primary)}
.err0{color:var(--good)} .errN{color:var(--bad);font-weight:700}
#status{position:absolute;right:12px;bottom:6px;max-width:620px;text-align:right;font-size:11px;color:var(--text-secondary)}
.stale{color:var(--bad)!important;font-weight:700}
</style></head><body>
<header>
  <div class="title">SiteGate · Live Training Dashboard <small class="mono" id="tag"></small></div>
  <div id="corner" class="mono">
    <span><b>phase</b><span class="phase" id="phase">–</span></span>
    <span><b>~/evidence</b><span id="sha">–</span></span>
    <span><b>nonce</b><span id="nonce"></span></span>
    <span id="clock">----</span>
  </div>
</header>
<main>
  <section id="p1"><h2>1 · Vast.ai Instances <span id="vastage" class="mono"></span></h2>
    <div id="vastbox"><img id="vastimg" alt="Vast.ai instances"><div id="vastempty" class="empty">waiting for vast.png (vast_shot.mjs)…</div></div></section>
  <section id="p2"><h2>2 · nvidia-smi <span id="gpuage" class="mono"></span></h2><div id="gpus"></div></section>
  <section id="p3"><h2>3 · Training (train-log.csv · val-log.csv) <span id="trainmeta" class="mono"></span></h2>
    <div class="legend"><span><i class="sw" style="background:var(--series-1)"></i>train loss</span>
      <span><i class="sw" style="background:var(--series-2)"></i>val loss</span>
      <span style="margin-left:auto"><i class="sw" style="background:var(--series-3)"></i>val_metric (mAP50) · x = optimizer step</span></div>
    <canvas id="loss" width="620" height="186"></canvas>
    <canvas id="metric" width="620" height="104"></canvas></section>
  <section id="p4"><h2>4 · Eval progress (hidden set) <span id="evalmeta" class="mono"></span></h2><div id="evals"></div></section>
</main>
<div id="status" class="mono"></div>
<script>
const $ = (id) => document.getElementById(id);
let S = null, lastVast = null;
const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const fmt = (v, d = 3) => (v === null || v === undefined || Number.isNaN(v)) ? '–' : Number(v).toFixed(d);
const ago = (iso) => iso ? Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000)) : null;
function tick() { $('clock').textContent = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC'; }
setInterval(tick, 250); tick();

async function refresh() {
  try { S = await (await fetch('/api/state', { cache: 'no-store' })).json(); render(); }
  catch (e) { $('status').textContent = 'dashboard server unreachable: ' + e; $('status').className = 'mono stale'; }
}
setInterval(refresh, 1000); refresh();

function render() {
  $('nonce').textContent = S.nonce; $('tag').textContent = S.tag;
  $('phase').textContent = S.phase || '–';
  $('sha').textContent = S.sha || '–';
  const age = ago(S.last_ok);
  const stale = age === null || age > 15;
  $('status').className = 'mono' + (stale ? ' stale' : '');
  $('status').textContent = 'ssh ' + S.host + ' · poll ' + S.poll_ms / 1000 + ' s · last ok ' + (age === null ? 'never' : age + ' s ago') +
    (S.last_err && (!S.last_ok || S.last_err_at > S.last_ok) ? ' · ERROR: ' + S.last_err : '');
  renderVast(); renderGpus(age); renderCharts(); renderEval();
}

function renderVast() {
  if (!S.vast) { $('vastage').textContent = ''; return; }
  if (S.vast.mtime !== lastVast) {
    lastVast = S.vast.mtime; const img = $('vastimg');
    img.onload = () => { img.style.display = 'block'; $('vastempty').style.display = 'none'; };
    img.src = '/vast.png?t=' + encodeURIComponent(S.vast.mtime);
  }
  const a = ago(S.vast.mtime);
  $('vastage').textContent = 'shot ' + S.vast.mtime.slice(11, 19) + ' UTC (' + a + ' s ago)';
  $('vastage').className = 'mono' + (a > 180 ? ' stale' : '');
}

function renderGpus(age) {
  $('gpuage').textContent = (S.remote_utc ? 'remote ' + S.remote_utc.slice(11, 19) + ' UTC · ' : '') + (age === null ? '' : age + ' s ago');
  $('gpuage').className = 'mono' + (age === null || age > 15 ? ' stale' : '');
  const g = S.gpus || [];
  if (!g.length) { $('gpus').innerHTML = '<div class="empty">' + (S.gpu_err ? 'nvidia-smi error: ' + esc(S.gpu_err) : 'no GPU data yet') + '</div>'; return; }
  $('gpus').innerHTML = g.slice(0, 2).map((x) => {
    const mp = x.mem_total ? 100 * x.mem_used / x.mem_total : 0;
    return '<div class="gpu"><div class="top"><span class="name">GPU ' + x.index + ' · ' + esc(x.name) + '</span><span class="mono">…' + esc(x.uuid) + '</span></div>' +
      '<div>util</div><div class="bar"><i style="width:' + (x.util || 0) + '%"></i><em class="mono">' + fmt(x.util, 0) + ' %</em></div>' +
      '<div>memory</div><div class="bar mem"><i style="width:' + mp.toFixed(1) + '%"></i><em class="mono">' + fmt(x.mem_used, 0) + ' / ' + fmt(x.mem_total, 0) + ' MiB</em></div>' +
      '<div class="kv mono"><span>power <b>' + fmt(x.power, 0) + ' W</b></span><span>temp <b>' + fmt(x.temp, 0) + ' °C</b></span></div></div>';
  }).join('') + (g.length < 2 ? '<div class="empty stale">only ' + g.length + ' GPU visible</div>' : '') +
    (S.gpu_err ? '<div class="empty">' + esc(S.gpu_err) + '</div>' : '');
}

function esc(s) { return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function nice(lo, hi, n) {
  if (!(hi > lo)) { hi = lo + 1; }
  const span = hi - lo, step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step, t = [];
  for (let v = a; v <= b + step / 2; v += step) t.push(+v.toFixed(10));
  return { lo: a, hi: b, ticks: t };
}

// one chart = one y-axis (no dual axes); x = optimizer step shared by both canvases
function chart(cv, series, xr, opts) {
  const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, L = 46, R = 70, T = 18, B = opts.xlabels ? 22 : 8;
  ctx.clearRect(0, 0, W, H);
  const ys = series.flatMap((s) => s.pts.map((p) => p[1])).filter(Number.isFinite);
  if (!ys.length) { ctx.fillStyle = css('--text-secondary'); ctx.font = '12px system-ui'; ctx.fillText(opts.empty, L, T + 30); return; }
  const yr = opts.fixed || nice(Math.min(...ys, opts.floor ?? Infinity), Math.max(...ys), 4);
  const X = (x) => L + (W - L - R) * (x - xr.lo) / (xr.hi - xr.lo || 1);
  const Y = (y) => T + (H - T - B) * (1 - (y - yr.lo) / (yr.hi - yr.lo || 1));
  ctx.font = '11px ui-monospace,monospace'; ctx.lineWidth = 1;
  for (const t of yr.ticks) {
    ctx.strokeStyle = css('--grid'); ctx.beginPath(); ctx.moveTo(L, Y(t) + .5); ctx.lineTo(W - R, Y(t) + .5); ctx.stroke();
    ctx.fillStyle = css('--text-secondary'); ctx.textAlign = 'right'; ctx.fillText(String(t), L - 6, Y(t) + 4);
  }
  if (opts.xlabels) {
    ctx.textAlign = 'center';
    for (const t of xr.ticks) { if (t < xr.lo || t > xr.hi) continue; ctx.fillStyle = css('--text-secondary'); ctx.fillText(String(t), X(t), H - 6); }
  }
  ctx.fillStyle = css('--text-secondary'); ctx.textAlign = 'left'; ctx.fillText(opts.ylabel, 4, 11);
  const labels = [];
  for (const s of series) {
    const pts = s.pts.filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (!pts.length) continue;
    ctx.strokeStyle = s.color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1])))); ctx.stroke();
    if (s.dots) for (const p of pts) { ctx.fillStyle = css('--surface-1'); ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 5, 0, 7); ctx.fill();
      ctx.fillStyle = s.color; ctx.beginPath(); ctx.arc(X(p[0]), Y(p[1]), 4, 0, 7); ctx.fill(); }
    const last = pts[pts.length - 1]; labels.push({ y: Y(last[1]), x: X(last[0]), text: s.name + ' ' + fmt(last[1], s.d ?? 3), color: s.color });
  }
  labels.sort((a, b) => a.y - b.y);
  for (let i = 1; i < labels.length; i++) if (labels[i].y - labels[i - 1].y < 13) labels[i].y = labels[i - 1].y + 13;
  for (const l of labels) {
    ctx.fillStyle = l.color; ctx.fillRect(W - R + 4, l.y - 1, 6, 3);
    ctx.fillStyle = css('--text-primary'); ctx.textAlign = 'left'; ctx.font = '11px ui-monospace,monospace';
    ctx.fillText(l.text.split(' ').pop(), W - R + 13, l.y + 4);
  }
}

function renderCharts() {
  const tr = S.train || [], va = S.val || [];
  const xsAll = tr.map((r) => r[0]).concat(va.map((r) => r[0])).filter(Number.isFinite);
  const xr = nice(xsAll.length ? Math.min(...xsAll) : 0, xsAll.length ? Math.max(...xsAll) : 1, 8);
  chart($('loss'), [
    { name: 'train', color: css('--series-1'), pts: tr.map((r) => [r[0], r[2]]) },
    { name: 'val', color: css('--series-2'), pts: va.map((r) => [r[0], r[2]]), dots: true },
  ], xr, { ylabel: 'loss', empty: 'waiting for train-log.csv …', floor: 0 });
  chart($('metric'), [
    { name: 'mAP50', color: css('--series-3'), pts: va.map((r) => [r[0], r[3]]), dots: true },
  ], xr, { ylabel: 'val_metric', empty: 'waiting for val-log.csv …', fixed: { lo: 0, hi: 1, ticks: [0, 0.5, 1] }, xlabels: true });
  const tl = S.train_last, vl = va[va.length - 1];
  $('trainmeta').textContent = tl ? 'epoch ' + fmt(tl[1], 0) + ' · step ' + tl[0] + ' · ' + S.train_n + ' rows' + (vl ? ' · val ep ' + vl[1] + ' mAP50 ' + fmt(vl[3], 3) : '') : '';
}

function renderEval() {
  const total = S.total || 0, ev = S.eval || {};
  $('evalmeta').textContent = 'total ' + total + (S.manifest ? ' (manifest.csv)' : ' (EVAL_TOTAL)');
  $('evals').innerHTML = [['baseline', 'baseline_predictions.jsonl'], ['trained', 'predictions.jsonl']].map(([k, f]) => {
    const d = ev[k];
    if (!d || !d.exists) return '<div class="ev"><div class="top"><span><b>' + k + '</b> · ' + f + '</span><span class="empty">not started</span></div></div>';
    const pct = total ? Math.min(100, 100 * d.ids / total) : 0;
    const ups = Object.entries(d.upstream).sort().map(([u, n]) => '<span>' + esc(u) + ' <b>' + n + '</b></span>').join('');
    return '<div class="ev"><div class="top"><span><b>' + k + '</b> · ' + f + '</span><span class="big mono">' + d.ids + ' / ' + total + '</span></div>' +
      '<div class="bar"><i style="width:' + pct.toFixed(1) + '%;background:' + (k === 'baseline' ? 'var(--series-2)' : 'var(--series-1)') + '"></i><em class="mono">' + pct.toFixed(0) + ' %</em></div>' +
      '<div class="kv mono"><span>lines <b>' + d.lines + '</b></span><span class="' + (d.errors ? 'errN' : 'err0') + '">' + (d.errors ? '⚠ errors ' : '✓ errors ') + d.errors + '</span>' +
      (d.bad_json ? '<span class="errN">bad json ' + d.bad_json + '</span>' : '') + '<span>last ' + esc((d.last || '–').slice(11, 19)) + '</span></div>' +
      '<div style="margin-top:4px" class="ups mono">per upstream: ' + (ups || '–') + '</div></div>';
  }).join('');
}
</script></body></html>`;

server.listen(CFG.dashPort, '127.0.0.1', () => {
  log('dash', `Live Training Dashboard on http://127.0.0.1:${CFG.dashPort}/  (ssh ${CFG.sshUser}@${CFG.sshHost}:${CFG.sshPort}, poll ${POLL_MS} ms)`);
});
poll();
setInterval(poll, POLL_MS);
