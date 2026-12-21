#!/usr/bin/env bash
# ช่วง train → eval (validation) บนเครื่องที่เช่า · เปลี่ยน PHASE ทันทีก่อน/หลังเทรน เพื่อให้ช่วง train ไม่เกิน 60 นาที
set -uo pipefail
export NONCE=${NONCE:-6aagwb3d9ukn} STUDENT_TAG=${STUDENT_TAG:-hw-38a-6aagwb} SEED=${SEED:-2880341677}
cd ~/hw/app/ai/train
echo train > ~/hw/PHASE
python3 train.py --epochs "${EPOCHS:-50}" --max-minutes "${MAX_MIN:-50}" --cache ram --device 0 > ~/train.log 2>&1
echo "TRAIN_EXIT=$?" >> ~/train.log
echo eval > ~/hw/PHASE
python3 val_eval.py > ~/val_eval.log 2>&1
echo "VAL_EXIT=$?" >> ~/val_eval.log
