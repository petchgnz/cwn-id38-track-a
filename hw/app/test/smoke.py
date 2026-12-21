#!/usr/bin/env python3
"""SiteGate mock-mode smoke test · V1–V17 (DESIGN.md §7 ส่วนที่ 5 · TEST-DATA.md).

Run from anywhere after `cp .env.example .env && docker compose up -d --build`:

    python3 test/smoke.py                 # V1–V16 then V17 (BUG_MODE=1 → rebuild web → restore)
    python3 test/smoke.py --only V9 V10   # selected sections
    python3 test/smoke.py --skip V16 V17  # skip sections that stop containers / rebuild

Needs: python3 + requests + Pillow, docker compose (for psql seed, stop mock-ai-1, BUG_MODE rebuild).
Writes test/smoke-results.json. Exit code 0 only when every check passes.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
from typing import Callable

import requests

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures"))
import make_fixtures as fx  # noqa: E402

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = os.environ.get("SG_BASE", "http://127.0.0.1:3430")
TEST_KEY = os.environ.get("TEST_KEY", "hw-test-key")
PASSWORD = "Hw-test-pass"
NGINX_LOG = os.path.join(APP_DIR, "logs", "nginx_access.log")
TAG = "hw-38a-6aagwb"
FINAL = {"OK", "WARN", "ALERT", "INVALID", "ERROR"}

RESULTS: list[dict] = []
CURRENT = {"section": "-"}


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------

def check(name: str, ok: bool, detail: object = "") -> bool:
    RESULTS.append({"section": CURRENT["section"], "check": name, "ok": bool(ok), "detail": str(detail)[:400]})
    mark = "PASS" if ok else "FAIL"
    print(f"  [{mark}] {name}" + (f"  — {detail}" if detail != "" and not ok else (f"  ({detail})" if detail != "" else "")))
    return bool(ok)


def compose(*args: str, check_rc: bool = True, timeout: int = 900) -> str:
    r = subprocess.run(["docker", "compose", *args], cwd=APP_DIR, capture_output=True, text=True, timeout=timeout)
    if check_rc and r.returncode != 0:
        raise RuntimeError(f"docker compose {' '.join(args)} failed: {r.stderr[-800:]}")
    return r.stdout


def psql(sql: str) -> str:
    return compose("exec", "-T", "db", "psql", "-U", "sitegate", "-d", "sitegate", "-v", "ON_ERROR_STOP=1", "-At", "-c", sql).strip()


def reset() -> None:
    r = requests.post(f"{BASE}/api/test/reset", headers={"X-Test-Key": TEST_KEY}, timeout=30)
    assert r.status_code == 200 and r.json().get("ok") is True, f"reset failed {r.status_code} {r.text}"


def pause(paused: bool) -> dict:
    r = requests.post(f"{BASE}/api/test/dispatcher", headers={"X-Test-Key": TEST_KEY}, json={"paused": paused}, timeout=30)
    assert r.status_code == 200, r.text
    return r.json()


def login(user: str, password: str = PASSWORD) -> requests.Session:
    s = requests.Session()
    r = s.post(f"{BASE}/api/auth/login", json={"username": user, "password": password}, timeout=30)
    assert r.status_code == 200, f"login {user}: {r.status_code} {r.text}"
    return s


def submit(sess: requests.Session, files: list[tuple[str, bytes]], urgent: bool = False) -> requests.Response:
    parts = []
    for name, data in files:
        mime = "image/png" if name.endswith(".png") else ("image/gif" if name.endswith(".gif") else "image/jpeg")
        parts.append(("files", (name, data, mime)))
    data = {"urgent": "true" if urgent else "false"}
    if not parts:  # empty multipart: send only the flag
        return sess.post(f"{BASE}/api/submit", files={"urgent": (None, data["urgent"])}, timeout=120)
    return sess.post(f"{BASE}/api/submit", files=parts, data=data, timeout=120)


def items(sess: requests.Session) -> list[dict]:
    r = sess.get(f"{BASE}/api/items", timeout=30)
    assert r.status_code == 200, r.text
    return r.json()["items"]


def n_items() -> int:
    return int(psql("SELECT count(*) FROM items"))


def wait_final(sess: requests.Session, expected_count: int, timeout: float = 60) -> tuple[list[dict], float]:
    t0 = time.time()
    while True:
        its = items(sess)
        if len(its) >= expected_count and all(i["status"] in FINAL for i in its):
            return its, time.time() - t0
        if time.time() - t0 > timeout:
            return its, time.time() - t0
        time.sleep(0.25)


def by_name(its: list[dict]) -> dict[str, dict]:
    return {i["filename"]: i for i in its}


def jpgs(names: list[str]) -> list[tuple[str, bytes]]:
    return [(n, fx.jpeg()) for n in names]


def get_page(sess: requests.Session | None, path: str) -> requests.Response:
    return (sess or requests).get(f"{BASE}{path}", allow_redirects=False, timeout=30)


def denied(r: requests.Response) -> bool:
    loc = r.headers.get("location", "")
    return r.status_code == 403 or (r.status_code in (302, 303, 307, 308) and loc.rstrip("/").endswith("/login"))


def log_size() -> int:
    try:
        return os.path.getsize(NGINX_LOG)
    except OSError:
        return 0


def log_lines_since(offset: int) -> list[str]:
    with open(NGINX_LOG, "rb") as f:
        f.seek(offset)
        return f.read().decode("utf-8", "replace").splitlines()


def seed_report(cases: list[tuple[str, str, int]]) -> None:
    """Insert final items for today (Asia/Bangkok) — TEST-DATA §5 seed SQL. cases = [(unit, status, n)]."""
    for unit, status, n in cases:
        if n <= 0:
            continue
        psql(
            f"""WITH b AS (INSERT INTO batches (unit_code, submitted_by, urgent, item_count)
                         SELECT '{unit}', id, false, {n} FROM users WHERE username = 'staff1' RETURNING id)
               INSERT INTO items (batch_id, unit_code, original_filename, mime_type, size_bytes, storage_path,
                                  status, original_status, attempts, finished_at)
               SELECT b.id, '{unit}', 'seed_{status.lower()}_' || g || '.jpg', 'image/jpeg', 1, '/dev/null',
                      '{status}', '{status}', 1, now()
                 FROM b, generate_series(1, {n}) g"""
        )


def report(sess: requests.Session) -> dict[str, dict]:
    r = sess.get(f"{BASE}/api/report", timeout=30)
    assert r.status_code == 200, r.text
    return {row["unit"]: row for row in r.json()["rows"]}


def report_page_rows(sess: requests.Session) -> dict[str, dict]:
    html = get_page(sess, "/report").text
    out = {}
    for m in re.finditer(r"<tr[^>]*data-testid=\"report-row\"[^>]*>", html):
        tag = m.group(0)
        attrs = dict(re.findall(r'(data-[\w-]+)="([^"]*)"', tag))
        out[attrs.get("data-unit", "?")] = attrs
    return out


def wait_health(timeout: float = 600) -> float:
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            r = requests.get(f"{BASE}/api/health", timeout=5)
            if r.status_code == 200 and r.json().get("status") == "ok":
                return time.time() - t0
        except requests.RequestException:
            pass
        time.sleep(1)
    return -1


# ---------------------------------------------------------------------------
# sections
# ---------------------------------------------------------------------------

def v1() -> None:
    r = requests.get(f"{BASE}/api/health", timeout=10)
    check("GET /api/health → 200 {status: ok}", r.status_code == 200 and r.json() == {"status": "ok"}, r.text)
    for u, role in (("staff1", "staff"), ("staff2", "staff"), ("reviewer1", "reviewer"), ("admin1", "admin")):
        rr = requests.post(f"{BASE}/api/auth/login", json={"username": u, "password": PASSWORD}, timeout=10)
        cookie = rr.headers.get("set-cookie", "")
        ok = rr.status_code == 200 and rr.json()["user"]["role"] == role and "httponly" in cookie.lower() and "samesite=lax" in cookie.lower()
        check(f"login {u} → 200 role={role} (HttpOnly · SameSite=Lax)", ok, f"{rr.status_code} {cookie[:80]}")
    for u, p in (("staff1", "wrong-pass"), ("nobody", PASSWORD)):
        rr = requests.post(f"{BASE}/api/auth/login", json={"username": u, "password": p}, timeout=10)
        check(f"login {u}/{p} → 401", rr.status_code == 401, rr.status_code)
    # login page testids + build-stamp on every page
    html = get_page(None, "/login").text
    check("/login has login-username/password/submit + build-stamp",
          all(f'data-testid="{t}"' in html for t in ("login-username", "login-password", "login-submit", "build-stamp")) and TAG in html)
    pages = {"staff1": ["/submit", "/results"], "reviewer1": ["/results", "/report"], "admin1": ["/telemetry"]}
    need = {"/submit": ["submit-files", "submit-urgent", "submit-send"], "/results": [], "/report": ["report-date", "report-row", "report-export-csv"],
            "/telemetry": ["telemetry-pending", "upstream-row"]}
    for u, ps in pages.items():
        s = login(u)
        for p in ps:
            h = get_page(s, p)
            ok = h.status_code == 200 and 'data-testid="build-stamp"' in h.text and TAG in h.text and "AI_MODE=" in h.text \
                and all(f'data-testid="{t}"' in h.text for t in need[p])
            check(f"{u} {p} → 200 with testids + build-stamp", ok, h.status_code)
    s = login("staff1")
    h = get_page(s, "/submit").text
    check('submit-files is <input type=file multiple accept="image/jpeg,image/png">',
          re.search(r'<input[^>]*data-testid="submit-files"[^>]*>', h) is not None
          and 'multiple' in re.search(r'<input[^>]*data-testid="submit-files"[^>]*>', h).group(0)
          and 'accept="image/jpeg,image/png"' in h)
    reset()
    r = submit(s, jpgs(["gate.jpg"]))
    its, dt = wait_final(s, 1, 30)
    it = by_name(its).get("gate.jpg", {})
    check("gate.jpg → OK (mock default p3_nh0_nm0_nv0)", it.get("status") == "OK" and it.get("p") == 3, it)
    check("data-request-id 32 hex · data-upstream present", bool(re.fullmatch(r"[0-9a-f]{32}", it.get("request_id") or "")) and bool(it.get("upstream")), it)


def v2_v6() -> None:
    reset()
    s = login("staff1")
    r = submit(s, jpgs([n for n, _ in fx.R_CASES]))
    check(f"submit {len(fx.R_CASES)} rule files → 201", r.status_code == 201, r.text[:200])
    its, dt = wait_final(s, len(fx.R_CASES), 60)
    m = by_name(its)
    groups = {"V2 R1": ["p5_nh0_nm0_nv0.jpg", "p5_nh1_nm0_nv0.jpg", "p5_nh2_nm0_nv0.jpg"],
              "V3 R2": ["p5_nh0_nm0_nv0_r2.jpg", "p5_nh0_nm1_nv0.jpg", "p5_nh0_nm2_nv0.jpg", "p5_nh0_nm3_nv0.jpg"],
              "V4 R3": ["p4_nh0_nm0_nv1.jpg", "p4_nh0_nm0_nv2.jpg", "p4_nh0_nm0_nv3.jpg",
                        "p5_nh0_nm0_nv2.jpg", "p5_nh0_nm0_nv3.jpg", "p2_nh0_nm0_nv1.jpg", "p1_nh0_nm0_nv1.jpg"],
              "V5 R4": ["p0_nh0_nm0_nv0.jpg", "p1_nh0_nm0_nv0.jpg", "p2_nh0_nm0_nv0.jpg", "p15_nh0_nm0_nv0.jpg",
                        "p16_nh0_nm0_nv0.jpg", "p17_nh0_nm0_nv0.jpg", "p0_nh0_nm0_nv1.jpg"],
              "V6 G7": ["p16_nh1_nm0_nv0.jpg", "p5_nh0_nm1_nv3.jpg", "p5_nh0_nm1_nv1.jpg", "p20_nh3_nm3_nv3.jpg"],
              "TC-MOCK-1": ["gate.jpg"]}
    exp = dict(fx.R_CASES)
    for g, names in groups.items():
        for n in names:
            got = m.get(n, {})
            check(f"{g}: {n} → {exp[n]}", got.get("status") == exp[n] and got.get("original_status") == exp[n],
                  f"got {got.get('status')} P{got.get('p')} NH{got.get('nh')} NM{got.get('nm')} NV{got.get('nv')}")


def v7() -> None:
    reset()
    s = login("staff1")
    for n in (0, 1, 2, 29, 30, 31):
        before = n_items()
        r = submit(s, jpgs([f"p3_nh0_nm0_nv0_g1_{i:02d}.jpg" for i in range(1, n + 1)]))
        added = n_items() - before
        if n in (0, 31):
            check(f"G1 batch {n} → 400 + 0 rows", r.status_code == 400 and added == 0 and r.json().get("error"), f"{r.status_code} added={added}")
        else:
            check(f"G1 batch {n} → 201 + {n} rows", r.status_code == 201 and added == n, f"{r.status_code} added={added}")
    cases = [
        ("5,242,879 B JPEG", [("p3_nh0_nm0_nv0_5mb_m1.jpg", fx.sized_jpeg(fx.MB5 - 1))], True),
        ("5,242,880 B JPEG", [("p3_nh0_nm0_nv0_5mb.jpg", fx.sized_jpeg(fx.MB5))], True),
        ("5,242,881 B JPEG", [("p3_nh0_nm0_nv0_5mb_p1.jpg", fx.sized_jpeg(fx.MB5 + 1))], False),
        ("real PNG", [("p3_nh0_nm0_nv0_png.png", fx.png())], True),
        ("text file named .jpg + 2 good JPEGs", [("p3_nh0_nm0_nv0_a.jpg", fx.jpeg()), ("p3_nh0_nm0_nv0_fake.jpg", fx.FAKE), ("p3_nh0_nm0_nv0_b.jpg", fx.jpeg())], False),
        ("GIF", [("p3_nh0_nm0_nv0.gif", fx.gif())], False),
    ]
    for label, files, accept in cases:
        before = n_items()
        r = submit(s, files)
        added = n_items() - before
        if accept:
            check(f"G2 {label} → 201", r.status_code == 201 and added == len(files), f"{r.status_code} added={added}")
        else:
            check(f"G2 {label} → 400 + 0 rows", r.status_code == 400 and added == 0, f"{r.status_code} added={added}")
    its, _ = wait_final(s, n_items(), 60)
    check("accepted 5 MB/PNG items reach OK", all(i["status"] == "OK" for i in its), {i["filename"]: i["status"] for i in its if i["status"] != "OK"})


def v8(bug: bool = False) -> dict:
    reset()
    s = login("staff1")
    out = {}
    for n in (4, 5, 6):
        before = n_items()
        r = submit(s, jpgs([f"p3_nh0_nm0_nv0_u{i}.jpg" for i in range(1, n + 1)]), urgent=True)
        added = n_items() - before
        out[n] = (r.status_code, added)
        if bug:
            continue
        if n <= 5:
            urg = [i["urgent"] for i in items(s)][:n]
            check(f"G3 urgent {n} → 201 + {n} rows urgent=true", r.status_code == 201 and added == n and all(urg), f"{r.status_code} added={added}")
        else:
            check("G3 urgent 6 → 400 + 0 rows", r.status_code == 400 and added == 0, f"{r.status_code} added={added}")
    if bug:
        return out
    before = n_items()
    r = submit(s, jpgs([f"p3_nh0_nm0_nv0_u{i}.jpg" for i in range(1, 7)]), urgent=False)
    urg = [i["urgent"] for i in items(s)][:6]
    check("normal 6 (unticked) → 201 urgent=false", r.status_code == 201 and n_items() - before == 6 and not any(urg))
    html = get_page(s, "/results").text
    check("/results rows carry data-urgent true/false", 'data-urgent="true"' in html and 'data-urgent="false"' in html)
    return out


def v9() -> None:
    reset()
    s = login("staff1")
    check("pause → {paused: true}", pause(True) == {"paused": True})
    r1 = submit(s, jpgs([f"p3_nh0_nm0_nv0_n{i:02d}.jpg" for i in range(1, 11)]))
    r2 = submit(s, jpgs([f"p3_nh0_nm0_nv0_u{i:02d}.jpg" for i in range(1, 6)]), urgent=True)
    r3 = submit(s, jpgs([f"p3_nh0_nm0_nv0_u{i:02d}.jpg" for i in range(6, 11)]), urgent=True)
    time.sleep(0.6)
    its = items(s)
    check("while paused nothing is picked (seq empty, QUEUED)", all(i["seq"] is None and i["status"] == "QUEUED" for i in its) and len(its) == 20,
          [r1.status_code, r2.status_code, r3.status_code])
    check("resume → {paused: false}", pause(False) == {"paused": False})
    its, dt = wait_final(s, 20, 60)
    order = [i["filename"].replace("p3_nh0_nm0_nv0_", "").replace(".jpg", "") for i in sorted(its, key=lambda x: x["seq"] or 999)]
    expected = ["u01", "u02", "u03", "u04", "n01", "u05", "u06", "u07", "u08", "n02", "u09", "u10"] + [f"n{i:02d}" for i in range(3, 11)]
    check("G4 data-seq order 1–20 = u01-04 n01 u05-08 n02 u09-10 n03-10", order == expected, " ".join(order))
    check("seq contiguous 1..20", sorted(i["seq"] for i in its) == list(range(1, 21)))
    # no normal waiting → unlimited urgent run
    reset()
    pause(True)
    submit(s, jpgs([f"p3_nh0_nm0_nv0_x{i}.jpg" for i in range(1, 6)]), urgent=True)
    submit(s, jpgs([f"p3_nh0_nm0_nv0_y{i}.jpg" for i in range(1, 4)]), urgent=True)
    pause(False)
    its, _ = wait_final(s, 8, 30)
    check("G4 no normal waiting: seq 1–8 all urgent", sorted(i["seq"] for i in its) == list(range(1, 9)) and all(i["urgent"] for i in its))


def v10() -> None:
    reset()
    s = login("staff1")
    off = log_size()
    r = submit(s, jpgs(["p3_nh0_nm0_nv0_ok.jpg", "p3_nh0_nm0_nv0_fail2.jpg", "p3_nh0_nm0_nv0_poison.jpg"]))
    its, dt = wait_final(s, 3, 60)
    m = by_name(its)
    ok, f2, po = m.get("p3_nh0_nm0_nv0_ok.jpg", {}), m.get("p3_nh0_nm0_nv0_fail2.jpg", {}), m.get("p3_nh0_nm0_nv0_poison.jpg", {})
    check("G5 ok → OK attempts=1", ok.get("status") == "OK" and ok.get("attempts") == 1, ok)
    check("G5 fail2 → OK attempts=3", f2.get("status") == "OK" and f2.get("attempts") == 3, f2)
    check("G5 poison → ERROR attempts=3", po.get("status") == "ERROR" and po.get("original_status") == "ERROR" and po.get("attempts") == 3, po)
    rows = psql(f"SELECT attempt_no, http_status, x_request_id FROM attempts WHERE item_id = '{po.get('id')}' ORDER BY attempt_no").splitlines()
    check("poison has exactly 3 attempt rows (1,2,3 · HTTP 500)", [r.split("|")[:2] for r in rows] == [["1", "500"], ["2", "500"], ["3", "500"]], rows)
    time.sleep(0.5)
    lines = log_lines_since(off)
    rids = [r.split("|")[2] for r in rows]
    hits = [l for l in lines if l.split("|")[0] in rids]
    check("nginx_access.log has 3 lines for poison (status 500, ends with tag)", len(hits) == 3 and all(l.split("|")[5] == "500" and l.endswith(TAG) for l in hits), hits)
    r = submit(s, jpgs(["p3_nh0_nm0_nv0_poison.jpg"]))
    its, _ = wait_final(s, 4, 60)
    check("poison can be resubmitted as a new item", r.status_code == 201 and len([i for i in its if i["filename"] == "p3_nh0_nm0_nv0_poison.jpg"]) == 2)


def v11() -> None:
    reset()
    s1, s2, adm = login("staff1"), login("staff2"), login("admin1")
    pause(True)
    codes = []
    for s in (s1, s1, s1, s2, s2, s2):
        codes.append(submit(s, jpgs([f"p3_nh0_nm0_nv0_q{i:02d}.jpg" for i in range(30)])).status_code)
    check("6 × 30 normal (= 180) → 201", codes == [201] * 6, codes)
    r = submit(s1, jpgs([f"p3_nh0_nm0_nv0_q{i:02d}.jpg" for i in range(19)]))
    check("P+n = 199 → 201", r.status_code == 201, r.status_code)
    r = submit(s2, jpgs(["p3_nh0_nm0_nv0_q200.jpg"]))
    check("P+n = 200 → 201", r.status_code == 201, r.status_code)
    for n, ra in ((1, 60), (8, 60), (9, 120), (16, 120), (17, 180)):
        before = n_items()
        r = submit(s1, jpgs([f"p3_nh0_nm0_nv0_z{i:02d}.jpg" for i in range(n)]))
        check(f"P+n = {200 + n} → 429 Retry-After {ra} + 0 rows",
              r.status_code == 429 and r.headers.get("Retry-After") == str(ra) and n_items() == before and r.json().get("error"),
              f"{r.status_code} RA={r.headers.get('Retry-After')}")
    t = adm.get(f"{BASE}/api/telemetry", timeout=10).json()
    html = get_page(adm, "/telemetry").text
    mm = re.search(r'data-testid="telemetry-pending"[^>]*>(\d+)<', html)
    check("telemetry-pending = 200 (API and page)", t["pending"] == 200 and mm is not None and mm.group(1) == "200", f"{t['pending']} {mm and mm.group(1)}")
    r = submit(s1, jpgs([f"p3_nh0_nm0_nv0_uq{i}.jpg" for i in range(5)]), urgent=True)
    check("urgent 5 while P_queue = 200 → 201", r.status_code == 201, r.status_code)
    pause(False)
    its, dt = wait_final(s1, 0, 1)
    t0 = time.time()
    while time.time() - t0 < 90:
        if int(psql("SELECT count(*) FROM items WHERE status NOT IN ('OK','WARN','ALERT','INVALID','ERROR')")) == 0:
            break
        time.sleep(1)
    check("205 queued items drain after resume", psql("SELECT count(*) FILTER (WHERE status='OK') || '/' || count(*) FROM items") == "205/205", f"{time.time() - t0:.1f}s")


def v12() -> None:
    reset()
    s1, rv, adm = login("staff1"), login("reviewer1"), login("admin1")
    submit(s1, jpgs(["p5_nh0_nm1_nv0.jpg", "p5_nh0_nm1_nv0_b.jpg"]))
    its, _ = wait_final(s1, 2, 30)
    m = by_name(its)
    a, b = m["p5_nh0_nm1_nv0.jpg"], m["p5_nh0_nm1_nv0_b.jpg"]
    check("setup: both items WARN", a["status"] == "WARN" and b["status"] == "WARN")

    def ov(sess, item, reason, status="OK"):
        return sess.post(f"{BASE}/api/items/{item['id']}/override", json={"status": status, "reason": reason}, timeout=10)

    for reason, label in (("123456789", "9"), ("ผ่าน", "4")):
        r = ov(rv, a, reason)
        cur = by_name(items(rv))["p5_nh0_nm1_nv0.jpg"]
        check(f"G8 reason {label} chars → 400, status still WARN", r.status_code == 400 and cur["status"] == "WARN" and r.json().get("error"), r.status_code)
    r = ov(rv, a, "  1234567890  ")
    cur = by_name(items(rv))["p5_nh0_nm1_nv0.jpg"]
    check("G8 reason 10 (after trim) → 200 status OK original WARN", r.status_code == 200 and cur["status"] == "OK" and cur["original_status"] == "WARN", (r.status_code, cur["status"], cur["original_status"]))
    r = ov(rv, b, "คนยืนไกลมากๆ")
    cur = by_name(items(rv))["p5_nh0_nm1_nv0_b.jpg"]
    check("G8 reason 'คนยืนไกลมากๆ' → 200 status OK original WARN", r.status_code == 200 and cur["status"] == "OK" and cur["original_status"] == "WARN", r.status_code)
    rows = psql("SELECT o.status_before || '>' || o.status_after || '|' || u.username || '|' || (o.edited_at IS NOT NULL) FROM overrides o JOIN users u ON u.id = o.edited_by ORDER BY o.edited_at")
    check("overrides rows: 2 × WARN>OK by reviewer1 with time", rows.splitlines() == ["WARN>OK|reviewer1|true"] * 2, rows)
    for name, sess in (("staff1", s1), ("admin1", adm)):
        r = ov(sess, a, "1234567890 reason")
        check(f"G8 {name} override API → 403", r.status_code == 403, r.status_code)
    check("staff1 /results has no override-open", 'data-testid="override-open"' not in get_page(s1, "/results").text)
    h = get_page(rv, "/results").text
    check("reviewer1 /results has override-open + dialog testids",
          all(f'data-testid="{t}"' in h for t in ("override-open", "override-status", "override-reason", "override-submit")))


def v13() -> None:
    rv = login("reviewer1")
    for ok, warn, rate, alert in ((899, 101, "89.9", "red"), (900, 100, "90.0", "none"), (901, 99, "90.1", "none"),
                                  (1799, 201, "90.0", "none"), (2, 1, "66.7", "red")):
        reset()
        seed_report([("U1", "OK", ok), ("U1", "WARN", warn)])
        row = report(rv)["U1"]
        prow = report_page_rows(rv).get("U1", {})
        check(f"G9/G10 seed OK={ok} WARN={warn} → {rate} {alert} (API + report-row)",
              row["ok_rate"] == rate and row["alert_level"] == alert and prow.get("data-ok-rate") == rate and prow.get("data-alert") == alert,
              f"api={row['ok_rate']}/{row['alert_level']} page={prow.get('data-ok-rate')}/{prow.get('data-alert')}")
    reset()
    seed_report([("U1", "INVALID", 1), ("U1", "ERROR", 1)])
    row = report(rv)["U1"]
    check("G9 only INVALID+ERROR → NA none total=2", row["ok_rate"] == "NA" and row["alert_level"] == "none" and row["total"] == 2, row)
    # through the UI flow
    reset()
    s1 = login("staff1")
    names = [f"p3_nh0_nm0_nv0_r{i}.jpg" for i in range(1, 10)] + ["p5_nh0_nm1_nv0_r.jpg", "p0_nh0_nm0_nv0_r.jpg", "p3_nh0_nm0_nv0_poison_r.jpg"]
    submit(s1, jpgs(names))
    its, _ = wait_final(s1, 12, 60)
    row = report(rv)["U1"]
    check("UI flow: total=12 · 9 OK/1 WARN/1 INVALID/1 ERROR → 90.0 none",
          (row["total"], row["ok"], row["warn"], row["invalid"], row["error"], row["ok_rate"], row["alert_level"]) == (12, 9, 1, 1, 1, "90.0", "none"), row)
    target = by_name(items(rv))["p3_nh0_nm0_nv0_r1.jpg"]
    r = rv.post(f"{BASE}/api/items/{target['id']}/override", json={"status": "ALERT", "reason": "พบคนไม่ใส่หมวกในภาพ"}, timeout=10)
    row = report(rv)["U1"]
    check("after reviewer OK→ALERT: 80.0 red, total still 12", r.status_code == 200 and row["ok_rate"] == "80.0" and row["alert_level"] == "red" and row["total"] == 12, row)
    prow = report_page_rows(rv)["U1"]
    check("report-row data-* match API", prow.get("data-ok-rate") == "80.0" and prow.get("data-alert") == "red" and prow.get("data-total") == "12"
          and prow.get("data-n-ok") == "8" and prow.get("data-n-alert") == "1" and prow.get("data-n-error") == "1", prow)
    c = rv.get(f"{BASE}/api/report/csv", timeout=10)
    lines = c.text.strip().splitlines()
    u1 = next((l for l in lines if ",U1," in l), "")
    f = u1.split(",")
    check("G11 CSV header", lines and lines[0] == "date,unit,total,ok,warn,alert,invalid,error,ok_rate", lines[:1])
    check("G11 CSV U1 row = report-row", f[2:] == [prow["data-total"], prow["data-n-ok"], prow["data-n-warn"], prow["data-n-alert"],
                                                prow["data-n-invalid"], prow["data-n-error"], prow["data-ok-rate"]], u1)
    check("G11 CSV served as attachment", "attachment" in c.headers.get("content-disposition", "") and "text/csv" in c.headers.get("content-type", ""))


def v14() -> None:
    reset()
    s1, s2, rv, adm = login("staff1"), login("staff2"), login("reviewer1"), login("admin1")
    submit(s1, jpgs(["p3_nh0_nm0_nv0_s1.jpg"]))
    submit(s2, jpgs(["p3_nh0_nm0_nv0_s2.jpg"]))
    wait_final(rv, 2, 30)
    check("staff2 /api/items only U2", [i["unit"] for i in items(s2)] == ["U2"])
    check("staff1 /api/items only U1", [i["unit"] for i in items(s1)] == ["U1"])
    h2 = get_page(s2, "/results").text
    check("staff2 /results rows only data-unit=U2", 'data-unit="U2"' in h2 and 'data-unit="U1"' not in h2)
    check("reviewer1 sees U1 + U2", sorted(i["unit"] for i in items(rv)) == ["U1", "U2"])
    for name, sess in (("staff1", s1), ("staff2", s2)):
        for p in ("/report", "/telemetry"):
            r = get_page(sess, p)
            check(f"{name} {p} → /login or 403", denied(r), f"{r.status_code} {r.headers.get('location')}")
        for api in ("/api/report", "/api/telemetry", "/api/report/csv"):
            check(f"{name} GET {api} → 403", sess.get(f"{BASE}{api}", timeout=10).status_code == 403)
    check("reviewer1 /report → 200", get_page(rv, "/report").status_code == 200)
    check("reviewer1 /telemetry → /login or 403", denied(get_page(rv, "/telemetry")))
    check("reviewer1 POST /api/submit → 403", submit(rv, jpgs(["x.jpg"])).status_code == 403)
    check("admin1 /telemetry → 200", get_page(adm, "/telemetry").status_code == 200)
    for p in ("/submit", "/results", "/report"):
        r = get_page(adm, p)
        check(f"admin1 {p} → /login or 403", denied(r), f"{r.status_code} {r.headers.get('location')}")
    before = n_items()
    check("admin1 POST /api/submit → 403 (0 rows)", submit(adm, jpgs(["x.jpg"])).status_code == 403 and n_items() == before)
    check("admin1 GET /api/items → 403", adm.get(f"{BASE}/api/items", timeout=10).status_code == 403)
    anon = requests.Session()
    check("anonymous /results → /login", denied(get_page(anon, "/results")))
    check("anonymous GET /api/items → 401", anon.get(f"{BASE}/api/items", timeout=10).status_code == 401)
    check("anonymous POST /api/submit → 401", submit(anon, jpgs(["x.jpg"])).status_code == 401)
    check("test API without X-Test-Key → 403", requests.post(f"{BASE}/api/test/reset", timeout=10).status_code == 403)


def v15() -> None:
    reset()
    s1, adm = login("staff1"), login("admin1")
    off = log_size()
    t0 = time.time()
    r = submit(s1, jpgs([f"p3_nh0_nm0_nv0_lb{i:02d}.jpg" for i in range(1, 31)]))
    its, dt = wait_final(s1, 30, 60)
    dt = time.time() - t0
    check("30 items all final within 60 s (NFR-04)", r.status_code == 201 and len(its) == 30 and all(i["status"] == "OK" for i in its) and dt <= 60, f"{dt:.2f}s")
    t = adm.get(f"{BASE}/api/telemetry", timeout=10).json()
    ups = t["upstreams"]
    check("telemetry: 2 upstream rows, data-count > 0 both", len(ups) == 2 and all(u["count"] > 0 for u in ups), [(u["upstream"], u["count"], u["state"]) for u in ups])
    html = get_page(adm, "/telemetry").text
    rows = re.findall(r'<tr[^>]*data-testid="upstream-row"[^>]*>', html)
    counts = [int(re.search(r'data-count="(\d+)"', x).group(1)) for x in rows]
    check("/telemetry page: 2 upstream-row with data-count > 0", len(rows) == 2 and all(c > 0 for c in counts), counts)
    upstream_vals = {u["upstream"] for u in ups}
    seen = {i["upstream"] for i in its}
    check("data-upstream of rows ⊆ upstream-row data-upstream (X-Upstream values)", seen <= upstream_vals, (seen, upstream_vals))
    time.sleep(0.5)
    addrs = set()
    for l in log_lines_since(off):
        p = l.split("|")
        if len(p) >= 9 and p[7] == "/v1/detect":
            addrs.update(a.strip() for a in p[2].split(","))
    check("logs/nginx_access.log has 2 upstream addresses", len(addrs) >= 2, addrs)


def v16() -> None:
    reset()
    s1, adm = login("staff1"), login("admin1")
    compose("stop", "mock-ai-1")
    try:
        time.sleep(10)
        r = submit(s1, jpgs([f"p3_nh0_nm0_nv0_fo{i:02d}.jpg" for i in range(1, 21)]))
        its, dt = wait_final(s1, 20, 90)
        sts = [i["status"] for i in its]
        check("mock-ai-1 stopped: 20 items all OK, no ERROR", r.status_code == 201 and len(its) == 20 and all(x == "OK" for x in sts), f"{dt:.1f}s {sts.count('ERROR')} ERROR")
        t = adm.get(f"{BASE}/api/telemetry", timeout=10).json()
        down = [u for u in t["upstreams"] if u["upstream"].endswith(":8201")]
        check("upstream-row of mock-ai-1 (:8201) data-state=down", len(down) == 1 and down[0]["state"] == "down", t["upstreams"])
        html = get_page(adm, "/telemetry").text
        check("/telemetry page shows :8201 down", re.search(r'data-upstream="[^"]*:8201"[^>]*data-state="down"', html) is not None)
    finally:
        compose("start", "mock-ai-1")
        compose("restart", "nginx")  # nginx resolves upstream names at start; pick up mock-ai-1's (possibly new) IP
        time.sleep(2)


def v17() -> None:
    env_path = os.path.join(APP_DIR, ".env")
    orig = open(env_path).read()
    try:
        open(env_path, "w").write(re.sub(r"(?m)^BUG_MODE=.*$", "BUG_MODE=1", orig))
        compose("up", "-d", "--build", "web")
        check("web healthy again with BUG_MODE=1", wait_health(600) >= 0)
        reset()
        s = login("staff1")
        names = ["p5_nh0_nm1_nv0.jpg", "p5_nh0_nm2_nv0.jpg", "p5_nh0_nm3_nv0.jpg", "p4_nh0_nm0_nv1.jpg", "p4_nh0_nm0_nv2.jpg", "p4_nh0_nm0_nv3.jpg", "gate.jpg", "p5_nh1_nm0_nv0.jpg", "p16_nh0_nm0_nv0.jpg"]
        submit(s, jpgs(names))
        its, _ = wait_final(s, len(names), 60)
        m = {k: v["status"] for k, v in by_name(its).items()}
        check("BUG-01 R2: p5_nh0_nm2_nv0 → WARN (should be ALERT) · nm1 WARN · nm3 ALERT unchanged",
              m["p5_nh0_nm2_nv0.jpg"] == "WARN" and m["p5_nh0_nm1_nv0.jpg"] == "WARN" and m["p5_nh0_nm3_nv0.jpg"] == "ALERT", m)
        check("BUG-02 R3: p4_nh0_nm0_nv2 → ALERT (should be WARN) · nv1 WARN · nv3 ALERT unchanged",
              m["p4_nh0_nm0_nv2.jpg"] == "ALERT" and m["p4_nh0_nm0_nv1.jpg"] == "WARN" and m["p4_nh0_nm0_nv3.jpg"] == "ALERT", m)
        check("R1/R4/default still correct under BUG_MODE=1", m["gate.jpg"] == "OK" and m["p5_nh1_nm0_nv0.jpg"] == "ALERT" and m["p16_nh0_nm0_nv0.jpg"] == "INVALID", m)
        out = v8(bug=True)
        check("BUG-03 G3: urgent 6 → 201 + 6 rows (should be 400) · 4/5 still 201", out[6] == (201, 6) and out[4][0] == 201 and out[5][0] == 201, out)
        s = login("staff1")
        r = submit(s, jpgs([f"p3_nh0_nm0_nv0_u{i}.jpg" for i in range(1, 8)]), urgent=True)
        check("BUG-03 G3: urgent 7 still → 400", r.status_code == 400, r.status_code)
        html = requests.get(f"{BASE}/login", timeout=10).text.lower()
        check("no BUG_MODE hint on pages", "bug" not in html)
    finally:
        open(env_path, "w").write(orig)
        compose("up", "-d", "--build", "web")
        ok = wait_health(600) >= 0
        reset()
        s = login("staff1")
        submit(s, jpgs(["p5_nh0_nm2_nv0.jpg", "p4_nh0_nm0_nv2.jpg"]))
        its, _ = wait_final(s, 2, 30)
        m = {k: v["status"] for k, v in by_name(its).items()}
        r = submit(s, jpgs([f"p3_nh0_nm0_nv0_u{i}.jpg" for i in range(1, 7)]), urgent=True)
        check("restored BUG_MODE=0: nm2 ALERT · nv2 WARN · urgent 6 → 400",
              ok and m.get("p5_nh0_nm2_nv0.jpg") == "ALERT" and m.get("p4_nh0_nm0_nv2.jpg") == "WARN" and r.status_code == 400, (m, r.status_code))


SECTIONS: dict[str, Callable[[], object]] = {
    "V1": v1, "V2-V6": v2_v6, "V7": v7, "V8": v8, "V9": v9, "V10": v10, "V11": v11, "V12": v12,
    "V13": v13, "V14": v14, "V15": v15, "V16": v16, "V17": v17,
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", default=None)
    ap.add_argument("--skip", nargs="*", default=[])
    ap.add_argument("--out", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "smoke-results.json"))
    a = ap.parse_args()
    t_all = time.time()
    hs = wait_health(600)
    print(f"health ready after {hs:.1f}s" if hs >= 0 else "health NOT ready")
    for key, fn in SECTIONS.items():
        if a.only and key not in a.only:
            continue
        if key in a.skip:
            continue
        CURRENT["section"] = key
        print(f"== {key}")
        t0 = time.time()
        try:
            fn()
        except Exception as e:  # noqa: BLE001
            check(f"{key} raised", False, repr(e))
        print(f"   ({time.time() - t0:.1f}s)")
    try:
        reset()
    except Exception:  # noqa: BLE001
        pass
    passed = sum(r["ok"] for r in RESULTS)
    total = len(RESULTS)
    summary = {}
    for r in RESULTS:
        s = summary.setdefault(r["section"], [0, 0])
        s[0] += r["ok"]
        s[1] += 1
    print("\n== summary")
    for k, (p, t) in summary.items():
        print(f"  {k:6} {p}/{t} {'PASS' if p == t else 'FAIL'}")
    print(f"  total  {passed}/{total} in {time.time() - t_all:.0f}s")
    with open(a.out, "w") as f:
        json.dump({"passed": passed, "total": total, "sections": summary, "checks": RESULTS,
                   "finished_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}, f, ensure_ascii=False, indent=1)
    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
