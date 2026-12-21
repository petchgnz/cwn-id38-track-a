# Test Data Specification · SiteGate (โจทย์ 7 · แทร็ก A)

**ระบบ:** SiteGate (ป้ายเครื่อง `hw-38a-6aagwb`)  
**วัตถุประสงค์:** ข้อมูลทดสอบที่กำหนดผลได้แน่นอนในโหมด `AI_MODE=mock` ครบทุกค่าขอบของ **R1–R4**, ลำดับ **G7**, ค่าตั้งต้นของ mock และกติกากลาง **G1–G12** ใช้ในระยะ D (Test Plan · Playwright) และ D5 (`BUG_MODE=1`)

---

## 1. กติกาชื่อไฟล์ในโหมดจำลอง

- รูปแบบ `p<P>_nh<NH>_nm<NM>_nv<NV>` (ตัด path และนามสกุลก่อน) เช่น `p6_nh0_nm1_nv3.jpg` · มีข้อความต่อท้ายได้ เช่น `p6_nh0_nm1_nv3_a.jpg`
- ชื่อไฟล์แบบอื่น → ค่าตั้งต้น **`p3_nh0_nm0_nv0`** (`P=3, NH=0, NM=0, NV=0` → `OK`)
- มีคำว่า `poison` → mock ตอบ HTTP 500 ทุกครั้ง (ครบ 3 ครั้ง → `ERROR`)
- มีคำว่า `fail2` → mock ตอบ HTTP 500 เมื่อ `X-Attempt` = 1, 2 แล้วตอบปกติเมื่อ `X-Attempt` = 3
- ภาพทุกไฟล์เป็น JPG 640 × 640 ขนาดเล็ก (~10–20 KB) ยกเว้นกลุ่ม G2 · เนื้อภาพไม่มีผลในโหมดจำลอง

---

## 2. ค่าขอบของ R1–R4, G7 และค่าตั้งต้นของ mock (Test Case ขั้นต่ำของโจทย์ครบ 18 ข้อ + 1)

| รหัส TC | กติกา | เส้น / จุดที่ทดสอบ | ชื่อไฟล์ | P, NH, NM, NV | สถานะที่คาดหวัง |
|---|---|---|---|---|---|
| **TC-R1-1** | R1 | เส้น NH = 1 · ต่ำกว่าเส้น (NH = 0) | `p5_nh0_nm0_nv0.jpg` | 5, 0, 0, 0 | `OK` |
| **TC-R1-2** | R1 | เส้น NH = 1 · เท่ากับเส้น (NH = 1) | `p5_nh1_nm0_nv0.jpg` | 5, 1, 0, 0 | `ALERT` |
| **TC-R1-3** | R1 | เส้น NH = 1 · สูงกว่าเส้น (NH = 2) | `p5_nh2_nm0_nv0.jpg` | 5, 2, 0, 0 | `ALERT` |
| **TC-R2-1** | R2 | เส้น NM = 1 · ต่ำกว่าเส้น (NM = 0) | `p5_nh0_nm0_nv0_r2.jpg` | 5, 0, 0, 0 | `OK` |
| **TC-R2-2** | R2 | เส้น NM = 1 · เท่ากับเส้น / เส้น NM = 2 · ต่ำกว่าเส้น (NM = 1) | `p5_nh0_nm1_nv0.jpg` | 5, 0, 1, 0 | `WARN` |
| **TC-R2-3** | R2 | เส้น NM = 1 · สูงกว่าเส้น / เส้น NM = 2 · เท่ากับเส้น (NM = 2) | `p5_nh0_nm2_nv0.jpg` | 5, 0, 2, 0 | `ALERT` |
| **TC-R2-4** | R2 | เส้น NM = 2 · สูงกว่าเส้น (NM = 3) | `p5_nh0_nm3_nv0.jpg` | 5, 0, 3, 0 | `ALERT` |
| **TC-R3-1** | R3 | เส้น 50% · ต่ำกว่าเส้น (1 ÷ 4 = 25%) | `p4_nh0_nm0_nv1.jpg` | 4, 0, 0, 1 | `WARN` |
| **TC-R3-2** | R3 | เส้น 50% · เท่ากับเส้น (2 ÷ 4 = 50%) | `p4_nh0_nm0_nv2.jpg` | 4, 0, 0, 2 | `WARN` |
| **TC-R3-3** | R3 | เส้น 50% · สูงกว่าเส้น (3 ÷ 4 = 75%) | `p4_nh0_nm0_nv3.jpg` | 4, 0, 0, 3 | `ALERT` |
| **TC-R4-1** | R4 | เส้น P = 1 · ต่ำกว่าเส้น (P = 0) | `p0_nh0_nm0_nv0.jpg` | 0, 0, 0, 0 | `INVALID` |
| **TC-R4-2** | R4 | เส้น P = 1 · เท่ากับเส้น (P = 1) | `p1_nh0_nm0_nv0.jpg` | 1, 0, 0, 0 | `OK` |
| **TC-R4-3** | R4 | เส้น P = 1 · สูงกว่าเส้น (P = 2) | `p2_nh0_nm0_nv0.jpg` | 2, 0, 0, 0 | `OK` |
| **TC-R4-4** | R4 | เส้น P = 16 · ต่ำกว่าเส้น (P = 15) | `p15_nh0_nm0_nv0.jpg` | 15, 0, 0, 0 | `OK` |
| **TC-R4-5** | R4 | เส้น P = 16 · เท่ากับเส้น (P = 16) | `p16_nh0_nm0_nv0.jpg` | 16, 0, 0, 0 | `INVALID` |
| **TC-R4-6** | R4 | เส้น P = 16 · สูงกว่าเส้น (P = 17) | `p17_nh0_nm0_nv0.jpg` | 17, 0, 0, 0 | `INVALID` |
| **TC-PRI-1** | G7 (R4 + R1) | `INVALID` ชนะ `ALERT` | `p16_nh1_nm0_nv0.jpg` | 16, 1, 0, 0 | `INVALID` |
| **TC-PRI-2** | G7 (R2 `WARN` + R3 `ALERT`) | `ALERT` ชนะ `WARN` | `p5_nh0_nm1_nv3.jpg` | 5, 0, 1, 3 | `ALERT` |
| **TC-MOCK-1** | ค่าตั้งต้น mock | ชื่อไม่ตรงรูปแบบ → `p3_nh0_nm0_nv0` | `gate.jpg` | 3, 0, 0, 0 | `OK` |

ข้อมูลเสริม (ยืนยันการเทียบจำนวนเต็มของ R3 กับ P อื่น): `p5_nh0_nm0_nv2.jpg` (40%) → `WARN` · `p5_nh0_nm0_nv3.jpg` (60%) → `ALERT` · `p2_nh0_nm0_nv1.jpg` (50%) → `WARN` · `p1_nh0_nm0_nv1.jpg` (100%) → `ALERT` · `p0_nh0_nm0_nv1.jpg` → `INVALID` (R4 ก่อน ไม่หารด้วยศูนย์)

---

## 3. ข้อมูลทดสอบกติกากลาง (G1–G12)

ทุกกรณีเริ่มด้วย `POST /api/test/reset` (header `X-Test-Key: hw-test-key`) และล็อกอิน `staff1` เว้นแต่ระบุ

| กติกา | ชุดข้อมูลทดสอบ | ผลที่คาดหวัง |
|---|---|---|
| **G1 (ขนาดชุด)** | ชุดปกติ 0 · 1 · 2 · 29 · 30 · 31 ไฟล์ ชื่อ `p3_nh0_nm0_nv0_g1_01.jpg` … ถึงเลขท้ายของชุด | 1 · 2 · 29 · 30 → รับ (แถวเพิ่มเท่าจำนวนไฟล์) · 0 และ 31 → `submit-error` และแถวเพิ่ม 0 |
| **G2 (ชนิดและขนาด)** | JPEG จริงขนาด **5,242,879** / **5,242,880** / **5,242,881** ไบต์ (`p3_nh0_nm0_nv0_5mb_m1.jpg`, `_5mb.jpg`, `_5mb_p1.jpg`) ส่งแยกชุด · PNG จริง `p3_nh0_nm0_nv0_png.png` · ไฟล์ข้อความชื่อ `p3_nh0_nm0_nv0_fake.jpg` ปนกับ JPEG ที่ถูก 2 ไฟล์ · ไฟล์ GIF `p3_nh0_nm0_nv0.gif` | 5,242,879 และ 5,242,880 → รับ · PNG → รับ · 5,242,881 → ปฏิเสธทั้งชุด · ชุดที่มีไฟล์ปลอมหรือ GIF → ปฏิเสธทั้งชุด (แถวเพิ่ม 0 รวมไฟล์ที่ถูกในชุด) |
| **G3 (งานด่วน)** | `TC-G3-1` · `TC-G3-2` · `TC-G3-3`: ติ๊ก `submit-urgent` ส่ง 4 · 5 · 6 ไฟล์ (`p3_nh0_nm0_nv0_u1..u6.jpg`) | 4 และ 5 → รับ ทุกแถว `data-urgent="true"` · 6 → `submit-error` และแถวเพิ่ม 0 · ชุดปกติ 6 ไฟล์ (ไม่ติ๊ก) → รับ `data-urgent="false"` |
| **G4 (ลำดับ 4 : 1)** | หยุด Dispatcher (`{"paused": true}`) → ส่งชุดปกติ 10 ไฟล์ `p3_nh0_nm0_nv0_n01..n10.jpg` → ชุดด่วน 5 ไฟล์ `..._u01..u05.jpg` → ชุดด่วนอีก 5 ไฟล์ `..._u06..u10.jpg` → เปิด Dispatcher | `data-seq` 1–4 = `u01..u04` · 5 = `n01` · 6–9 = `u05..u08` · 10 = `n02` · 11–12 = `u09..u10` · 13–20 = `n03..n10` · ไม่มีด่วนติดกัน > 4 ขณะมีปกติรอ · ด่วนครบ 10 ก่อนปกติรายการที่ 3 |
| **G4 (ไม่มีปกติรอ)** | หลัง reset หยุด Dispatcher → ส่งด่วน 5 + ด่วน 3 → เปิด | `data-seq` 1–8 เป็นด่วนทั้งหมดต่อกัน (ไม่มีปกติรอจึงไม่จำกัด) |
| **G5 (ลองซ้ำ)** | ชุดปกติ 3 ไฟล์: `p3_nh0_nm0_nv0_ok.jpg` · `p3_nh0_nm0_nv0_fail2.jpg` · `p3_nh0_nm0_nv0_poison.jpg` | `ok` → `OK` `data-attempts="1"` · `fail2` → `OK` `data-attempts="3"` · `poison` → `ERROR` `data-attempts="3"` (ไม่มีครั้งที่ 4 · ล็อก NGINX มี 3 บรรทัดของไฟล์นี้) · ส่ง `poison` ใหม่ได้เป็นรายการใหม่ · unit test: ตอบ 200 ที่ 59 / 60 / 61 วินาที → สำเร็จ / สำเร็จ / เกินเวลา |
| **G6 (เพดาน 429)** | หยุด Dispatcher · `staff1` ส่งปกติ 30 × 3 ชุด และ `staff2` 30 × 3 ชุด (= 180) แล้ว 19 ไฟล์ (= 199) · ส่ง 1 ไฟล์ (= 200) · จากนั้นส่งชุดปกติแยกกันขนาด 1 · 8 · 9 · 16 · 17 (P + n = 201 · 208 · 209 · 216 · 217) · ปิดท้ายด้วยชุดด่วน 5 ไฟล์ | 199 และ 200 → รับ · ห้าชุดถัดมา → HTTP 429 `Retry-After` = 60 · 60 · 120 · 120 · 180 และ `submit-error` · `telemetry-pending` = 200 คงที่ · ชุดด่วน 5 → รับ |
| **G7 (ลำดับสถานะ)** | `p16_nh1_nm0_nv0.jpg` · `p5_nh0_nm1_nv3.jpg` · `p5_nh0_nm1_nv1.jpg` · `p20_nh3_nm3_nv3.jpg` | `INVALID` · `ALERT` · `WARN` · `INVALID` |
| **G8 (แก้ผล)** | รายการ `p5_nh0_nm1_nv0.jpg` (`WARN`) · `reviewer1` เปลี่ยนเป็น `OK` ด้วยเหตุผล `123456789` (9) · `  1234567890  ` (10 หลังตัดช่องว่าง) · `คนยืนไกลมากๆ` (11 code point) · และ `ผ่าน` (4) · `staff1` และ `admin1` ลองเรียก API แก้ผล | 9 และ 4 → `override-error` สถานะยัง `WARN` · 10 และ 11 → `data-status="OK"` `data-original-status="WARN"` · มีแถวใน `overrides` (ผู้แก้ เวลา) · `staff1`/`admin1` ไม่เห็น `override-open` และ API → 403 |
| **G9–G10 (อัตราและสีแดง)** | วันเดียวกัน (Asia/Bangkok) ไซต์ `U1` สร้างผลด้วย seed SQL 3 กรณี (OK, WARN) = **(899, 101)** · **(900, 100)** · **(901, 99)** | `data-ok-rate` = `89.9` `data-alert="red"` · `90.0` `none` · `90.1` `none` |
| **G9–G10 (ผ่าน UI)** | ไซต์ `U1` ส่ง 9 ไฟล์ `p3_nh0_nm0_nv0_rN.jpg` (OK) + 1 ไฟล์ `p5_nh0_nm1_nv0_r.jpg` (WARN) + `p0_nh0_nm0_nv0_r.jpg` (INVALID) + `p3_nh0_nm0_nv0_poison_r.jpg` (ERROR) | `total=12` · อัตรา `9 ÷ 10 = 90.0` `none` (ไม่นับ INVALID/ERROR) · `reviewer1` แก้ OK 1 ภาพเป็น `ALERT` → `80.0` `red` · `total` ยัง 12 |
| **G9 (ปัดและ NA)** | กรณี 1,799 OK + 201 WARN (89.95%) · กรณี 2 OK + 1 WARN · กรณีมีแค่ 1 INVALID + 1 ERROR | `90.0` `none` (ปัดครึ่งขึ้น) · `66.7` `red` · `NA` `none` `total=2` |
| **G11 (CSV)** | กด `report-export-csv` ในกรณี G9–G10 ผ่าน UI | บรรทัดแรก `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · แถว `U1` ตรงกับ `report-row` ทุกช่อง (`ok_rate` = `90.0` หรือ `NA`) |
| **G12 (สิทธิ์)** | `staff1` ส่ง `p3_nh0_nm0_nv0_s1.jpg` · `staff2` ส่ง `p3_nh0_nm0_nv0_s2.jpg` · ล็อกอินทั้ง 4 บัญชี | `staff2` เห็นเฉพาะ `data-unit="U2"` · `staff1`/`staff2` เปิด `/report` และ `/telemetry` → `/login` หรือ 403 · `reviewer1` เห็นทั้งสองไซต์ แก้ผลและดู `/report` ได้ · `admin1` เปิดได้เฉพาะ `/telemetry` · `POST /api/submit` ของ `admin1` → 403 |
| **Login** | `staff1` / `Hw-test-pass` · `staff1` / `wrong-pass` · `nobody` / `Hw-test-pass` | เข้าได้ · `login-error` · `login-error` |

---

## 4. Load balance, Failover และชุดวัดผลบน GPU

| ชุดทดสอบ | ข้อมูล | เงื่อนไขผ่าน |
|---|---|---|
| **V15 (กระจายโหลดโหมดจำลอง)** | ชุดปกติ 30 ไฟล์ `p3_nh0_nm0_nv0_lb01..lb30.jpg` | ได้สถานะสุดท้ายครบภายใน 60 วินาที · `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ · `hw/app/logs/nginx_access.log` มี upstream 2 ที่อยู่ |
| **V16 (Failover โหมดจำลอง)** | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 ไฟล์ `p3_nh0_nm0_nv0_fo01..fo20.jpg` | ครบ 20 ได้ `OK` ไม่มี `ERROR` · `upstream-row` ของ mock-ai-1 เป็น `down` |
| **M1–M3 (Dataset)** | `construction-site-safety` รุ่น 28: Training Set 2,605 · Validation Set 114 · **ห้ามใช้ Test Set 82** · คลาสที่ใช้: `Person` (5) · `NO-Hardhat` (2) · `NO-Mask` (3) · `NO-Safety Vest` (4) | `split.json` ไม่มีรายการของ Test Set/ชุดวัดผลลับ · `train-config.json` มี `seed = 2880341677` |
| **C1 (E2E ผ่านเว็บ)** | 10 รายการแรกของ `ORDER` จาก `hidden_eval/` ส่งผ่าน `/submit` ในโหมด GPU | ทุกแถวมี `data-upstream` เป็น `127.0.0.1:81xx`/`82xx` และ `data-request-id` 32 ตัวอักษร |
| **C2 (คุณภาพ)** | `hidden_eval/` 82 ภาพ 640 × 640 ตาม `ORDER = sorted(IDS, key=sha256("6aagwb3d9ukn:" + id))` · ส่งพร้อมกัน 4 คำขอผ่าน `http://127.0.0.1:8080` | `baseline_predictions.jsonl` และ `predictions.jsonl` ครบ 82 บรรทัด ไม่ซ้ำ · เป้าหมาย `f1_no_hardhat` ≥ 0.800 และห่างจาก Baseline ≥ 0.050 |
| **C3/C4 (Serving · Failover)** | ภาพจาก `hidden_eval/` วนตาม `ORDER` · ผู้ใช้ `u` ครั้งที่ `j` ใช้ `ORDER[(u + j) % 82]` · ขั้น N = 1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256 | ขั้นผ่านเมื่อ p95 `latency_ms` ≤ 500 ms และ error < 1% · Failover: error ช่วง [40, 90) = 0 |

---

## 5. การสร้างไฟล์ทดสอบอัตโนมัติ (`test/fixtures/make_fixtures.py`)

ไม่ commit ไฟล์ขนาด 5 MB สร้างใหม่ก่อนรันทุกครั้ง (Python + Pillow)
- ภาพ 640 × 640: `Image.new("RGB", (640, 640), (200, 200, 200)).save(path, "JPEG")` ตั้งชื่อตามตารางหัวข้อ 2–4
- ไฟล์ขนาดแม่นยำ 5,242,879 / 5,242,880 / 5,242,881 ไบต์: สร้าง JPEG 640 × 640 แล้วเติมไบต์ `0x00` ต่อท้าย marker `FF D9` จนได้ความยาวพอดี (ยัง decode ได้ และ magic bytes ยังเป็น `FF D8 FF`)
- PNG: `Image.save(path, "PNG")` · GIF: `Image.save(path, "GIF")`
- ไฟล์ปลอม: เขียนข้อความ `not an image` ลงไฟล์ชื่อ `p3_nh0_nm0_nv0_fake.jpg` (ยืนยันว่าตรวจ magic bytes ไม่ใช่นามสกุล)
- ข้อมูลรายงานจำนวนมาก (G9–G10 899/900/901): ใช้ seed SQL ผ่าน `docker compose exec db psql` ใส่แถว `items` สถานะสุดท้ายของวันนี้ หลัง `reset` เพราะส่งผ่าน UI ทีละ 30 ช้าเกินไป
