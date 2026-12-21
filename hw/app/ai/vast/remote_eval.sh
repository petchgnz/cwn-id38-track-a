#!/usr/bin/env bash
# ช่วง eval (ต่อจาก val): เปิด c3 (2 GPU × 4 process หลัง NGINX) แล้ววัดชุดลับ baseline → trained ผ่าน 127.0.0.1:8080
set -uo pipefail
export NONCE=${NONCE:-6aagwb3d9ukn} STUDENT_TAG=${STUDENT_TAG:-hw-38a-6aagwb} SEED=${SEED:-2880341677}
cd ~/hw/app/ai
bash serve/cluster.sh c3 > ~/cluster_c3.log 2>&1; echo "C3_EXIT=$?" >> ~/cluster_c3.log
python3 eval/run_eval.py --model baseline > ~/eval_baseline.log 2>&1; echo "EXIT=$?" >> ~/eval_baseline.log
python3 eval/run_eval.py --model trained > ~/eval_trained.log 2>&1; echo "EXIT=$?" >> ~/eval_trained.log
