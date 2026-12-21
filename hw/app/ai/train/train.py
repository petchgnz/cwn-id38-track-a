"""M2 · Fine-tune YOLO11s (COCO) on construction-site-safety v28 — 10 classes, imgsz 640, seed = SEED.

Real run (rented GPU, during recorder phase `train`):
    NONCE=6aagwb3d9ukn STUDENT_TAG=hw-38a-6aagwb SEED=2880341677 python train.py --epochs 50
Smoke test (CPU, 2 epochs, 16 images; synthetic data if the real dataset is not on disk):
    python train.py --smoke

What it writes (RESULTS_DIR, default ~/hw/results/train):
  train-log.csv   tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb      1 row per optimizer step, flushed live
  val-log.csv     tag,ts_utc,epoch,step,val_loss,val_metric           1 row per epoch (val_metric = mAP50), live
  weights/best.pt · weights/baseline.pt                               baseline = checkpoint at END of epoch 3
  train-config.json · model-card.json · curves.png
Notes
  * Never passes `time=` to Ultralytics (it would override `epochs`). A separate guard (--max-minutes) only
    ends training early *between* epochs and never before epoch 10, so the 60-minute `train` phase is respected.
  * Every batch is one optimizer step (nbs = batch → accumulate = 1); the logger hooks optimizer_step itself,
    so a row is written exactly once per optimizer step even if accumulation is changed.
  * Single GPU only: Ultralytics DDP re-spawns the trainer in a subprocess and drops custom callbacks.
  * Re-running the same command after a crash resumes from last.pt (logs are trimmed to the finished epochs).
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import random
import shutil
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from common import (V28_NAMES, data_dir, env_identity, hw_root, list_images, load_names,  # noqa: E402
                    results_dir, sha256_file, utc_ms, write_json)

BASE_MODEL = "yolo11s.pt"
MIN_EPOCHS = 10
BASELINE_EPOCH = 3
TRAIN_HEADER = ["tag", "ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb"]
VAL_HEADER = ["tag", "ts_utc", "epoch", "step", "val_loss", "val_metric"]


# ----------------------------------------------------------------------------------------------- args
def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--epochs", type=int, default=int(os.environ.get("EPOCHS", 50)), help=f">= {MIN_EPOCHS}")
    ap.add_argument("--imgsz", type=int, default=int(os.environ.get("IMGSZ", 640)))
    ap.add_argument("--batch", type=int, default=int(os.environ.get("BATCH", 32)))
    ap.add_argument("--device", default=os.environ.get("DEVICE"), help="'0' (default when CUDA) or 'cpu'")
    ap.add_argument("--workers", type=int, default=int(os.environ.get("WORKERS", 8)))
    ap.add_argument("--optimizer", default=os.environ.get("OPTIMIZER", "auto"))
    ap.add_argument("--lr0", type=float, default=float(os.environ["LR0"]) if os.environ.get("LR0") else None)
    ap.add_argument("--cache", default=os.environ.get("CACHE", "false"), choices=["false", "ram", "disk"])
    ap.add_argument("--max-minutes", type=float, default=float(os.environ.get("MAX_TRAIN_MINUTES", 57)),
                    help="stop between epochs (never before epoch 10) when the next epoch would pass this")
    ap.add_argument("--data", type=Path, default=data_dir(), help="dataset folder with data.yaml train/ valid/")
    ap.add_argument("--out", type=Path, default=None, help="results folder (default $RESULTS_DIR)")
    ap.add_argument("--runs", type=Path, default=None, help="Ultralytics project folder (default ~/hw/runs)")
    ap.add_argument("--name", default="sitegate_yolo11s")
    ap.add_argument("--model", default=os.environ.get("BASE_MODEL_PATH", BASE_MODEL),
                    help="path of yolo11s.pt (downloaded by Ultralytics when missing)")
    ap.add_argument("--fresh", action="store_true", help="ignore an existing last.pt and start over")
    ap.add_argument("--smoke", action="store_true", help="CPU · 2 epochs · 16 train images (pipeline test only)")
    a = ap.parse_args()
    if a.smoke:
        a.epochs, a.batch, a.device, a.workers = 2, 8, "cpu", 0
        a.runs = a.runs or HERE / "runs" / "smoke"
        a.out = a.out or HERE / "runs" / "smoke" / "results"
        a.fresh = True
    elif a.epochs < MIN_EPOCHS:
        ap.error(f"--epochs must be >= {MIN_EPOCHS} (problem rule); use --smoke for a quick test")
    a.runs = (a.runs or hw_root() / "runs").expanduser().resolve()
    a.out = (a.out or results_dir()).expanduser().resolve()
    a.data = a.data.expanduser().resolve()
    return a


# ----------------------------------------------------------------------------------------------- data
def write_data_yaml(data: Path, dest: Path) -> list[str]:
    """Absolute-path dataset yaml (Roboflow's own uses ../train/images). No `test` key on purpose."""
    import yaml
    names = load_names(data / "data.yaml")
    cfg = {"path": str(data), "train": "train/images", "val": "valid/images", "nc": len(names), "names": names}
    dest.write_text(yaml.safe_dump(cfg, sort_keys=False, allow_unicode=True))
    return names


def build_smoke_dataset(real: Path, dest: Path, seed: int) -> Path:
    """16 train + 8 val images: taken from the real dataset when present, else synthetic boxes."""
    import yaml
    if dest.exists():
        shutil.rmtree(dest)
    for s in ("train", "valid"):
        (dest / s / "images").mkdir(parents=True)
        (dest / s / "labels").mkdir(parents=True)
    counts = {"train": 16, "valid": 8}
    if (real / "data.yaml").exists() and len(list_images(real / "train" / "images")) >= 16:
        for s, n in counts.items():
            for img in list_images(real / s / "images")[:n]:
                shutil.copyfile(img, dest / s / "images" / img.name)
                lbl = real / s / "labels" / (img.stem + ".txt")
                if lbl.exists():
                    shutil.copyfile(lbl, dest / s / "labels" / lbl.name)
        shutil.copyfile(real / "data.yaml", dest / "data.yaml")
        print(f"[smoke] using 16+8 real images from {real}", flush=True)
        return dest
    import numpy as np
    from PIL import Image
    rng = np.random.default_rng(seed)
    for s, n in counts.items():
        for i in range(n):
            arr = rng.integers(60, 200, size=(640, 640, 3), dtype=np.uint8)
            rows = []
            for _ in range(int(rng.integers(2, 6))):
                c = int(rng.integers(0, len(V28_NAMES)))
                w, h = rng.uniform(0.08, 0.3, 2)
                cx, cy = rng.uniform(w / 2, 1 - w / 2), rng.uniform(h / 2, 1 - h / 2)
                x1, y1, x2, y2 = int((cx - w / 2) * 640), int((cy - h / 2) * 640), int((cx + w / 2) * 640), int((cy + h / 2) * 640)
                arr[y1:y2, x1:x2] = (np.array([25 * c, 255 - 20 * c, 120], dtype=np.uint8))
                rows.append(f"{c} {cx:.6f} {cy:.6f} {w:.6f} {h:.6f}")
            Image.fromarray(arr).save(dest / s / "images" / f"smoke_{s}_{i:02d}.jpg", quality=90)
            (dest / s / "labels" / f"smoke_{s}_{i:02d}.txt").write_text("\n".join(rows) + "\n")
    (dest / "data.yaml").write_text(yaml.safe_dump(
        {"train": "../train/images", "val": "../valid/images", "nc": len(V28_NAMES), "names": V28_NAMES}, sort_keys=False))
    print(f"[smoke] real dataset not found at {real}; generated 16+8 synthetic images in {dest}", flush=True)
    return dest


# ----------------------------------------------------------------------------------------------- logger
def loss_sum(items) -> float:
    """box + cls + dfl for one batch. Ultralytics 8.4 gives a dict of tensors, older versions a tensor."""
    if items is None:
        return float("nan")
    if isinstance(items, dict):
        return float(sum(float(v) for v in items.values()))
    return float(items.sum())


class LiveLogger:
    """Ultralytics callbacks → train-log.csv (per optimizer step) · val-log.csv (per epoch) · baseline.pt."""

    def __init__(self, tag: str, out: Path, run_dir: Path, baseline_epoch: int, max_minutes: float, min_epochs: int):
        self.tag, self.out, self.run_dir = tag, out, run_dir
        self.baseline_epoch, self.max_s, self.min_epochs = baseline_epoch, max_minutes * 60, min_epochs
        self.state_path = run_dir / "sitegate_state.json"
        self.state = json.loads(self.state_path.read_text()) if self.state_path.exists() else {}
        self.step = 0
        self.t_fit0 = time.time()
        self.t_epoch0 = time.time()
        self.epoch_secs: list[float] = []
        self.train_f = self.val_f = None
        self.stopped_early = False
        self.logged_epochs: set[int] = set()

    # -- files
    def _open(self, name: str, header: list[str], keep_epochs: int | None, epoch_col: str):
        p = self.out / name
        rows = []
        if keep_epochs is not None and p.exists():
            with open(p, newline="") as f:
                rows = [r for r in csv.DictReader(f) if int(r[epoch_col]) <= keep_epochs]
        f = open(p, "w", newline="")
        w = csv.writer(f)
        w.writerow(header)
        for r in rows:
            w.writerow([r[h] for h in header])
        f.flush()
        return f, w, rows

    def _save_state(self) -> None:
        write_json(self.state_path, self.state)

    # -- callbacks
    def on_pretrain_routine_start(self, trainer) -> None:
        orig = trainer.optimizer_step

        def optimizer_step_logged(*a, **k):
            r = orig(*a, **k)
            self.log_step(trainer)
            return r

        trainer.optimizer_step = optimizer_step_logged  # called as self.optimizer_step() inside the train loop

    def on_train_start(self, trainer) -> None:
        self.out.mkdir(parents=True, exist_ok=True)
        done = int(getattr(trainer, "start_epoch", 0))  # epochs already finished (resume) — 0 on a fresh run
        keep = done if done > 0 else None
        self.train_f, self.train_w, old = self._open("train-log.csv", TRAIN_HEADER, keep, "epoch")
        self.val_f, self.val_w, _ = self._open("val-log.csv", VAL_HEADER, keep, "epoch")
        self.step = max((int(r["step"]) for r in old), default=0)
        if done == 0:
            self.state = {"train_seconds_before": 0.0}
        else:  # a killed run never reached close(): take the time checkpointed at its last finished epoch
            self.state["train_seconds_before"] = max(self.state.get("train_seconds_before", 0.0),
                                                     self.state.get("train_seconds_at_epoch_end", 0.0))
        self.state["lr0_actual"] = float(trainer.optimizer.param_groups[0].get("initial_lr",
                                         trainer.optimizer.param_groups[0]["lr"]))
        self.state["optimizer_actual"] = type(trainer.optimizer).__name__
        self.state["accumulate"] = int(getattr(trainer, "accumulate", 1))
        self._save_state()
        self.t_fit0 = self.t_epoch0 = time.time()
        self.started = True
        print(f"[train] {self.tag} start_epoch={done + 1} step={self.step} optimizer={self.state['optimizer_actual']} "
              f"lr0={self.state['lr0_actual']:.6g} accumulate={self.state['accumulate']}", flush=True)

    def on_train_epoch_start(self, trainer) -> None:
        self.t_epoch0 = time.time()
        self.cur_epoch = trainer.epoch

    def log_step(self, trainer) -> None:
        import torch
        self.step += 1
        loss = loss_sum(trainer.loss_items)
        lr = float(trainer.optimizer.param_groups[0]["lr"])
        mem = torch.cuda.memory_reserved() / 2 ** 20 if torch.cuda.is_available() else 0.0
        self.train_w.writerow([self.tag, utc_ms(), self.step, trainer.epoch + 1, f"{loss:.6f}", f"{lr:.8g}", f"{mem:.0f}"])
        self.train_f.flush()

    def on_model_save(self, trainer) -> None:
        ep = trainer.epoch + 1
        if trainer.best_fitness is not None and trainer.fitness is not None and trainer.best_fitness == trainer.fitness:
            self.state["best_epoch"] = ep
        if ep == self.baseline_epoch:
            from ultralytics.utils.torch_utils import strip_optimizer
            dst = Path(trainer.wdir) / "baseline.pt"
            shutil.copyfile(trainer.last, dst)  # last.pt has just been written for this epoch
            strip_optimizer(dst)
            self.state["baseline_epoch"] = ep
            print(f"[train] {self.tag} baseline.pt <- last.pt at end of epoch {ep}", flush=True)
        self._save_state()

    def on_fit_epoch_end(self, trainer) -> None:
        # Ultralytics final_eval() re-fires this event with epoch+1 for best.pt — not a training epoch, skip it
        if trainer.epoch != getattr(self, "cur_epoch", None) or trainer.epoch in self.logged_epochs:
            return
        self.logged_epochs.add(trainer.epoch)
        m = trainer.metrics or {}
        ep = trainer.epoch + 1
        val_loss = sum(float(v) for k, v in m.items() if k.startswith("val/") and k.endswith("_loss"))
        map50 = float(m.get("metrics/mAP50(B)", 0.0))
        self.val_w.writerow([self.tag, utc_ms(), ep, self.step, f"{val_loss:.6f}", f"{map50:.6f}"])
        self.val_f.flush()
        self.epoch_secs.append(time.time() - self.t_epoch0)
        elapsed = self.state.get("train_seconds_before", 0.0) + time.time() - self.t_fit0
        self.state["train_seconds_at_epoch_end"] = elapsed
        self._save_state()
        tsum = loss_sum(trainer.tloss)
        print(f"[progress] epoch {ep}/{trainer.epochs} step={self.step} train_loss={tsum:.4f} val_loss={val_loss:.4f} "
              f"val_mAP50={map50:.4f} mAP50-95={float(m.get('metrics/mAP50-95(B)', 0)):.4f} elapsed={elapsed:.0f}s",
              flush=True)
        # time guard (never via Ultralytics `time=`): stop after this epoch if the next one would not fit
        nxt = max(self.epoch_secs[-3:]) if self.epoch_secs else 0
        if ep < trainer.epochs and ep >= self.min_epochs and elapsed + nxt > self.max_s:
            print(f"[train] {self.tag} time guard: elapsed {elapsed:.0f}s + next epoch ~{nxt:.0f}s > "
                  f"{self.max_s:.0f}s -> stopping after epoch {ep}", flush=True)
            self.stopped_early = True
            self.state["stopped_early_after_epoch"] = ep
            self._save_state()
            trainer.stop = True

    def close(self) -> float:
        for f in (self.train_f, self.val_f):
            if f:
                f.close()
        total = self.state.get("train_seconds_before", 0.0)
        if getattr(self, "started", False):  # only count time when training really ran
            total += time.time() - self.t_fit0
            self.started = False
        self.state["train_seconds_before"] = total
        self._save_state()
        return total


# ----------------------------------------------------------------------------------------------- outputs
def plot_curves(out: Path, tag: str) -> None:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    tr = list(csv.DictReader(open(out / "train-log.csv")))
    va = list(csv.DictReader(open(out / "val-log.csv")))
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(13, 4.6), dpi=110)
    if tr:
        steps = [int(r["step"]) for r in tr]
        loss = [float(r["train_loss"]) for r in tr]
        a1.plot(steps, loss, color="#9db4d6", lw=0.7, label="train_loss (per step)")
        k = max(1, len(loss) // 50)
        ma = [sum(loss[max(0, i - k + 1):i + 1]) / len(loss[max(0, i - k + 1):i + 1]) for i in range(len(loss))]
        a1.plot(steps, ma, color="#1f4e8c", lw=1.6, label=f"train_loss (moving avg {k})")
    if va:
        a1.plot([int(r["step"]) for r in va], [float(r["val_loss"]) for r in va], "o-", color="#c4561d", lw=1.6,
                ms=3.5, label="val_loss (per epoch)")
        a2.plot([int(r["epoch"]) for r in va], [float(r["val_metric"]) for r in va], "o-", color="#2a8a4a", lw=1.6,
                ms=3.5, label="val mAP50")
        a2.axvline(BASELINE_EPOCH, color="#888", ls="--", lw=1)
        a2.text(BASELINE_EPOCH, 0.02, " baseline (epoch 3)", color="#555", fontsize=8)
    a1.set(title="Loss (box + cls + dfl)", xlabel="optimizer step", ylabel="loss")
    a2.set(title="Validation mAP50", xlabel="epoch", ylabel="mAP50", ylim=(0, 1))
    for a in (a1, a2):
        a.grid(alpha=0.3)
        a.legend(fontsize=8, frameon=False)
    fig.suptitle(f"{tag} · YOLO11s fine-tune · construction-site-safety v28", fontsize=10)
    fig.tight_layout()
    fig.savefig(out / "curves.png")
    plt.close(fig)


def main() -> None:
    args = parse_args()
    nonce, tag, seed = env_identity()
    random.seed(seed)
    args.out.mkdir(parents=True, exist_ok=True)
    args.runs.mkdir(parents=True, exist_ok=True)

    data = build_smoke_dataset(args.data, args.runs / "smoke_data", seed) if args.smoke else args.data
    if not (data / "data.yaml").exists():
        sys.exit(f"[fatal] {data}/data.yaml not found — run download.py first (or set DATA_DIR)")
    if (data / "test").exists():
        print(f"[warn] {data}/test exists; it is NOT used (data yaml below has no test key)", flush=True)
    data_yaml = args.runs / "data_abs.yaml"
    names = write_data_yaml(data, data_yaml)

    import torch
    from ultralytics import YOLO, __version__ as ul_version
    if args.device is None:
        args.device = "0" if torch.cuda.is_available() else "cpu"
    if "," in str(args.device):
        sys.exit("[fatal] use one GPU for training (custom per-step callbacks are lost under Ultralytics DDP)")

    run_dir = args.runs / args.name
    last = run_dir / "weights" / "last.pt"
    if args.fresh and run_dir.exists():
        shutil.rmtree(run_dir)
    resume = last.exists() and not args.fresh
    if resume:
        ck = torch.load(last, map_location="cpu", weights_only=False)
        if int(ck.get("epoch", -1)) < 0:  # Ultralytics strips last.pt (epoch=-1) when a run has finished
            sys.exit(f"[fatal] {run_dir} already finished training — nothing to resume. Use --fresh to train again.")
        print(f"[train] resuming from {last} (finished epochs: {int(ck['epoch']) + 1})", flush=True)
        del ck
    if not resume:
        run_dir.mkdir(parents=True, exist_ok=True)
    logger = LiveLogger(tag, args.out, run_dir, BASELINE_EPOCH if not args.smoke else min(BASELINE_EPOCH, args.epochs),
                        args.max_minutes, MIN_EPOCHS if not args.smoke else 1)

    model_path = Path(args.model)
    if not model_path.is_absolute() and not model_path.exists():
        model_path = args.runs / model_path.name  # Ultralytics downloads the official asset to this path
    model = YOLO(str(last) if resume else str(model_path))
    for ev in ("on_pretrain_routine_start", "on_train_start", "on_train_epoch_start", "on_model_save", "on_fit_epoch_end"):
        model.add_callback(ev, getattr(logger, ev))

    overrides = dict(
        data=str(data_yaml), epochs=args.epochs, imgsz=args.imgsz, batch=args.batch, nbs=args.batch,
        seed=seed, deterministic=True, device=args.device, workers=args.workers, optimizer=args.optimizer,
        project=str(args.runs), name=args.name, exist_ok=True, val=True, save=True, plots=not args.smoke,
        cache=False if args.cache == "false" else args.cache, verbose=True,
    )
    if args.lr0 is not None:
        overrides["lr0"] = args.lr0
    assert "time" not in overrides, "Ultralytics time= overrides epochs — never use it"
    print(f"[train] {tag} nonce={nonce} seed={seed} base={model_path.name} epochs={args.epochs} imgsz={args.imgsz} "
          f"batch={args.batch} device={args.device} resume={resume} ultralytics={ul_version}", flush=True)
    try:
        model.train(resume=True) if resume else model.train(**overrides)
    finally:
        train_seconds = logger.close()

    # ------------------------------------------------------------------ collect artefacts
    wdir = run_dir / "weights"
    best, base = wdir / "best.pt", wdir / "baseline.pt"
    for p in (best, base):
        if not p.exists():
            sys.exit(f"[fatal] missing {p}")
    out_w = args.out / "weights"
    out_w.mkdir(parents=True, exist_ok=True)
    files = []
    for p in (best, base):
        dst = out_w / p.name
        shutil.copyfile(p, dst)
        files.append({"name": p.name, "sha256": sha256_file(dst), "bytes": dst.stat().st_size})

    st = logger.state
    epochs_done = len(list(csv.DictReader(open(args.out / "val-log.csv"))))
    cfg_path = args.out / "train-config.json"
    old = json.loads(cfg_path.read_text()) if cfg_path.exists() else {}
    keep_thr = old.get("conf_threshold") if old.get("conf_threshold_source", "").startswith("val_eval") else None
    write_json(cfg_path, {
        "tag": tag,
        "base_model": BASE_MODEL,
        "method": "finetune",
        "seed": seed,
        "epochs": args.epochs,
        "epochs_completed": epochs_done,
        "batch_size": args.batch,
        "learning_rate": st.get("lr0_actual"),
        "optimizer": st.get("optimizer_actual", args.optimizer),
        "image_size": args.imgsz,
        "gpus": 1,
        "conf_threshold": keep_thr if keep_thr is not None else 0.25,
        "conf_threshold_source": old.get("conf_threshold_source") if keep_thr is not None
        else "placeholder — run val_eval.py to choose it on validation",
        "selected_checkpoint": "best.pt",
        "selected_checkpoint_rule": "Ultralytics best fitness on the Validation Set (never the Test Set)",
        "baseline_checkpoint": f"baseline.pt (end of epoch {st.get('baseline_epoch', BASELINE_EPOCH)})",
        "classes": names,
        "nonce": nonce,
        "deterministic": True,
        "nbs": args.batch,
        "time_limit_guard_minutes": args.max_minutes,
        "stopped_early_after_epoch": st.get("stopped_early_after_epoch"),
        "ultralytics": ul_version,
        "torch": torch.__version__,
        "device": str(args.device),
        "smoke": bool(args.smoke),
    })
    write_json(args.out / "model-card.json", {
        "tag": tag,
        "base_model": BASE_MODEL,
        "train_seconds": round(train_seconds, 1),
        "best_epoch": st.get("best_epoch"),
        "baseline_epoch": st.get("baseline_epoch"),
        "epochs_completed": epochs_done,
        "files": files,
    })
    plot_curves(args.out, tag)
    print(f"[done] {tag} train_seconds={train_seconds:.1f} best_epoch={st.get('best_epoch')} "
          f"files={[(f['name'], f['sha256'][:12]) for f in files]} -> {args.out}", flush=True)


if __name__ == "__main__":
    main()
