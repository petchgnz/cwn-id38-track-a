#!/usr/bin/env python3
"""C3/C4 · Recompute results/serving/summary.json from loadgen_raw.jsonl (hw_checker definitions).

SiteGate · Problem 7 · Track A · hw-38a-6aagwb · SLO: p95 latency_ms <= 500 ms AND error rate < 1 %.

Definitions (central README "การวัด Serving", computed from loadgen_raw.jsonl only):
  * latency_ms           = t_end - t_start (both UTC strings with millisecond precision)
  * counted request      = level_start + 10 s <= t_start < level_start + 70 s
                           (a request that starts inside the window but ends after it still counts)
  * error                = status != 200, or `error` is set, or no t_end (timeout / connection failure)
  * error_rate_pct       = counted errors / counted requests * 100
  * p95_ms               = nearest-rank on counted successful requests: xs[ceil(0.95 * len(xs)) - 1]
  * throughput_rps       = counted successful requests / 60
  * pass                 = p95_ms <= 500 and error_rate_pct < 1
  * capacity             = highest N whose FIRST run (run == 1) passes; 0 when none passes
  * failover             = errors by t_start in [0,30) · [30,40) · [40,90) s after t0; a request that
                           started before second 30 but had not finished when the upstream was stopped
                           (t_end > stop_utc or t_end null) is counted in [30,40). pass = errors_40_90 == 0

Usage:
  python ai/loadgen/summarize.py                       # ~/hw/results/serving/{loadgen_raw.jsonl,failover_timeline.json}
  python ai/loadgen/summarize.py --raw X --timeline Y --out Z
"""
from __future__ import annotations

import argparse
import gzip
import json
import math
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

DEFAULT_TAG = "hw-38a-6aagwb"
CONFIGS = ("c1", "c2", "c3")
LADDER = (1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256)
SLO = {"p95_latency_ms": 500, "error_rate_pct_lt": 1.0}
WARMUP_MS = 10_000
MEASURE_MS = 60_000
FAILOVER_MS = 90_000
FAILOVER_STOP_MS = 30_000
FAILOVER_SETTLE_MS = 40_000


# ----------------------------------------------------------------------------- time helpers
def utc_ms_str(ms: int) -> str:
    """Integer epoch milliseconds -> '2026-12-21T08:15:30.123Z'."""
    d = datetime.fromtimestamp(ms // 1000, timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S.") + f"{ms % 1000:03d}Z"


def parse_ms(value: Any) -> int | None:
    """UTC ISO-8601 string (ms precision) -> integer epoch milliseconds; None stays None."""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return int(round(value * 1000)) if value < 1e11 else int(value)
    s = str(value).strip()
    if s.endswith("Z"):
        s = s[:-1] + "+00:00"
    d = datetime.fromisoformat(s)
    if d.tzinfo is None:
        d = d.replace(tzinfo=timezone.utc)
    # exact integer arithmetic (no float rounding of the fraction)
    whole = int(d.replace(microsecond=0).timestamp())
    return whole * 1000 + d.microsecond // 1000


# ----------------------------------------------------------------------------- statistics
def nearest_rank(values: Iterable[float], q: float) -> float | None:
    """p(q) = xs[ceil(q * len(xs)) - 1] on ascending xs; None for an empty list."""
    xs = sorted(values)
    if not xs:
        return None
    k = math.ceil(q * len(xs)) - 1
    return xs[min(max(k, 0), len(xs) - 1)]


def is_error(rec: dict[str, Any]) -> bool:
    return rec.get("status") != 200 or rec.get("error") not in (None, "") or rec.get("t_end") is None


def latency_ms(rec: dict[str, Any]) -> int | None:
    t0, t1 = parse_ms(rec.get("t_start")), parse_ms(rec.get("t_end"))
    if t0 is None or t1 is None:
        return None
    return t1 - t0


def slo_pass(requests: int, errors: int, p95_ms: float | None) -> bool:
    # error_rate < 1 %  <=>  errors * 100 < requests  (exact integer comparison)
    return requests > 0 and p95_ms is not None and p95_ms <= SLO["p95_latency_ms"] and errors * 100 < requests


def level_stats(records: Iterable[dict[str, Any]], level_start_ms: int,
                warmup_ms: int = WARMUP_MS, measure_ms: int = MEASURE_MS) -> dict[str, Any]:
    """Statistics of one (config, n, run) level from its raw records (protocol: 10 s + 60 s;
    other durations only for rehearsals)."""
    lo, hi = level_start_ms + warmup_ms, level_start_ms + warmup_ms + measure_ms
    requests = errors = 0
    lats: list[int] = []
    for rec in records:
        ts = parse_ms(rec.get("t_start"))
        if ts is None or not (lo <= ts < hi):
            continue
        requests += 1
        if is_error(rec):
            errors += 1
        else:
            lat = latency_ms(rec)
            if lat is not None:
                lats.append(lat)
    p95 = nearest_rank(lats, 0.95)
    return {
        "requests": requests,
        "errors": errors,
        "successes": len(lats),
        "error_rate_pct": round(errors * 100.0 / requests, 4) if requests else None,
        "throughput_rps": round(len(lats) / (measure_ms / 1000.0), 4),
        "p95_ms": p95,
        "pass": slo_pass(requests, errors, p95),
    }


# ----------------------------------------------------------------------------- loading
def load_records(path: Path) -> list[dict[str, Any]]:
    """Read loadgen_raw.jsonl (or .jsonl.gz). Missing file -> []."""
    path = Path(path)
    if not path.is_file():
        gz = path.with_name(path.name + ".gz")
        if gz.is_file():
            path = gz
        else:
            return []
    opener = gzip.open if path.suffix == ".gz" else open
    out: list[dict[str, Any]] = []
    with opener(path, "rt", encoding="utf-8") as f:
        for lineno, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError as exc:
                print(f"[summarize] WARNING {path}:{lineno} unreadable line skipped: {exc}", file=sys.stderr)
    return out


def group_levels(records: Iterable[dict[str, Any]], config: str) -> dict[tuple[int, int], list[dict[str, Any]]]:
    groups: dict[tuple[int, int], list[dict[str, Any]]] = {}
    for rec in records:
        if rec.get("config") != config:
            continue
        groups.setdefault((int(rec["n"]), int(rec.get("run") or 1)), []).append(rec)
    return groups


def level_start_of(recs: list[dict[str, Any]]) -> int:
    starts = {parse_ms(r.get("level_start")) for r in recs} - {None}
    if not starts:
        raise ValueError("level without level_start")
    return min(starts)  # type: ignore[type-var]


def next_run(records: Iterable[dict[str, Any]], config: str, n: int) -> int:
    runs = [int(r.get("run") or 1) for r in records if r.get("config") == config and int(r.get("n", -1)) == n]
    return (max(runs) + 1) if runs else 1


# ----------------------------------------------------------------------------- per config
def summarize_config(records: list[dict[str, Any]], config: str) -> dict[str, Any]:
    levels = []
    for (n, run), recs in sorted(group_levels(records, config).items()):
        st = level_stats(recs, level_start_of(recs))
        levels.append({
            "n": n,
            "run": run,
            "level_start": utc_ms_str(level_start_of(recs)),
            "requests": st["requests"],
            "errors": st["errors"],
            "error_rate_pct": st["error_rate_pct"],
            "throughput_rps": st["throughput_rps"],
            "p95_ms": st["p95_ms"],
            "pass": st["pass"],
        })
    first = [lv for lv in levels if lv["run"] == 1]
    capacity = max((lv["n"] for lv in first if lv["pass"]), default=0)
    return {"capacity": capacity, "levels": levels}


def capacity_from_raw(records: list[dict[str, Any]], config: str = "c3") -> int:
    return summarize_config(records, config)["capacity"]


def failover_n_users(capacity_c3: int) -> int:
    return max(1, math.floor(capacity_c3 * 0.5))


# ----------------------------------------------------------------------------- failover
def failover_bins(recs: Iterable[dict[str, Any]], t0_ms: int, stop_ms: int | None) -> dict[str, int]:
    """Error counts by t_start offset; unfinished-at-stop requests started before 30 s move to [30,40)."""
    if stop_ms is None:
        stop_ms = t0_ms + FAILOVER_STOP_MS
    out = {"errors_0_30": 0, "errors_30_40": 0, "errors_40_90": 0}
    for rec in recs:
        ts = parse_ms(rec.get("t_start"))
        if ts is None or not is_error(rec):
            continue
        off = ts - t0_ms
        if off < 0 or off >= FAILOVER_MS:
            continue
        if off < FAILOVER_STOP_MS:
            te = parse_ms(rec.get("t_end"))
            unfinished_at_stop = te is None or te > stop_ms
            out["errors_30_40" if unfinished_at_stop else "errors_0_30"] += 1
        elif off < FAILOVER_SETTLE_MS:
            out["errors_30_40"] += 1
        else:
            out["errors_40_90"] += 1
    return out


def summarize_failover(records: list[dict[str, Any]], timeline: dict[str, Any] | None) -> dict[str, Any] | None:
    groups = group_levels(records, "failover")
    if not groups:
        return None
    chosen: tuple[int, int] | None = None
    t0_tl = parse_ms(timeline.get("t0_utc")) if timeline else None
    if t0_tl is not None:
        for key, recs in groups.items():
            if level_start_of(recs) == t0_tl:
                chosen = key
                break
        if chosen is None:
            print("[summarize] WARNING failover_timeline.t0_utc matches no failover run; using run 1", file=sys.stderr)
    stop_ms = parse_ms(timeline.get("stop_utc")) if (timeline and chosen is not None) else None
    if chosen is None:
        chosen = min(groups, key=lambda k: (k[1], k[0]))
    recs = groups[chosen]
    t0 = level_start_of(recs)
    bins = failover_bins(recs, t0, stop_ms)
    started = [r for r in recs if (parse_ms(r.get("t_start")) or 0) - t0 < FAILOVER_MS]
    return {
        "n_users": chosen[0],
        "run": chosen[1],
        "t0_utc": utc_ms_str(t0),
        "stop_utc": utc_ms_str(stop_ms) if stop_ms is not None else None,
        "requests": len(started),
        **bins,
        "pass": bins["errors_40_90"] == 0,
    }


# ----------------------------------------------------------------------------- summary
def build_summary(records: list[dict[str, Any]], timeline: dict[str, Any] | None, tag: str) -> dict[str, Any]:
    summary: dict[str, Any] = {
        "tag": tag,
        "track": "A",
        "slo": dict(SLO),
        "definitions": {
            "window": "t_start in [level_start+10s, level_start+70s)",
            "percentile": "nearest-rank xs[ceil(q*len)-1] on counted successful requests",
            "throughput_rps": "counted successful / 60",
            "capacity": "max n with run==1 and pass",
        },
    }
    for cfg in CONFIGS:
        summary[cfg] = summarize_config(records, cfg)
    fo = summarize_failover(records, timeline)
    if fo is not None:
        summary["failover"] = fo
    return summary


def main() -> None:
    hw_root = Path(os.environ.get("HW_ROOT", str(Path.home() / "hw"))).expanduser()
    serving = hw_root / "results" / "serving"
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--raw", type=Path, default=serving / "loadgen_raw.jsonl")
    ap.add_argument("--timeline", type=Path, default=serving / "failover_timeline.json")
    ap.add_argument("--out", type=Path, default=serving / "summary.json")
    ap.add_argument("--tag", default=os.environ.get("STUDENT_TAG", DEFAULT_TAG).strip())
    args = ap.parse_args()

    records = load_records(args.raw)
    if not records:
        sys.exit(f"[summarize] no records in {args.raw}")
    timeline = json.loads(args.timeline.read_text(encoding="utf-8")) if args.timeline.is_file() else None
    summary = build_summary(records, timeline, args.tag)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    tmp = args.out.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp.replace(args.out)

    for cfg in CONFIGS:
        s = summary[cfg]
        row = " ".join(
            f"N{lv['n']}{'' if lv['run'] == 1 else '#' + str(lv['run'])}={'P' if lv['pass'] else 'F'}"
            f"(p95={lv['p95_ms']},err={lv['error_rate_pct']}%,{lv['throughput_rps']}rps)"
            for lv in s["levels"]
        )
        print(f"[summarize] {cfg} capacity={s['capacity']} {row}")
    if "failover" in summary:
        fo = summary["failover"]
        print(f"[summarize] failover n={fo['n_users']} errors 0-30={fo['errors_0_30']} 30-40={fo['errors_30_40']} "
              f"40-90={fo['errors_40_90']} pass={fo['pass']}")
    print(f"[summarize] wrote {args.out}")


if __name__ == "__main__":
    main()
