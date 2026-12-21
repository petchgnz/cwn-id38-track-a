#!/usr/bin/env python3
"""Unit tests for ai/loadgen/summarize.py (hw_checker definitions). Run:
    python -m unittest discover -s ai/loadgen/tests -v      (or: python -m pytest ai/loadgen/tests)
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import summarize as S  # noqa: E402

BASE = S.parse_ms("2026-12-21T08:00:00.000Z")


def rec(config, n, off_ms, lat_ms, *, run=1, status=200, error=None, level_start=BASE, user=0, t_end=True):
    ts = level_start + off_ms
    return {
        "tag": "hw-38a-6aagwb", "request_id": f"r{config}{n}{run}{off_ms}{user}", "x_upstream": "127.0.0.1:8101",
        "status": status, "error": error, "config": config, "n": n, "run": run, "user": user,
        "item_id": "img1", "level_start": S.utc_ms_str(level_start), "t_start": S.utc_ms_str(ts),
        "t_first": S.utc_ms_str(ts + 1) if t_end else None,
        "t_end": S.utc_ms_str(ts + lat_ms) if t_end else None,
    }


class TimeAndPercentile(unittest.TestCase):
    def test_parse_roundtrip(self):
        self.assertEqual(S.utc_ms_str(S.parse_ms("2026-12-21T08:15:30.123Z")), "2026-12-21T08:15:30.123Z")
        self.assertEqual(S.parse_ms("2026-12-21T08:15:30.123+00:00") - S.parse_ms("2026-12-21T08:15:30Z"), 123)
        self.assertIsNone(S.parse_ms(None))

    def test_nearest_rank_readme_example(self):
        xs = list(range(1, 21))                                 # 20 values -> p95 = 19th, p5 = 1st
        self.assertEqual(S.nearest_rank(xs, 0.95), 19)
        self.assertEqual(S.nearest_rank(xs, 0.05), 1)
        self.assertEqual(S.nearest_rank([7], 0.95), 7)
        self.assertIsNone(S.nearest_rank([], 0.95))
        self.assertEqual(S.nearest_rank(list(range(100, 0, -1)), 0.95), 95)   # sorts first

    def test_is_error(self):
        self.assertFalse(S.is_error(rec("c1", 1, 0, 10)))
        self.assertTrue(S.is_error(rec("c1", 1, 0, 10, status=502, error="http_502")))
        self.assertTrue(S.is_error(rec("c1", 1, 0, 10, status=0, error="ConnectionRefusedError")))
        self.assertTrue(S.is_error(rec("c1", 1, 0, 10, status=0, error="timeout_60s", t_end=False)))


class LevelWindow(unittest.TestCase):
    def test_window_bounds_and_late_end(self):
        rs = [
            rec("c1", 1, 9_999, 50),            # warm-up -> excluded
            rec("c1", 1, 10_000, 100),          # first counted ms
            rec("c1", 1, 69_999, 900),          # last counted ms, ends after window -> still counted
            rec("c1", 1, 70_000, 10),           # excluded
        ]
        st = S.level_stats(rs, BASE)
        self.assertEqual(st["requests"], 2)
        self.assertEqual(st["successes"], 2)
        self.assertEqual(st["p95_ms"], 900)
        self.assertAlmostEqual(st["throughput_rps"], round(2 / 60, 4))

    def test_errors_excluded_from_percentile_but_counted_in_rate(self):
        rs = [rec("c2", 4, 10_000 + i * 10, 100) for i in range(99)]
        rs.append(rec("c2", 4, 20_000, 99_999, status=500, error="http_500"))
        st = S.level_stats(rs, BASE)
        self.assertEqual((st["requests"], st["errors"]), (100, 1))
        self.assertEqual(st["error_rate_pct"], 1.0)
        self.assertEqual(st["p95_ms"], 100)
        self.assertFalse(st["pass"])                            # error rate must be < 1 %, 1.0 fails

    def test_slo_boundaries(self):
        ok = [rec("c1", 1, 10_000 + i, 500) for i in range(200)]
        self.assertTrue(S.level_stats(ok, BASE)["pass"])       # p95 == 500 passes
        bad = [rec("c1", 1, 10_000 + i, 501) for i in range(200)]
        self.assertFalse(S.level_stats(bad, BASE)["pass"])
        with_err = ok + [rec("c1", 1, 30_000, 5, status=0, error="x")]   # 1/201 < 1 %
        self.assertTrue(S.level_stats(with_err, BASE)["pass"])
        self.assertFalse(S.level_stats([], BASE)["pass"])      # nothing counted -> not a pass


class Capacity(unittest.TestCase):
    def ladder(self, results, config="c3"):
        out, t = [], BASE
        for n, lat, run in results:
            out += [rec(config, n, 10_000 + i * 100, lat, run=run, level_start=t, user=i) for i in range(100)]
            t += 75_000
        return out

    def test_capacity_highest_pass_first_run_only(self):
        rs = self.ladder([(1, 50, 1), (2, 60, 1), (4, 900, 1), (8, 400, 1), (16, 900, 1), (32, 900, 1),
                          (16, 100, 2)])                         # run 2 passing must be ignored
        s = S.summarize_config(rs, "c3")
        self.assertEqual(s["capacity"], 8)
        self.assertEqual([(lv["n"], lv["run"]) for lv in s["levels"]],
                         [(1, 1), (2, 1), (4, 1), (8, 1), (16, 1), (16, 2), (32, 1)])
        self.assertTrue(all(k in s["levels"][0] for k in
                            ("n", "run", "requests", "error_rate_pct", "throughput_rps", "pass", "p95_ms")))

    def test_capacity_zero_and_failover_users(self):
        self.assertEqual(S.summarize_config(self.ladder([(1, 900, 1), (2, 900, 1)]), "c3")["capacity"], 0)
        self.assertEqual(S.failover_n_users(0), 1)
        self.assertEqual(S.failover_n_users(1), 1)
        self.assertEqual(S.failover_n_users(97), 48)
        self.assertEqual(S.failover_n_users(256), 128)

    def test_next_run(self):
        rs = self.ladder([(1, 50, 1), (1, 50, 2)], "c1")
        self.assertEqual(S.next_run(rs, "c1", 1), 3)
        self.assertEqual(S.next_run(rs, "c1", 2), 1)
        self.assertEqual(S.next_run(rs, "c2", 1), 1)


class Failover(unittest.TestCase):
    def test_three_bins(self):
        stop = BASE + 30_100
        rs = [
            rec("failover", 4, 1_000, 50),                                 # ok
            rec("failover", 4, 5_000, 20, status=502, error="http_502"),   # error [0,30)
            rec("failover", 4, 29_900, 300, status=502, error="http_502"), # started <30 s, ended after stop -> [30,40)
            rec("failover", 4, 29_000, 60_000, status=0, error="timeout_60s", t_end=False),  # unfinished -> [30,40)
            rec("failover", 4, 30_000, 5, status=502, error="http_502"),   # [30,40)
            rec("failover", 4, 39_999, 5, status=502, error="http_502"),   # [30,40)
            rec("failover", 4, 40_000, 5, status=502, error="http_502"),   # [40,90)
            rec("failover", 4, 89_999, 5, status=502, error="http_502"),   # [40,90)
            rec("failover", 4, 90_000, 5, status=502, error="http_502"),   # outside 90 s
        ]
        self.assertEqual(S.failover_bins(rs, BASE, stop),
                         {"errors_0_30": 1, "errors_30_40": 4, "errors_40_90": 2})
        timeline = {"t0_utc": S.utc_ms_str(BASE), "stop_utc": S.utc_ms_str(stop)}
        fo = S.summarize_failover(rs, timeline)
        self.assertEqual((fo["n_users"], fo["errors_40_90"], fo["pass"]), (4, 2, False))

    def test_pass_when_no_late_errors(self):
        rs = [rec("failover", 2, i * 1000, 40, user=i % 2) for i in range(90)]
        rs.append(rec("failover", 2, 31_000, 5, status=502, error="http_502"))
        fo = S.summarize_failover(rs, None)
        self.assertEqual((fo["errors_0_30"], fo["errors_30_40"], fo["errors_40_90"], fo["pass"]), (0, 1, 0, True))


class EndToEndCli(unittest.TestCase):
    def test_cli_writes_summary(self):
        rs = [rec("c1", 1, 10_000 + i * 200, 120 + i % 7) for i in range(300)]
        rs += [rec("failover", 1, i * 300, 40) for i in range(300)]
        with tempfile.TemporaryDirectory() as d:
            raw, tl, out = Path(d, "loadgen_raw.jsonl"), Path(d, "failover_timeline.json"), Path(d, "summary.json")
            raw.write_text("".join(json.dumps(r) + "\n" for r in rs))
            tl.write_text(json.dumps({"t0_utc": S.utc_ms_str(BASE), "stop_utc": S.utc_ms_str(BASE + 30_000)}))
            subprocess.run([sys.executable, str(HERE.parent / "summarize.py"), "--raw", str(raw),
                            "--timeline", str(tl), "--out", str(out)], check=True, capture_output=True)
            s = json.loads(out.read_text())
        self.assertEqual(s["slo"]["p95_latency_ms"], 500)
        self.assertEqual(s["c1"]["capacity"], 1)
        self.assertEqual(s["c1"]["levels"][0]["requests"], 300)
        self.assertEqual(s["c1"]["levels"][0]["p95_ms"], 126)
        self.assertEqual(s["c2"], {"capacity": 0, "levels": []})
        self.assertEqual({k: s["failover"][k] for k in ("n_users", "errors_0_30", "errors_30_40", "errors_40_90", "pass")},
                         {"n_users": 1, "errors_0_30": 0, "errors_30_40": 0, "errors_40_90": 0, "pass": True})


if __name__ == "__main__":
    unittest.main()
