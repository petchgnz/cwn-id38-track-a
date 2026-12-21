// Shared helpers for the SiteGate Live Training Dashboard + evidence tools (block B12).
// All machine-specific values come from env — nothing secret is stored in the repo.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const DASH_DIR = path.dirname(fileURLToPath(import.meta.url));
export const APP_DIR = path.resolve(DASH_DIR, '..');

// ---------------------------------------------------------------- env
export function env(name, def) {
  const v = process.env[name];
  return v === undefined || v === '' ? def : v;
}

export const CFG = {
  nonce: env('NONCE', ''),
  tag: env('STUDENT_TAG', 'hw-38a-6aagwb'),
  sshHost: env('SSH_HOST', ''),            // 'local' = run the probe on this machine (dry run / dev)
  sshPort: env('SSH_PORT', '22'),
  sshUser: env('SSH_USER', 'root'),
  sshKey: env('SSH_KEY', ''),
  remoteHw: env('REMOTE_HW', '~/hw'),
  remoteEvidence: env('REMOTE_EVIDENCE', '~/evidence'),
  nvidiaSmi: env('NVIDIA_SMI', '/usr/bin/nvidia-smi'),
  dashPort: Number(env('DASH_PORT', '8787')),
  dashUrl: env('DASH_URL', `http://127.0.0.1:${env('DASH_PORT', '8787')}/`),
  cacheDir: path.resolve(env('DASH_CACHE', path.join(DASH_DIR, '.cache'))),
  vastState: env('VAST_STATE', ''),
  vastInstanceId: env('VAST_INSTANCE_ID', ''),
};

export function requireNonce() {
  if (!/^[a-z0-9]{12}$/i.test(CFG.nonce)) {
    die('NONCE must be set in env (12 chars, e.g. export NONCE=xxxxxxxxxxxx)');
  }
  return CFG.nonce;
}

export function die(msg) {
  console.error(`[dashboard] ERROR: ${msg}`);
  process.exit(2);
}

export function log(tag, ...a) {
  console.log(`${new Date().toISOString()} [${tag}]`, ...a);
}

// ---------------------------------------------------------------- ssh
// One multiplexed master connection: each poll/scp reuses it (cheap enough for <=5 s polling).
const CONTROL_PATH = path.join(os.tmpdir(), `sitegate-ssh-${process.getuid?.() ?? 'u'}-%r@%h-%p`);

export function sshBaseArgs() {
  const a = [
    '-o', 'BatchMode=yes',
    '-o', 'ConnectTimeout=8',
    '-o', 'ServerAliveInterval=15',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ControlMaster=auto',
    '-o', `ControlPath=${CONTROL_PATH}`,
    '-o', 'ControlPersist=120',
  ];
  if (CFG.sshKey) a.push('-i', CFG.sshKey);
  return a;
}

export function requireSsh() {
  if (!CFG.sshHost) die('SSH_HOST must be set (SSH_PORT, SSH_USER, SSH_KEY optional) — or SSH_HOST=local for a dry run');
}

export const isLocal = () => CFG.sshHost === 'local';

/** Run a shell command on the rented machine (or locally when SSH_HOST=local). */
export function remoteExec(cmd, { input, timeoutMs = 15000 } = {}) {
  const [bin, args] = isLocal()
    ? ['bash', ['-c', cmd]]
    : ['ssh', [...sshBaseArgs(), '-p', CFG.sshPort, `${CFG.sshUser}@${CFG.sshHost}`, cmd]];
  return run(bin, args, { input, timeoutMs });
}

/** Copy a local file to a remote path (relative paths are relative to $HOME, like scp). */
export function scpTo(localFile, remotePath, { timeoutMs = 30000 } = {}) {
  if (isLocal()) {
    const dst = remotePath.startsWith('/') ? remotePath : path.join(os.homedir(), remotePath);
    return run('cp', [localFile, dst], { timeoutMs });
  }
  return run('scp', ['-q', ...sshBaseArgs(), '-P', CFG.sshPort, localFile,
    `${CFG.sshUser}@${CFG.sshHost}:${remotePath}`], { timeoutMs });
}

/** `~/x` -> `x` (scp / remote shells resolve relative paths from $HOME). */
export function homeRel(p) {
  return p.replace(/^~\/?/, '');
}

export function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

export function run(bin, args, { input, timeoutMs = 15000 } = {}) {
  return new Promise((resolve) => {
    const p = spawn(bin, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => { err += `\n[timeout ${timeoutMs}ms]`; p.kill('SIGKILL'); }, timeoutMs);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', (e) => { clearTimeout(t); resolve({ code: -1, out, err: String(e) }); });
    p.on('close', (code) => { clearTimeout(t); resolve({ code, out, err }); });
    if (input !== undefined) p.stdin.end(input); else p.stdin.end();
  });
}

// ---------------------------------------------------------------- storage state guard
/** VAST_STATE must exist and live OUTSIDE any git work tree / this app folder (never committed). */
export function requireVastState() {
  const p = CFG.vastState;
  if (!p) die('VAST_STATE must point to a Playwright storageState JSON kept outside the repository');
  const abs = path.resolve(p);
  if (!fs.existsSync(abs)) die(`VAST_STATE not found: ${abs}`);
  const real = fs.realpathSync(abs);
  const inside = (root) => {
    const rel = path.relative(root, real);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  if (inside(fs.realpathSync(APP_DIR)) || inside(fs.realpathSync(path.resolve(APP_DIR, '..')))) {
    die(`VAST_STATE (${real}) is inside the project folder — move it outside the repository`);
  }
  try {
    const top = execFileSync('git', ['-C', path.dirname(real), 'rev-parse', '--show-toplevel'],
      { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    if (top) die(`VAST_STATE (${real}) is inside git work tree ${top} — move it outside any repository`);
  } catch { /* not a git repo: good */ }
  return real;
}

// ---------------------------------------------------------------- playwright loader
export async function loadPlaywright() {
  const tries = ['playwright', 'playwright-core'];
  for (const m of tries) {
    try { return await import(m); } catch { /* next */ }
  }
  // Fallback: the copy bundled with a global @playwright/mcp install.
  const globals = [];
  try { globals.push(execFileSync('npm', ['root', '-g']).toString().trim()); } catch { /* ignore */ }
  globals.push('/usr/lib/node_modules', '/usr/local/lib/node_modules');
  for (const g of globals) {
    for (const base of [path.join(g, '@playwright/mcp'), g]) {
      try {
        const req = createRequire(path.join(base, 'package.json'));
        return req('playwright');
      } catch { /* next */ }
    }
  }
  die('Playwright not found — run `npm install` inside app/dashboard (then `npx playwright install chromium`)');
}

// ---------------------------------------------------------------- privacy blur
// Injected into every Vast.ai page BEFORE any screenshot / video frame:
//  * CSS blur on elements whose class/id/testid looks like email, balance/credit, API key, payment card
//  * a text scan (re-run on every DOM mutation) that blurs: email addresses, API-key-like tokens,
//    and money amounts that sit next to "balance"/"credit" labels or inside the header/nav/sidebar.
//    Per-instance prices ($/hr) and billing line items stay readable (needed as evidence).
export const BLUR_CSS = `
  [class*="email" i], [id*="email" i], [data-testid*="email" i], input[type="email"],
  [class*="balance" i], [id*="balance" i], [data-testid*="balance" i],
  [class*="credit" i]:not(table *), [id*="credit" i],
  [class*="api-key" i], [class*="apikey" i], [class*="api_key" i], [id*="apikey" i], [id*="api-key" i],
  [class*="avatar" i], [class*="account-name" i], [class*="username" i],
  [class*="card-number" i], [class*="payment-method" i], input[type="password"],
  .sg-blur { filter: blur(7px) !important; }
`;

export function blurInitScript(extraSelectors = '', extraRegex = '') {
  return `(() => {
  const CSS = ${JSON.stringify(BLUR_CSS)} + ${JSON.stringify(extraSelectors ? `${extraSelectors} { filter: blur(7px) !important; }` : '')};
  const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}/i;
  const KEY = /\\b(?:[a-f0-9]{40,}|[A-Za-z0-9_-]{32,}|github_pat_\\w+|sk-[\\w-]{16,})\\b/;
  const MONEY = /[-+]?\\$\\s?\\d[\\d,]*(?:\\.\\d+)?/;
  const LABEL = /\\b(balance|credit|credits|remaining|account|e-?mail|api\\s*key)\\b/i;
  const EXTRA = ${extraRegex ? `new RegExp(${JSON.stringify(extraRegex)}, 'i')` : 'null'};
  const CHROME = 'header, nav, aside, [class*="header" i], [class*="navbar" i], [class*="sidebar" i], [class*="topbar" i], [class*="appbar" i], [class*="toolbar" i], [class*="account" i], [class*="profile" i]';
  function addStyle() {
    if (document.getElementById('sg-blur-style')) return;
    const s = document.createElement('style'); s.id = 'sg-blur-style'; s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }
  function mark(el) { if (el && el.classList && !el.closest('#sg-overlay')) el.classList.add('sg-blur'); }
  function scan() {
    addStyle();
    if (!document.body) return;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue; const el = n.parentElement;
      if (!t || !el || !t.trim()) continue;
      if (EMAIL.test(t) || KEY.test(t) || (EXTRA && EXTRA.test(t))) { mark(el); continue; }
      if (LABEL.test(t)) {
        // label like "Balance" / "Credit": blur the label's container (label + value together)
        let box = el.parentElement && el.parentElement !== document.body ? el.parentElement : el;
        if ((box.innerText || '').length > 80) box = el;   // never blur a whole page section
        mark(box); continue;
      }
      if (MONEY.test(t) && !/\\/\\s*(hr|h|hour)/i.test(t) && el.closest(CHROME)) mark(el);
    }
    document.querySelectorAll('input').forEach((i) => {
      if (EMAIL.test(i.value || '') || KEY.test(i.value || '')) mark(i);
    });
  }
  let pending = false;
  const kick = () => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; scan(); }); };
  new MutationObserver(kick).observe(document, { childList: true, subtree: true, characterData: true });
  document.addEventListener('DOMContentLoaded', scan);
  window.__sgBlurScan = scan;
})();`;
}

/** Corner overlay (UTC clock with seconds + nonce + tag) for recorded videos / screenshots. */
export function overlayInitScript(nonce, tag, title = '') {
  return `(() => {
  function mount() {
    if (!document.body || document.getElementById('sg-overlay')) return;
    const d = document.createElement('div'); d.id = 'sg-overlay';
    d.style.cssText = 'position:fixed;top:8px;right:8px;z-index:2147483647;background:rgba(0,0,0,.82);color:#efefef;' +
      'font:600 15px/1.35 ui-monospace,Menlo,Consolas,monospace;padding:6px 10px;border-radius:6px;pointer-events:none;' +
      'border:1px solid #338ced;text-align:right;white-space:pre';
    document.body.appendChild(d);
    const tick = () => {
      const t = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
      d.textContent = t + '\\nnonce ' + ${JSON.stringify(nonce)} + ' · ' + ${JSON.stringify(tag)} + (${JSON.stringify(title)} ? '\\n' + ${JSON.stringify(title)} : '');
    };
    tick(); setInterval(tick, 200);
  }
  new MutationObserver(mount).observe(document, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', mount);
})();`;
}

/** Highlight + scroll to the element that shows the machine tag / instance id (if present). */
export async function focusText(page, texts) {
  for (const t of texts.filter(Boolean)) {
    try {
      for (const loc of await page.getByText(t, { exact: false }).all()) {
        if (await loc.evaluate((el) => !!el.closest('#sg-overlay'))) continue;   // our own corner overlay
        await loc.scrollIntoViewIfNeeded({ timeout: 3000 });
        await loc.evaluate((el) => { (el.closest('tr,[role="row"],li,div') || el).style.outline = '3px solid #338ced'; });
        return t;
      }
    } catch { /* try next */ }
  }
  return null;
}

export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
