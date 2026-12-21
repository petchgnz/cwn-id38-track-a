#!/usr/bin/env python3
"""C3 · Closed-loop load generator for SiteGate GPU serving (Problem 7 · Track A · hw-38a-6aagwb).

Runs ON the rented machine and always shoots at NGINX http://127.0.0.1:8080/v1/detect, so every
request carries an NGINX $request_id. Protocol (central README "การวัด Serving", fixed):

  * closed-loop users, think time 0: send -> wait for the answer -> send the next item at once
  * user u, request j (j = 0,1,... within the level) sends ORDER[(u + j) % len(ORDER)]
    where ORDER = hidden_eval ids sorted by sha256(f"{NONCE}:{id}")
  * levels N = 1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256, in order
  * each level: warm-up 10 s (not counted) + measured 60 s; a request that starts before
    level_start + 70 s is followed to its end (timeout 60 s)
  * stop after 2 consecutive levels fail the SLO (p95 latency_ms <= 500 ms AND error rate < 1 %)
    or after the last level
  * error = HTTP != 200 · timeout 60 s · connection failure · unreadable body
  * every request (warm-up and errors included) -> one line in results/serving/loadgen_raw.jsonl:
    tag request_id x_upstream status error config n run user item_id level_start t_start t_first t_end
    (request_id / x_upstream are copied from the X-Request-Id / X-Upstream response headers, null
    when no headers came back; t_end is null only when the request timed out)
  * the file is only ever appended; a level that is run again gets run = previous + 1

Usage (the cluster must already be up, e.g. `bash ai/serve/cluster.sh c1`):
  python ai/loadgen/loadgen.py --config c1
  python ai/loadgen/loadgen.py --config c3 --start-cluster          # runs `cluster.sh c3` first
  python ai/loadgen/loadgen.py --all                               # c1, c2, c3 incl. cluster switching
Afterwards: python ai/loadgen/summarize.py   (and ai/loadgen/failover.py for C4)
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import csv
import hashlib
import json
import multiprocessing as mp
import os
import re
import resource
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Callable

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import summarize as S  # noqa: E402  (shared hw_checker definitions)

DEFAULT_NONCE = "6aagwb3d9ukn"
DEFAULT_TAG = "hw-38a-6aagwb"
IMG_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".bmp")
CLUSTER_SH = HERE.parent / "serve" / "cluster.sh"
RE_CLEN = re.compile(rb"\r\ncontent-length:\s*(\d+)")
RE_HDR = {
    "request_id": re.compile(rb"\r\nx-request-id:[ \t]*([^\r\n]*)", re.I),
    "x_upstream": re.compile(rb"\r\nx-upstream:[ \t]*([^\r\n]*)", re.I),
}


def say(*a: Any) -> None:
    print(*a, flush=True)


def now_ms() -> int:
    return time.time_ns() // 1_000_000


# =============================================================================== inputs
def order_ids(ids: list[str], nonce: str) -> list[str]:
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def resolve_image(images_dir: Path, item_id: str, hint: str | None) -> Path:
    cands = [images_dir / hint] if hint else []
    cands.append(images_dir / item_id)
    for sub in (images_dir, images_dir / "images"):
        for ext in IMG_EXTS:
            cands += [sub / f"{item_id}{ext}", sub / f"{item_id}{ext.upper()}"]
    for c in cands:
        if c.is_file():
            return c
    sys.exit(f"[fatal] image for id={item_id!r} not found under {images_dir}")


def load_items(manifest: Path, images_dir: Path, nonce: str) -> list[tuple[str, Path]]:
    if not manifest.is_file():
        sys.exit(f"[fatal] manifest not found: {manifest}")
    found: dict[str, Path] = {}
    with open(manifest, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or "id" not in reader.fieldnames:
            sys.exit(f"[fatal] {manifest} has no 'id' column")
        for row in reader:
            item_id = (row.get("id") or "").strip()
            if not item_id:
                continue
            hint = (row.get("filename") or row.get("file") or row.get("path") or "").strip() or None
            found[item_id] = resolve_image(images_dir, item_id, hint)
    if not found:
        sys.exit(f"[fatal] {manifest} has 0 items")
    return [(i, found[i]) for i in order_ids(list(found), nonce)]


def load_api_key(cli_key: str | None, hw_root: Path) -> str:
    if cli_key:
        return cli_key.strip()
    if os.environ.get("AI_API_KEY", "").strip():
        return os.environ["AI_API_KEY"].strip()
    env_file = hw_root / "api_key.env"
    if env_file.is_file():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            if line.strip().startswith("AI_API_KEY="):
                val = line.split("=", 1)[1].strip().strip('"').strip("'")
                if val:
                    return val
    sys.exit(f"[fatal] AI_API_KEY not provided (--api-key, AI_API_KEY env or {env_file})")


def build_requests(items: list[tuple[str, Path]], host: str, port: int, path: str,
                   api_key: str, model: str) -> list[bytes]:
    """One ready-to-send HTTP/1.1 request per item (same JSON body as ai/eval/run_eval.py)."""
    reqs = []
    for _item_id, img in items:
        body = json.dumps({
            "image_b64": base64.b64encode(img.read_bytes()).decode("ascii"),
            "filename": img.name,
            "model": model,
        }).encode()
        head = (f"POST {path} HTTP/1.1\r\nHost: {host}:{port}\r\nAuthorization: Bearer {api_key}\r\n"
                f"Content-Type: application/json\r\nAccept: application/json\r\n"
                f"Content-Length: {len(body)}\r\n\r\n").encode()
        reqs.append(head + body)
    return reqs


# =============================================================================== simulated users
class Target:
    def __init__(self, host: str, port: int, reqs: list[bytes], item_ids: list[str], timeout_s: float):
        self.host, self.port, self.reqs, self.item_ids, self.timeout_s = host, port, reqs, item_ids, timeout_s


async def _exchange(reader: asyncio.StreamReader, writer: asyncio.StreamWriter, req: bytes,
                    first: list[int]) -> tuple[int, bytes, bytes, bool]:
    """Send one request, read the whole answer -> (status, head, body, server_closes)."""
    writer.write(req)
    await writer.drain()
    b0 = await reader.readexactly(1)
    first.append(now_ms())                                       # t_first: first byte of the answer
    head = b0 + await reader.readuntil(b"\r\n\r\n")
    status = int(head[9:12])
    low = head.lower()
    m = RE_CLEN.search(low)
    if m:
        body = await reader.readexactly(int(m.group(1)))
    elif b"transfer-encoding: chunked" in low:
        parts = []
        while True:
            size = int((await reader.readline()).split(b";")[0].strip() or b"0", 16)
            if size == 0:
                await reader.readuntil(b"\r\n")
                break
            parts.append(await reader.readexactly(size))
            await reader.readexactly(2)
        body = b"".join(parts)
    else:
        body = await reader.read()
        return status, head, body, True
    return status, head, body, b"connection: close" in low


def _hangup(writer: asyncio.StreamWriter | None) -> None:
    if writer is not None:
        try:
            writer.transport.abort()
        except Exception:
            pass


def _header(head: bytes, key: str) -> str | None:
    m = RE_HDR[key].search(head)
    if not m:
        return None
    v = m.group(1).decode("latin-1").strip()
    return v or None


async def user_loop(u: int, tgt: Target, start_ms: int, stop_ms: int, out: list[tuple]) -> None:
    """One closed-loop user. Starts requests while t_start < stop_ms; follows each to its end."""
    delay = start_ms - now_ms()
    if delay > 0:
        await asyncio.sleep(delay / 1000.0)
    reader = writer = None
    j = 0
    n_items = len(tgt.reqs)
    while True:
        t_start = now_ms()
        if t_start >= stop_ms:
            break
        idx = (u + j) % n_items
        j += 1
        first: list[int] = []
        status, head, body, err, t_end = 0, b"", b"", None, None
        try:
            async with asyncio.timeout(tgt.timeout_s):
                while True:
                    reused = writer is not None
                    if not reused:
                        reader, writer = await asyncio.open_connection(tgt.host, tgt.port)
                    try:
                        status, head, body, closes = await _exchange(reader, writer, tgt.reqs[idx], first)
                        break
                    except (ConnectionError, asyncio.IncompleteReadError) as exc:
                        _hangup(writer)
                        writer = None
                        # an idle keep-alive connection closed by NGINX before it read anything:
                        # NGINX never saw the request -> send it again on a fresh connection
                        if reused and not first and not getattr(exc, "partial", b""):
                            continue
                        raise
            t_end = now_ms()
            if closes:
                _hangup(writer)
                writer = None
            if status != 200:
                err = f"http_{status}"
            else:
                try:
                    doc = json.loads(body)
                    if not isinstance(doc, dict) or not isinstance(doc.get("answer"), dict):
                        err = "bad_body: no answer object"
                except ValueError:
                    err = "bad_body: invalid JSON"
        except TimeoutError:
            err = f"timeout_{int(tgt.timeout_s)}s"
            t_end = None                                         # the end never happened
        except (OSError, asyncio.IncompleteReadError, asyncio.LimitOverrunError, ValueError) as exc:
            err = f"{type(exc).__name__}: {exc}"[:200]
            t_end = now_ms()
        if err is not None:
            _hangup(writer)
            writer = None
        out.append((
            _header(head, "request_id") if head else None,
            _header(head, "x_upstream") if head else None,
            status, err, u, tgt.item_ids[idx], t_start, first[0] if first else None, t_end,
        ))
        if status == 0 and t_end is not None and t_end - t_start < 50:
            await asyncio.sleep(0.05)                            # NGINX itself unreachable: do not spin
    _hangup(writer)


def _worker_main(conn: Any, uids: list[int], tgt: Target, start_ms: int, stop_ms: int) -> None:
    out: list[tuple] = []
    try:
        async def main() -> None:
            await asyncio.gather(*(
                # users do not all fire in the same millisecond: spread over the first 0.5 s
                user_loop(u, tgt, start_ms + int(500 * ((u * 0.6180339887) % 1.0)), stop_ms, out)
                for u in uids))
        try:
            import uvloop  # type: ignore
            factory = uvloop.new_event_loop
        except ImportError:
            factory = None
        with asyncio.Runner(loop_factory=factory) as runner:
            runner.run(main())
        conn.send(out)
    except BaseException as exc:                                 # the parent must never wait forever
        conn.send(RuntimeError(f"worker failed: {type(exc).__name__}: {exc}"))
    finally:
        conn.close()


def run_users(tgt: Target, n: int, start_ms: int, stop_ms: int, procs: int,
              events: list[tuple[int, Callable[[], None]]] | None = None) -> list[tuple]:
    """Run n users split over worker processes; fire events (at_ms, fn) from the parent meanwhile."""
    ctx = mp.get_context("fork")
    procs = max(1, min(procs, n))
    jobs = []
    for w in range(procs):
        uids = list(range(w, n, procs))
        rd, wr = ctx.Pipe(duplex=False)
        p = ctx.Process(target=_worker_main, args=(wr, uids, tgt, start_ms, stop_ms), daemon=True)
        p.start()
        wr.close()
        jobs.append((p, rd))
    for at_ms, fn in sorted(events or [], key=lambda e: e[0]):
        delay = at_ms - now_ms()
        if delay > 0:
            time.sleep(delay / 1000.0)
        fn()
    recs: list[tuple] = []
    failures = []
    for p, rd in jobs:
        try:
            got = rd.recv()
        except EOFError:
            got = RuntimeError(f"worker pid={p.pid} died without result")
        if isinstance(got, BaseException):
            failures.append(str(got))
        else:
            recs.extend(got)
        p.join()
    if failures:
        raise RuntimeError("; ".join(failures))
    return recs


def to_rows(recs: list[tuple], *, tag: str, config: str, n: int, run: int, level_start_ms: int) -> list[dict]:
    rows = []
    for rid, xup, status, err, u, item_id, ts, tf, te in sorted(recs, key=lambda r: (r[6], r[4])):
        rows.append({
            "tag": tag,
            "request_id": rid,
            "x_upstream": xup,
            "status": status,
            "error": err,
            "config": config,
            "n": n,
            "run": run,
            "user": u,
            "item_id": item_id,
            "level_start": S.utc_ms_str(level_start_ms),
            "t_start": S.utc_ms_str(ts),
            "t_first": S.utc_ms_str(tf) if tf is not None else None,
            "t_end": S.utc_ms_str(te) if te is not None else None,
        })
    return rows


def append_rows(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", encoding="utf-8") as f:                 # append only: never truncate
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())


# =============================================================================== shared setup
def common_args(ap: argparse.ArgumentParser) -> None:
    hw_root = Path(os.environ.get("HW_ROOT", str(Path.home() / "hw"))).expanduser()
    ap.add_argument("--manifest", type=Path, default=hw_root / "hidden_eval" / "manifest.csv")
    ap.add_argument("--images-dir", type=Path, default=None, help="default: folder of the manifest")
    ap.add_argument("--out", type=Path, default=hw_root / "results" / "serving" / "loadgen_raw.jsonl")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8080)
    ap.add_argument("--path", default="/v1/detect")
    ap.add_argument("--model", default="trained", choices=("trained", "baseline"))
    ap.add_argument("--api-key", default=None, help="default: AI_API_KEY env or $HW_ROOT/api_key.env")
    ap.add_argument("--timeout", type=float, default=60.0, help="per request, seconds (spec: 60)")
    ap.add_argument("--procs", type=int, default=min(8, os.cpu_count() or 1), help="worker processes")
    ap.add_argument("--nonce", default=os.environ.get("NONCE", DEFAULT_NONCE).strip())
    ap.add_argument("--tag", default=os.environ.get("STUDENT_TAG", DEFAULT_TAG).strip())


def make_target(args: argparse.Namespace) -> Target:
    if not args.tag.startswith("hw-") or args.nonce[:6] not in args.tag:
        sys.exit(f"[fatal] tag={args.tag!r} does not match nonce={args.nonce!r}")
    hw_root = Path(os.environ.get("HW_ROOT", str(Path.home() / "hw"))).expanduser()
    manifest = args.manifest.expanduser().resolve()
    items = load_items(manifest, (args.images_dir or manifest.parent).expanduser().resolve(), args.nonce)
    key = load_api_key(args.api_key, hw_root)
    reqs = build_requests(items, args.host, args.port, args.path, key, args.model)
    try:                                                         # 256 users need > 256 sockets
        soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
        resource.setrlimit(resource.RLIMIT_NOFILE, (min(max(soft, 8192), hard), hard))
    except (ValueError, OSError):
        pass
    say(f"[loadgen] {args.tag} items={len(items)} ORDER[0..2]={[i for i, _ in items[:3]]} "
        f"-> http://{args.host}:{args.port}{args.path} model={args.model}")
    return Target(args.host, args.port, reqs, [i for i, _ in items], args.timeout)


def cluster(cmd: str) -> None:
    say(f"[loadgen] bash {CLUSTER_SH} {cmd}")
    subprocess.run(["bash", str(CLUSTER_SH), cmd], check=True)


# =============================================================================== capacity ladder
def run_config(tgt: Target, args: argparse.Namespace, config: str) -> dict[str, Any]:
    existing = S.load_records(args.out)
    fails_in_row = 0
    results = []
    for n in args.levels:
        run = S.next_run(existing, config, n)
        level_start = now_ms() + 300                             # time for the workers to fork
        stop = level_start + args.warmup_s * 1000 + args.measure_s * 1000
        say(f"[loadgen] {config} N={n} run={run} level_start={S.utc_ms_str(level_start)} "
            f"(warm-up {args.warmup_s}s + measure {args.measure_s}s)")
        recs = run_users(tgt, n, level_start, stop, args.procs)
        rows = to_rows(recs, tag=args.tag, config=config, n=n, run=run, level_start_ms=level_start)
        append_rows(args.out, rows)
        existing.extend(rows)
        st = S.level_stats(rows, level_start, args.warmup_s * 1000, args.measure_s * 1000)
        results.append({"n": n, "run": run, **st})
        say(f"[loadgen] {config} N={n} run={run} sent={len(rows)} counted={st['requests']} "
            f"errors={st['errors']} ({st['error_rate_pct']}%) p95={st['p95_ms']}ms "
            f"thr={st['throughput_rps']}rps -> {'PASS' if st['pass'] else 'FAIL'}")
        fails_in_row = 0 if st["pass"] else fails_in_row + 1
        if fails_in_row >= 2:
            say(f"[loadgen] {config}: 2 consecutive levels failed the SLO -> stop")
            break
        time.sleep(args.pause_s)
    cap = max((r["n"] for r in results if r["pass"] and r["run"] == 1), default=0)
    say(f"[loadgen] {config} done: capacity(first runs, this session)={cap}")
    return {"config": config, "levels": results}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--config", choices=S.CONFIGS, help="configuration currently served behind NGINX")
    g.add_argument("--all", action="store_true", help="c1, c2, c3 in order; implies --start-cluster")
    ap.add_argument("--start-cluster", action="store_true", help="run `cluster.sh <config>` before the ladder")
    ap.add_argument("--levels", type=lambda s: [int(x) for x in s.split(",")], default=list(S.LADDER),
                    help="comma list (default: the fixed protocol ladder)")
    ap.add_argument("--warmup-s", type=int, default=S.WARMUP_MS // 1000, help=argparse.SUPPRESS)
    ap.add_argument("--measure-s", type=int, default=S.MEASURE_MS // 1000, help=argparse.SUPPRESS)
    ap.add_argument("--pause-s", type=float, default=2.0, help="idle gap between levels")
    ap.add_argument("--no-summary", action="store_true", help="do not rewrite summary.json at the end")
    common_args(ap)
    args = ap.parse_args()
    if args.levels != list(S.LADDER) or args.warmup_s * 1000 != S.WARMUP_MS or args.measure_s * 1000 != S.MEASURE_MS:
        say("[loadgen] WARNING: non-protocol ladder/durations -> rehearsal only (do not submit)")

    tgt = make_target(args)
    configs = list(S.CONFIGS) if args.all else [args.config]
    for cfg in configs:
        if args.all or args.start_cluster:
            cluster(cfg)
        run_config(tgt, args, cfg)

    if not args.no_summary:
        out = args.out.with_name("summary.json")
        timeline_path = args.out.with_name("failover_timeline.json")
        timeline = json.loads(timeline_path.read_text()) if timeline_path.is_file() else None
        summary = S.build_summary(S.load_records(args.out), timeline, args.tag)
        out.write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        say(f"[loadgen] summary -> {out} capacities: "
            + " ".join(f"{c}={summary[c]['capacity']}" for c in S.CONFIGS))


if __name__ == "__main__":
    main()
