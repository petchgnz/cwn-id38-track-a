"""M1 · Download construction-site-safety v28 (YOLO format) from Roboflow Universe.

    ROBOFLOW_API_KEY=... python download.py            # -> $DATA_DIR (default ~/datasets/construction-site-safety-28)

* The API key is read from ROBOFLOW_API_KEY only (removed from the environment, never written to disk).
* Uses ONLY train (2,605 images) and valid (114 images). The Test Set (82 images) is forbidden by the
  problem, so the downloaded test/ folder is deleted right after download (pass --keep-test to keep it;
  no script in ai/train/ ever reads it either way).
* Verifies the image counts and that data.yaml has the class names the problem uses.
"""
from __future__ import annotations

import argparse
import os
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (N_TRAIN, N_VAL, RF_PROJECT, RF_VERSION, RF_WORKSPACE, class_ids, data_dir,  # noqa: E402
                    env_identity, list_images, load_names)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=data_dir(), help="dataset folder (default $DATA_DIR)")
    ap.add_argument("--keep-test", action="store_true", help="do not delete the forbidden test/ split")
    ap.add_argument("--force", action="store_true", help="download again even if the folder looks complete")
    args = ap.parse_args()
    _, tag, _ = env_identity()
    out: Path = args.out.expanduser().resolve()

    complete = (out / "data.yaml").exists() and len(list_images(out / "train" / "images")) == N_TRAIN \
        and len(list_images(out / "valid" / "images")) == N_VAL
    if complete and not args.force:
        print(f"[download] {tag} dataset already present at {out}", flush=True)
    else:
        key = os.environ.pop("ROBOFLOW_API_KEY", "").strip()
        if not key:
            sys.exit("[fatal] ROBOFLOW_API_KEY is not set")
        from roboflow import Roboflow  # imported late so --help works without the package
        rf = Roboflow(api_key=key)
        del key
        project = rf.workspace(RF_WORKSPACE).project(RF_PROJECT)
        ds = project.version(RF_VERSION).download("yolov8", location=str(out), overwrite=True)
        print(f"[download] {tag} {RF_WORKSPACE}/{RF_PROJECT} v{RF_VERSION} -> {ds.location}", flush=True)

    test_dir = out / "test"
    if test_dir.exists() and not args.keep_test:
        shutil.rmtree(test_dir)
        print(f"[download] removed forbidden Test Set folder {test_dir}", flush=True)

    n_tr = len(list_images(out / "train" / "images"))
    n_va = len(list_images(out / "valid" / "images"))
    names = load_names(out / "data.yaml")
    ids = class_ids(names)  # exits if a needed class name is missing
    print(f"[download] train={n_tr} valid={n_va} nc={len(names)} names={names}", flush=True)
    print(f"[download] answer classes by name -> ids {ids}", flush=True)
    if (n_tr, n_va) != (N_TRAIN, N_VAL):
        sys.exit(f"[fatal] expected train={N_TRAIN} valid={N_VAL}, got train={n_tr} valid={n_va}")
    if len(names) != 10:
        sys.exit(f"[fatal] expected 10 classes in data.yaml, got {len(names)}")
    print("[download] OK", flush=True)


if __name__ == "__main__":
    main()
