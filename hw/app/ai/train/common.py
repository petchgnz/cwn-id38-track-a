"""Shared helpers for ai/train/* (SiteGate · Problem 7 · Track A).

Every script reads NONCE / STUDENT_TAG / SEED from the environment (defaults = this exam's values)
and refuses to run if SEED does not match the formula of the central README:
    SEED = int(sha256(NONCE)[:8], 16)
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from fractions import Fraction
from pathlib import Path

DEFAULT_NONCE = "6aagwb3d9ukn"
DEFAULT_TAG = "hw-38a-6aagwb"

# Dataset facts (PROBLEM.md §2) — construction-site-safety v28 on Roboflow Universe
RF_WORKSPACE = "roboflow-universe-projects"
RF_PROJECT = "construction-site-safety"
RF_VERSION = 28
N_TRAIN = 2605
N_VAL = 114
# Class names used by the problem. Numbers are looked up by NAME in data.yaml (never hard-coded ids).
ANSWER_CLASSES = {"P": "Person", "NH": "NO-Hardhat", "NM": "NO-Mask", "NV": "NO-Safety Vest"}
# Only used for the synthetic smoke dataset when the real dataset is not on disk.
V28_NAMES = ["Hardhat", "Mask", "NO-Hardhat", "NO-Mask", "NO-Safety Vest", "Person",
             "Safety Cone", "Safety Vest", "machinery", "vehicle"]

IMG_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def seed_from_nonce(nonce: str) -> int:
    return int(hashlib.sha256(nonce.encode()).hexdigest()[:8], 16)


def env_identity() -> tuple[str, str, int]:
    """Return (NONCE, STUDENT_TAG, SEED) from env; abort if SEED disagrees with the nonce formula."""
    nonce = os.environ.get("NONCE", DEFAULT_NONCE).strip()
    tag = os.environ.get("STUDENT_TAG", DEFAULT_TAG).strip()
    expect = seed_from_nonce(nonce)
    raw = os.environ.get("SEED", "").strip()
    seed = int(raw) if raw else expect
    if seed != expect:
        sys.exit(f"[fatal] SEED={seed} does not match sha256(NONCE)[:8]={expect} for NONCE={nonce}")
    if not tag.startswith("hw-") or nonce[:6] not in tag:
        sys.exit(f"[fatal] STUDENT_TAG={tag!r} does not look like hw-<n><a|b>-{nonce[:6]}")
    return nonce, tag, seed


def hw_root() -> Path:
    return Path(os.environ.get("HW_ROOT", str(Path.home() / "hw"))).expanduser()


def results_dir() -> Path:
    """~/hw/results/train by default (override with RESULTS_DIR)."""
    return Path(os.environ.get("RESULTS_DIR", str(hw_root() / "results" / "train"))).expanduser()


def data_dir() -> Path:
    return Path(os.environ.get("DATA_DIR", str(Path.home() / "datasets" / "construction-site-safety-28"))).expanduser()


def utc_ms(ts: float | None = None) -> str:
    """ISO-8601 UTC with milliseconds, e.g. 2026-12-20T08:15:30.123Z"""
    d = datetime.now(timezone.utc) if ts is None else datetime.fromtimestamp(ts, timezone.utc)
    return d.strftime("%Y-%m-%dT%H:%M:%S.") + f"{d.microsecond // 1000:03d}Z"


def sha256_file(p: Path, chunk: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        while b := f.read(chunk):
            h.update(b)
    return h.hexdigest()


def list_images(folder: Path) -> list[Path]:
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in IMG_EXTS) if folder.is_dir() else []


def load_names(data_yaml: Path) -> list[str]:
    import yaml
    names = yaml.safe_load(data_yaml.read_text())["names"]
    if isinstance(names, dict):  # {0: 'a', 1: 'b'} form
        names = [names[k] for k in sorted(names)]
    return list(names)


def class_ids(names: list[str]) -> dict[str, int]:
    """Map answer key (P/NH/NM/NV) -> class id, resolved by class NAME in data.yaml."""
    idx = {n: i for i, n in enumerate(names)}
    missing = [n for n in ANSWER_CLASSES.values() if n not in idx]
    if missing:
        sys.exit(f"[fatal] data.yaml has no class named {missing}; names={names}")
    return {k: idx[n] for k, n in ANSWER_CLASSES.items()}


def read_label_classes(label_file: Path) -> list[int]:
    if not label_file.exists():
        return []
    out = []
    for line in label_file.read_text().splitlines():
        parts = line.split()
        if parts:
            out.append(int(float(parts[0])))
    return out


def label_path_for(img: Path) -> Path:
    """<split>/images/x.jpg -> <split>/labels/x.txt (YOLO layout)."""
    return img.parent.parent / "labels" / (img.stem + ".txt")


# ---------- rules R1–R4 + G7 (PROBLEM.md §5) ----------
def status_of(ans: dict | None) -> str | None:
    if ans is None:
        return None
    p, nh, nm, nv = ans["P"], ans["NH"], ans["NM"], ans["NV"]
    if p == 0 or p >= 16:
        return "INVALID"
    if nh >= 1 or nm >= 2 or (nv >= 1 and nv * 100 > 50 * p):
        return "ALERT"
    if nm == 1 or (nv >= 1 and nv * 100 <= 50 * p):
        return "WARN"
    return "OK"


def round_half_up(x: Fraction | int, digits: int) -> float:
    """Exact half-up rounding of a rational (avoids float/banker's rounding surprises)."""
    x = Fraction(x)
    scale = 10 ** digits
    n = x * scale
    q = (n.numerator * 2 + n.denominator) // (2 * n.denominator) if n >= 0 else -((-n.numerator * 2 + n.denominator) // (2 * n.denominator))
    return round(q / scale, digits)


def metrics(rows: list[tuple[dict | None, dict]]) -> dict:
    """rows = [(answer|None, truth)] -> PROBLEM.md §6 metrics (image level, no IoU matching)."""
    tp = fp = fn = agree = 0
    pos = 0
    for ans, truth in rows:
        t_pos = truth["NH"] >= 1
        p_pos = ans is not None and ans["NH"] >= 1
        pos += t_pos
        tp += t_pos and p_pos
        fp += (not t_pos) and p_pos
        fn += t_pos and not p_pos
        agree += ans is not None and status_of(ans) == status_of(truth)
    n = len(rows)
    frac = lambda a, b: Fraction(a, b) if b else Fraction(0)
    return {
        "n": n, "positives": pos, "tp": tp, "fp": fp, "fn": fn,
        "recall_no_hardhat": round_half_up(frac(tp, tp + fn), 3),
        "precision_no_hardhat": round_half_up(frac(tp, tp + fp), 3),
        "f1_no_hardhat": round_half_up(frac(2 * tp, 2 * tp + fp + fn), 3),
        "status_agreement": round_half_up(frac(agree * 100, n), 1),
        "_f1_exact": frac(2 * tp, 2 * tp + fp + fn),
        "_agree_exact": frac(agree, n),
    }


def write_json(p: Path, obj) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp")
    tmp.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n")
    tmp.replace(p)
