"""M3 · Evaluate baseline.pt and best.pt on OUR validation split · choose conf_threshold · val_predictions.jsonl.

    python val_eval.py                    # reads $RESULTS_DIR/{split.json,weights/} and $DATA_DIR/valid
    python val_eval.py --smoke            # same pipeline on the smoke run of train.py --smoke

Steps
 1. Predict every validation image (ids from split.json, sha256 verified) with BOTH models using the same
    settings as serving: imgsz 640 · conf 0.10 (every box ≥ 0.10 kept in raw) · IoU-NMS 0.7 · max_det 300.
 2. conf_threshold = ONE value in 0.10–0.90 (step 0.01) that maximises f1_no_hardhat of the TRAINED model on
    validation (ties → higher status_agreement → middle of the tied range). Same value is used for baseline.
    The Test Set and the hidden set are never used.
 3. answer = number of boxes with conf ≥ conf_threshold for Person/NO-Hardhat/NO-Mask/NO-Safety Vest, counted
    from the 4-decimal conf stored in raw (so answer is exactly recomputable from raw).
 4. Writes val_predictions.jsonl (schema of predictions.jsonl + truth; baseline rows then trained rows),
    val_summary.json (PROBLEM.md §6 metrics, half-up rounding 3 / 1 decimals) and updates
    train-config.json → conf_threshold.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import uuid
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from common import (ANSWER_CLASSES, class_ids, data_dir, env_identity, label_path_for, list_images,  # noqa: E402
                    load_names, metrics, read_label_classes, results_dir, sha256_file, utc_ms, write_json)

IMGSZ, RAW_MIN_CONF, IOU_NMS, MAX_DET = 640, 0.10, 0.7, 300
GRID = [round(i / 100, 2) for i in range(10, 91)]


def answer_from_raw(boxes: list[dict], thr: float) -> dict:
    c = Counter(b["cls"] for b in boxes if b["conf"] >= thr)
    return {k: min(c.get(n, 0), 999) for k, n in ANSWER_CLASSES.items()}


def predict_all(weights: Path, items: list[tuple[str, Path]], device: str | None) -> dict[str, dict]:
    from ultralytics import YOLO
    model = YOLO(str(weights))
    names = model.names
    kw = dict(imgsz=IMGSZ, conf=RAW_MIN_CONF, iou=IOU_NMS, max_det=MAX_DET, verbose=False)
    if device:
        kw["device"] = device
    model.predict(str(items[0][1]), **kw)  # warm-up (not recorded)
    out = {}
    for iid, img in items:
        t_send = time.time()
        r = model.predict(str(img), **kw)[0]
        t_recv = time.time()
        boxes = []
        for c, cf, xy in zip(r.boxes.cls.tolist(), r.boxes.conf.tolist(), r.boxes.xyxy.tolist()):
            conf = round(float(cf), 4)
            if conf >= RAW_MIN_CONF:
                boxes.append({"cls": names[int(c)], "conf": conf, "xyxy": [int(round(v)) for v in xy]})
        boxes.sort(key=lambda b: -b["conf"])
        out[iid] = {"boxes": boxes, "t_send": t_send, "t_recv": t_recv}
    return out


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, default=None, help="dataset folder (default $DATA_DIR)")
    ap.add_argument("--out", type=Path, default=None, help="results folder (default $RESULTS_DIR)")
    ap.add_argument("--weights", type=Path, default=None, help="folder with best.pt + baseline.pt (default <out>/weights)")
    ap.add_argument("--device", default=None)
    ap.add_argument("--smoke", action="store_true")
    a = ap.parse_args()
    _, tag, _ = env_identity()
    if a.smoke:
        a.data = a.data or HERE / "runs" / "smoke" / "smoke_data"
        a.out = a.out or HERE / "runs" / "smoke" / "results"
    data = (a.data or data_dir()).expanduser().resolve()
    out = (a.out or results_dir()).expanduser().resolve()
    wdir = (a.weights or out / "weights").expanduser().resolve()

    split = json.loads((out / "split.json").read_text())
    names = load_names(data / "data.yaml")
    ids = class_ids(names)
    by_stem = {p.stem: p for p in list_images(data / "valid" / "images")}
    items, truth = [], {}
    for e in split["val"]:
        img = by_stem.get(e["id"])
        if img is None:
            sys.exit(f"[fatal] val id {e['id']} not found in {data}/valid/images")
        if sha256_file(img) != e["sha256"]:
            sys.exit(f"[fatal] sha256 mismatch for val id {e['id']}")
        items.append((e["id"], img))
        c = Counter(read_label_classes(label_path_for(img)))
        truth[e["id"]] = {k: c.get(ids[k], 0) for k in ANSWER_CLASSES}
    print(f"[val] {tag} {len(items)} validation images · positives(NH≥1)="
          f"{sum(t['NH'] >= 1 for t in truth.values())}", flush=True)

    preds = {}
    for model_key, fname in (("baseline", "baseline.pt"), ("trained", "best.pt")):
        w = wdir / fname
        if not w.exists():
            sys.exit(f"[fatal] missing {w}")
        preds[model_key] = predict_all(w, items, a.device)
        print(f"[val] predicted {model_key} ({fname}, sha256 {sha256_file(w)[:12]})", flush=True)

    def score(model_key: str, thr: float) -> dict:
        return metrics([(answer_from_raw(preds[model_key][i]["boxes"], thr), truth[i]) for i, _ in items])

    sweep = {t: score("trained", t) for t in GRID}
    best_key = max((m["_f1_exact"], m["_agree_exact"]) for m in sweep.values())
    tied = [t for t, m in sweep.items() if (m["_f1_exact"], m["_agree_exact"]) == best_key]
    thr = tied[len(tied) // 2]
    print(f"[val] conf_threshold={thr} (f1 ties over {tied[0]}–{tied[-1]}, {len(tied)} values)", flush=True)

    vp = out / "val_predictions.jsonl"
    with open(vp, "w") as f:
        for model_key in ("baseline", "trained"):
            for iid, _ in items:
                p = preds[model_key][iid]
                row = {
                    "tag": tag, "id": iid, "model": model_key,
                    "request_id": uuid.uuid4().hex, "x_upstream": "local",
                    "t_send": utc_ms(p["t_send"]), "t_recv": utc_ms(p["t_recv"]), "status": 200,
                    "raw": {"boxes": p["boxes"], "conf_threshold": thr, "imgsz": IMGSZ},
                    "answer": answer_from_raw(p["boxes"], thr),
                    "truth": truth[iid], "error": None,
                }
                f.write(json.dumps(row, ensure_ascii=False) + "\n")

    clean = lambda m: {k: v for k, v in m.items() if not k.startswith("_")}  # noqa: E731
    res = {"baseline": clean(score("baseline", thr)), "trained": clean(score("trained", thr))}
    summary = {
        "tag": tag,
        "split": "validation (split.json val)",
        "n": len(items),
        "positives_no_hardhat": res["trained"]["positives"],
        "conf_threshold": thr,
        "conf_threshold_rule": "argmax f1_no_hardhat of trained model on validation, grid 0.10-0.90 step 0.01; "
                               "ties -> higher status_agreement -> middle of tied range",
        "imgsz": IMGSZ, "raw_min_conf": RAW_MIN_CONF, "iou_nms": IOU_NMS, "max_det": MAX_DET,
        "baseline": res["baseline"],
        "trained": res["trained"],
        "delta_f1_no_hardhat": round(res["trained"]["f1_no_hardhat"] - res["baseline"]["f1_no_hardhat"], 3),
        "sweep_trained": [{"conf_threshold": t, "f1_no_hardhat": m["f1_no_hardhat"],
                           "status_agreement": m["status_agreement"]} for t, m in sweep.items()],
        "generated_utc": utc_ms(),
    }
    write_json(out / "val_summary.json", summary)

    cfg_p = out / "train-config.json"
    cfg = json.loads(cfg_p.read_text()) if cfg_p.exists() else {"tag": tag}
    cfg["conf_threshold"] = thr
    cfg["conf_threshold_source"] = "val_eval.py: " + summary["conf_threshold_rule"]
    write_json(cfg_p, cfg)

    for k in ("baseline", "trained"):
        m = res[k]
        print(f"[val] {k:8s} f1={m['f1_no_hardhat']:.3f} P={m['precision_no_hardhat']:.3f} "
              f"R={m['recall_no_hardhat']:.3f} TP={m['tp']} FP={m['fp']} FN={m['fn']} "
              f"status_agreement={m['status_agreement']:.1f}", flush=True)
    print(f"[done] {tag} -> {vp} · val_summary.json · train-config.json conf_threshold={thr}", flush=True)


if __name__ == "__main__":
    main()
