# Software Requirements Specification · SiteGate (โจทย์ 7 · แทร็ก A)

**ระบบ:** SiteGate — ตรวจอุปกรณ์ความปลอดภัย 3 อย่างจากภาพคนงานหน้าประตูไซต์ (นับ `Person` · `NO-Hardhat` · `NO-Mask` · `NO-Safety Vest`)  
**แทร็ก:** A (YOLO11s Fine-tune · FastAPI Micro-batching · NGINX `least_conn`)  
**เลขผู้สอบ:** 38 · **Nonce:** `6aagwb3d9ukn` · **SEED:** `2880341677` · **ป้ายเครื่อง (`tag`):** `hw-38a-6aagwb`  
**อ้างอิง:** [USER-STORIES.md](USER-STORIES.md) · ไฟล์โจทย์ `problems/07_sitegate.md` · โจทย์กลาง `README.md` ของการบ้าน

---

## 0. คำที่ใช้ในเอกสาร

| คำ | ความหมาย |
|---|---|
| `P` | จำนวนกรอบ `Person` ที่ `conf ≥ conf_threshold` (จำนวนคนในภาพ) |
| `NH` | จำนวนกรอบ `NO-Hardhat` (คนไม่ใส่หมวกนิรภัย) |
| `NM` | จำนวนกรอบ `NO-Mask` (คนไม่ใส่หน้ากาก) |
| `NV` | จำนวนกรอบ `NO-Safety Vest` (คนไม่ใส่เสื้อสะท้อนแสง) |
| รายการ | ภาพ 1 ไฟล์ |
| ชุด | ภาพที่ส่งพร้อมกันในการกดส่ง 1 ครั้ง |
| หน่วยงาน | ไซต์ 1 = `U1` (`staff1`) · ไซต์ 2 = `U2` (`staff2`) |
| P (ใน G6) | จำนวนรายการ **ปกติ** ที่ `QUEUED` + `PROCESSING` ทั้งระบบ (คนละความหมายกับ `P` จำนวนคน — ในเอกสารนี้ใช้ `P_queue` เมื่อต้องแยก) |

---

## 1. Functional Requirements (FR)

| รหัส | ชื่อข้อกำหนด | รายละเอียด |
|---|---|---|
| **FR-01** | การยืนยันตัวตน | หน้า `/login` และ API `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` ตรวจชื่อผู้ใช้/รหัสผ่าน (hash) สร้าง session cookie `HttpOnly` แสดงข้อความใน `login-error` เมื่อผิด |
| **FR-02** | ส่งภาพเป็นชุดและงานด่วน | หัวหน้ากะ (`staff1`/`U1`, `staff2`/`U2`) ส่งภาพที่ `/submit` (`POST /api/submit` multipart: `files[]`, `urgent`) ชุดปกติ 1–30 ภาพ ชุดด่วน 1–5 ภาพ ตรวจ G1 · G2 · G3 · G6 ครบก่อนบันทึก ผิดข้อใดปฏิเสธทั้งชุด ไม่บันทึกแถวใด แสดงข้อความใน `submit-error` · G6 ตอบ HTTP 429 + `Retry-After` |
| **FR-03** | Outbox ใน PostgreSQL | ชุดที่ผ่านการตรวจ บันทึก 1 แถวต่อ 1 ภาพในตาราง `items` สถานะ `QUEUED` · `attempts = 0` · `seq = NULL` · `urgent` · `unit_code` ของผู้ส่ง · `submit_date` ตาม Asia/Bangkok ในธุรกรรมเดียวกับการตรวจ G6 |
| **FR-04** | Dispatcher (G4 · G5) | หยิบรายการจาก Outbox ด้วย `FOR UPDATE SKIP LOCKED` ตามลำดับด่วน 4 : ปกติ 1 ให้ `seq` เมื่อหยิบครั้งแรก ส่ง `POST /v1/detect` ไป NGINX (`AI_BASE_URL`) พร้อม `Authorization: Bearer <AI_API_KEY>` และ `X-Attempt` timeout 60 วินาที ลองรวมไม่เกิน 3 ครั้ง ครบแล้วไม่สำเร็จ → `ERROR` บันทึก `X-Request-Id` และ `X-Upstream` ตามที่ได้รับ |
| **FR-05** | ตัดสินสถานะ (Rule Engine) | เว็บคำนวณสถานะจาก `answer = {P, NH, NM, NV}` ตาม R1–R4 และ G7 ด้วยโมดูลเดียว `web/lib/rules.ts` ใช้โค้ดเดียวกันทั้ง `AI_MODE=mock` และ `AI_MODE=gpu` · ฝั่ง GPU/mock ไม่คิดสถานะ |
| **FR-06** | หน้าผล `/results` | แสดงทุกรายการที่ผู้ใช้มีสิทธิ์เห็นในหน้าเดียว ไม่แบ่งหน้า (≥ 300 แถว) รายการใหม่อยู่บน `result-row` มี `data-item` · `data-unit` · `data-urgent` · `data-status` · `data-original-status` · `data-seq` · `data-attempts` · `data-upstream` · `data-request-id` และแสดงค่า P · NH · NM · NV |
| **FR-07** | การแก้ผลพร้อมประวัติ (G8) | เฉพาะ `reviewer1` เห็นปุ่ม `override-open` เปิดกล่องโต้ตอบ (`override-status`, `override-reason`, `override-submit`, `override-error`) เรียก `POST /api/items/:id/override` เหตุผล ≥ 10 ตัวอักษร คง `original_status` บันทึก `overrides` แบบเพิ่มอย่างเดียว (สถานะก่อน/หลัง ผู้แก้ เวลา เหตุผล) |
| **FR-08** | รายงานรายวันและ CSV (G9–G11) | `/report` เลือกวัน (`report-date` ค่าเริ่มต้นวันนี้ Asia/Bangkok) แสดง `report-row` ต่อไซต์ อัตราปกติ สีแดงเมื่อ < 90.0 และ `report-export-csv` (`GET /api/report/csv?date=YYYY-MM-DD`) คอลัมน์ตาม G11 |
| **FR-09** | หน้าสถานะระบบ `/telemetry` | เฉพาะ `admin1` · แสดง `telemetry-pending` (รายการปกติ `QUEUED` + `PROCESSING`) และ `upstream-row` ต่อ upstream (`data-upstream`, `data-state`, `data-count`) อัปเดตทุก 2 วินาที |
| **FR-10** | การบังคับสิทธิ์ (G12) | ตรวจสิทธิ์ทั้งระดับหน้า (redirect `/login` หรือ 403) และระดับ API (401/403) ตามเมทริกซ์ G12 · หัวหน้ากะเห็นเฉพาะไซต์ตัวเอง |
| **FR-11** | `build-stamp` และ health | ทุกหน้ามี `build-stamp` แสดง `STUDENT_TAG=hw-38a-6aagwb` · `AI_MODE` · short commit · เวลา UTC ของเซิร์ฟเวอร์ (+ Vast.ai instance id ในโหมด GPU) · `GET /api/health` → 200 `{"status":"ok"}` เมื่อเว็บและฐานข้อมูลพร้อม |
| **FR-12** | โหมดจำลองและ Test API | `AI_MODE=mock` ใช้ container `nginx` + `mock-ai-0` + `mock-ai-1` ที่ตอบตาม API contract เดียวกับ GPU · ค่ามาจากชื่อไฟล์ `p<P>_nh<NH>_nm<NM>_nv<NV>` (ต่อท้ายได้) ค่าตั้งต้น `p3_nh0_nm0_nv0` · `poison` → 500 ทุกครั้ง · `fail2` → 500 ในครั้งที่ 1–2 · `POST /api/test/reset` และ `POST /api/test/dispatcher` เปิดเมื่อ `ENABLE_TEST_API=1` + `X-Test-Key: hw-test-key` |
| **FR-13** | โหมดบั๊ก `BUG_MODE=1` | ทำให้กติกาผิดที่ค่าขอบ 3 ข้อ (R2 · R3 · G3) ตาม `BUGS-SECRET.md` อ่านค่าที่ `web/lib/rules.ts` ที่เดียว ไม่แสดงคำใบ้บนหน้าเว็บ |
| **FR-14** | เตรียมข้อมูลและเทรน (`ai/train/`) | ดาวน์โหลด `construction-site-safety` รุ่น 28 (Roboflow, YOLO format) ใช้ Training Set 2,605 ภาพ · Validation Set 114 ภาพ · **ไม่ใช้ Test Set 82 ภาพ** · เทรน `yolo11s.pt` ครบ 10 คลาส ≥ 10 epoch ด้วย `SEED=2880341677` ช่วง `train` ≤ 60 นาที บันทึก `baseline.pt` เมื่อจบ epoch 3 และ `best.pt` · สร้าง `split.json` · `DATA-CARD.md` · `train-config.json` · `train-log.csv` · `val-log.csv` · `val_predictions.jsonl` · สำเนา `data.yaml` |
| **FR-15** | Serving 2 GPU และชุดวัดผล (`ai/serving/`, `ai/bench/`) | FastAPI + micro-batching พอร์ต `8101–8104` (GPU 0) และ `8201–8204` (GPU 1) หลัง NGINX พอร์ต `8080` (`least_conn` + failover + `log_format hw`) · สคริปต์วัดคุณภาพ 82 ภาพของชุดวัดผลลับตาม `ORDER` (`baseline_predictions.jsonl`, `predictions.jsonl`) · `loadgen` แบบ c1/c2/c3 (`loadgen_raw.jsonl`, `summary.json`) · ทดสอบ failover (`failover_timeline.json`) |

---

## 2. Business Rules (BR) — G1–G12 และ R1–R4 (ครบ 16 ข้อ)

หมายเหตุการคำนวณ
- ค่าขอบที่เป็นทศนิยมหรือร้อยละเทียบด้วย **จำนวนเต็ม** เสมอ (เช่น R3 ใช้ `NV × 100 ≤ 50 × P` · G10 ใช้หน่วย 0.1%)
- จำนวนตัวอักษรนับเป็น **Unicode code point หลังตัดช่องว่างหัวท้าย** (สระและวรรณยุกต์ไทยนับ 1 ตัวต่อ 1 code point)
- 5 MB = 5 × 1024 × 1024 = **5,242,880 ไบต์**

### 2.1 กติกากลาง (G1–G12)

| รหัส | เรื่อง | นิยามกติกา | ค่าขอบ 3 จุด (ต่ำกว่าเส้น · เท่ากับเส้น · สูงกว่าเส้น) |
|---|---|---|---|
| **G1** | ขนาดชุด | ชุดละ 1–30 รายการ ว่างหรือเกินปฏิเสธทั้งชุด | • **ค่าขอบของโจทย์:** 30 → รับ · 31 → ปฏิเสธทั้งชุด · 0 → ปฏิเสธ<br>• **เส้นบน 30:** 29 → รับ · 30 → รับ · 31 → ปฏิเสธทั้งชุด<br>• **เส้นล่าง 1:** 0 → ปฏิเสธ · 1 → รับ · 2 → รับ |
| **G2** | ขนาดรายการ | ภาพ JPG หรือ PNG ไม่เกิน 5 MB (ตรวจ magic bytes) · มีรายการใดผิด ปฏิเสธทั้งชุด (ข้อความ 1–500 ตัวอักษรไม่ใช้ในโจทย์นี้ เพราะรับเฉพาะภาพ) | • **ค่าขอบของโจทย์:** 5 × 1024 × 1024 ไบต์ → รับ · มากกว่านั้น 1 ไบต์ → ปฏิเสธ<br>• **เส้น 5,242,880 ไบต์:** 5,242,879 → รับ · 5,242,880 → รับ · 5,242,881 → ปฏิเสธทั้งชุด<br>• **ชนิด:** JPG → รับ · PNG → รับ · ไฟล์อื่น (เช่น ข้อความที่ตั้งชื่อ `.jpg`) → ปฏิเสธทั้งชุด |
| **G3** | งานด่วน | หัวหน้ากะติ๊ก "ด่วน" ได้ทั้งชุด · ชุดด่วนมีได้ไม่เกิน 5 รายการ | • **ค่าขอบของโจทย์:** 5 → รับ · 6 → ปฏิเสธทั้งชุด<br>• **เส้น 5:** 4 → รับ · 5 → รับ · 6 → ปฏิเสธทั้งชุด |
| **G4** | ลำดับ 4 : 1 | Dispatcher หยิบรายการด่วนก่อนรายการปกติ · เมื่อมีรายการปกติรออยู่ หยิบด่วนติดกันได้ไม่เกิน 4 รายการ รายการถัดไปต้องเป็นปกติ · ในกลุ่มเดียวกันเรียงตามเวลาที่รับ · วัดจาก `data-seq` | • **เส้น 4 (มีปกติรอ):** ด่วนติดกัน 3 → ถัดไปเป็นด่วนได้ · ด่วนติดกัน 4 → ถัดไปต้องเป็นปกติ · (ด่วนติดกัน 5 ขณะมีปกติรอ → ผิดกติกา)<br>• ไม่มีปกติรอ → ด่วนติดกันกี่รายการก็ได้ |
| **G5** | ลองซ้ำ 3 ครั้ง | รายการที่ประมวลผลไม่สำเร็จ (HTTP ไม่ใช่ 200 หรือเกิน 60 วินาที หรือเชื่อมต่อไม่ได้) ถูกส่งรวมไม่เกิน 3 ครั้ง · ไม่สำเร็จครบ 3 ครั้ง → `ERROR` ไม่มีครั้งที่ 4 · หัวหน้ากะส่งรายการนั้นใหม่ได้ | • **เส้น 3 ครั้ง:** ล้มเหลว 1 ครั้งแล้วครั้งที่ 2 สำเร็จ → ได้ผลปกติ (`data-attempts=2`) · ล้มเหลว 2 ครั้งแล้วครั้งที่ 3 สำเร็จ → ได้ผลปกติ (`data-attempts=3`) · ล้มเหลว 3 ครั้ง → `ERROR` (`data-attempts=3`)<br>• `data-attempts` ไม่เกิน 3<br>• **เส้น 60 วินาที:** ตอบ 200 ที่ 59 วินาที → สำเร็จ · 60 วินาที → สำเร็จ · 61 วินาที → เกินเวลา (นับเป็นล้มเหลว) |
| **G6** | เพดาน 429 | `P_queue` = จำนวนรายการ **ปกติ** ที่ `QUEUED` + `PROCESSING` ทั้งระบบ · ชุดปกติขนาด n ถูกรับเมื่อ `P_queue + n ≤ 200` · เกินแล้วปฏิเสธทั้งชุดด้วย HTTP 429 + `Retry-After = max(60, ⌈(P_queue + n − 200) ÷ 8⌉ × 60)` วินาที · ชุดด่วนไม่ถูกนับและไม่ถูกปฏิเสธด้วยกติกานี้ | • **เส้น 200:** `P_queue + n` = 199 → รับ · 200 → รับ · 201 → 429 และ `Retry-After: 60`<br>• **ช่วงของ `Retry-After`:** 208 → 60 · 209 → 120 · 216 → 120 · 217 → 180<br>• ชุดด่วน 5 รายการขณะ `P_queue` = 200 → รับ |
| **G7** | ลำดับสถานะ | รายการที่เข้าหลายเงื่อนไข ใช้สถานะที่สำคัญที่สุด: `INVALID` > `ALERT` > `WARN` > `OK` | ไม่มีตัวเลข · ตัวอย่าง: `p16_nh1_nm0_nv0` (R4 + R1) → `INVALID` · `p5_nh0_nm1_nv3` (R2 `WARN` + R3 `ALERT`) → `ALERT` · `p5_nh0_nm1_nv1` (R2 `WARN` + R3 `WARN`) → `WARN` |
| **G8** | การแก้ผล | ผู้จัดการความปลอดภัย (`reviewer1`) เท่านั้น · เหตุผล ≥ 10 ตัวอักษร · เก็บสถานะเดิม ผู้แก้ และเวลา | • **เส้น 10 ตัวอักษร:** 9 → ปฏิเสธ (`override-error`) · 10 → รับ · 11 → รับ |
| **G9** | อัตราปกติรายวัน | `OK ÷ (OK + WARN + ALERT) × 100` ปัดครึ่งขึ้นเหลือทศนิยม 1 ตำแหน่ง · ใช้สถานะหลังการแก้ผล · ไม่นับ `INVALID` และ `ERROR` · ตัวหารเป็น 0 แสดง `NA` · วันของรายการคือวันที่ส่งตามเวลา Asia/Bangkok | ไม่มีค่าขอบในโจทย์ · ตัวอย่าง: ตัวหาร 0 → `NA` · 2 ÷ 3 → `66.7` · 9 OK ÷ 10 (มี 1 INVALID, 1 ERROR) → `90.0` · ปัด: 1,799 ÷ 2,000 = 89.95 → `90.0` |
| **G10** | สีแดงในรายงาน | อัตราปกติ **ต่ำกว่า 90.0** (เกณฑ์ของโจทย์ 7) → แดง (`data-alert="red"`) · `NA` ไม่แดง · เทียบด้วยจำนวนเต็ม `rate10 = floor((2000 × OK + D) ÷ (2 × D))` โดย `D = OK + WARN + ALERT` แดงเมื่อ `rate10 < 900` | • **เส้น 90.0:** 89.9 → แดง · 90.0 → ไม่แดง · 90.1 → ไม่แดง |
| **G11** | ไฟล์ CSV | ปุ่มดาวน์โหลดรายงานรายวัน คอลัมน์ตามลำดับ: `date,unit,total,ok,warn,alert,invalid,error,ok_rate` | ไม่มีตัวเลข · ตรงลำดับ 9 คอลัมน์ · `total = ok + warn + alert + invalid + error` · ค่าตรงกับ `report-row` |
| **G12** | สิทธิ์ | หัวหน้ากะ: ส่งและดูผลของไซต์ตัวเอง · ผู้จัดการความปลอดภัย: ดูทุกไซต์ แก้ผล ดูรายงาน · เจ้าหน้าที่ไอที: ดูหน้า `/telemetry` อย่างเดียว | ไม่มีตัวเลข · `staff2` ไม่เห็นรายการ `U1` · `admin1` ส่งงานและแก้ผลไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ |

### 2.2 กติกาเฉพาะโจทย์ SiteGate (R1–R4)

ไม่เข้ากติกาใด → `OK` · ค่าขอบทุกจุดคัดลอกจากตารางค่าขอบของไฟล์โจทย์

| รหัส | เรื่อง | เงื่อนไข → สถานะ | ค่าขอบ 3 จุด (ต่ำกว่าเส้น · เท่ากับเส้น · สูงกว่าเส้น) |
|---|---|---|---|
| **R1** | หมวกนิรภัย | `NH ≥ 1` → `ALERT` | • **เส้น NH = 1:** `p5_nh0_nm0_nv0` → `OK` · `p5_nh1_nm0_nv0` → `ALERT` · `p5_nh2_nm0_nv0` → `ALERT` |
| **R2** | หน้ากาก | `NM = 1` → `WARN` · `NM ≥ 2` → `ALERT` | • **เส้น NM = 1:** `p5_nh0_nm0_nv0` → `OK` · `p5_nh0_nm1_nv0` → `WARN` · `p5_nh0_nm2_nv0` → `ALERT`<br>• **เส้น NM = 2:** `p5_nh0_nm1_nv0` → `WARN` · `p5_nh0_nm2_nv0` → `ALERT` · `p5_nh0_nm3_nv0` → `ALERT` |
| **R3** | เสื้อสะท้อนแสง | `NV ≥ 1` และ `NV × 100 ≤ 50 × P` → `WARN` · `NV ≥ 1` และ `NV × 100 > 50 × P` → `ALERT` | • **เส้น NV ÷ P = 50%:** `p4_nh0_nm0_nv1` (25%) → `WARN` · `p4_nh0_nm0_nv2` (50%) → `WARN` · `p4_nh0_nm0_nv3` (75%) → `ALERT` |
| **R4** | จำนวนคน | `P = 0` หรือ `P ≥ 16` (ให้ถ่ายแยกกลุ่ม) → `INVALID` | • **เส้น P = 1:** `p0_nh0_nm0_nv0` → `INVALID` · `p1_nh0_nm0_nv0` → `OK` · `p2_nh0_nm0_nv0` → `OK`<br>• **เส้น P = 16:** `p15_nh0_nm0_nv0` → `OK` · `p16_nh0_nm0_nv0` → `INVALID` · `p17_nh0_nm0_nv0` → `INVALID` |

---

## 3. Non-Functional Requirements (NFR · 8 ข้อ)

| รหัส | หมวด | ข้อกำหนดและเกณฑ์ตัวเลข |
|---|---|---|
| **NFR-01** | Serving SLO (`latency`) | การวัด Serving แทร็ก A (closed-loop think time 0 · warm-up 10 วินาที + วัด 60 วินาที · ยิงผ่าน NGINX `http://127.0.0.1:8080` · timeout 60 วินาที) ขั้นโหลดหนึ่งผ่านเมื่อ **p95 ของ `latency_ms` ≤ 500 ms** (nearest-rank บนคำขอที่สำเร็จ) **และ error rate < 1%** |
| **NFR-02** | คุณภาพโมเดล | บนชุดวัดผลลับ 82 ภาพ (640 × 640) โมเดลที่เทรนต้องได้ **`f1_no_hardhat` ≥ 0.800** และ **`f1_no_hardhat` ของโมเดลที่เทรน − ของ Baseline ≥ 0.050** (Baseline = checkpoint จบ epoch 3 ของการเทรนครั้งเดียวกัน ใช้ `conf_threshold` และ `imgsz` เดียวกัน) · ทศนิยม 3 ตำแหน่ง |
| **NFR-03** | ความพร้อมใช้ / Failover | ระบบแบบที่ 3 (8 process: `8101–8104` GPU 0 · `8201–8204` GPU 1 หลัง NGINX `least_conn` + `proxy_next_upstream error timeout non_idempotent`) หยุดกลุ่ม GPU 1 ที่วินาที 30 ของการทดสอบ 90 วินาที → **error ในช่วง [40, 90) = 0** · โหมดจำลอง: `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 รายการ → ไม่มี `ERROR` ครบ 20 |
| **NFR-04** | เวลาเริ่มระบบและความเร็วโหมดจำลอง | หลัง `cd hw/app && cp .env.example .env && docker compose up -d --build` → `GET http://127.0.0.1:3430/api/health` ตอบ 200 `{"status":"ok"}` **ภายใน 600 วินาที** · ชุด 30 รายการได้สถานะสุดท้ายครบ **ภายใน 60 วินาที** |
| **NFR-05** | ความปลอดภัย | ทุกคำขอจาก Dispatcher ไป NGINX มี `Authorization: Bearer <AI_API_KEY>` (ไม่มี/ผิด → 401) · ไม่ commit `.env` หรือ key จริง (`nginx.conf` ใช้ `include` ไฟล์ key แยกหรือ `<AI_API_KEY>`) · รหัสผ่านเก็บแบบ hash · cookie `HttpOnly` + `SameSite=Lax` · Test API ตรวจ `X-Test-Key` และเปิดเมื่อ `ENABLE_TEST_API=1` เท่านั้น · ไม่ส่งภาพชุดวัดผลลับออกนอกเครื่องที่เช่า |
| **NFR-06** | ความถูกต้องของข้อมูลและร่องรอย | Outbox ใช้ `FOR UPDATE SKIP LOCKED` + advisory lock กัน race ของ G4/G6 · การปฏิเสธทั้งชุดเป็น atomic (บันทึก 0 แถว) · `overrides` เป็น append-only และ `original_status` ไม่ถูกเขียนทับ · `X-Request-Id`/`X-Upstream` บันทึกตามที่ NGINX ส่ง ไม่สร้างเอง · ล็อก NGINX `log_format hw` ลงท้ายด้วย `hw-38a-6aagwb` |
| **NFR-07** | ทำซ้ำได้และกันข้อมูลรั่ว | `SEED = 2880341677` (จาก nonce `6aagwb3d9ukn`) ใช้กับทุกไลบรารีที่เทรนและการแบ่งข้อมูล · ห้ามใช้ Test Set 82 ภาพและชุดวัดผลลับในการเทรน เลือก checkpoint หรือเลือก `conf_threshold` · ห้ามใช้ `best.pt` ของบทเรียน · ช่วง `train` ≤ 60 นาที และ ≥ 10 epoch |
| **NFR-08** | ทดสอบอัตโนมัติได้ | ทุกหน้ามี `data-testid` และแอตทริบิวต์ `data-*` ครบตามข้อกำหนดเพื่อการตรวจ · `/results` ≥ 300 แถวในหน้าเดียว · ค่าคงที่ของกติกาทั้งหมดรวมใน `web/lib/rules.ts` ให้ทดสอบหน่วย (Vitest) และ E2E (Playwright) ได้ |

---

## 4. ตาราง User Story → Requirement (Traceability)

ทุกเรื่องระดับ **Must** มี Requirement ≥ 1 ข้อ

| User Story | ระดับ | FR | BR | NFR |
|---|---|---|---|---|
| **US-01** เข้าสู่ระบบตามบทบาทและไซต์ | Must | FR-01, FR-10 | G12 | NFR-05, NFR-08 |
| **US-02** อัปโหลดเป็นชุด 1–30 ภาพ | Must | FR-02, FR-03 | G1 | NFR-04, NFR-06 |
| **US-03** JPG/PNG ≤ 5 MB | Must | FR-02 | G2 | NFR-06 |
| **US-04** งานด่วน 1–5 ภาพ | Must | FR-02, FR-03 | G3 | NFR-06 |
| **US-05** ด่วนก่อนแบบ 4 : 1 | Must | FR-03, FR-04 | G4 | NFR-06 |
| **US-06** เพดานคิว 200 และ 429 | Must | FR-02, FR-03, FR-09 | G6 | NFR-06 |
| **US-07** ลองซ้ำ 3 ครั้ง | Must | FR-04, FR-12 | G5 | NFR-03, NFR-06 |
| **US-08** หมวกนิรภัย | Must | FR-05, FR-14 | R1, G7 | NFR-02, NFR-07 |
| **US-09** หน้ากาก | Must | FR-05, FR-14 | R2, G7 | NFR-02 |
| **US-10** เสื้อสะท้อนแสง | Must | FR-05, FR-14 | R3, G7 | NFR-02 |
| **US-11** จำนวนคนและลำดับสถานะ | Must | FR-05 | R4, G7 | NFR-08 |
| **US-12** ดูผลของไซต์ตัวเอง | Must | FR-06, FR-10 | G12 | NFR-05, NFR-08 |
| **US-13** แก้สถานะพร้อมเหตุผล | Must | FR-07, FR-10 | G8, G12 | NFR-05, NFR-06 |
| **US-14** รายงานรายวันและสีแดง | Must | FR-08, FR-10 | G9, G10, G12 | NFR-06, NFR-08 |
| **US-15** CSV | Must | FR-08 | G11 | NFR-08 |
| **US-16** `/telemetry` | Must | FR-09, FR-10 | G12 | NFR-03, NFR-05 |
| **US-17** รู้ผลเกือบทันที | Should | FR-04, FR-15 | G5 | NFR-01, NFR-04 |
| **US-18** ทำงานต่อเมื่อ GPU ฝั่งหนึ่งล่ม | Should | FR-04, FR-12, FR-15 | G5 | NFR-03, NFR-05 |
| **US-19** เห็น P · NH · NM · NV | Could | FR-05, FR-06 | R1–R4 | NFR-02 |
