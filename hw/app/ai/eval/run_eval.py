#!/usr/bin/env python3
"""C2 · Hidden evaluation runner for SiteGate (Problem 7 · Track A · hw-38a-6aagwb).

Sends every item in hidden_eval/manifest.csv in deterministic ORDER through NGINX
(http://127.0.0.1:8080/v1/detect) with concurrency=4, 1 request per item, NO retries.

Reads X-Request-Id and X-Upstream strictly from NGINX response headers (never fabricated).
On any error (HTTP != 200, timeout > 60s, network error, invalid JSON/schema), records
`answer: null` and `error: "<reason>"` without skipping or retrying.

Examples:
    python ai/eval/run_eval.py --model baseline
    python ai/eval/run_eval.py --model trained
    python ai/eval/run_eval.py --model both
"""
from __future__ import annotations

import argparse
import base64
import csv
import hashlib
import json
import os
import sys
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from requests.adapters import HTTPAdapter

DEFAULT_NONCE = "6aagwb3d9ukn"
DEFAULT_TAG = "hw-38a-6aagwb"
IMG_EXTS = (".jpg", ".jpeg", ".png", ".webp", ".bmp")
ANSWER_KEYS = ("P", "NH", "NM", "NV")


def utc_ms(ts: float | None = None) -> str:
    """ISO-8601 UTC with millisecond precision, e.g. 2026-12-20T08:15:30.123Z."""
    d = datetime.now(timezone.utc) if ts is None else datetime.fromtimestamp(ts, timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S.") + f"{d.microsecond // 1000:03d}Z"


def sha256_file(path: Path, chunk: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while data := f.read(chunk):
            h.update(data)
    return h.hexdigest()


def order_ids(ids: list[str], nonce: str) -> list[str]:
    """Deterministic hidden-eval order defined in central README.md."""
    return sorted(ids, key=lambda i: hashlib.sha256(f"{nonce}:{i}".encode()).hexdigest())


def load_api_key(cli_key: str | None, hw_root: Path) -> str:
    if cli_key:
        return cli_key.strip()
    env_key = os.environ.get("AI_API_KEY", "").strip()
    if env_key:
        return env_key
    key_env = hw_root / "api_key.env"
    if key_env.is_file():
        for line in key_env.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if line.startswith("AI_API_KEY="):
                val = line.split("=", 1)[1].strip().strip('"').strip("'")
                if val:
                    return val
    sys.exit(
        f"[fatal] AI_API_KEY not provided (--api-key, AI_API_KEY env, or {key_env})"
    )


def resolve_image_path(images_dir: Path, item_id: str, hint: str | None = None) -> Path:
    candidates: list[Path] = []
    if hint:
        candidates.append(images_dir / hint)
    candidates.append(images_dir / item_id)
    for ext in IMG_EXTS:
        candidates.append(images_dir / f"{item_id}{ext}")
        candidates.append(images_dir / f"{item_id}{ext.upper()}")
    # Also support images/ subdirectory if manifest lives one level above images
    candidates.append(images_dir / "images" / item_id)
    for ext in IMG_EXTS:
        candidates.append(images_dir / "images" / f"{item_id}{ext}")

    for cand in candidates:
        if cand.is_file():
            return cand
    sys.exit(f"[fatal] image file for id={item_id!r} not found under {images_dir}")


def load_manifest(manifest_path: Path, images_dir: Path, nonce: str, verify_sha: bool) -> list[tuple[str, Path]]:
    if not manifest_path.is_file():
        sys.exit(f"[fatal] manifest not found: {manifest_path}")

    entries: dict[str, tuple[Path, str]] = {}
    with open(manifest_path, newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        if not reader.fieldnames or "id" not in reader.fieldnames:
            sys.exit(f"[fatal] manifest {manifest_path} missing 'id' column (found: {reader.fieldnames})")
        for row in reader:
            item_id = (row.get("id") or "").strip()
            if not item_id:
                continue
            if item_id in entries:
                sys.exit(f"[fatal] duplicate id {item_id!r} in {manifest_path}")
            hint = (row.get("filename") or row.get("file") or row.get("path") or "").strip() or None
            img_path = resolve_image_path(images_dir, item_id, hint)
            expected_sha = (row.get("sha256") or "").strip().lower()
            if verify_sha and expected_sha:
                actual_sha = sha256_file(img_path)
                if actual_sha != expected_sha:
                    sys.exit(
                        f"[fatal] sha256 mismatch for id={item_id!r} ({img_path}): "
                        f"expected {expected_sha}, got {actual_sha}"
                    )
            entries[item_id] = (img_path, expected_sha)

    if not entries:
        sys.exit(f"[fatal] manifest {manifest_path} has 0 items")

    ordered = order_ids(list(entries.keys()), nonce)
    return [(item_id, entries[item_id][0]) for item_id in ordered]


def validate_response_payload(payload: Any) -> tuple[dict[str, Any] | None, dict[str, int] | None, str | None]:
    if not isinstance(payload, dict):
        return None, None, "response JSON is not an object"
    raw = payload.get("raw")
    ans = payload.get("answer")
    if not isinstance(raw, dict):
        return None, None, "missing or invalid 'raw' object"
    if not isinstance(raw.get("boxes"), list):
        return None, None, "missing or invalid 'raw.boxes' list"
    if not isinstance(raw.get("conf_threshold"), (int, float)):
        return None, None, "missing or invalid 'raw.conf_threshold'"
    if not isinstance(raw.get("imgsz"), int):
        return None, None, "missing or invalid 'raw.imgsz'"
    if not isinstance(ans, dict):
        return None, None, "missing or invalid 'answer' object"
    clean_ans: dict[str, int] = {}
    for key in ANSWER_KEYS:
        val = ans.get(key)
        if not isinstance(val, int) or isinstance(val, bool) or not (0 <= val <= 999):
            return raw, None, f"invalid answer.{key}={val!r}"
        clean_ans[key] = val
    return raw, clean_ans, None


def run_one_model(
    *,
    model_name: str,
    items: list[tuple[str, Path]],
    out_path: Path,
    url: str,
    api_key: str,
    tag: str,
    concurrency: int,
    timeout: float,
) -> dict[str, Any]:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }

    tls = threading.local()

    def get_session() -> requests.Session:
        sess = getattr(tls, "session", None)
        if sess is None:
            sess = requests.Session()
            adapter = HTTPAdapter(pool_connections=concurrency, pool_maxsize=concurrency, max_retries=0)
            sess.mount("http://", adapter)
            sess.mount("https://", adapter)
            tls.session = sess
        return sess

    write_lock = threading.Lock()
    stats = {"total": len(items), "ok": 0, "errors": 0, "upstreams": Counter()}
    t0 = time.monotonic()

    print(
        f"[eval] {tag} model={model_name} items={len(items)} concurrency={concurrency} "
        f"url={url} -> {out_path}",
        flush=True,
    )

    with open(out_path, "w", encoding="utf-8") as out_f:
        def process(item: tuple[str, Path]) -> None:
            item_id, img_path = item
            img_b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
            req_body = {
                "image_b64": img_b64,
                "filename": img_path.name,
                "model": model_name,
            }

            request_id: str | None = None
            x_upstream: str | None = None
            http_status = 0
            raw_obj: dict[str, Any] = {}
            answer_obj: dict[str, int] | None = None
            err_msg: str | None = None

            sess = get_session()
            t_send_ts = time.time()
            try:
                resp = sess.post(url, headers=headers, json=req_body, timeout=timeout)
                t_recv_ts = time.time()
                http_status = int(resp.status_code)
                # Read headers strictly from NGINX response — never fabricate!
                rid = resp.headers.get("X-Request-Id")
                xup = resp.headers.get("X-Upstream")
                request_id = rid.strip() if rid and rid.strip() else None
                x_upstream = xup.strip() if xup and xup.strip() else None

                if (t_recv_ts - t_send_ts) > timeout:
                    err_msg = f"timeout exceeded ({t_recv_ts - t_send_ts:.2f}s > {timeout:.1f}s)"
                    answer_obj = None
                elif http_status != 200:
                    snippet = (resp.text or "").strip().replace("\n", " ")[:200]
                    err_msg = f"HTTP {http_status}: {snippet}" if snippet else f"HTTP {http_status}"
                    answer_obj = None
                else:
                    try:
                        payload = resp.json()
                    except Exception as exc:
                        err_msg = f"invalid JSON response: {exc}"
                        answer_obj = None
                    else:
                        parsed_raw, parsed_ans, schema_err = validate_response_payload(payload)
                        if parsed_raw is not None:
                            raw_obj = parsed_raw
                        if schema_err is not None:
                            err_msg = f"invalid schema: {schema_err}"
                            answer_obj = None
                        else:
                            answer_obj = parsed_ans
                            err_msg = None
            except requests.Timeout as exc:
                t_recv_ts = time.time()
                http_status = 0
                err_msg = f"timeout: {exc}"
                answer_obj = None
            except Exception as exc:
                t_recv_ts = time.time()
                http_status = 0
                err_msg = f"{type(exc).__name__}: {exc}"
                answer_obj = None

            record = {
                "tag": tag,
                "id": item_id,
                "model": model_name,
                "request_id": request_id,
                "x_upstream": x_upstream,
                "t_send": utc_ms(t_send_ts),
                "t_recv": utc_ms(t_recv_ts),
                "status": http_status,
                "raw": raw_obj,
                "answer": answer_obj,
                "error": err_msg,
            }

            with write_lock:
                out_f.write(json.dumps(record, ensure_ascii=False) + "\n")
                out_f.flush()
                if http_status == 200 and answer_obj is not None and err_msg is None:
                    stats["ok"] += 1
                else:
                    stats["errors"] += 1
                stats["upstreams"][x_upstream or "none"] += 1
                done = stats["ok"] + stats["errors"]
                if done == len(items) or done % 20 == 0:
                    print(
                        f"[eval] {model_name} progress {done}/{len(items)} "
                        f"ok={stats['ok']} errors={stats['errors']}",
                        flush=True,
                    )

        with ThreadPoolExecutor(max_workers=concurrency) as pool:
            list(pool.map(process, items))

    elapsed = time.monotonic() - t0
    gpu0 = sum(v for k, v in stats["upstreams"].items() if ":81" in k)
    gpu1 = sum(v for k, v in stats["upstreams"].items() if ":82" in k)
    print(
        f"[done] {tag} model={model_name} total={stats['total']} ok={stats['ok']} "
        f"errors={stats['errors']} elapsed={elapsed:.1f}s "
        f"gpu0={gpu0} gpu1={gpu1} upstreams={dict(stats['upstreams'])}",
        flush=True,
    )
    return stats


def parse_args() -> argparse.Namespace:
    hw_root = Path(os.environ.get("HW_ROOT", str(Path.home() / "hw"))).expanduser()
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument(
        "--model",
        required=True,
        choices=("baseline", "trained", "both"),
        help="model to evaluate ('baseline', 'trained', or 'both')",
    )
    ap.add_argument(
        "--manifest",
        type=Path,
        default=hw_root / "hidden_eval" / "manifest.csv",
        help="path to hidden_eval/manifest.csv",
    )
    ap.add_argument(
        "--images-dir",
        type=Path,
        default=None,
        help="folder containing hidden_eval images (default: manifest parent dir)",
    )
    ap.add_argument(
        "--out",
        type=Path,
        default=None,
        help="output JSONL path (only for single --model; default: ~/hw/results/quality/{baseline_predictions,predictions}.jsonl)",
    )
    ap.add_argument(
        "--out-dir",
        type=Path,
        default=hw_root / "results" / "quality",
        help="output directory when --out is omitted",
    )
    ap.add_argument(
        "--url",
        default="http://127.0.0.1:8080/v1/detect",
        help="NGINX detect endpoint (default: http://127.0.0.1:8080/v1/detect)",
    )
    ap.add_argument("--api-key", default=None, help="Bearer API key (default: AI_API_KEY env or ~/hw/api_key.env)")
    ap.add_argument("--concurrency", type=int, default=4, help="parallel requests (spec: 4)")
    ap.add_argument("--timeout", type=float, default=60.0, help="per-request timeout in seconds (spec: 60)")
    ap.add_argument("--nonce", default=os.environ.get("NONCE", DEFAULT_NONCE).strip())
    ap.add_argument("--tag", default=os.environ.get("STUDENT_TAG", DEFAULT_TAG).strip())
    ap.add_argument("--skip-sha-check", action="store_true", help="skip manifest sha256 verification")
    args = ap.parse_args()
    if args.concurrency < 1:
        ap.error("--concurrency must be >= 1")
    if args.model == "both" and args.out is not None:
        ap.error("--out cannot be used with --model both (use --out-dir instead)")
    return args


def main() -> None:
    args = parse_args()
    hw_root = Path(os.environ.get("HW_ROOT", str(Path.home() / "hw"))).expanduser()

    if not args.tag.startswith("hw-") or args.nonce[:6] not in args.tag:
        sys.exit(f"[fatal] tag={args.tag!r} does not match nonce={args.nonce!r}")

    manifest_path = args.manifest.expanduser().resolve()
    images_dir = (args.images_dir or manifest_path.parent).expanduser().resolve()
    api_key = load_api_key(args.api_key, hw_root)

    items = load_manifest(manifest_path, images_dir, args.nonce, verify_sha=not args.skip_sha_check)

    models_to_run: list[tuple[str, Path]] = []
    if args.model == "both":
        models_to_run = [
            ("baseline", args.out_dir.expanduser().resolve() / "baseline_predictions.jsonl"),
            ("trained", args.out_dir.expanduser().resolve() / "predictions.jsonl"),
        ]
    elif args.model == "baseline":
        out = args.out or (args.out_dir / "baseline_predictions.jsonl")
        models_to_run = [("baseline", out.expanduser().resolve())]
    else:
        out = args.out or (args.out_dir / "predictions.jsonl")
        models_to_run = [("trained", out.expanduser().resolve())]

    for model_name, out_path in models_to_run:
        run_one_model(
            model_name=model_name,
            items=items,
            out_path=out_path,
            url=args.url,
            api_key=api_key,
            tag=args.tag,
            concurrency=args.concurrency,
            timeout=args.timeout,
        )


if __name__ == "__main__":
    main()
