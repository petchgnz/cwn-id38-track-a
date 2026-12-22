# ความเห็นรอบ 1 จาก yolo2

APPROVED

ผมเปิดอ่านทุกไฟล์และรันทดสอบซ้ำบน CPU ด้วย weights จาก smoke run ของ B09 ผ่านตามเกณฑ์ทุกข้อ ยกเว้นการเปิด NGINX จริง เพราะเครื่องนี้ไม่มี nginx

- **`ai/serve/serve.py`**:
  - `GET /health` ตอบ 200 และโหลดครบทั้ง `trained` และ `baseline`
  - `POST /v1/detect` เลือกโมเดลตามช่อง `model`
  - `raw.boxes` มีทุกกรอบที่ conf ≥ 0.10 (conf ต่ำสุดที่เห็นคือ 0.1075) ส่วน `conf_threshold` อ่านจาก `train-config.json` และ `imgsz` = 640
  - `answer` นับ P NH NM NV ที่ conf ≥ threshold
  - micro-batch ใช้ `MAX_BATCH` และรอ 5 ms
  - ยิงพร้อมกัน 6 คำขอได้ผลตรงกันทุกครั้ง ส่วนภาพเสีย JSON เสีย และ model ผิด ได้ 400 ทั้งหมด
- **`cluster.sh`**:
  - `c3` เปิดครบ 8 process: พอร์ต 8101–8104 ใช้ `CUDA_VISIBLE_DEVICES=0` และ 8201–8204 ใช้ `CUDA_VISIBLE_DEVICES=1` (ตรวจจาก environment ของ process จริง)
  - `stop-gpu1` ปิดเฉพาะ 820x และ GPU 0 ยังตอบ 200
  - `stop` ปิดได้หมด
- **`nginx.conf`, `nginx_c1.conf`, `nginx_c2.conf`**: ตรวจด้วยการอ่านเท่านั้น
  - log ไปที่ `/root/hw/results/serving/`
  - `log_format hw` ลงท้ายด้วย `hw-38a-6aagwb`
  - key มาจาก `include /root/hw/api_key.conf` จึงไม่มี key จริงในไฟล์
  - มี `least_conn`, `max_fails=1 fail_timeout=10s` และ `proxy_next_upstream error timeout non_idempotent`
- **`run_eval.py`**: ตรวจด้วยการอ่านและ compile เท่านั้น ไม่ได้รันผ่าน NGINX
  - เรียงตาม `ORDER` ด้วย sha256 ของ nonce:id และส่งพร้อมกัน 4 คำขอที่ `127.0.0.1:8080`
  - อ่าน `X-Request-Id`/`X-Upstream` จาก header ไม่ได้สร้างเอง
  - เมื่อ error บันทึก `answer: null` พร้อม `error`
  - ช่องข้อมูลตรงกับ schema ใน README

ข้อสังเกตที่ไม่ทำให้ตก:
- DESIGN §9 ตั้งชื่อไว้ว่า `ai/serving/server.py` และ `start_cluster.sh` แต่ใบงานนี้กำหนดเป็น `ai/serve/serve.py` และ `cluster.sh` ผมจึงตรวจตามใบงาน
- ใน smoke run ของ B09 (เทรนแค่ 2 epoch) `best.pt` กับ `baseline.pt` ให้ผลเหมือนกัน ทั้ง serve.py และ `val_predictions.jsonl` ของ B09 เอง จึงเป็นเรื่องของ smoke run ไม่ใช่ข้อผิดของ serve.py
- ตอนนี้ไม่มี venv ไหนในเครื่องที่ติดตั้ง fastapi กับ uvicorn ผมต้องติดตั้งชั่วคราวใน `/tmp` เพื่อทดสอบ แล้วลบทิ้งแล้ว ก่อนรันจริงต้อง `pip install -r ai/serve/requirements.txt` ก่อน
