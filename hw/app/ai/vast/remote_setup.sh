#!/usr/bin/env bash
# ช่วง setup บนเครื่องที่เช่า (แทร็ก A · SiteGate): ติดตั้งแพ็กเกจ ดึง weights ตั้งต้น ดาวน์โหลดข้อมูล และเขียน split.json
# ROBOFLOW_API_KEY ส่งมากับคำสั่ง ssh เท่านั้น · download.py ดึง key ออกจาก env และไม่เขียนลงดิสก์
set -euo pipefail
export NONCE=${NONCE:-6aagwb3d9ukn} STUDENT_TAG=${STUDENT_TAG:-hw-38a-6aagwb} SEED=${SEED:-2880341677}
export DEBIAN_FRONTEND=noninteractive PIP_BREAK_SYSTEM_PACKAGES=1 PIP_ROOT_USER_ACTION=ignore
apt-get update -qq && apt-get install -y -qq nginx libgl1 libglib2.0-0 ffmpeg git rsync procps >/dev/null
systemctl disable --now nginx >/dev/null 2>&1 || true; pkill -x nginx || true
cd ~/hw/app/ai
pip install -q -r train/requirements.txt -r serve/requirements.txt
python3 -c "import torch,cv2;print('cuda',torch.cuda.is_available(),torch.cuda.device_count(),torch.__version__)"
cd ~/hw/app/ai/train && python3 -c "from ultralytics import YOLO;YOLO('yolo11s.pt');YOLO('yolo11n.pt')" >/dev/null
cd ~/hw/app/ai/train
python3 download.py
python3 make_split.py
ls -la ~/hw/results/train/
