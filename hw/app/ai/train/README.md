# ai/train · YOLO11s fine-tune (Problem 7 · Track A · `hw-38a-6aagwb`)

All scripts read `NONCE` · `STUDENT_TAG` · `SEED` from the environment (defaults = this exam: `6aagwb3d9ukn` ·
`hw-38a-6aagwb` · `2880341677`) and stop if `SEED != int(sha256(NONCE)[:8], 16)`. Every CSV/JSONL row has `tag`.
Classes are looked up by **name** in `data.yaml` (`Person` · `NO-Hardhat` · `NO-Mask` · `NO-Safety Vest`).

| env | default |
|---|---|
| `DATA_DIR` | `~/datasets/construction-site-safety-28` |
| `RESULTS_DIR` | `~/hw/results/train` |
| `HW_ROOT` | `~/hw` (Ultralytics runs go to `~/hw/runs`) |

```bash
export NONCE=6aagwb3d9ukn STUDENT_TAG=hw-38a-6aagwb SEED=2880341677
pip install -r requirements.txt            # + apt-get install -y libgl1 libglib2.0-0 if `import cv2` fails

# phase setup  (M1)
ROBOFLOW_API_KEY=... python download.py     # train 2605 + valid 114 · test/ deleted, never used
python make_split.py                        # split.json · DATA-CARD.md · data.yaml
# phase train  (M2) — one GPU, ≥ 10 epochs, no `time=`; re-run the same command to resume after a crash
python train.py --epochs 50                 # train-log.csv (every optimizer step) · val-log.csv (every epoch)
                                            # weights/best.pt · weights/baseline.pt (end of epoch 3)
                                            # train-config.json · model-card.json · curves.png
# phase eval   (M3)
python val_eval.py                          # conf_threshold → train-config.json · val_predictions.jsonl · val_summary.json

python train.py --smoke && python val_eval.py --smoke   # CPU pipeline test (2 epochs, 16 images) → runs/smoke/
```

* `--max-minutes 57` (default) stops **between** epochs, never before epoch 10, if the next epoch would pass the
  60-minute `train` phase. Lower `--epochs` instead if a full run does not fit.
* `prepare_data.py` / `eval_val.py` are the names used in `docs/DESIGN.md`; they call the scripts above.
* Serving (`ai/serve`) must use the same predict settings as `val_eval.py`: imgsz 640 · conf 0.10 for `raw.boxes`
  · IoU 0.7 · max_det 300 · `conf_threshold` from `train-config.json` · conf rounded to 4 decimals before counting.
