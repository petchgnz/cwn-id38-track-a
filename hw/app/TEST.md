# TEST.md · SiteGate โหมดจำลอง: รวมระบบและ smoke test V1–V17 (B13)

**ผลสรุป:** ผ่าน **149/149 checks** ครบ V1–V17 (`python3 test/smoke.py` exit 0) · รันจริงด้วย Docker ใน container นี้ (Docker 29.8.1 · Compose v5.5.1)
**วันที่ทดสอบ:** 2026-12-21 (รันจบล่าสุด 2026-12-21T13:19:06Z) · `STUDENT_TAG=hw-38a-6aagwb` · `AI_MODE=mock`

---

## 1. เปิดระบบด้วย 3 คำสั่ง (NFR-04)

```bash
cd app            # = hw/app
cp .env.example .env
docker compose up -d --build
```

| รอบ | เงื่อนไข | `docker compose up -d --build` ใช้เวลา | `/api/health` ตอบ `200 {"status":"ok"}` หลังเริ่มคำสั่ง |
|---|---|---|---|
| clean รอบ 1 | `down -v` + ลบ image ของแอป (base image มีใน cache) | 101 s | **102 s** |
| clean รอบ 2 | `down -v` + ลบ image ของแอป + `docker builder prune -af` | 99 s | **100 s** |

ทั้งสองรอบต่ำกว่าเกณฑ์ **600 s** มาก · หลังคำสั่ง `up` จบ health ตอบ 200 ภายใน 1 s (`web` รอ `db` healthy แล้ว `instrumentation.ts` ทำ migrate + seed และเปิด Dispatcher)
service ที่ได้: `web` (127.0.0.1:3430) · `db` · `nginx` · `mock-ai-0` · `mock-ai-1`

## 2. วิธีรัน smoke test

```bash
python3 test/smoke.py                 # V1–V16 แล้วต่อด้วย V17 (แก้ .env เป็น BUG_MODE=1 → rebuild web → ตรวจ → คืน BUG_MODE=0 → rebuild)
python3 test/smoke.py --only V9 V10   # รันเฉพาะบางหมวด
python3 test/smoke.py --skip V16 V17  # ข้ามหมวดที่หยุด container หรือ rebuild
```

- ต้องมี python3 + `requests` + `Pillow` และ `docker compose` (ใช้ `psql` ใส่ข้อมูลรายงาน · `stop mock-ai-1` · rebuild ตอน BUG_MODE)
- ไฟล์ทดสอบสร้างในหน่วยความจำจาก `test/fixtures/make_fixtures.py` ตาม TEST-DATA §5 (JPEG 640×640 · ไฟล์ 5,242,879/880/881 ไบต์ที่เติม `0x00` ต่อท้าย `FF D9` · PNG · GIF · ไฟล์ข้อความ `not an image`) · `python3 test/fixtures/make_fixtures.py [dir]` เขียนออกเป็นไฟล์ได้ (142 ไฟล์)
- ทุกหมวดเริ่มด้วย `POST /api/test/reset` (`X-Test-Key: hw-test-key`) · ผลละเอียดอยู่ใน `test/smoke-results.json` · log รอบ clean อยู่ใน `test/smoke-fullrun.log`

## 3. ผลราย V (รอบล่าสุด 149/149 · 75 s)

| V | กติกา | สิ่งที่ตรวจ (ด้วย curl/requests + HTML ที่ server render) | ผล |
|---|---|---|---|
| **V1** | — | health 200 `{"status":"ok"}` · ล็อกอิน `staff1` `staff2` `reviewer1` `admin1` → 200 พร้อม role ถูก และ cookie `sg_session` แบบ `HttpOnly; SameSite=lax` · `staff1/wrong-pass` และ `nobody` → 401 · ทุกหน้ามี `data-testid` ครบและมี `build-stamp` (`hw-38a-6aagwb · AI_MODE=mock · commit · UTC`) · `submit-files` เป็น `<input type=file multiple accept="image/jpeg,image/png">` · `gate.jpg` → `OK` (P=3) · `request_id` เป็น hex 32 ตัวและมี `upstream` | 16/16 ✅ |
| **V2** | R1 | `p5_nh0/1/2` → `OK` / `ALERT` / `ALERT` | ✅ |
| **V3** | R2 | `p5_nh0_nm0_nv0_r2` / `nm1` / `nm2` / `nm3` → `OK` / `WARN` / `ALERT` / `ALERT` | ✅ |
| **V4** | R3 | `p4 nv1/nv2/nv3` → `WARN` / `WARN` / `ALERT` · ข้อมูลเสริม `p5 nv2`→WARN · `p5 nv3`→ALERT · `p2 nv1`→WARN · `p1 nv1`→ALERT | ✅ |
| **V5** | R4 | `p0`→INVALID · `p1`, `p2`, `p15`→OK · `p16`, `p17`→INVALID · `p0_nv1`→INVALID (ไม่หารด้วยศูนย์) | ✅ |
| **V6** | G7 | `p16_nh1`→INVALID · `p5_nm1_nv3`→ALERT · `p5_nm1_nv1`→WARN · `p20_nh3_nm3_nv3`→INVALID · `original_status` = สถานะเดียวกัน | V2–V6 รวม 27/27 ✅ |
| **V7** | G1 · G2 | ชุด 0 → 400 (เพิ่ม 0 แถว) · 1 / 2 / 29 / 30 → 201 (แถวเพิ่มเท่าจำนวนไฟล์) · 31 → 400 (0 แถว) · 5,242,879 และ 5,242,880 ไบต์ → 201 · 5,242,881 → 400 · PNG → 201 · ไฟล์ข้อความชื่อ `.jpg` ปนกับ JPEG ดี 2 ไฟล์ → 400 (0 แถว) · GIF → 400 · ไฟล์ที่รับได้ `OK` ทั้งหมด | 13/13 ✅ |
| **V8** | G3 | ชุดด่วน 4 และ 5 → 201 ทุกแถว `urgent=true` · ด่วน 6 → 400 (0 แถว) · ชุดปกติ 6 → 201 `urgent=false` · `/results` มี `data-urgent="true"` และ `"false"` | 5/5 ✅ |
| **V9** | G4 | หยุด → ปกติ 10 → ด่วน 5 → ด่วน 5 → ระหว่างหยุดไม่มีรายการถูกหยิบ → เปิด → ลำดับ `data-seq` = `u01 u02 u03 u04 n01 u05 u06 u07 u08 n02 u09 u10 n03 … n10` ตรงกับ TEST-DATA ทุกตำแหน่ง · seq ต่อเนื่อง 1–20 · กรณีไม่มีงานปกติรอ (ด่วน 5 + 3) → seq 1–8 เป็นด่วนทั้งหมด | 6/6 ✅ |
| **V10** | G5 | `ok` → `OK` attempts=1 · `fail2` → `OK` attempts=3 · `poison` → `ERROR` attempts=3 และ `original_status=ERROR` · ตาราง `attempts` มีครั้งที่ 1, 2, 3 (HTTP 500 · ไม่มีครั้งที่ 4) · `logs/nginx_access.log` มี 3 บรรทัดของ request id ของ poison (status 500 · ลงท้าย `hw-38a-6aagwb`) · ส่ง poison ซ้ำได้เป็นรายการใหม่ | 6/6 ✅ |
| **V11** | G6 | หยุด Dispatcher · `staff1` 30×3 + `staff2` 30×3 = 180 → 201 · 199 → 201 · 200 → 201 · P+n = 201 / 208 / 209 / 216 / 217 → **429** `Retry-After` = **60 / 60 / 120 / 120 / 180** และไม่เพิ่มแถว · `telemetry-pending` = 200 (API และหน้าเว็บ) · ด่วน 5 ขณะ P=200 → 201 · เปิดแล้ว 205 รายการเสร็จหมดใน 6.9 s | 11/11 ✅ |
| **V12** | G8 | `reviewer1` แก้ `WARN`→`OK`: เหตุผล `123456789` (9) และ `ผ่าน` (4) → 400 และสถานะยัง `WARN` · `"  1234567890  "` (10 หลังตัดช่องว่าง) และ `คนยืนไกลมากๆ` → 200 `status=OK` `original_status=WARN` · ตาราง `overrides` มี 2 แถว `WARN>OK` ผู้แก้ `reviewer1` และมีเวลา · API แก้ผลของ `staff1`/`admin1` → 403 · `override-open` ไม่มีในหน้าของ `staff1` แต่มีในหน้าของ `reviewer1` (พร้อม `override-status/reason/submit`) | 10/10 ✅ |
| **V13** | G9 · G10 · G11 | seed SQL U1 (OK, WARN) = (899,101) → `89.9 red` · (900,100) → `90.0 none` · (901,99) → `90.1 none` · (1799,201) → `90.0 none` · (2,1) → `66.7 red` (ทั้ง API และ `report-row` ของหน้า `/report`) · INVALID 1 + ERROR 1 → `NA none total=2` · ผ่าน UI: OK 9 ภาพ + WARN + INVALID + ERROR (poison) → `total=12` `90.0 none` → reviewer แก้ OK→ALERT → `80.0 red` total ยัง 12 · `data-n-*` ตรงกับ API · CSV หัวคอลัมน์ `date,unit,total,ok,warn,alert,invalid,error,ok_rate` · แถว U1 `2026-12-21,U1,12,8,1,1,1,1,80.0` ตรงกับ `report-row` · ส่งเป็น attachment `text/csv` | 12/12 ✅ |
| **V14** | G12 | `staff2` เห็นเฉพาะ U2 (API และ HTML) · `staff1` เห็นเฉพาะ U1 · `reviewer1` เห็น U1+U2 และเปิด `/report` ได้ · `staff1`/`staff2` เปิด `/report` และ `/telemetry` → 307 `/login` · `GET /api/report`, `/api/report/csv`, `/api/telemetry` → 403 · `admin1` เปิดได้เฉพาะ `/telemetry` (`/submit`, `/results`, `/report` → `/login`) · `POST /api/submit` ของ `admin1` → 403 (0 แถว) · `reviewer1` ส่งงาน → 403 · ไม่ล็อกอิน → หน้า `/login` · API 401 · Test API ที่ไม่มี key → 403 | 27/27 ✅ |
| **V15** | — | 30 รายการ `lb01..lb30` ได้ `OK` ครบใน **1.3 s** (เกณฑ์ 60 s) · `upstream-row` 2 แถว (`…:8101` count 16 · `…:8201` count 14 ประมาณนี้) `data-count` > 0 ทั้งคู่ · ค่า `data-upstream` ของแถวผลตรงกับ `upstream-row` · `logs/nginx_access.log` มี upstream 2 ที่อยู่ | 5/5 ✅ |
| **V16** | — | `docker compose stop mock-ai-1` → รอ 10 s → ส่ง 20 รายการ `fo01..fo20` → `OK` ครบ 20 ไม่มี `ERROR` (3.4 s) · `upstream-row` ของ `…:8201` = `down` (ทั้ง API และหน้าเว็บ) · จากนั้นสคริปต์ `start mock-ai-1` และ `restart nginx` คืนสภาพ | 3/3 ✅ |
| **V17** | — | `.env` → `BUG_MODE=1` + `docker compose up -d --build web`: **R2** `p5_nh0_nm2_nv0` → `WARN` (ผิด · nm1/nm3 ยังถูก) · **R3** `p4_nh0_nm0_nv2` → `ALERT` (ผิด · nv1/nv3 ยังถูก) · **G3** ชุดด่วน 6 → 201 รับ 6 แถว (ผิด · 4/5 รับ · 7 ยังปฏิเสธ) · R1/R4/ค่าตั้งต้นยังถูก · หน้าเว็บไม่มีคำใบ้ · คืน `BUG_MODE=0` + rebuild → nm2 `ALERT` · nv2 `WARN` · ด่วน 6 → 400 | 8/8 ✅ ผิด 3 กติกา |

V17 รันซ้ำแยกอีก 2 รอบติดกัน (rebuild web 4 ครั้ง) ผ่าน 8/8 ทุกรอบ หลังแก้ปัญหาข้อ 5.3

## 4. ตรวจหน้าเว็บด้วยเบราว์เซอร์จริง (Playwright · ส่วนที่ curl ตรวจไม่ได้)

- `/login` ใส่รหัสผิด → `login-error` ขึ้น · รหัสถูก → ไป `/submit` (staff) · `/results` (reviewer) · `/telemetry` (admin)
- `/submit` เลือก 6 ไฟล์ผ่าน `submit-files` + ติ๊ก `submit-urgent` → `submit-error` (ไม่มีแถวเพิ่ม) · 5 ไฟล์ → รับ · ไฟล์ปกติ → รับ
- `/results` (reviewer) กด `override-open` → เลือก `override-status`=OK → เหตุผล 9 ตัว → `override-error` · `คนยืนไกลมากๆ` → แถวเปลี่ยนเป็น `data-status="OK"` `data-original-status="WARN"` ภายในรอบรีเฟรช 1 s
- `/report` `report-date` = วันนี้ (Asia/Bangkok) · กด `report-export-csv` แล้วได้ไฟล์ดาวน์โหลด `sitegate-report-2026-12-21.csv` ที่เนื้อหาตรงกับ `report-row`
- `/telemetry` แสดง `telemetry-pending` และ `upstream-row` 2 แถว · `admin1` เปิด `/results` → ถูกพาไป `/login`
- console มีแค่ 401/400 ที่ตั้งใจให้เกิด (หลังจากนั้นเพิ่ม icon `/logo.svg` เพื่อกัน favicon 404)

## 5. สิ่งที่แก้หรือเพิ่มเพื่อรวมระบบ (B13)

### 5.1 ส่วนที่ยังขาดในเว็บ
| ไฟล์ | เหตุผล |
|---|---|
| `web/instrumentation.ts` (ใหม่) | ยังไม่มีใครเรียก `startDispatcher()` · ตอน boot ใน Node runtime จะ `ensureMigrated()` (ลองซ้ำจนกว่า DB พร้อม) แล้วเปิด Dispatcher 6 worker |
| `web/app/api/health/route.ts` | เดิมตอบ 200 เสมอ · ตอนนี้ตรวจ migrate + `SELECT 1` (ไม่พร้อม → 503) และเรียก `startDispatcher()` สำรอง (idempotent) |
| `web/app/login/*` · `submit/*` · `report/*` · `telemetry/*` (ใหม่) | หน้าเว็บที่ยังไม่มี พร้อม `data-testid`/`data-*` ตาม DESIGN §7 ส่วนที่ 4 · หน้าที่ต้องใช้สิทธิ์ตรวจ session ฝั่ง server แล้ว `redirect('/login')` · `/report` และ `/telemetry` render ข้อมูลจริงตั้งแต่ HTML แรก แล้วรีเฟรชทุก 2 s · `/submit` ไม่ฮาร์ดโค้ดเพดาน (ให้ API ตัดสินตาม BUGS-SECRET) |
| `web/app/page.tsx` | `/` → หน้าแรกของบทบาท หรือ `/login` |
| `web/app/_components/{chrome.tsx,session.ts,LogoutButton.tsx}` (ใหม่) | Logo · header · `build-stamp` แบบเดียวกับ `/results` (ใช้ร่วมกันทุกหน้าใหม่) |
| `web/app/api/_lib/telemetry.ts` (ใหม่) | ย้ายตรรกะของ `/api/telemetry` มาเป็น `computeTelemetry()` เพื่อให้ route และหน้า `/telemetry` ใช้ตัวเดียวกัน · เพิ่ม fallback: ถ้าชื่อใน `UPSTREAM_LIST` resolve ไม่ได้ (container หยุดก่อนเคย lookup) แต่มี ip:port พอร์ตเดียวกันแล้ว จะไม่สร้างแถวซ้ำ |
| `web/app/api/submit/route.ts` · `web/app/api/test/dispatcher/route.ts` | เรียก `wakeDispatcher()` หลัง COMMIT หรือหลังเปิด Dispatcher (ตามที่ B06 แนะนำ) |
| `web/public/logo.svg` · `web/app/layout.tsx` | โลโก้ B02 + `icons` |
| `web/package.json` | `next` 15.5.4 → **15.5.31** (15.5.4 มีช่องโหว่ CVE-2025-66478 ตามคำเตือนตอน `npm install`) · typecheck ผ่าน · Vitest 101/101 ผ่าน · smoke ผ่านครบ |

### 5.2 สภาพแวดล้อม
- `dockerd` ใน container นี้เป็น zombie (`/var/run/docker.pid` ค้าง) · ย้าย pid file ออกแล้ว `nohup dockerd &` จึงใช้ Docker ได้ (ไม่เกี่ยวกับโค้ดของแอป)

### 5.3 บั๊กการรวมระบบที่พบจาก V17 และแก้แล้ว
- **อาการ:** หลัง `docker compose up -d --build web` (ขั้นตอนเปิด BUG_MODE ตาม BUGS-SECRET) บางครั้งทุกรายการกลายเป็น `ERROR` (NGINX ตอบ 502 `detect_servers`)
- **สาเหตุ:** `mock-ai-0` และ `mock-ai-1` build ลง tag เดียวกัน `sitegate-mock-ai:local` · `--build` จึงแข่งกัน tag แล้ว compose สร้าง container mock ใหม่ (ได้ IP ใหม่) แต่ NGINX resolve ชื่อ upstream ครั้งเดียวตอนเริ่ม จึงยังส่งไป IP เดิม
- **แก้:** `docker-compose.yml` เอา `image: sitegate-mock-ai:local` ออก (แต่ละ service build image ของตัวเอง · rebuild ที่ได้จาก cache จะไม่สร้าง container ใหม่ · ตรวจแล้วด้วย `up -d --build web` ซ้ำ ได้ `Running` ทั้งหมด) และเพิ่ม `depends_on.<mock>.restart: true` ให้ nginx เป็นชั้นป้องกันที่สอง
- คงการ resolve แบบ static ใน `nginx.conf` ไว้ตาม DESIGN (ถ้าใช้ `resolve` แบบ dynamic ชื่อของ container ที่หยุดจะหายจาก upstream และ V16 จะไม่เห็นสถานะ `down` ทันที)

## 6. ข้อสังเกต

- V16: หลัง `docker compose start mock-ai-1` ถ้า Docker ให้ IP ใหม่ ต้อง `docker compose restart nginx` (smoke script ทำให้อัตโนมัติ) · ในการทดสอบ IP เดิมกลับมาทุกครั้ง
- `login-error`, `submit-error`, `override-error` render ฝั่ง client หลังกดปุ่ม จึงตรวจผ่านเบราว์เซอร์ (ข้อ 4) · smoke script ตรวจ HTTP status และข้อความ `error` ของ API แทน
- โหมด GPU (`AI_MODE=gpu`, C1) ไม่ได้ทดสอบในบล็อกนี้ เพราะต้องใช้เครื่อง Vast.ai
- `.env` ถูกคืนเป็นค่าเดียวกับ `.env.example` หลังรัน V17 (`diff` ว่าง) · stack ยังเปิดอยู่ที่ `http://127.0.0.1:3430`
