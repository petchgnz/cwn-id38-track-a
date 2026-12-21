"""M1 · Build results/train/split.json + DATA-CARD.md + data.yaml copy.

    python make_split.py                  # reads $DATA_DIR, writes $RESULTS_DIR (default ~/hw/results/train)

split.json = {"train": [{"id", "sha256"}...], "val": [{"id", "sha256"}...]}
  * train = the whole Roboflow Training Set (2,605) · val = the whole Validation Set (114) — fixed by the
    problem, so no random split is drawn (SEED is still recorded in the data card).
  * id = image file stem · sha256 = sha256 of the image file bytes. Lists are sorted by id.
  * The Test Set is never read.
DATA-CARD.md = images / boxes / images-with-class per class for train and val, NO-Hardhat positives, etc.
"""
from __future__ import annotations

import argparse
import shutil
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (ANSWER_CLASSES, N_TRAIN, N_VAL, RF_PROJECT, RF_VERSION, RF_WORKSPACE, class_ids,  # noqa: E402
                    data_dir, env_identity, label_path_for, list_images, load_names, read_label_classes,
                    results_dir, sha256_file, status_of, utc_ms, write_json)

SPLITS = {"train": "train", "val": "valid"}  # split.json key -> dataset folder


def scan(folder: Path, names: list[str]) -> dict:
    imgs = list_images(folder / "images")
    entries, boxes, with_cls, statuses = [], Counter(), Counter(), Counter()
    empty = 0
    ids = class_ids(names)
    ids_seen = set()
    for img in imgs:
        if img.stem in ids_seen:
            sys.exit(f"[fatal] duplicate id {img.stem} in {folder}")
        ids_seen.add(img.stem)
        entries.append({"id": img.stem, "sha256": sha256_file(img)})
        cls = read_label_classes(label_path_for(img))
        empty += not cls
        c = Counter(cls)
        boxes.update(c)
        with_cls.update(set(cls))
        truth = {k: c.get(ids[k], 0) for k in ANSWER_CLASSES}
        statuses[status_of(truth)] += 1
    entries.sort(key=lambda e: e["id"])
    return {"entries": entries, "boxes": boxes, "with_cls": with_cls, "empty": empty, "status": statuses}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, default=data_dir())
    ap.add_argument("--out", type=Path, default=results_dir())
    ap.add_argument("--allow-any-count", action="store_true", help="smoke tests only: skip the 2605/114 check")
    args = ap.parse_args()
    nonce, tag, seed = env_identity()
    data, out = args.data.expanduser().resolve(), args.out.expanduser().resolve()
    out.mkdir(parents=True, exist_ok=True)

    names = load_names(data / "data.yaml")
    stats = {k: scan(data / folder, names) for k, folder in SPLITS.items()}
    n_tr, n_va = len(stats["train"]["entries"]), len(stats["val"]["entries"])
    if (n_tr, n_va) != (N_TRAIN, N_VAL) and not args.allow_any_count:
        sys.exit(f"[fatal] expected train={N_TRAIN} val={N_VAL}, got train={n_tr} val={n_va}")
    overlap = {e["sha256"] for e in stats["train"]["entries"]} & {e["sha256"] for e in stats["val"]["entries"]}

    write_json(out / "split.json", {k: stats[k]["entries"] for k in SPLITS})
    shutil.copyfile(data / "data.yaml", out / "data.yaml")

    ids = class_ids(names)
    nh = ids["NH"]
    lines = [
        "# DATA-CARD · SiteGate (Problem 7 · Track A)",
        "",
        f"- tag: `{tag}` · nonce: `{nonce}` · seed: `{seed}` · generated: {utc_ms()}",
        f"- source: Roboflow Universe `{RF_WORKSPACE}/{RF_PROJECT}` version {RF_VERSION} (YOLO format) · license CC BY 4.0",
        "- split: train = whole Training Set · val = whole Validation Set · Test Set (82 images) **not used** "
        "(deleted after download, never read) · split is fixed by the problem, so SEED is not needed to draw it",
        f"- id = image file stem · sha256 = sha256 of image bytes · train ∩ val by sha256 = {len(overlap)} images",
        f"- classes: {len(names)} (from `data.yaml`, copied to `data.yaml` next to this file) · answer classes by name: "
        + ", ".join(f"{k}=`{v}` (id {ids[k]})" for k, v in ANSWER_CLASSES.items()),
        "",
        "## Totals",
        "",
        "| split | images | images without boxes | boxes (all classes) | images with NO-Hardhat ≥ 1 (positives) |",
        "|---|---:|---:|---:|---:|",
    ]
    for k in SPLITS:
        s = stats[k]
        lines.append(f"| {k} | {len(s['entries'])} | {s['empty']} | {sum(s['boxes'].values())} | {s['with_cls'][nh]} |")
    lines.append(f"| **total** | **{n_tr + n_va}** | | | |")
    lines += ["", "## Per class", "",
              "| id | class | train boxes | train images with class | val boxes | val images with class |",
              "|---:|---|---:|---:|---:|---:|"]
    for i, n in enumerate(names):
        tr, va = stats["train"], stats["val"]
        mark = " ★" if n in ANSWER_CLASSES.values() else ""
        lines.append(f"| {i} | `{n}`{mark} | {tr['boxes'][i]} | {tr['with_cls'][i]} | {va['boxes'][i]} | {va['with_cls'][i]} |")
    lines += ["", "★ = class used by the problem's `answer` (P · NH · NM · NV).", "",
              "## Status distribution of the ground truth (R1–R4 + G7)", "",
              "| split | OK | WARN | ALERT | INVALID |", "|---|---:|---:|---:|---:|"]
    for k in SPLITS:
        st = stats[k]["status"]
        lines.append(f"| {k} | {st['OK']} | {st['WARN']} | {st['ALERT']} | {st['INVALID']} |")
    pos_val = stats["val"]["with_cls"][nh]
    lines += ["", "## Notes", "",
              "- Training images are Roboflow mosaics (several photos stitched together); validation images are single photos, "
              "so validation is closer to the gate photos of the hidden set.",
              f"- Validation has only **{pos_val}** NO-Hardhat-positive images (of {n_va}): one missed positive changes "
              f"`recall_no_hardhat` by {round(1 / max(pos_val, 1), 3)}, so validation F1 differences of a few hundredths "
              f"are within noise and are only a rough guide to the hidden set.",
              ""]
    (out / "DATA-CARD.md").write_text("\n".join(lines))
    print(f"[split] {tag} train={n_tr} val={n_va} overlap={len(overlap)} -> {out}/split.json DATA-CARD.md data.yaml", flush=True)


if __name__ == "__main__":
    main()
