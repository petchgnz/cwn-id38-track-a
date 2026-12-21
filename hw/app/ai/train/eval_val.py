"""DESIGN.md name for M3: same as val_eval.py (choose conf_threshold on validation, write val_predictions.jsonl)."""
import runpy
from pathlib import Path

runpy.run_path(str(Path(__file__).resolve().parent / "val_eval.py"), run_name="__main__")
