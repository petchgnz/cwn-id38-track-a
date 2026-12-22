# DELIVERY · SiteGate (โจทย์ 7 · แทร็ก A · YOLO11s)

- **เลขผู้สอบ:** 38 · **ป้ายเครื่อง:** `hw-38a-6aagwb` · วันที่ 2026-12-22
- **ที่มาของตัวเลขทุกตัว:** [test/TEST-REPORT.md](test/TEST-REPORT.md) · [test/TEST-PLAN.md](test/TEST-PLAN.md) · [test/BUG-HUNT.md](test/BUG-HUNT.md) · [test/PLAN-REVIEW.md](test/PLAN-REVIEW.md) · [results/serving/SERVING.md](results/serving/SERVING.md) · [results/serving/summary.json](results/serving/summary.json) · [results/train/COMPARE.md](results/train/COMPARE.md) · [results/train/model-card.json](results/train/model-card.json) · [results/deploy/E2E.md](results/deploy/E2E.md) · [results/cost.md](results/cost.md)
- **ลิงก์ทุกลิงก์ในไฟล์นี้นับจากโฟลเดอร์ `hw/`**

---

## 1. สรุปผู้บริหาร

- **สิ่งที่สร้าง:** เว็บ SiteGate ตรวจอุปกรณ์ความปลอดภัย 3 อย่าง (หมวกนิรภัย · หน้ากาก · เสื้อสะท้อนแสง) จากภาพคนงานหน้าประตูไซต์ มีส่งงานเป็นชุดและงานด่วน · Outbox + Dispatcher (ด่วน 4 : ปกติ 1 · ลองซ้ำ 3 ครั้ง · เพดานคิว 200 / HTTP 429) · Rule Engine R1–R4 / G7 · หน้าผลและการแก้ผล · รายงานรายวันและ CSV · `/telemetry` · NGINX `least_conn` + failover ไปยังเครื่องตรวจ 2 ชุด
- **คุณภาพโมเดล (YOLO11s · validation N = 114):** `f1_no_hardhat` baseline (`baseline.pt` = checkpoint จบ epoch 3) **0.529 → ที่เทรนแล้ว 0.96** (+0.431) · recall 0.486 → 0.973 · `status_agreement` 40.4 % → 89.5 % · ไม่พบ overfitting ที่มีนัยสำคัญ · เทรน 50 epoch ใช้ 615.6 วินาที
- **ผลทดสอบ (Playwright 64 TC · โหมดจำลอง):** รอบหลักผ่าน 63 / 64 (ล้ม `TC-SYS-02` เพราะ `build-stamp` แสดง commit `dev`) → แก้เว็บใน commit `7462395` แล้วรัน `TC-SYS-02` ซ้ำ **ผ่าน** และรันชุดเต็ม 64 TC ซ้ำบน build ที่แก้แล้ว (2026-12-22T04:25:58Z · 183 วินาที) → **ผลสุดท้าย 64 / 64 = 100 %** · P1 (Must) 56 / 56 · Test Case ขั้นต่ำของโจทย์ 18 / 18 · Vitest 101 / 101 · flaky 0 · ข้อบกพร่องที่ยังเปิด **0**
- **Bug hunt (`BUG_MODE=1`):** ชุดทดสอบเดิมจับบั๊กได้ **3 / 3** (กติกา G3 · R2 · R3) จาก TC ที่ล้มเพิ่มขึ้น 6 ข้อ
- **Serving (2× RTX 3090):** ความจุตาม SLO (p95 ≤ 500 ms · error < 1 %) `c1` **32** · `c2` **96** · `c3` **256** ผู้ใช้พร้อมกัน (c3 ÷ c1 = 8.00×) · error 0 ทุกระดับ · Failover หยุด GPU 1 ที่ 128 ผู้ใช้ → error **0** ทุกช่วง → **ผ่าน**
- **ติดตั้งใหม่ได้:** clone ใหม่ (commit `5dc8fcc`) เริ่มด้วย 3 คำสั่งและ `.env.example` → `/api/health` ตอบ 200 ใน **24 วินาที** (เกณฑ์ NFR-04 ≤ 600 วินาที) · smoke test ผ่าน 149 / 149
- **ค่าใช้จ่าย:** เช่าเครื่อง 89.2 นาที ยอดบิล **$0.575** · ลบเครื่องแล้ว ไม่มีเครื่องค้าง
- **การตัดสิน:** ผ่าน Exit Criteria ของแผนทดสอบ (หัวข้อ 7.2) **ครบ 9 / 9 ข้อ** → **ส่งมอบได้** โดยมีข้อจำกัดในหัวข้อ 4

---

## 2. ตาราง User Story → Requirement → Test Case → ผล

ที่มา: เรื่อง Must/Should/Could จาก [docs/USER-STORIES.md](docs/USER-STORIES.md) · Requirement จากตาราง traceability ใน [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) · TC จาก [TEST-PLAN หัวข้อ 9.7](test/TEST-PLAN.md) · ผลจาก [TEST-REPORT หัวข้อ 3 และภาคผนวก](test/TEST-REPORT.md) · GIF อยู่ที่ `evidence/gif/<TC>.gif`

### 2.1 เรื่องระดับ Must (16 / 16 เรื่อง)

| User Story | Requirement (FR · BR · NFR) | Test Case · หลักฐาน GIF | ผล |
|---|---|---|---|
| **US-01** เข้าสู่ระบบตามบทบาทและไซต์ | FR-01 · FR-10 · G12 · NFR-05 · NFR-08 | [TC-AUTH-01](evidence/gif/TC-AUTH-01.gif) · [TC-AUTH-02](evidence/gif/TC-AUTH-02.gif) · [TC-AUTH-03](evidence/gif/TC-AUTH-03.gif) · [TC-ACL-01](evidence/gif/TC-ACL-01.gif) | ✅ 4 / 4 |
| **US-02** อัปโหลดเป็นชุด 1–30 ภาพ | FR-02 · FR-03 · G1 · NFR-04 · NFR-06 | [TC-G1-01](evidence/gif/TC-G1-01.gif) · [TC-G1-02](evidence/gif/TC-G1-02.gif) | ✅ 2 / 2 |
| **US-03** JPG/PNG ≤ 5 MB | FR-02 · G2 · NFR-06 | [TC-G2-01](evidence/gif/TC-G2-01.gif) · [TC-G2-02](evidence/gif/TC-G2-02.gif) | ✅ 2 / 2 |
| **US-04** งานด่วน 1–5 ภาพ | FR-02 · FR-03 · G3 · NFR-06 | [TC-G3-01](evidence/gif/TC-G3-01.gif) | ✅ 1 / 1 |
| **US-05** ด่วนก่อนแบบ 4 : 1 | FR-03 · FR-04 · G4 · NFR-06 | [TC-G4-01](evidence/gif/TC-G4-01.gif) · [TC-G4-02](evidence/gif/TC-G4-02.gif) | ✅ 2 / 2 |
| **US-06** เพดานคิว 200 และ 429 | FR-02 · FR-03 · FR-09 · G6 · NFR-06 | [TC-G6-01](evidence/gif/TC-G6-01.gif) · [TC-G6-02](evidence/gif/TC-G6-02.gif) · [TC-G6-03](evidence/gif/TC-G6-03.gif) | ✅ 3 / 3 |
| **US-07** ลองซ้ำ 3 ครั้ง | FR-04 · FR-12 · G5 · NFR-03 · NFR-06 | [TC-G5-01](evidence/gif/TC-G5-01.gif) · [TC-G5-02](evidence/gif/TC-G5-02.gif) (+ Vitest กลุ่ม `G5 retries and timeout` 2 / 2) | ✅ 2 / 2 |
| **US-08** หมวกนิรภัย | FR-05 · FR-14 · R1 · G7 · NFR-02 · NFR-07 | [TC-R1-1](evidence/gif/TC-R1-1.gif) · [TC-R1-2](evidence/gif/TC-R1-2.gif) · [TC-R1-3](evidence/gif/TC-R1-3.gif) | ✅ 3 / 3 |
| **US-09** หน้ากาก | FR-05 · FR-14 · R2 · G7 · NFR-02 | [TC-R2-1](evidence/gif/TC-R2-1.gif) · [TC-R2-2](evidence/gif/TC-R2-2.gif) · [TC-R2-3](evidence/gif/TC-R2-3.gif) · [TC-R2-4](evidence/gif/TC-R2-4.gif) | ✅ 4 / 4 |
| **US-10** เสื้อสะท้อนแสง | FR-05 · FR-14 · R3 · G7 · NFR-02 | [TC-R3-1](evidence/gif/TC-R3-1.gif) · [TC-R3-2](evidence/gif/TC-R3-2.gif) · [TC-R3-3](evidence/gif/TC-R3-3.gif) · [TC-R3-4](evidence/gif/TC-R3-4.gif) | ✅ 4 / 4 |
| **US-11** จำนวนคนและลำดับสถานะ | FR-05 · R4 · G7 · NFR-08 | [TC-R4-1](evidence/gif/TC-R4-1.gif) · [TC-R4-2](evidence/gif/TC-R4-2.gif) · [TC-R4-3](evidence/gif/TC-R4-3.gif) · [TC-R4-4](evidence/gif/TC-R4-4.gif) · [TC-R4-5](evidence/gif/TC-R4-5.gif) · [TC-R4-6](evidence/gif/TC-R4-6.gif) · [TC-PRI-1](evidence/gif/TC-PRI-1.gif) · [TC-PRI-2](evidence/gif/TC-PRI-2.gif) · [TC-PRI-3](evidence/gif/TC-PRI-3.gif) | ✅ 9 / 9 |
| **US-12** ดูผลของไซต์ตัวเอง | FR-06 · FR-10 · G12 · NFR-05 · NFR-08 | [TC-ACL-02](evidence/gif/TC-ACL-02.gif) · [TC-RES-01](evidence/gif/TC-RES-01.gif) | ✅ 2 / 2 |
| **US-13** แก้สถานะพร้อมเหตุผล | FR-07 · FR-10 · G8 · G12 · NFR-05 · NFR-06 | [TC-G8-01](evidence/gif/TC-G8-01.gif) · [TC-G8-02](evidence/gif/TC-G8-02.gif) · [TC-G8-03](evidence/gif/TC-G8-03.gif) | ✅ 3 / 3 |
| **US-14** รายงานรายวันและสีแดง | FR-08 · FR-10 · G9 · G10 · G12 · NFR-06 · NFR-08 | [TC-G9-01](evidence/gif/TC-G9-01.gif) · [TC-G9-02](evidence/gif/TC-G9-02.gif) · [TC-G9-03](evidence/gif/TC-G9-03.gif) · [TC-G9-04](evidence/gif/TC-G9-04.gif) · [TC-G10-01](evidence/gif/TC-G10-01.gif) | ✅ 5 / 5 |
| **US-15** ดาวน์โหลด CSV | FR-08 · G11 · NFR-08 | [TC-G11-01](evidence/gif/TC-G11-01.gif) | ✅ 1 / 1 |
| **US-16** `/telemetry` | FR-09 · FR-10 · G12 · NFR-03 · NFR-05 | [TC-TEL-01](evidence/gif/TC-TEL-01.gif) · [TC-ACL-04](evidence/gif/TC-ACL-04.gif) | ✅ 2 / 2 |
| **รวม Must** | FR · BR ทุกข้อของเรื่อง Must มี TC | 49 TC | ✅ **49 / 49** |

### 2.2 เรื่องระดับ Should / Could

| User Story | Requirement | Test Case · หลักฐาน | ผล |
|---|---|---|---|
| **US-17** (Should) รู้ผลเกือบทันที | FR-04 · FR-15 · G5 · NFR-01 · NFR-04 | [TC-LB-01](evidence/gif/TC-LB-01.gif) (30 รายการ ≤ 60 วินาที) · GPU: ความจุตาม SLO หัวข้อ 3 | ✅ 1 / 1 |
| **US-18** (Should) ทำงานต่อเมื่อ GPU ฝั่งหนึ่งล่ม | FR-04 · FR-12 · FR-15 · G5 · NFR-03 · NFR-05 | [TC-FO-01](evidence/gif/TC-FO-01.gif) (โหมดจำลอง) · GPU: [gpu-failover.gif](evidence/gif/gpu-failover.gif) | ✅ 1 / 1 · GPU failover ผ่าน |
| **US-19** (Could) เห็น P · NH · NM · NV | FR-05 · FR-06 · R1–R4 · NFR-02 | [TC-RES-02](evidence/gif/TC-RES-02.gif) (+ ขั้นร่วมกลุ่ม 6.4) | ✅ 1 / 1 |

### 2.3 TC ที่ผูกกับ FR/NFR โดยตรง (ไม่ได้ผูกเรื่องใดในหัวข้อ 9.7)

| Requirement | Test Case | ผล |
|---|---|---|
| FR-10 · G12 สิทธิ์ของ staff/reviewer | [TC-ACL-03](evidence/gif/TC-ACL-03.gif) · [TC-ACL-05](evidence/gif/TC-ACL-05.gif) | ✅ 2 / 2 |
| FR-11 `build-stamp` และ health | [TC-SYS-01](evidence/gif/TC-SYS-01.gif) · [TC-SYS-02](evidence/gif/TC-SYS-02.gif) | ✅ 2 / 2 (TC-SYS-02 ล้มในรอบหลัก → แก้ commit `7462395` → รันซ้ำผ่าน · ชุดเต็มหลังแก้ผ่าน) |
| FR-03 Outbox · FR-08 วันไทย | [TC-OUTBOX-01](evidence/gif/TC-OUTBOX-01.gif) · [TC-RPT-01](evidence/gif/TC-RPT-01.gif) | ✅ 2 / 2 |
| FR-05 · FR-12 ค่าตั้งต้น mock · Test API | [TC-MOCK-1](evidence/gif/TC-MOCK-1.gif) · [TC-TAPI-01](evidence/gif/TC-TAPI-01.gif) | ✅ 2 / 2 |
| FR-04 · NFR-05 key ของ NGINX · FR-13 ไม่เปิดเผยโหมดบั๊ก | [TC-SEC-01](evidence/gif/TC-SEC-01.gif) · [TC-BUG-01](evidence/gif/TC-BUG-01.gif) | ✅ 2 / 2 |
| FR-14 · FR-15 ไฟล์ผลระยะ M/C | [TC-ART-01](evidence/gif/TC-ART-01.gif) · [TC-ART-02](evidence/gif/TC-ART-02.gif) | ✅ 2 / 2 |
| **รวมทั้งชุด** | 49 (Must) + 3 (Should/Could) + 12 | ✅ **64 / 64** |

---

## 3. ผล Serving (GPU · Vast.ai instance `67196424` · 2× RTX 3090)

ที่มา: [results/serving/summary.json](results/serving/summary.json) · [results/serving/SERVING.md](results/serving/SERVING.md) · SLO: p95 ≤ 500 ms และ error < 1 % · warm-up 10 วินาที + วัด 60 วินาทีต่อระดับ

| แบบ | การตั้งค่า | ความจุ (N ผ่าน SLO สูงสุด) | p95 ที่ N = ความจุ | throughput สูงสุด (req/s) | error |
|---|---|---:|---:|---:|---:|
| `c1` | GPU 0 · 1 process · ไม่รวม batch | **32** | 368 ms | 90.27 (N = 16) | 0 ทุกระดับ |
| `c2` | GPU 0 · 4 process · micro-batch 32 / 5 ms | **96** | 384 ms | 264.0 (N = 192) | 0 ทุกระดับ |
| `c3` | 2 GPU × 4 process · NGINX `least_conn` | **256** | 392 ms | 704.87 (N = 192) | 0 ทุกระดับ |

- อัตราขยาย: c2 ÷ c1 = **3.00×** · c3 ÷ c2 = **2.67×** · c3 ÷ c1 = **8.00×** · c3 กระจายงาน GPU 0 50.7 % / GPU 1 49.3 %
- **Failover (c3 · 128 ผู้ใช้ · 90 วินาที · หยุดกลุ่ม GPU 1 ที่ +30.473 วินาที):** คำขอรวม 42,394 · error ช่วง 0–30 s = **0** · 30–40 s = **0** · 40–90 s = **0** · หลังหยุด GPU 1 คำขอทั้งหมดไป GPU 0 → **ผ่าน** ([gpu-failover.gif](evidence/gif/gpu-failover.gif))
- **E2E โหมด GPU:** เว็บ → SSH tunnel → NGINX → `serve.py` ส่ง 10 รายการของชุดวัดผลลับ ได้สถานะครบ 10 และ `request_id` ทั้ง 10 พบใน `nginx_access.log` รายการละ 1 บรรทัด ([results/deploy/E2E.md](results/deploy/E2E.md) · [gpu-e2e.gif](evidence/gif/gpu-e2e.gif) · [gpu-load.gif](evidence/gif/gpu-load.gif))
- **ค่าใช้จ่าย:** GPU $0.524 + ดิสก์ $0.048 + รับส่งข้อมูล $0.003 = **$0.575** · เช่า 89.2 นาที (เทรน 10.5 นาที · วัดโหลด 38.5 นาที) · ลบเครื่องแล้ว `2026-12-21T22:36:51Z` ([results/cost.md](results/cost.md))

---

## 4. สิ่งที่ยังไม่ผ่าน / ข้อจำกัด

| # | เรื่อง | รายละเอียด | ผลต่อการส่งมอบ |
|---|---|---|---|
| L-1 | `TC-SYS-02` ล้มในรอบหลัก (DEF-01 · P3) · **ปิดแล้ว** | `data-commit="dev"` ทั้ง 2 รอบ → แก้ใน commit `7462395` (อ่านรหัส commit จาก `.git` ที่ mount แบบอ่านอย่างเดียว) → รันซ้ำ TC นี้ 2026-12-22T04:18:13Z ผ่าน (`rerun-TC-SYS-02.json`) → รันชุดเต็ม 64 TC ด้วย `BUG_MODE=0` บน `7462395` เมื่อ 2026-12-22T04:25:58Z **ผ่าน 64 / 64** · flaky 0 · 183 วินาที ([test/evidence/run/results-final.json](test/evidence/run/results-final.json)) | ไม่กระทบ · ข้อบกพร่องเปิด 0 |
| L-2 | การดูภาพข้อผิดพลาดด้วยตา ([COMPARE.md หัวข้อ 2](results/train/COMPARE.md)) | **เสร็จแล้ว** · พนักงานดูภาพ 10 รายการผู้สมัครบนเครื่องตัวเอง: trained ผิดจริง 8 / 10 ส่วนใหญ่เป็นการนับคน / หน้ากาก / เสื้อคลาดในภาพคนหนาแน่นหรือกรอบความมั่นใจใกล้เกณฑ์ · NH ของ trained เป็น 0 ใน 8 / 10 | ข้อเสนอ: เพิ่มภาพคนหนาแน่นในชุดเทรน และตั้งเกณฑ์ conf รายคลาส |
| L-3 | คุณภาพโมเดลบนชุดวัดผลลับ (NFR-02: 82 ภาพ · `f1_no_hardhat` ≥ 0.800 และ ≥ baseline + 0.050) | ตัวเลข 0.529 → 0.96 เป็นของ **validation 114 ภาพ** · ค่าบนชุดลับยังไม่มีในไฟล์ผล (ส่ง `results/quality/predictions.jsonl` · `baseline_predictions.jsonl` ให้ผู้ตรวจคำนวณ) | ยืนยันไม่ได้จนกว่าผู้ตรวจคำนวณ |
| L-4 | โหมดจำลอง vs GPU | ทั้ง 64 TC รันกับ `AI_MODE=mock` · โหมด GPU มีหลักฐานเฉพาะ E2E 10 รายการ · วัดโหลด · failover · เครื่อง GPU ลบไปแล้ว จึงรัน TC ซ้ำกับ GPU ไม่ได้ | ความถูกต้องของกติกาตรวจด้วย mock ไม่ขึ้นกับโมเดล |
| L-5 | ความจุ `c3` | c3 ผ่านทุกระดับจนถึง N = 256 (p95 392 ms) ไม่มีระดับที่ล้ม ค่า 256 จึงเป็น**ขอบล่าง** ของความจุจริง | ไม่กระทบ (เกินความต้องการ) |
| L-6 | NFR-04 เวลาเริ่มระบบ ≤ 600 วินาที · **ปิดแล้ว** | clone ใหม่ (commit `5dc8fcc`) เริ่มด้วย 3 คำสั่งและ `.env.example` → `/api/health` 200 ใน **24 วินาที** · smoke test 149 / 149 · ชุด 30 รายการ ≤ 60 วินาทียืนยันด้วย TC-LB-01 | ไม่กระทบ |

---

## 5. ข้อสรุปส่งมอบตาม Exit Criteria

เกณฑ์จาก [TEST-PLAN หัวข้อ 7.2](test/TEST-PLAN.md) (X-1 ถึง X-8 และ X-4b = 9 ข้อ) · ค่าที่ได้จาก [TEST-REPORT](test/TEST-REPORT.md) (ใช้ผลชุดเต็มหลังแก้ TC-SYS-02 ตามภาคผนวก) และ [BUG-HUNT](test/BUG-HUNT.md)

| # | เกณฑ์ | เป้าหมาย | ค่าที่ได้ | ผล |
|---|---|---|---|---|
| X-1 | TC P1 (Must) ผ่าน 100 % | 56 / 56 | **56 / 56** | ✅ ผ่าน |
| X-2 | รันครบและผ่านรวม ≥ 95 % | รัน 64 / 64 · ผ่าน ≥ 61 / 64 | รัน 64 / 64 · รอบหลัก 63 / 64 (98.4 %) → ชุดเต็มหลังแก้ **64 / 64 (100 %)** | ✅ ผ่าน |
| X-3 | TC ขั้นต่ำของโจทย์หัวข้อ 9 | 18 / 18 | **18 / 18** | ✅ ผ่าน |
| X-4 | ความครอบคลุม Requirement | FR 15 / 15 · BR 16 / 16 · จุดค่าขอบ 100 % | FR **15 / 15** · BR **16 / 16** · จุดค่าขอบ Playwright รัน 100 % ผ่านทั้งหมด · จุด G5 ด้วย Vitest 2 / 2 | ✅ ผ่าน |
| X-4b | Vitest `npm test` ผ่าน 100 % | 0 ล้ม | **101 / 101** (4 ไฟล์) | ✅ ผ่าน |
| X-5 | ข้อบกพร่องเปิด · จัดสาเหตุ | P0 = 0 · P1 = 0 · จัดสาเหตุ 100 % | P0 **0** · P1 **0** · จัดสาเหตุ 1 / 1 (เว็บผิด) · หลังแก้ DEF-01 เปิดค้าง **0** | ✅ ผ่าน |
| X-6 | ความเสถียร | 2 รอบ ผลต่าง 0 · ≤ 20 นาที/รอบ | ผลต่าง **0** (flaky 0) · **3.1 / 3.0** นาที · รอบหลังแก้ flaky 0 · 183 วินาที | ✅ ผ่าน |
| X-7 | หลักฐาน GIF | 64 / 64 · 10 fps · 960 px · ≤ 3 MB · ≤ 20 วินาที · `TC-*.gif` ≤ 82 MB · ทั้งโฟลเดอร์ ≤ 90 MB | **64 / 64** · 10 fps · 960 px · ใหญ่สุด 1.71 MB · ยาวสุด 19.1 วินาที · `TC-*.gif` 48.0 MB · ทั้งโฟลเดอร์ 55.5 MB (ตามรายงาน · หลังสร้าง `TC-SYS-02.gif` ใหม่ ขนาดปัจจุบัน `TC-*.gif` รวม 50,463,370 ไบต์ ยังอยู่ในงบ) | ✅ ผ่าน |
| X-8 | รอบ `BUG_MODE=1` | TC ล้มใน ≥ 3 กติกาจาก R1–R4 · G3–G6 | ผ่าน 57 / 64 · ล้มเพิ่ม 6 ข้อ · จับได้ **3 / 3** กติกา (G3 · R2 · R3) · `TC-BUG-01` ผ่าน | ✅ ผ่าน |

**ข้อสรุป: ส่งมอบได้** — ผ่าน Exit Criteria ครบ **9 / 9 ข้อ** · Test Case ผ่าน 64 / 64 จากการรันชุดเต็มบน build ที่แก้ DEF-01 แล้ว · เรื่อง Must ผ่านครบ 16 / 16 เรื่อง (49 / 49 TC) · ไม่มีข้อบกพร่องเปิดค้าง · Serving ผ่าน SLO และ failover ไม่มี error · โดยรอผู้ตรวจยืนยันคุณภาพบนชุดวัดผลลับ (L-3) ซึ่งไม่อยู่ใน Exit Criteria ของแผนทดสอบ
