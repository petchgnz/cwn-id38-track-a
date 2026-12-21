"""DESIGN.md name for M1: download.py (Roboflow v28, train+valid only) then make_split.py (split.json, DATA-CARD.md, data.yaml).

    ROBOFLOW_API_KEY=... python prepare_data.py
"""
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
for script in ("download.py", "make_split.py"):
    rc = subprocess.call([sys.executable, str(HERE / script), *sys.argv[1:]] if script == "make_split.py" else
                         [sys.executable, str(HERE / script)])
    if rc:
        sys.exit(rc)
