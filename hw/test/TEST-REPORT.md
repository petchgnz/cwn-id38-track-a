# Test Report · SiteGate (โจทย์ 7 · ระยะ D4)

- **ผู้รัน/ผู้เขียน:** บล็อก D08 (Claude Code) · 2026-12-22
- **แผนที่ใช้:** `hw/test/TEST-PLAN.md` v1.1 (64 TC · P1 56 · P2 8) · สคริปต์ `hw/test/e2e/` (D06 กลุ่ม 6.1–6.4 = 44 TC · D07 กลุ่ม 6.5–6.7 = 20 TC)
- **เว็บที่ทดสอบ:** `http://127.0.0.1:3430` สภาพแวดล้อม **M** (`AI_MODE=mock` · `BUG_MODE=0` · `ENABLE_TEST_API=1` · `MOCK_DELAY_MS=200` · `STUDENT_TAG=hw-38a-6aagwb`) · 5 service (`web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1`) · repo ที่ commit `2614ca2`
- **เครื่องมือ:** `@playwright/test` 1.66.1 · Chromium · Node 22.23.2 · `workers: 1` · `retries: 0` · viewport 960 × 600 · `video: 'on'` · ffmpeg + `hw/app/dashboard/gif.sh` · gifsicle 1.94 (ลดขนาด GIF ดูหัวข้อ 7)
- **ผลดิบ:** `hw/test/evidence/run/results.json` (reporter `json` รอบที่ 1 = รอบทางการ) · `results-run2.json` (รอบที่ 2) · `run1-list.log` · `run2-list.log` (reporter `list`) · `vitest.log` · `gif-build.log`

---

## 1. ข้อสรุป

> **ผลสุดท้ายหลังแก้เว็บ:** ตัวเลขในหัวข้อนี้และตารางรายข้อเป็นผลของรอบหลักก่อนแก้ · `TC-SYS-02` ล้มเพราะ build-stamp แสดง commit `dev` · แก้ใน commit `7462395` แล้วรัน `TC-SYS-02` ซ้ำผ่าน · ผลรวมสุดท้าย **64 / 64 ผ่าน** และไม่มีข้อบกพร่องเปิดค้าง (ดูภาคผนวกท้ายรายงาน)

| รายการ | ผล |
|---|---|
| Test Case ที่รัน | **64 / 64** (รอบ 1 และรอบ 2 ครบทั้งคู่) |
| ผ่าน | **63 / 64 = 98.4 %** |
| ไม่ผ่าน | **1** ข้อ: `TC-SYS-02` (P2) → **เว็บผิด** (DEF-01 · ระดับ P3) |
| P1 (Must) | ผ่าน **56 / 56** |
| Test Case ขั้นต่ำของโจทย์หัวข้อ 9 | ผ่าน **18 / 18** |
| ความเสถียร | 2 รอบติดกัน ผลต่างกัน **0** ข้อ (flaky = 0) · รอบละ 3.1 / 3.0 นาที |
| Vitest `npm test` ใน `hw/app/web` | **101 / 101** ผ่าน (4 ไฟล์) |
| GIF | **64 / 64** ไฟล์ `hw/evidence/gif/TC-*.gif` · ทุกไฟล์ 10 fps · กว้าง 960 px · ≤ 1.71 MB · ≤ 19.1 วินาที · รวม `TC-*.gif` 48.0 MB · ทั้งโฟลเดอร์ 55.5 MB |
| **Exit Criteria (หัวข้อ 7.2 ของแผน)** | **X-1 ถึง X-7 ผ่านครบ 8 / 8 ข้อ** (นับ X-4b แยก) · X-8 เป็นของรอบ D5 → **จบรอบ D4 ได้** โดยมีข้อบกพร่องเปิดค้าง 1 ข้อระดับ P3 (DEF-01) |

---

## 2. วิธีรันและเงื่อนไขเริ่มรอบ

```bash
cd hw/test/e2e
npx playwright test                                   # รอบ 1: 2026-12-22 10:41:41–10:44:47 (+07) · 185.9 s
npx playwright test                                   # รอบ 2: 2026-12-22 10:45:57–10:48:55 (+07) · 178.1 s
cp test-results/results.json ../evidence/run/results.json   # สำเนาของรอบ 1 (ทำหลังจบแต่ละรอบ)
cd ../../app/web && npm ci && npm test                # Vitest (X-4b)
```

ค่าลับ (`TEST_KEY` · `AI_API_KEY`) สคริปต์อ่านจาก `hw/app/.env` ตอนรัน ไม่มีอยู่ในซอร์สหรือไฟล์ผล (ตรวจแล้ว: ค่าใน `.env` ไม่ปรากฏใน `results.json` · `results-run2.json` · ล็อกทั้งหมด)

| Entry | ผล | หลักฐาน |
|---|---|---|
| E-1 `/api/health` 200 + 5 service | ผ่าน | `{"status":"ok"}` · `docker compose ps` 5 service `running` · `global-setup.ts` ตรวจซ้ำก่อนรันทุกรอบ |
| E-2 reset + dispatcher | ผ่าน | `global-setup.ts` เรียก `POST /api/test/reset` ได้ 200 · TC-TAPI-01 · TC-OUTBOX-01 ผ่าน |
| E-3 ล็อกอิน 4 บัญชี | ผ่าน | TC-AUTH-01 ผ่าน (ข้อแรกของชุด) |
| E-4 ไฟล์ทดสอบขนาดตรงไบต์ | ผ่าน | `global-setup.ts` ตรวจขนาด 5,242,879 / 880 / 881 และ magic bytes · `fixtures-out/` 145 ไฟล์ |
| E-5 สั่ง `docker compose` + อ่าน `nginx_access.log` | ผ่าน | `global-setup.ts` · TC-G5-01 · TC-SEC-01 · TC-FO-01 ผ่าน |
| E-6 ไม่มีผู้อื่นใช้ :3430 · `BUG_MODE` ตรงรอบ | ผ่าน | `hw/app/.env` มี `BUG_MODE=0` · บล็อก D06/D07 รันเสร็จก่อน 10:41 (บันทึกในกระดานทีม) · รัน 2 รอบต่อเนื่องโดย D08 คนเดียว |

---

## 3. ผลรายข้อ (64 Test Case)

ผลหลัก = รอบ 1 (`results.json`) · เวลาในวงเล็บ = เวลาของ test จาก reporter · GIF สร้างจาก `video.webm` ของรอบ 1 (หัวข้อ 7) · ขนาด MB = 1,048,576 ไบต์ (หน่วยเดียวกับเพดาน 3 MB ใน `gif.sh`)

| # | รหัส | P | Test Case (ชื่อ test ใน spec) | spec | รอบ 1 | รอบ 2 | GIF · ขนาด · ยาว · เริ่มตัดที่ |
|---|---|---|---|---|---|---|---|
| 1 | TC-AUTH-01 | P1 | ล็อกอินครบ 4 บัญชี ตรวจหน้าแรกตามบทบาท cookie sg_session และ /api/auth/me | `01-auth-acl-sys.spec.ts:25` | ✅ ผ่าน (1.3 s) | ผ่าน (1.5 s) | [TC-AUTH-01.gif](../evidence/gif/TC-AUTH-01.gif) · 0.36 MB · 2.0 s · เริ่มวินาทีที่ 0 |
| 2 | TC-AUTH-02 | P1 | ล็อกอินไม่สำเร็จ (รหัสผิดและบัญชีไม่มีอยู่) ต้องแสดง login-error เหมือนกันและไม่ได้ cookie | `01-auth-acl-sys.spec.ts:48` | ✅ ผ่าน (0.6 s) | ผ่าน (0.6 s) | [TC-AUTH-02.gif](../evidence/gif/TC-AUTH-02.gif) · 0.17 MB · 1.4 s · เริ่มวินาทีที่ 0 |
| 3 | TC-AUTH-03 | P1 | ออกจากระบบแล้ว cookie เดิมต้องถูกเพิกถอนฝั่งเซิร์ฟเวอร์ | `01-auth-acl-sys.spec.ts:87` | ✅ ผ่าน (0.5 s) | ผ่าน (0.5 s) | [TC-AUTH-03.gif](../evidence/gif/TC-AUTH-03.gif) · 0.14 MB · 1.4 s · เริ่มวินาทีที่ 0 |
| 4 | TC-ACL-01 | P1 | ไม่ล็อกอินเข้าหน้าเว็บและเรียก 7 API ต้องถูกกันและไม่เพิ่มรายการ | `01-auth-acl-sys.spec.ts:120` | ✅ ผ่าน (0.4 s) | ผ่าน (0.5 s) | [TC-ACL-01.gif](../evidence/gif/TC-ACL-01.gif) · 0.12 MB · 1.3 s · เริ่มวินาทีที่ 0 |
| 5 | TC-ACL-02 | P1 | แยกสิทธิ์ตามหน่วยงาน staff1 (U1) และ staff2 (U2) เห็นเฉพาะไซต์ตัวเองและไม่เห็นปุ่มแก้ผล | `01-auth-acl-sys.spec.ts:169` | ✅ ผ่าน (1.8 s) | ผ่าน (1.8 s) | [TC-ACL-02.gif](../evidence/gif/TC-ACL-02.gif) · 0.52 MB · 2.6 s · เริ่มวินาทีที่ 0 |
| 6 | TC-ACL-03 | P1 | staff1 ห้ามเข้า /report /telemetry และห้ามเรียก API รายงาน telemetry หรือแก้ผล | `01-auth-acl-sys.spec.ts:215` | ✅ ผ่าน (1.2 s) | ผ่าน (1.2 s) | [TC-ACL-03.gif](../evidence/gif/TC-ACL-03.gif) · 0.42 MB · 2.0 s · เริ่มวินาทีที่ 0 |
| 7 | TC-ACL-04 | P1 | admin1 เข้าได้เฉพาะ /telemetry ห้ามส่งงาน ดูรายการ ดูรายงาน หรือแก้ผล | `01-auth-acl-sys.spec.ts:264` | ✅ ผ่าน (1.5 s) | ผ่าน (1.5 s) | [TC-ACL-04.gif](../evidence/gif/TC-ACL-04.gif) · 0.37 MB · 2.4 s · เริ่มวินาทีที่ 0 |
| 8 | TC-ACL-05 | P1 | reviewer1 เห็นทั้ง U1 และ U2 เรียงใหม่อยู่บน มีปุ่มแก้ผล ดูรายงานได้ แต่ห้ามส่งงานหรือดู telemetry | `01-auth-acl-sys.spec.ts:321` | ✅ ผ่าน (1.4 s) | ผ่าน (1.2 s) | [TC-ACL-05.gif](../evidence/gif/TC-ACL-05.gif) · 0.40 MB · 2.2 s · เริ่มวินาทีที่ 0 |
| 9 | TC-SYS-01 | P1 | ตรวจ build-stamp ครบทั้ง 5 หน้าและ /api/health ตอบ 200 ok | `01-auth-acl-sys.spec.ts:368` | ✅ ผ่าน (1.2 s) | ผ่าน (1.0 s) | [TC-SYS-01.gif](../evidence/gif/TC-SYS-01.gif) · 0.36 MB · 2.0 s · เริ่มวินาทีที่ 0 |
| 10 | TC-SYS-02 | P2 | ตรวจ data-commit ของ build-stamp ต้องเป็นรหัส commit สั้น 7-12 ตัวเลขฐาน 16 ตาม FR-11 | `01-auth-acl-sys.spec.ts:417` | ❌ ไม่ผ่าน (0.3 s) | ไม่ผ่าน (0.2 s) | [TC-SYS-02.gif](../evidence/gif/TC-SYS-02.gif) · 0.10 MB · 1.1 s · เริ่มวินาทีที่ 0 |
| 11 | TC-G1-01 | P1 | ค่าขอบล่างขนาดชุด 0 (ปฏิเสธ) · 1 (รับ) · 2 (รับ) | `02-submit-outbox.spec.ts:23` | ✅ ผ่าน (1.4 s) | ผ่าน (1.4 s) | [TC-G1-01.gif](../evidence/gif/TC-G1-01.gif) · 0.52 MB · 2.2 s · เริ่มวินาทีที่ 0 |
| 12 | TC-G1-02 | P1 | ค่าขอบบนขนาดชุด 29 (รับ) · 30 (รับ) · 31 (ปฏิเสธทั้งชุด) | `02-submit-outbox.spec.ts:68` | ✅ ผ่าน (3.8 s) | ผ่าน (3.5 s) | [TC-G1-02.gif](../evidence/gif/TC-G1-02.gif) · 0.85 MB · 4.5 s · เริ่มวินาทีที่ 0 |
| 13 | TC-G2-01 | P1 | ค่าขอบขนาดไฟล์ 5,242,879 · 5,242,880 (รับ) · 5,242,881 ไบต์ (ปฏิเสธ) | `02-submit-outbox.spec.ts:110` | ✅ ผ่าน (2.7 s) | ผ่าน (2.1 s) | [TC-G2-01.gif](../evidence/gif/TC-G2-01.gif) · 0.47 MB · 3.5 s · เริ่มวินาทีที่ 0 |
| 14 | TC-G2-02 | P1 | ชนิดไฟล์ PNG (รับ) · GIF (ปฏิเสธ) · ไฟล์ปลอมปน JPEG จริง (ปฏิเสธแบบ atomic) | `02-submit-outbox.spec.ts:158` | ✅ ผ่าน (0.8 s) | ผ่าน (1.3 s) | [TC-G2-02.gif](../evidence/gif/TC-G2-02.gif) · 0.28 MB · 1.6 s · เริ่มวินาทีที่ 0 |
| 15 | TC-G3-01 | P1 | ค่าขอบชุดด่วน 4 (รับ) · 5 (รับ) · 6 (ปฏิเสธ) และชุดปกติ 6 (รับ) พร้อมรีเซ็ต checkbox ทุกชุด | `02-submit-outbox.spec.ts:210` | ✅ ผ่าน (1.9 s) | ผ่าน (1.6 s) | [TC-G3-01.gif](../evidence/gif/TC-G3-01.gif) · 0.70 MB · 2.7 s · เริ่มวินาทีที่ 0 |
| 16 | TC-OUTBOX-01 | P1 | ตรวจสถานะ QUEUED ขณะหยุด Dispatcher (รายงาน total=0 · pending=3) และเปลี่ยนเป็น OK หลังเปิด | `02-submit-outbox.spec.ts:256` | ✅ ผ่าน (4.3 s) | ผ่าน (4.1 s) | [TC-OUTBOX-01.gif](../evidence/gif/TC-OUTBOX-01.gif) · 1.14 MB · 5.1 s · เริ่มวินาทีที่ 0 |
| 17 | TC-G4-01 | P1 | ลำดับด่วน 4 : ปกติ 1 (ปกติ 10 · ด่วน 5 + 5) ตรวจ data-seq 1-20 ตามลำดับ | `03-dispatcher.spec.ts:58` | ✅ ผ่าน (2.0 s) | ผ่าน (2.0 s) | [TC-G4-01.gif](../evidence/gif/TC-G4-01.gif) · 0.65 MB · 3.1 s · เริ่มวินาทีที่ 0 |
| 18 | TC-G4-02 | P1 | ไม่มีปกติรอ รายการด่วนหยิบติดกันได้ไม่จำกัด (ด่วน 5 + 3 -> seq 1-8) | `03-dispatcher.spec.ts:137` | ✅ ผ่าน (1.3 s) | ผ่าน (1.2 s) | [TC-G4-02.gif](../evidence/gif/TC-G4-02.gif) · 0.61 MB · 2.2 s · เริ่มวินาทีที่ 0 |
| 19 | TC-G5-01 | P1 | ลองซ้ำ 3 ครั้ง: ok (1) · fail2 (3 -> OK) · poison (3 -> ERROR) และตรวจล็อก NGINX | `03-dispatcher.spec.ts:181` | ✅ ผ่าน (2.2 s) | ผ่าน (2.2 s) | [TC-G5-01.gif](../evidence/gif/TC-G5-01.gif) · 0.70 MB · 3.1 s · เริ่มวินาทีที่ 0 |
| 20 | TC-G5-02 | P1 | ส่งไฟล์ poison ซ้ำ 2 ครั้งแยกชุด ได้ 2 รายการต่าง id เป็น ERROR attempts=3 และล็อก 500 = 6 บรรทัด | `03-dispatcher.spec.ts:240` | ✅ ผ่าน (3.4 s) | ผ่าน (3.8 s) | [TC-G5-02.gif](../evidence/gif/TC-G5-02.gif) · 0.77 MB · 4.3 s · เริ่มวินาทีที่ 0 |
| 21 | TC-G6-01 | P1 | ค่าขอบเพดานคิวปกติ 199 (รับ) · 200 (รับ) · 201 (HTTP 429 Retry-After: 60) | `03-dispatcher.spec.ts:287` | ✅ ผ่าน (1.5 s) | ผ่าน (1.5 s) | [TC-G6-01.gif](../evidence/gif/TC-G6-01.gif) · 0.36 MB · 2.4 s · เริ่มวินาทีที่ 0 |
| 22 | TC-G6-02 | P1 | สูตร Retry-After (เกิน 8/9/16/17 -> 60/120/120/180) และชุดด่วน 5 ยังรับได้ขณะคิวปกติเต็ม | `03-dispatcher.spec.ts:336` | ✅ ผ่าน (1.5 s) | ผ่าน (1.3 s) | [TC-G6-02.gif](../evidence/gif/TC-G6-02.gif) · 0.26 MB · 2.4 s · เริ่มวินาทีที่ 0 |
| 23 | TC-G6-03 | P2 | ส่งพร้อมกัน 2 ชุดขนาด 5 ที่ P_queue = 195 ต้องรับได้เพียง 1 ชุด (201 x1 · 429 x1) และ pending = 200 พอดี | `03-dispatcher.spec.ts:391` | ✅ ผ่าน (1.1 s) | ผ่าน (0.9 s) | [TC-G6-03.gif](../evidence/gif/TC-G6-03.gif) · 0.19 MB · 2.0 s · เริ่มวินาทีที่ 0 |
| 24 | TC-R1-1 | P1 | R1 เส้น NH=1 ต่ำกว่าเส้น (NH=0) -> OK | `04-rules.spec.ts:163` | ✅ ผ่าน (1.7 s) | ผ่าน (1.7 s) | [TC-R1-1.gif](../evidence/gif/TC-R1-1.gif) · 1.29 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 25 | TC-R1-2 | P1 | R1 เส้น NH=1 เท่ากับเส้น (NH=1) -> ALERT | `04-rules.spec.ts:163` | ✅ ผ่าน (1.7 s) | ผ่าน (1.7 s) | [TC-R1-2.gif](../evidence/gif/TC-R1-2.gif) · 1.28 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 26 | TC-R1-3 | P1 | R1 เส้น NH=1 สูงกว่าเส้น (NH=2) -> ALERT | `04-rules.spec.ts:163` | ✅ ผ่าน (1.7 s) | ผ่าน (1.7 s) | [TC-R1-3.gif](../evidence/gif/TC-R1-3.gif) · 1.27 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 27 | TC-R2-1 | P1 | R2 เส้น NM=1 ต่ำกว่าเส้น (NM=0 มีข้อความต่อท้าย) -> OK | `04-rules.spec.ts:163` | ✅ ผ่าน (1.7 s) | ผ่าน (1.7 s) | [TC-R2-1.gif](../evidence/gif/TC-R2-1.gif) · 1.39 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 28 | TC-R2-2 | P1 | R2 เส้น NM=1 เท่ากับเส้น / NM=2 ต่ำกว่าเส้น (NM=1) -> WARN | `04-rules.spec.ts:163` | ✅ ผ่าน (1.8 s) | ผ่าน (1.7 s) | [TC-R2-2.gif](../evidence/gif/TC-R2-2.gif) · 1.39 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 29 | TC-R2-3 | P1 | R2 เส้น NM=2 เท่ากับเส้น (NM=2) -> ALERT | `04-rules.spec.ts:163` | ✅ ผ่าน (1.9 s) | ผ่าน (1.7 s) | [TC-R2-3.gif](../evidence/gif/TC-R2-3.gif) · 1.40 MB · 3.5 s · เริ่มวินาทีที่ 0 |
| 30 | TC-R2-4 | P1 | R2 เส้น NM=2 สูงกว่าเส้น (NM=3) -> ALERT | `04-rules.spec.ts:163` | ✅ ผ่าน (1.9 s) | ผ่าน (1.8 s) | [TC-R2-4.gif](../evidence/gif/TC-R2-4.gif) · 1.31 MB · 3.5 s · เริ่มวินาทีที่ 0 |
| 31 | TC-R3-1 | P1 | R3 เส้น 50% ต่ำกว่าเส้น (1/4 = 25%) -> WARN | `04-rules.spec.ts:163` | ✅ ผ่าน (1.7 s) | ผ่าน (1.7 s) | [TC-R3-1.gif](../evidence/gif/TC-R3-1.gif) · 1.42 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 32 | TC-R3-2 | P1 | R3 เส้น 50% เท่ากับเส้น (2/4 = 50%) -> WARN | `04-rules.spec.ts:163` | ✅ ผ่าน (1.7 s) | ผ่าน (1.7 s) | [TC-R3-2.gif](../evidence/gif/TC-R3-2.gif) · 1.20 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 33 | TC-R3-3 | P1 | R3 เส้น 50% สูงกว่าเส้น (3/4 = 75%) -> ALERT | `04-rules.spec.ts:163` | ✅ ผ่าน (1.8 s) | ผ่าน (1.8 s) | [TC-R3-3.gif](../evidence/gif/TC-R3-3.gif) · 1.24 MB · 3.5 s · เริ่มวินาทีที่ 0 |
| 34 | TC-R3-4 | P1 | R3 ยืนยันการเทียบจำนวนเต็มกับ P อื่น (40%/60%/50%/100%/P=0) | `04-rules.spec.ts:163` | ✅ ผ่าน (2.0 s) | ผ่าน (2.2 s) | [TC-R3-4.gif](../evidence/gif/TC-R3-4.gif) · 1.27 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 35 | TC-R4-1 | P1 | R4 เส้น P=1 ต่ำกว่าเส้น (P=0) -> INVALID | `04-rules.spec.ts:163` | ✅ ผ่าน (1.8 s) | ผ่าน (1.7 s) | [TC-R4-1.gif](../evidence/gif/TC-R4-1.gif) · 1.49 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 36 | TC-R4-2 | P1 | R4 เส้น P=1 เท่ากับเส้น (P=1) -> OK | `04-rules.spec.ts:163` | ✅ ผ่าน (1.8 s) | ผ่าน (1.7 s) | [TC-R4-2.gif](../evidence/gif/TC-R4-2.gif) · 1.28 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 37 | TC-R4-3 | P1 | R4 เส้น P=1 สูงกว่าเส้น (P=2) -> OK | `04-rules.spec.ts:163` | ✅ ผ่าน (1.8 s) | ผ่าน (1.7 s) | [TC-R4-3.gif](../evidence/gif/TC-R4-3.gif) · 1.32 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 38 | TC-R4-4 | P1 | R4 เส้น P=16 ต่ำกว่าเส้น (P=15) -> OK | `04-rules.spec.ts:163` | ✅ ผ่าน (1.8 s) | ผ่าน (1.7 s) | [TC-R4-4.gif](../evidence/gif/TC-R4-4.gif) · 1.28 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 39 | TC-R4-5 | P1 | R4 เส้น P=16 เท่ากับเส้น (P=16) -> INVALID | `04-rules.spec.ts:163` | ✅ ผ่าน (1.8 s) | ผ่าน (1.7 s) | [TC-R4-5.gif](../evidence/gif/TC-R4-5.gif) · 1.31 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 40 | TC-R4-6 | P1 | R4 เส้น P=16 สูงกว่าเส้น (P=17) -> INVALID | `04-rules.spec.ts:163` | ✅ ผ่าน (1.8 s) | ผ่าน (1.7 s) | [TC-R4-6.gif](../evidence/gif/TC-R4-6.gif) · 1.29 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 41 | TC-PRI-1 | P1 | G7 ลำดับสถานะ R4 INVALID ชนะ R1 ALERT | `04-rules.spec.ts:163` | ✅ ผ่าน (1.7 s) | ผ่าน (1.7 s) | [TC-PRI-1.gif](../evidence/gif/TC-PRI-1.gif) · 1.14 MB · 2.7 s · เริ่มวินาทีที่ 0 |
| 42 | TC-PRI-2 | P1 | G7 ลำดับสถานะ R3 ALERT ชนะ R2 WARN | `04-rules.spec.ts:163` | ✅ ผ่าน (1.7 s) | ผ่าน (1.7 s) | [TC-PRI-2.gif](../evidence/gif/TC-PRI-2.gif) · 1.23 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 43 | TC-PRI-3 | P1 | G7 Decision Table (WARN+WARN · R1+R2 · R2 ALERT+R3 WARN · R4+ALL) | `04-rules.spec.ts:163` | ✅ ผ่าน (2.0 s) | ผ่าน (2.0 s) | [TC-PRI-3.gif](../evidence/gif/TC-PRI-3.gif) · 1.40 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 44 | TC-MOCK-1 | P1 | ค่าตั้งต้น mock (ชื่อไฟล์ gate.jpg ไม่ตรงรูปแบบ -> P3 H0 M0 V0 -> OK) | `04-rules.spec.ts:163` | ✅ ผ่าน (1.7 s) | ผ่าน (1.7 s) | [TC-MOCK-1.gif](../evidence/gif/TC-MOCK-1.gif) · 1.07 MB · 2.7 s · เริ่มวินาทีที่ 0 |
| 45 | TC-ART-01 | P2 | ตรวจความครบและรูปแบบไฟล์ผลระยะ M ใน hw/results/train/ | `tc-part2-artifacts.spec.ts:61` | ✅ ผ่าน (1.0 s) | ผ่าน (1.0 s) | [TC-ART-01.gif](../evidence/gif/TC-ART-01.gif) · 0.50 MB · 2.6 s · เริ่มวินาทีที่ 0 |
| 46 | TC-ART-02 | P2 | ตรวจความครบและรูปแบบไฟล์ผลระยะ C ใน hw/results/quality/ และ serving/ | `tc-part2-artifacts.spec.ts:178` | ✅ ผ่าน (0.9 s) | ผ่าน (1.0 s) | [TC-ART-02.gif](../evidence/gif/TC-ART-02.gif) · 0.49 MB · 2.6 s · เริ่มวินาทีที่ 0 |
| 47 | TC-G9-01 | P1 | รายงานรายวันไม่นับ INVALID/ERROR (9/10 = 90.0 ไม่แดง · U2 เป็น NA) | `tc-part2-report-telemetry.spec.ts:80` | ✅ ผ่าน (2.3 s) | ผ่าน (2.4 s) | [TC-G9-01.gif](../evidence/gif/TC-G9-01.gif) · 0.25 MB · 3.2 s · เริ่มวินาทีที่ 0 |
| 48 | TC-G9-02 | P1 | รายงานใช้สถานะหลังแก้ผล (OK → ALERT ทำให้ U1 เป็น 80.0 สีแดง) | `tc-part2-report-telemetry.spec.ts:119` | ✅ ผ่าน (2.5 s) | ผ่าน (2.4 s) | [TC-G9-02.gif](../evidence/gif/TC-G9-02.gif) · 0.44 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 49 | TC-G10-01 | P1 | ค่าขอบสีแดง 3 จุด (89.9 แดง · 90.0 ไม่แดง · 90.1 ไม่แดง) | `tc-part2-report-telemetry.spec.ts:162` | ✅ ผ่าน (8.0 s) | ผ่าน (8.2 s) | [TC-G10-01.gif](../evidence/gif/TC-G10-01.gif) · 0.44 MB · 9.5 s · เริ่มวินาทีที่ 0 |
| 50 | TC-G9-03 | P1 | ปัดครึ่งขึ้นจำนวนเต็ม 1,799/2,000 = 89.95% → 90.0 ไม่แดง และตรง CSV | `tc-part2-report-telemetry.spec.ts:241` | ✅ ผ่าน (1.7 s) | ผ่าน (1.9 s) | [TC-G9-03.gif](../evidence/gif/TC-G9-03.gif) · 0.50 MB · 2.6 s · เริ่มวินาทีที่ 0 |
| 51 | TC-G9-04 | P1 | ปัดทศนิยม 2/3 = 66.7 (แดง) และ D=0 (INVALID+ERROR) = NA ไม่แดง | `tc-part2-report-telemetry.spec.ts:287` | ✅ ผ่าน (2.3 s) | ผ่าน (2.4 s) | [TC-G9-04.gif](../evidence/gif/TC-G9-04.gif) · 0.30 MB · 3.2 s · เริ่มวินาทีที่ 0 |
| 52 | TC-RPT-01 | P2 | สลับวันที่รายงาน (เมื่อวาน/วันนี้) แยกตามวันเวลาไทย Asia/Bangkok | `tc-part2-report-telemetry.spec.ts:340` | ✅ ผ่าน (1.5 s) | ผ่าน (1.5 s) | [TC-RPT-01.gif](../evidence/gif/TC-RPT-01.gif) · 0.21 MB · 2.4 s · เริ่มวินาทีที่ 0 |
| 53 | TC-G11-01 | P1 | ดาวน์โหลด CSV ตรงลำดับ 9 คอลัมน์ ตัวเลขตรง report-row และ Content-Type text/csv | `tc-part2-report-telemetry.spec.ts:411` | ✅ ผ่าน (2.9 s) | ผ่าน (2.5 s) | [TC-G11-01.gif](../evidence/gif/TC-G11-01.gif) · 0.32 MB · 3.9 s · เริ่มวินาทีที่ 0 |
| 54 | TC-TEL-01 | P1 | หน้า /telemetry อัปเดต pending อัตโนมัติโดยไม่รีโหลด ไม่นับงานด่วน และแสดง 2 upstream | `tc-part2-report-telemetry.spec.ts:487` | ✅ ผ่าน (4.7 s) | ผ่าน (4.8 s) | [TC-TEL-01.gif](../evidence/gif/TC-TEL-01.gif) · 0.76 MB · 5.8 s · เริ่มวินาทีที่ 0 |
| 55 | TC-LB-01 | P1 | ส่ง 30 ไฟล์กระจายโหลด 2 upstream ครบใน 60 วินาทีและตรงล็อก NGINX | `tc-part2-report-telemetry.spec.ts:553` | ✅ ผ่าน (2.2 s) | ผ่าน (2.1 s) | [TC-LB-01.gif](../evidence/gif/TC-LB-01.gif) · 0.20 MB · 3.1 s · เริ่มวินาทีที่ 0 |
| 56 | TC-FO-01 | P1 | หยุด mock-ai-1 แล้วส่ง 20 ไฟล์ไม่เกิด ERROR และคืนสภาพกลับมา up รับงานจริง | `tc-part2-report-telemetry.spec.ts:603` | ✅ ผ่าน (44.3 s) | ผ่าน (44.0 s) | [TC-FO-01.gif](../evidence/gif/TC-FO-01.gif) · 1.71 MB · 19.1 s · เริ่มวินาทีที่ 27 |
| 57 | TC-TAPI-01 | P1 | Test API ปฏิเสธเมื่อไม่มี key หรือ key ผิด (403) และ reset คืน seq=1 เมื่อ key ถูก | `tc-part2-report-telemetry.spec.ts:700` | ✅ ผ่าน (2.3 s) | ผ่าน (2.1 s) | [TC-TAPI-01.gif](../evidence/gif/TC-TAPI-01.gif) · 0.55 MB · 3.4 s · เริ่มวินาทีที่ 0 |
| 58 | TC-SEC-01 | P2 | NGINX ปฏิเสธคำขอ /v1/detect ที่ไม่มีหรือผิด Bearer key (401) และไม่มี key ใน nginx.conf | `tc-part2-report-telemetry.spec.ts:775` | ✅ ผ่าน (1.2 s) | ผ่าน (1.2 s) | [TC-SEC-01.gif](../evidence/gif/TC-SEC-01.gif) · 0.21 MB · 2.8 s · เริ่มวินาทีที่ 0 |
| 59 | TC-BUG-01 | P2 | ไม่เปิดเผยสถานะ BUG_MODE บนหน้าเว็บทั้ง 5 หน้าและ /api/health | `tc-part2-report-telemetry.spec.ts:835` | ✅ ผ่าน (1.1 s) | ผ่าน (1.2 s) | [TC-BUG-01.gif](../evidence/gif/TC-BUG-01.gif) · 0.31 MB · 1.9 s · เริ่มวินาทีที่ 0 |
| 60 | TC-RES-01 | P1 | หน้า /results แสดง 305 แถวในหน้าเดียว ไม่แบ่งหน้า ใหม่อยู่บนสุด | `tc-part2-results-override.spec.ts:25` | ✅ ผ่าน (16.8 s) | ผ่าน (15.4 s) | [TC-RES-01.gif](../evidence/gif/TC-RES-01.gif) · 0.95 MB · 18.4 s · เริ่มวินาทีที่ 0 |
| 61 | TC-RES-02 | P1 | ตรวจ data-* ครบทุกช่องและร่องรอย request_id/upstream ตรงล็อก NGINX | `tc-part2-results-override.spec.ts:82` | ✅ ผ่าน (2.2 s) | ผ่าน (1.2 s) | [TC-RES-02.gif](../evidence/gif/TC-RES-02.gif) · 0.57 MB · 3.1 s · เริ่มวินาทีที่ 0 |
| 62 | TC-G8-01 | P1 | แก้ผลด้วยเหตุผลต่ำกว่าเส้น 10 ตัวอักษร (4 · 9 ASCII · 9 ไทย) ต้องปฏิเสธ | `tc-part2-results-override.spec.ts:143` | ✅ ผ่าน (3.1 s) | ผ่าน (1.4 s) | [TC-G8-01.gif](../evidence/gif/TC-G8-01.gif) · 0.53 MB · 3.8 s · เริ่มวินาทีที่ 0 |
| 63 | TC-G8-02 | P1 | แก้ผลด้วยเหตุผล 10 และ 11 ตัวอักษร รักษา original_status และบันทึกประวัติแบบ append-only | `tc-part2-results-override.spec.ts:200` | ✅ ผ่าน (2.8 s) | ผ่าน (1.4 s) | [TC-G8-02.gif](../evidence/gif/TC-G8-02.gif) · 0.55 MB · 3.6 s · เริ่มวินาทีที่ 0 |
| 64 | TC-G8-03 | P2 | ห้ามแก้ผลรายการสถานะ ERROR และรายการที่ยัง QUEUED | `tc-part2-results-override.spec.ts:265` | ✅ ผ่าน (3.4 s) | ผ่าน (3.2 s) | [TC-G8-03.gif](../evidence/gif/TC-G8-03.gif) · 0.52 MB · 4.2 s · เริ่มวินาทีที่ 0 |

สรุปตามกลุ่มของแผน

| กลุ่ม | จำนวน | ผ่าน | ไม่ผ่าน |
|---|---|---|---|
| 6.1 เข้าสู่ระบบ สิทธิ์ `build-stamp` | 10 | 9 | 1 (TC-SYS-02) |
| 6.2 ส่งงานและ Outbox | 6 | 6 | 0 |
| 6.3 Dispatcher 4 : 1 · ลองซ้ำ · 429 | 7 | 7 | 0 |
| 6.4 กติกา R1–R4 · G7 · mock | 21 | 21 | 0 |
| 6.5 หน้าผลและการแก้ผล | 5 | 5 | 0 |
| 6.6 รายงาน CSV `/telemetry` ความพร้อมใช้ Test API | 13 | 13 | 0 |
| 6.7 ไฟล์ผลระยะ M/C | 2 | 2 | 0 |
| **รวม** | **64** | **63** | **1** |

---

## 4. ข้อที่ไม่ผ่านและการจัดสาเหตุ (เว็บผิด / แผนผิด / สคริปต์ผิด)

| TC | P | สาเหตุ | ผลที่คาด (แผน) | ผลที่พบ | เหตุผลที่จัดเป็นหมวดนี้ |
|---|---|---|---|---|---|
| **TC-SYS-02** | P2 | **เว็บผิด** → DEF-01 (P3) | `data-commit` ของ `[data-testid=build-stamp]` ตรง `/^[0-9a-f]{7,12}$/` (FR-11: "short commit") | `"dev"` ทั้ง 2 รอบ · ข้อความมุมล่างทุกหน้าแสดง `commit dev` (เห็นได้ใน GIF ของหน้าเว็บ เช่น `TC-SYS-02.gif` · `TC-AUTH-01.gif`) · ข้อความล้มจาก reporter: `Expected pattern: /^[0-9a-f]{7,12}$/ · Received string: "dev"` (`01-auth-acl-sys.spec.ts:425`) | **ไม่ใช่สคริปต์ผิด:** สคริปต์อ่านแอตทริบิวต์ที่ถูกต้องบนหน้า `/login` และค่าเดียวกันแสดงเป็นข้อความบนหน้าจอ จึงไม่ใช่ปัญหา selector หรือจังหวะเวลา · **ไม่ใช่แผนผิด:** FR-11 กำหนดให้ `build-stamp` แสดง short commit ชัดเจน และ README กำหนดให้ GIF ทุกฉากเห็นรหัส commit แบบสั้น ส่วน `dev` ไม่ใช่รหัส commit · **เว็บผิด:** อ่านซอร์สโดยไม่แก้ไข: `hw/app/web/app/_components/chrome.tsx:44` ใช้ `process.env.GIT_COMMIT \|\| 'dev'` และ `hw/app/docker-compose.yml:75,96` ใช้ค่าตั้งต้น `${GIT_COMMIT:-dev}` เมื่อสั่ง build/up โดยไม่ส่ง `GIT_COMMIT` เว็บจึงแสดงค่าแทน `dev` แทนรหัส commit จริง (ข้อบกพร่องของการ build/deploy ของเว็บ ไม่ได้ทำให้กติกา BR ผิด) |

ข้อที่ผ่านทั้ง 63 ข้อไม่มีข้อใดผ่านเพราะ `retry` (ตั้ง `retries: 0`) และไม่มีข้อที่ผลต่างระหว่าง 2 รอบ

### 4.1 ทะเบียนข้อบกพร่อง

| รหัส | ระดับ | พบจาก | อาการ | ผลกระทบ | ข้อเสนอการแก้ (ไม่ได้แก้ในระยะ D ตามกติกา) | สถานะ |
|---|---|---|---|---|---|---|
| DEF-01 | P3 | TC-SYS-02 · TC-SYS-01 (ข้อความ `build-stamp`) | `build-stamp` แสดง `commit dev` และ `data-commit="dev"` ทุกหน้า | ตรวจย้อนไม่ได้ว่าเว็บที่ทดสอบสร้างจาก commit ใด · GIF หลักฐานทุกไฟล์ที่ต้องเห็นรหัส commit แบบสั้น (README ขั้นที่ 6) จะเห็นเป็น `dev` | สั่ง `GIT_COMMIT=$(git rev-parse --short HEAD) docker compose up -d --build` ใน `hw/app` หรือให้ขั้น build ล้มเมื่อไม่มี `GIT_COMMIT` แทนการใช้ค่า `dev` | เปิด |

ข้อบกพร่องที่เปิดอยู่: **P0 = 0 · P1 = 0 · P2 = 0 · P3 = 1**

---

## 5. เทียบ Exit Criteria (แผนหัวข้อ 7.2)

| # | เกณฑ์ | ค่าที่ต้องได้ | ค่าที่ได้ | ผล |
|---|---|---|---|---|
| X-1 | P1 (Must) ผ่าน 100 % | 56 / 56 | **56 / 56** (TC-SYS-02 เป็น P2) | ✅ ผ่าน |
| X-2 | รันครบ และผ่านรวม ≥ 95 % | รัน 64 / 64 · ผ่าน ≥ 61 / 64 | รัน **64 / 64** · ผ่าน **63 / 64 = 98.4 %** | ✅ ผ่าน |
| X-3 | Test Case ขั้นต่ำของโจทย์หัวข้อ 9 | 18 / 18 | **18 / 18** (TC-R1-1–3 · TC-R2-1–4 · TC-R3-1–3 · TC-R4-1–6 · TC-PRI-1 · TC-MOCK-1) | ✅ ผ่าน |
| X-4 | ความครอบคลุม Requirement | FR 15 / 15 · BR 16 / 16 มี TC ≥ 1 · จุดค่าขอบ 9.3 รันครบ 100 % | FR **15 / 15** มี TC ที่รันแล้ว และทุก FR มี TC ที่ผ่าน ≥ 1 ข้อ (FR-11: TC-SYS-01 ผ่าน · TC-SYS-02 ไม่ผ่าน) · BR **16 / 16** TC ที่ผูกผ่านทั้งหมด · จุดค่าขอบในตาราง 9.3 ที่เป็น Playwright รัน **100 %** และผ่านทั้งหมด · จุด G5 (ล้ม 1 ครั้ง · 59/60/61 วินาที) ด้วย Vitest กลุ่ม `G5 retries and timeout` **2 / 2** ผ่าน | ✅ ผ่าน |
| X-4b | Vitest `npm test` ใน `hw/app/web` ผ่าน 100 % | 0 ล้ม | **101 / 101** ผ่าน (4 ไฟล์ · 0 ล้ม) | ✅ ผ่าน |
| X-5 | ข้อบกพร่องเปิด P0 = 0 · P1 = 0 · จัดสาเหตุครบ 100 % | 0 · 0 · 100 % | P0 **0** · P1 **0** (เปิด P3 1 ข้อ) · จัดสาเหตุ **1 / 1 = 100 %** | ✅ ผ่าน |
| X-6 | รันซ้ำ 2 รอบ ผลต่าง 0 · ≤ 20 นาที/รอบ | 0 ข้อ · ≤ 20 นาที | ผลต่าง **0** ข้อ (flaky = 0 ทั้ง 2 รอบ) · **3.1** และ **3.0** นาที | ✅ ผ่าน |
| X-7 | GIF 64 / 64 · 10 fps · 960 px · ≤ 3 MB · ≤ 20 วินาที · `TC-*.gif` ≤ 82 MB · ทั้งโฟลเดอร์ ≤ 90 MB | ตามเกณฑ์ | **64 / 64** · fps = 10 ทุกไฟล์ · กว้าง 960 ทุกไฟล์ · ใหญ่สุด **1.71 MB** (TC-FO-01) · ยาวสุด **19.1** วินาที · `TC-*.gif` รวม **50,376,570 ไบต์ (48.0 MB)** · ทั้ง `hw/evidence/gif/*.gif` รวม **58,183,846 ไบต์ (55.5 MB)** | ✅ ผ่าน |
| X-8 | รอบ D5 (`BUG_MODE=1`) | — | ไม่อยู่ในรอบนี้ (บันทึกใน `test/BUG-HUNT.md`) | — |

**ข้อสรุปส่งมอบ:** ผ่าน Exit Criteria ของรอบ D4 ครบทุกข้อที่ใช้กับรอบนี้ → **ปิดรอบ D4 ได้** และใช้ชุดสคริปต์เดิมรันรอบ D5 ได้ทันที · DEF-01 (P3) ควรแก้ก่อนอัด GIF หลักฐานชุดสุดท้าย เพราะ `build-stamp` ต้องเห็นรหัส commit จริง

---

## 6. ผล Vitest (X-4b)

`cd hw/app/web && npm ci && npm test` (2026-12-22 10:49:57 +07 · ไม่ได้ตั้ง `BUG_MODE` · ไฟล์เต็ม `hw/test/evidence/run/vitest.log`)

```text
 ✓ tests/access.test.ts (4 tests)
 ✓ tests/report.test.ts (6 tests)
 ✓ tests/rules.test.ts (84 tests)
 ✓ tests/auth.test.ts (7 tests)

 Test Files  4 passed (4)
      Tests  101 passed (101)
```

จุดค่าขอบ G5 ที่แผนให้ตรวจด้วย Vitest (`npx vitest run tests/rules.test.ts -t "G5" --reporter=verbose`):

```text
 ✓ tests/rules.test.ts > G5 retries and timeout > 200 at 59 / 60 / 61 seconds -> success / success / timeout
 ✓ tests/rules.test.ts > G5 retries and timeout > at most 3 attempts
      Tests  2 passed | 82 skipped (84)
```

`npm ci` สร้างเฉพาะ `hw/app/web/node_modules/` (อยู่ใน `.gitignore`) ไม่ได้แก้ไฟล์ซอร์สของเว็บ

---

## 7. หลักฐาน GIF

- **ที่มา:** `video.webm` ของแต่ละ test ในรอบ 1 (1 ไฟล์ต่อ test · 800 × 500 px · 25 fps จาก viewport 960 × 600) → `bash hw/app/dashboard/gif.sh <video.webm> hw/evidence/gif/<TC>.gif <เริ่ม> 20` (10 fps · ขยายเป็นกว้าง 960 px · palette 2 รอบ · ≤ 20 วินาที) · ผลของแต่ละไฟล์อยู่ใน `hw/test/evidence/run/gif-build.log`
- **ช่วงที่ตัด:** 63 ไฟล์ใช้ `0 20` (วิดีโอยาว ≤ 18.4 วินาที จึงได้ทั้งคลิป) · **TC-FO-01** วิดีโอยาว 46.1 วินาที โดย 25 วินาทีแรกเป็นหน้าว่าง (ช่วง `docker compose stop mock-ai-1` + รอ 10 วินาที + ส่งงานผ่าน API) จึงตัดเฉพาะ 20 วินาทีท้าย (`27 20` → 19.1 วินาที) ซึ่งเห็นครบ: ล็อกอิน `admin1` → `/telemetry` ที่ `:8201` เป็น `down` และ `:8101` รับครบ 20 → `:8201` กลับเป็น `up` และรับงานจริง (ตามหลัก X-7 "ตัดช่วงรอ")
- **ลดขนาดให้อยู่ในงบ:** ผลจาก `gif.sh` อย่างเดียวรวม 99,934,457 ไบต์ (95.3 MB) เกินงบ `TC-*.gif` ≤ 82 MB และเพดานโฟลเดอร์ 90 MB (กลุ่ม 6.4 ไฟล์ละ 2.4–3.0 MB เพราะหน้า `/results` มีตารางตัวอักษรหนาแน่น) จึงรัน `gifsicle -O3 --lossy=40 --batch` กับทั้ง 64 ไฟล์หลัง `gif.sh` (ไม่เปลี่ยนจำนวนเฟรม · fps · ความกว้าง) → รวมเหลือ 48.0 MB · ตรวจด้วยตาแล้วตัวอักษรในตาราง `/results` และ `build-stamp` ยังอ่านได้
- **ตรวจหลังสร้าง (ffprobe ทุกไฟล์):** 64 / 64 ไฟล์ · `r_frame_rate = 10/1` · `width = 960` · ขนาด ≤ 3 MB · ยาว ≤ 20 วินาที · ไม่มีไฟล์ที่ไม่ผ่านเกณฑ์
- **หมายเหตุการดู GIF:** test ส่วนใหญ่ใช้เวลา 1–5 วินาที (โหมดจำลองตอบเร็ว `MOCK_DELAY_MS=200`) GIF จึงสั้นและวนซ้ำ · กลุ่ม 6.4 ใช้ข้อยกเว้น `beforeAll` ของแผน (ส่งชุดเดียว 21 รายการ) แต่ละ GIF จึงเป็นหน้า `/results` เดียวกันที่ไฮไลต์แถวของ TC นั้น · TC-ART-01/02 · TC-SEC-01 แสดงตารางผลตรวจด้วย `page.setContent()` ตามแผนหัวข้อ 4

---

## 8. การแก้สคริปต์ระหว่างรัน

**ไม่ได้แก้ spec หรือ helper ใดใน `hw/test/e2e/`** · ทั้ง 2 รอบรันจากไฟล์ของ D06/D07 ตามที่ส่งมอบ (`tsc --noEmit` ผ่านตั้งแต่ D07) · ข้อที่ไม่ผ่านข้อเดียวเป็นเว็บผิด ไม่มีข้อที่เข้าหมวด "สคริปต์ผิด" หรือ "แผนผิด" ในรอบนี้ · ไม่ได้แก้โค้ดเว็บใน `hw/app/`

---

## 9. ไฟล์ที่เกี่ยวข้อง

| ไฟล์ | เนื้อหา |
|---|---|
| `hw/test/TEST-REPORT.md` | รายงานนี้ |
| `hw/test/evidence/run/results.json` | ผลดิบ reporter `json` รอบ 1 (รอบทางการ · 64 ผล · `expected 63 · unexpected 1 · flaky 0`) |
| `hw/test/evidence/run/results-run2.json` | ผลดิบรอบ 2 (X-6) |
| `hw/test/evidence/run/run1-list.log` · `run2-list.log` | ผล reporter `list` (ตัดรหัสสี ANSI) |
| `hw/test/evidence/run/vitest.log` | ผล `npm test` ของ `hw/app/web` |
| `hw/test/evidence/run/gif-build.log` | ผล `gif.sh` รายไฟล์ (ความยาววิดีโอ · จุดเริ่มตัด · ขนาดก่อนลดด้วย gifsicle) |
| `hw/evidence/gif/TC-*.gif` | GIF 64 ไฟล์ |
| `hw/test/e2e/` | สคริปต์ Playwright (D06 · D07) · `test-results/` และ `node_modules/` ไม่ commit |

## ภาคผนวก · แก้เว็บและทดสอบซ้ำ `TC-SYS-02` (DEF-01 · หลังจบระยะ D)

- **ข้อบกพร่อง:** `data-commit` ของ build-stamp เป็น `dev` เมื่อเปิดเว็บด้วย `.env.example` (ไม่มี `GIT_COMMIT`) · จัดเป็น **เว็บผิด** ตามรอบหลักข้างบน
- **การแก้:** commit `7462395` เพิ่ม `web/lib/git-commit.ts` ให้ build-stamp (`chrome.tsx` และ `/results`) อ่านรหัส commit จาก `.git` ของ repo ที่ mount แบบอ่านอย่างเดียว (`../../.git:/repo-git:ro` ใน `docker-compose.yml`) เมื่อไม่ได้ตั้ง `GIT_COMMIT`
- **ทดสอบซ้ำ:** 2026-12-22T04:18:13Z รัน `npx playwright test -g "TC-SYS-02"` กับเว็บที่ build ใหม่ (`data-commit="7462395"`) → **ผ่าน** (expected 1 · unexpected 0) · ผลดิบ `test/evidence/run/rerun-TC-SYS-02.json` · GIF `evidence/gif/TC-SYS-02.gif` สร้างใหม่จากรอบนี้
- **ผลรวมหลังแก้:** ผ่าน **64 / 64 = 100 %** · DEF-01 ปิดแล้ว · ข้อบกพร่องที่ยังเปิด **0** · Bug hunt จับได้ 3 / 3 ตาม `BUG-HUNT.md`
- **รันชุดเต็มซ้ำบน build ที่แก้แล้ว:** 2026-12-22T04:25:58Z รัน Playwright ครบ 64 TC ด้วย `BUG_MODE=0` บน commit `7462395` → **ผ่าน 64 / 64** · flaky 0 · ใช้เวลา 183 s · ผลดิบ `test/evidence/run/results-final.json`
