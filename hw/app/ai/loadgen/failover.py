#!/usr/bin/env python3
"""C4 · Failover test on configuration c3 (Problem 7 · Track A · hw-38a-6aagwb).

Protocol (central README "Failover"):
  * N_f = max(1, floor(capacity_c3 * 0.5)) closed-loop users (capacity recomputed from loadgen_raw.jsonl
    with the hw_checker definitions in summarize.py, or --users to override)
  * 90 s of shooting, no warm-up; second 0 = start of shooting (= level_start = t0_utc)
  * at second 30 run `ai/serve/cluster.sh stop-gpu1` (SIGKILL of every :82xx process, NGINX untouched)
    and do not bring it back before second 90
  * every request -> loadgen_raw.jsonl with config="failover", n=N_f
  * writes results/serving/failover_timeline.json:
      tag · t0_utc · stop_utc · restart_utc · stopped_upstreams · n_users
  * pass = no error among requests that start in [40, 90) s

Usage (c3 must be running: `bash ai/serve/cluster.sh c3`):
  python ai/loadgen/failover.py                 # N_f from c3 capacity, restart c3 after the 90 s
  python ai/loadgen/failover.py --no-restart
"""
from __future__ import annotations

import argparse
import json
import os
import shlex
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import loadgen as L  # noqa: E402
import summarize as S  # noqa: E402


def read_state(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            if "=" in line:
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"')
    return out


def main() -> None:
    hw_root = Path(os.environ.get("HW_ROOT", str(Path.home() / "hw"))).expanduser()
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--users", type=int, default=None, help="override N_f (default from c3 capacity)")
    ap.add_argument("--duration-s", type=int, default=S.FAILOVER_MS // 1000, help=argparse.SUPPRESS)
    ap.add_argument("--stop-at-s", type=float, default=S.FAILOVER_STOP_MS / 1000, help=argparse.SUPPRESS)
    ap.add_argument("--stop-cmd", default=f"bash {L.CLUSTER_SH} stop-gpu1",
                    help="command that stops every GPU 1 process")
    ap.add_argument("--restart-cmd", default=f"bash {L.CLUSTER_SH} c3",
                    help="command run after the 90 s to bring the full cluster back")
    ap.add_argument("--no-restart", action="store_true")
    ap.add_argument("--state-file", type=Path, default=hw_root / "serve" / "cluster.state",
                    help="cluster.sh state file (STOP_GPU1_UTC / STOPPED_UPSTREAMS)")
    ap.add_argument("--timeline", type=Path, default=None, help="default: next to --out")
    ap.add_argument("--force", action="store_true", help="allow another failover run (run = previous + 1)")
    L.common_args(ap)
    args = ap.parse_args()
    timeline_path = args.timeline or args.out.with_name("failover_timeline.json")

    existing = S.load_records(args.out)
    if args.users is not None:
        n_f = max(1, args.users)
        say_src = "--users"
    else:
        cap = S.capacity_from_raw(existing, "c3")
        if not any(r.get("config") == "c3" for r in existing):
            sys.exit(f"[fatal] no c3 levels in {args.out}: run loadgen.py --config c3 first (or pass --users)")
        n_f = S.failover_n_users(cap)
        say_src = f"capacity_c3={cap}"
    run = S.next_run(existing, "failover", n_f)
    if any(r.get("config") == "failover" for r in existing) and not args.force:
        sys.exit("[fatal] a failover run already exists in loadgen_raw.jsonl (use --force to record another run)")
    if (args.duration_s * 1000, args.stop_at_s * 1000) != (S.FAILOVER_MS, S.FAILOVER_STOP_MS):
        L.say("[failover] WARNING: non-protocol durations -> rehearsal only (do not submit)")

    tgt = L.make_target(args)
    state_before = read_state(args.state_file)
    if state_before.get("MODE") not in (None, "c3"):
        sys.exit(f"[fatal] cluster mode is {state_before.get('MODE')!r}, failover needs c3")

    t0 = L.now_ms() + 300
    stop_at = t0 + int(args.stop_at_s * 1000)
    end = t0 + args.duration_s * 1000
    event: dict[str, object] = {}

    def stop_gpu1() -> None:
        event["called_ms"] = L.now_ms()
        L.say(f"[failover] t+{(event['called_ms'] - t0) / 1000:.3f}s: {args.stop_cmd}")
        cp = subprocess.run(shlex.split(args.stop_cmd), capture_output=True, text=True)
        event["rc"] = cp.returncode
        sys.stdout.write(cp.stdout)
        sys.stderr.write(cp.stderr)

    L.say(f"[failover] N_f={n_f} ({say_src}) run={run} t0={S.utc_ms_str(t0)} "
          f"stop at +{args.stop_at_s:.0f}s, total {args.duration_s}s")
    recs = L.run_users(tgt, n_f, t0, end, args.procs, events=[(stop_at, stop_gpu1)])
    rows = L.to_rows(recs, tag=args.tag, config="failover", n=n_f, run=run, level_start_ms=t0)
    L.append_rows(args.out, rows)

    # stop time: what cluster.sh recorded right before its SIGKILL, else when we called it
    state = read_state(args.state_file)
    stop_state = S.parse_ms(state.get("STOP_GPU1_UTC"))
    fresh = stop_state is not None and stop_state >= t0 and event.get("rc") == 0  # ignore an older run's line
    stop_utc = state["STOP_GPU1_UTC"] if fresh else S.utc_ms_str(int(event.get("called_ms", stop_at)))
    stopped = (state.get("STOPPED_UPSTREAMS", "").split() if fresh else []) \
        or [f"127.0.0.1:{p}" for p in (8201, 8202, 8203, 8204)]
    if event.get("rc", 1) != 0:
        L.say(f"[failover] WARNING stop command exit code {event.get('rc')}")

    restart_utc = None
    if not args.no_restart:
        time.sleep(1.0)
        restart_utc = S.utc_ms_str(L.now_ms())
        L.say(f"[failover] restart: {args.restart_cmd}")
        rc = subprocess.run(shlex.split(args.restart_cmd)).returncode
        if rc != 0:
            L.say(f"[failover] WARNING restart exit code {rc}")

    timeline = {
        "tag": args.tag,
        "t0_utc": S.utc_ms_str(t0),
        "stop_utc": stop_utc,
        "restart_utc": restart_utc,
        "stopped_upstreams": stopped,
        "n_users": n_f,
        "run": run,
        "duration_s": args.duration_s,
        "stop_at_s": round((S.parse_ms(stop_utc) - t0) / 1000.0, 3),
        "stop_cmd": args.stop_cmd,
    }
    timeline_path.parent.mkdir(parents=True, exist_ok=True)
    timeline_path.write_text(json.dumps(timeline, indent=2) + "\n", encoding="utf-8")

    fo = S.failover_bins(rows, t0, S.parse_ms(stop_utc))
    L.say(f"[failover] sent={len(rows)} errors 0-30={fo['errors_0_30']} 30-40={fo['errors_30_40']} "
          f"40-90={fo['errors_40_90']} -> {'PASS' if fo['errors_40_90'] == 0 else 'FAIL'} "
          f"(stop at +{timeline['stop_at_s']}s; allowed 28-32 s)")
    L.say(f"[failover] timeline -> {timeline_path}")

    summary = S.build_summary(S.load_records(args.out), timeline, args.tag)
    out = args.out.with_name("summary.json")
    out.write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    L.say(f"[failover] summary -> {out}")


if __name__ == "__main__":
    main()
