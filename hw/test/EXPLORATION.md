# บันทึกการสำรวจระบบด้วย playwright-cli · SiteGate (โจทย์ 7 · แทร็ก A)

- **ระบบเป้าหมาย:** SiteGate (`http://127.0.0.1:3430`) · โหมด `AI_MODE=mock` · ป้ายเครื่อง `hw-38a-6aagwb`
- **เครื่องมือ:** `playwright-cli` รุ่น `0.1.27` แยก session ตาม Charter (`-s=c1` ถึง `-s=c5`) · ไม่ได้รัน `npx playwright test` และไม่ได้แก้โค้ดใน `hw/app/`
- **อ้างอิง:** `hw/test/CHARTERS.md` · `hw/docs/REQUIREMENTS.md` · `hw/docs/DESIGN.md` · `hw/docs/TEST-DATA.md` · `PROBLEM.md` หัวข้อ 9
- **เตรียมข้อมูล:** รีเซ็ตก่อนเริ่มแต่ละ Charter ด้วย `POST /api/test/reset` (แนบหัวข้อ `X-Test-Key` ตาม `TEST-DATA.md`) และสร้างภาพทดสอบชั่วคราวตามกติกา `TEST-DATA.md` ข้อ 5 (ลบโฟลเดอร์ `.playwright-cli/` และปิดทุก session เมื่อสำรวจเสร็จ)

| Charter | Session | บัญชีที่ใช้ | กติกาที่สำรวจ | ผ่าน | ข้อสังเกต/ผิดปกติ | ไม่ผ่าน |
|---|---|---|---|---:|---:|---:|
| **C1** สิทธิ์ 3 บทบาทและการเข้าถึงหน้า | `c1` | ไม่ล็อกอิน · `staff1` · `staff2` · `reviewer1` · `admin1` | FR-01 · FR-10 · FR-11 · G12 | 12 | 2 | 0 |
| **C2** การส่งงาน ชุดด่วน และคิว | `c2` · `c2adm` | `staff1` · `staff2` · `admin1` | FR-02–04 · G1 · G2 · G3 · G4 · G6 | 25 | 1 | 0 |
| **C3** ค่าขอบกติกา R1–R4 · G7 · ลองซ้ำ G5 | `c3` | `staff1` · `reviewer1` | FR-04–05 · FR-12 · R1–R4 · G7 · G5 | 31 | 1 | 0 |
| **C4** หน้าผล · override · รายงาน · CSV · telemetry | `c4` · `c4adm` | `staff1` · `reviewer1` · `admin1` | FR-06–09 · G8 · G9 · G10 · G11 | 21 | 1 | 0 |
| **C5** โหมดจำลอง · ความพร้อมใช้ · Test API | `c5` · `c5adm` · `c5v` | `staff1` · `admin1` | FR-11–12 · NFR-03–05 · V15 · V16 | 9 | 1 | 0 |
| **รวม** | **5 Charter ครบ** | **ครบ 4 บัญชี** | **ครบ G1–G12 และ R1–R4** | **98** | **6** | **0** |

---

## Charter C1 · สิทธิ์ 3 บทบาทและการเข้าถึงหน้า

### คำสั่ง `playwright-cli` ที่ใช้จริง

```bash
playwright-cli -s=c1 open http://127.0.0.1:3430/login --config=.playwright-cli/cli.config.json
playwright-cli -s=c1 snapshot
playwright-cli -s=c1 goto http://127.0.0.1:3430/submit   # และ /results, /report, /telemetry
playwright-cli -s=c1 fill '[data-testid="login-username"]' staff1
playwright-cli -s=c1 fill '[data-testid="login-password"]' '<รหัสทดสอบตาม TEST-DATA.md>'
playwright-cli -s=c1 click '[data-testid="login-submit"]'
playwright-cli -s=c1 cookie-list
playwright-cli -s=c1 cookie-get sg_session --raw
playwright-cli -s=c1 run-code "async (page) => { await page.locator('[data-testid=\"submit-files\"]').setInputFiles('<fixtures>/p3_nh0_nm0_nv0_s1.jpg'); await page.locator('[data-testid=\"submit-send\"]').click(); }"
playwright-cli -s=c1 eval "() => Array.from(document.querySelectorAll('[data-testid=\"result-row\"]')).map(r => ({item: r.dataset.item, unit: r.dataset.unit, status: r.dataset.status, hasOverride: !!r.querySelector('[data-testid=\"override-open\"]')}))"
playwright-cli -s=c1 close
```

### ผลที่คาด → ผลที่พบ

| กรณีสำรวจ | ผลที่คาด | ผลที่พบ | ผล |
|---|---|---|---|
| **C1-1** ยังไม่ล็อกอิน เปิด URL ตรง `/submit` · `/results` · `/report` · `/telemetry` | พากลับ `/login` หรือตอบ 403 ทุกหน้า | ทั้ง 4 เส้นทางถูกพากลับ `http://127.0.0.1:3430/login` (`เข้าสู่ระบบ · SiteGate`) | ✅ |
| **C1-2** ยังไม่ล็อกอิน เรียก API ตรง (`GET /api/auth/me`, `/api/items`, `/api/report`, `/api/report/csv`, `/api/telemetry`, `POST /api/submit`, `POST /api/items/:id/override`) | ตอบ HTTP `401` ทุก endpoint | ตอบ `HTTP 401` ครบทั้ง 7 endpoint | ✅ |
| **C1-3** ล็อกอินด้วยรหัสผิด (`staff1` / `wrong-pass`) และผู้ใช้ไม่มีจริง (`nobody` / รหัสทดสอบ) | แสดง `login-error` ข้อความเดียวกัน ไม่เปิดเผยว่าบัญชีมีอยู่จริงหรือไม่ | ทั้ง 2 กรณีแสดง `login-error` ข้อความเหมือนกันคือ `"ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"` | ✅ |
| **C1-4** ล็อกอิน `staff1` (`U1`) ตรวจ cookie และ `build-stamp` | cookie มีธง `HttpOnly` และ `SameSite=Lax` · หน้า `/submit` และ `/results` มี `build-stamp` แสดง `hw-38a-6aagwb` และ `AI_MODE=mock` | `Set-Cookie` ของ `sg_session` มี `Path=/; Max-Age=43200; HttpOnly; SameSite=lax` · `build-stamp` แสดง `SiteGate · hw-38a-6aagwb · AI_MODE=mock · commit dev · <UTC>` | ✅⚠️ |
| **C1-5** `staff1` ส่ง `p3_nh0_nm0_nv0_s1.jpg` ดู `/results` และลองเข้าหน้า/API ที่ไม่มีสิทธิ์ | เห็นเฉพาะแถว `U1` ไม่มีปุ่ม `override-open` · เปิด `/report` และ `/telemetry` ไม่ได้ · API `/api/report`, `/api/report/csv`, `/api/telemetry`, `/api/items/:id/override` ตอบ `403` | `/results` มี 1 แถว `data-unit="U1"`, `status="OK"`, `hasOverride=false` · เข้า `/report` และ `/telemetry` ถูกพากลับ `/login` · API ทั้ง 4 ตอบ `403` | ✅ |
| **C1-6** `staff1` ออกจากระบบ (`POST /api/auth/logout`) แล้วนำค่า cookie เดิมมาเรียก `/api/auth/me` และ `/api/items` | เซสชันถูกเพิกถอนฝั่งเซิร์ฟเวอร์ ใช้ cookie เดิมต่อไม่ได้ (`401`) | `logout` ตอบ `200` · ส่ง cookie เดิมไป `/api/auth/me` และ `/api/items` ได้ `HTTP 401` ทั้งคู่ | ✅ |
| **C1-7** `staff2` (`U2`) ส่ง `p3_nh0_nm0_nv0_s2.jpg` แล้วตรวจ `/results` และ `GET /api/items` | เห็นเฉพาะรายการ `U2` ไม่เห็น `s1.jpg` ของ `U1` · ไม่มี `override-open` · เปิด `/report` และ `/telemetry` ไม่ได้ | `/results` และ `/api/items` มีเฉพาะ `p3_nh0_nm0_nv0_s2.jpg` (`unit="U2"`, `hasOverride=false`) · ไม่พบข้อมูล `U1` · `/report` และ `/telemetry` พากลับ `/login` | ✅ |
| **C1-8** `reviewer1` ล็อกอิน ดู `/results` · `/report` และลอง `/submit` · `/telemetry` | เปิดมาที่ `/results` เห็นทั้ง `U1` และ `U2` พร้อม `override-open` · เปิด `/report` ได้ · `/submit` และ `/telemetry` พากลับ `/login` · `POST /api/submit` และ `GET /api/telemetry` ตอบ `403` | เปิดมาที่ `/results` เห็น 2 แถว (`U2` อยู่บน, `U1` อยู่ล่าง) `hasOverride=true` ทั้งคู่ · เปิด `/report` ได้ · `/submit` และ `/telemetry` พากลับ `/login` · API ทั้ง 2 ตอบ `403` | ✅ |
| **C1-9** `admin1` ล็อกอิน ดู `/telemetry` และลองเข้าหน้า/API อื่น | เปิดมาที่ `/telemetry` · `/submit`, `/results`, `/report` พากลับ `/login` · API `submit`, `items`, `report`, `csv`, `override` ตอบ `403` | เปิดมาที่ `/telemetry` พร้อม `build-stamp` · ทั้ง 3 หน้าอื่นพากลับ `/login` · API ทั้ง 5 ตอบ `403` ครบทุกตัว | ✅ |

### สรุป Charter C1 และข้อสังเกต

- เมทริกซ์สิทธิ์ G12 ทำงานครบทั้งระดับหน้าและระดับ API ไม่มีข้อมูลข้ามไซต์รั่วระหว่าง `U1` กับ `U2` ปุ่ม `override-open` ปรากฏเฉพาะ `reviewer1` และ cookie `sg_session` ถูกเพิกถอนจริงเมื่อ logout
- **ข้อสังเกต 1 (P3 · โครงสร้าง DOM ของ `build-stamp`):** ภายใน `[data-testid="build-stamp"]` มีแท็ก `<script>` สำหรับอัปเดตนาฬิกา UTC ฝังอยู่ ทำให้ `textContent` ติดข้อความโค้ด JS ออกมาด้วย (แต่ `innerText` แสดงข้อความสะอาดปกติ) สคริปต์ Playwright ควรใช้ `innerText()` หรือ `toContainText` และควรทราบว่า `commit` ในภาพจำลองปัจจุบันแสดงเป็น `dev`
- **ข้อสังเกต 2 (P3 · โครงสร้าง JSON ของ `/api/items`):** ฟิลด์ชื่อไฟล์ใน JSON ของ `GET /api/items` ใช้คีย์ `filename` และ `unit` (ครบ 20 คีย์: `id, batch_id, filename, unit, urgent, status, original_status, seq, attempts, upstream, request_id, p, nh, nm, nv, last_error, submit_date, created_at, finished_at, override_count`)

---

## Charter C2 · การส่งงาน ชุดด่วน และคิว

### คำสั่ง `playwright-cli` ที่ใช้จริง

```bash
playwright-cli -s=c2 open http://127.0.0.1:3430/login --config=.playwright-cli/cli.config.json
playwright-cli -s=c2adm open http://127.0.0.1:3430/login --config=.playwright-cli/cli.config.json
playwright-cli -s=c2 fill '[data-testid="login-username"]' staff1
playwright-cli -s=c2 fill '[data-testid="login-password"]' '<รหัสทดสอบตาม TEST-DATA.md>'
playwright-cli -s=c2 click '[data-testid="login-submit"]'
playwright-cli -s=c2 run-code "async (page) => { /* ส่งชุด G1 (0,1,2,29,30,31), G2 (5MB±1, PNG, GIF, fake+valid), G3 (ด่วน 4/5/6, ปกติ 6), G4 (4:1 และด่วนล้วน), G6 (เติมคิว 199/200 และยิง 1/8/9/16/17 + ด่วน 5) */ }"
playwright-cli -s=c2adm goto http://127.0.0.1:3430/telemetry
playwright-cli -s=c2adm eval "() => document.querySelector('[data-testid=\"telemetry-pending\"]')?.textContent?.trim()"
playwright-cli -s=c2 close
playwright-cli -s=c2adm close
```

### ผลที่คาด → ผลที่พบ

| กติกา / กรณี | ผลที่คาด | ผลที่พบ | ผล |
|---|---|---|---|
| **G1** ชุดปกติ 0 · 1 · 2 · 29 · 30 · 31 ไฟล์ | `0` และ `31` → ปฏิเสธ (`submit-error`, แถวเพิ่ม 0) · `1, 2, 29, 30` → รับ (`201`, แถวเพิ่มเท่าจำนวนไฟล์) | `0` → `400` `"ต้องเลือกภาพอย่างน้อย 1 ภาพ"` (+0) · `1, 2, 29, 30` → `201` (+1, +2, +29, +30 รวม 62) · `31` → `400` `"ส่งได้ชุดละไม่เกิน 30 ภาพ"` (+0 คง 62) | ✅ |
| **G2** ขนาดไฟล์ 5,242,879 / 5,242,880 / 5,242,881 ไบต์ | `5MB−1` และ `5MB` → รับ (`201`) · `5MB+1` → ปฏิเสธ (`400`, แถวเพิ่ม 0) | `5MB−1` → `201` (+1) · `5MB` → `201` (+1) · `5MB+1` → `400` `"ไฟล์ p3_nh0_nm0_nv0_5mb_p1.jpg มีขนาดเกิน 5 MB"` (+0) | ✅ |
| **G2** ชนิดไฟล์: PNG · GIF · ไฟล์ข้อความ `.jpg` ปนกับ JPEG ที่ถูก 2 ไฟล์ | PNG → รับ · GIF → ปฏิเสธ · ชุดปนไฟล์ปลอม → ปฏิเสธ **ทั้งชุด** (ตรวจ magic bytes, แถวเพิ่ม 0) | PNG → `201` (+1) · GIF → `400` `"ไฟล์ p3_nh0_nm0_nv0.gif ไม่ใช่ภาพ JPG หรือ PNG"` (+0) · ชุด `fake.jpg` + 2 JPEG → `400` `"ไฟล์ p3_nh0_nm0_nv0_fake.jpg ไม่ใช่ภาพ JPG หรือ PNG"` (+0 atomic) | ✅ |
| **G3** ชุดด่วน 4 · 5 · 6 ไฟล์ และชุดปกติ 6 ไฟล์ | ด่วน 4 และ 5 → รับ `data-urgent="true"` · ด่วน 6 → ปฏิเสธ (+0) · ปกติ 6 → รับ `data-urgent="false"` | ด่วน 4 → `201` (+4) · ด่วน 5 → `201` (+5) · ด่วน 6 → `400` `"ชุดด่วนส่งได้ไม่เกิน 5 ภาพ"` (+0) · ปกติ 6 → `201` (+6) · หน้า `/results` มี `data-urgent="true"` 9 แถว และ `false` 6 แถว | ✅ |
| **G4** หยุด Dispatcher → ปกติ 10 + ด่วน 5 + ด่วน 5 → เปิด | `data-seq` 1–4 = `u01..u04` · 5 = `n01` · 6–9 = `u05..u08` · 10 = `n02` · 11–12 = `u09..u10` · 13–20 = `n03..n10` (ไม่เกิน 4 ด่วนติดกันขณะมีปกติรอ) | `data-seq` เรียงตรงทุกตำแหน่ง: `1:U:u01..4:U:u04, 5:N:n01, 6:U:u05..9:U:u08, 10:N:n02, 11:U:u09..12:U:u10, 13:N:n03..20:N:n10` | ✅ |
| **G4** ไม่มีปกติรอ (ด่วน 5 + ด่วน 3) | `data-seq` 1–8 เป็นด่วนต่อเนื่องกันทั้งหมด | `1:U:u01, 2:U:u02, 3:U:u03, 4:U:u04, 5:U:u05, 6:U:u06, 7:U:u07, 8:U:u08` | ✅ |
| **G6** หยุด Dispatcher เติมปกติถึง 199 (`staff1` 90 + `staff2` 90 + `staff1` 19) และ +1 = 200 | รับทั้งหมด (`201`) · `telemetry-pending` = `200` | ทุกชุดจนถึง 199 และ +1 (=200) ได้ `201` · หน้า `/telemetry` ของ `admin1` แสดง `telemetry-pending` = `"200"` | ✅ |
| **G6** ขณะ `P_queue = 200` ส่งชุดปกติขนาด 1 · 8 · 9 · 16 · 17 (`P+n` = 201 · 208 · 209 · 216 · 217) | ตอบ HTTP `429` พร้อม `Retry-After` = `60 · 60 · 120 · 120 · 180` และแสดง `submit-error` | `n=1` → `429` `Retry-After: 60` · `n=8` → `429` `60` · `n=9` → `429` `120` · `n=16` → `429` `120` · `n=17` → `429` `180` · ข้อความ `"คิวงานปกติเต็ม · ลองใหม่ใน <N> วินาที"` | ✅ |
| **G6** ขณะ `P_queue = 200` ส่งชุดด่วน 5 ไฟล์ | รับ (`201`) และไม่นับรวมใน `telemetry-pending` (ยังเป็น `200`) | ได้ `HTTP 201` ไม่มี `submit-error` และ `telemetry-pending` ยังคงเป็น `"200"` | ✅ |
| **G6 (Race)** หยุด Dispatcher ที่ `P_queue = 195` แล้ว `staff1` กับ `staff2` ยิงชุดปกติขนาด 5 พร้อมกัน | รับได้ไม่เกิน 1 ชุด (รวมไม่เกิน 200) อีกชุดได้ `429` | ผลพร้อมกัน: `[(201, None), (429, '60')]` · `pending` หลังจบ = `200` พอดี (advisory lock กัน race ทำงานถูกต้อง) | ✅ |

### สรุป Charter C2 และข้อสังเกต

- กติกา G1, G2, G3, G4 และ G6 ตรงตามข้อกำหนดทุกค่าขอบ ไม่มี off-by-one การปฏิเสธเป็น atomic ตรวจชนิดไฟล์จาก magic bytes จริง สูตร `Retry-After` ตรงทุกเส้น (60/120/180) และไม่มี race condition ที่เพดาน 200
- **ข้อสังเกต 3 (P3 · ค่า `data-upstream` ในโหมดจำลอง):** ใน `/api/telemetry` และ `upstream-row` ค่าที่อยู่ upstream เป็น IP ของ Docker network พร้อมพอร์ต เช่น `172.19.0.2:8101` และ `172.19.0.3:8201` (ตรงกับ `$upstream_addr` ใน NGINX) ไม่ใช่ชื่อ container `mock-ai-0`/`mock-ai-1` สคริปต์ทดสอบควรจับตามพอร์ต `:8101`/`:8201` แทนการฮาร์ดโค้ด IP หรือชื่อโฮสต์

---

## Charter C3 · ค่าขอบกติกาสถานะ R1–R4 · G7 · การลองซ้ำ G5

### คำสั่ง `playwright-cli` ที่ใช้จริง

```bash
playwright-cli -s=c3 open http://127.0.0.1:3430/login --config=.playwright-cli/cli.config.json
playwright-cli -s=c3 fill '[data-testid="login-username"]' staff1
playwright-cli -s=c3 fill '[data-testid="login-password"]' '<รหัสทดสอบตาม TEST-DATA.md>'
playwright-cli -s=c3 click '[data-testid="login-submit"]'
playwright-cli -s=c3 run-code "async (page) => { /* อัปโหลด 29 ไฟล์ครบทุกค่าขอบ R1-R4, G7, gate.jpg, ok/fail2/poison ใน 1 ชุด → รอสถานะสุดท้าย → อ่าน data-* ทุกแถว → ส่ง poison ซ้ำเป็นรายการใหม่ → ล็อกอิน reviewer1 ยืนยันครบ 30 แถว */ }"
playwright-cli -s=c3 close
```

### ผลที่คาด → ผลที่พบ (ครบ 29 รายการในชุดเดียว + ส่ง `poison` ซ้ำ)

| กลุ่ม / รหัส | ชื่อไฟล์ | ผลที่คาด (สถานะ · attempts) | ผลที่พบ (`data-status` · `orig` · `attempts` · NGINX ตรง) | ผล |
|---|---|---|---|---|
| **R1** (NH = 1) | `p5_nh0_nm0_nv0.jpg` · `p5_nh1_nm0_nv0.jpg` · `p5_nh2_nm0_nv0.jpg` | `OK` · `ALERT` · `ALERT` (att=1) | `OK` · `ALERT` · `ALERT` (orig ตรง · att=1 · reqId 32 หลักตรงล็อก NGINX) | ✅ |
| **R2** (NM = 1, 2) | `p5_nh0_nm0_nv0_r2.jpg` · `..._nm1_...` · `..._nm2_...` · `..._nm3_...` | `OK` · `WARN` · `ALERT` · `ALERT` (att=1) | `OK` · `WARN` · `ALERT` · `ALERT` (orig ตรง · att=1 · NGINX ตรง) | ✅ |
| **R3** (50% เส้นหลัก) | `p4_nh0_nm0_nv1.jpg` (25%) · `..._nv2` (50%) · `..._nv3` (75%) | `WARN` · `WARN` · `ALERT` (att=1) | `WARN` · `WARN` · `ALERT` (50% พอดีได้ `WARN` ถูกต้อง · NGINX ตรง) | ✅ |
| **R3 เสริม** (จำนวนเต็ม / P=0) | `p5_nv2` (40%) · `p5_nv3` (60%) · `p2_nv1` (50%) · `p1_nv1` (100%) · `p0_nv1` | `WARN` · `ALERT` · `WARN` · `ALERT` · `INVALID` (ไม่หารด้วยศูนย์) | `WARN` · `ALERT` · `WARN` · `ALERT` · `INVALID` (att=1 · NGINX ตรงครบ) | ✅ |
| **R4** (P = 1) | `p0_nh0_nm0_nv0.jpg` · `p1_nh0_nm0_nv0.jpg` · `p2_nh0_nm0_nv0.jpg` | `INVALID` · `OK` · `OK` (att=1) | `INVALID` · `OK` · `OK` (att=1 · NGINX ตรง) | ✅ |
| **R4** (P = 16) | `p15_nh0_nm0_nv0.jpg` · `p16_nh0_nm0_nv0.jpg` · `p17_nh0_nm0_nv0.jpg` | `OK` · `INVALID` · `INVALID` (att=1) | `OK` · `INVALID` · `INVALID` (att=1 · NGINX ตรง) | ✅ |
| **G7** ซ้อนเงื่อนไข | `p16_nh1_nm0_nv0.jpg` · `p5_nh0_nm1_nv3.jpg` · `p5_nh0_nm1_nv1.jpg` · `p20_nh3_nm3_nv3.jpg` | `INVALID` · `ALERT` · `WARN` · `INVALID` | `INVALID` · `ALERT` · `WARN` · `INVALID` (ลำดับ `INVALID > ALERT > WARN > OK` ถูกต้อง) | ✅ |
| **Mock default** | `gate.jpg` | ค่าตั้งต้น `P=3, NH=0, NM=0, NV=0` → `OK` | แสดง `P3 H0 M0 V0` · `status="OK"` · att=1 · NGINX ตรง | ✅ |
| **G5** `ok` / `fail2` / `poison` | `..._ok.jpg` · `..._fail2.jpg` · `..._poison.jpg` | `OK` (att=1) · `OK` (att=3) · `ERROR` (att=3 ไม่มีครั้งที่ 4) | `ok` → `OK` (att=1) · `fail2` → `OK` (att=3) · `poison` → `ERROR` (att=3) · ล็อก NGINX มี 28×`200` + 8×`500` (รวมรอบส่ง `poison` ซ้ำ = 36 บรรทัดพอดี: `fail2` 2×500 + `poison` รอบแรก 3×500 + รอบสอง 3×500) | ✅ |
| **G5** ส่ง `poison` ซ้ำและยืนยันด้วย `reviewer1` | ส่ง `poison` ใหม่ได้เป็นรายการใหม่ · `reviewer1` เห็นครบ 30 แถว | ส่งซ้ำสำเร็จเป็นรายการใหม่ (`ERROR` att=3) · `reviewer1` เห็นครบ 30 แถวบน `/results` | ✅ |

### สรุป Charter C3 และข้อสังเกต

- ทุกค่าขอบของ R1–R4, ลำดับความสำคัญ G7, ค่าตั้งต้น `gate.jpg` และกลไกลองซ้ำ 3 ครั้งของ G5 ถูกต้องครบทั้ง 29+1 กรณี (`0 mismatches`) และ `data-request-id` (32 หลักฐาน 16) กับ `data-upstream` ตรงกับ `hw/app/logs/nginx_access.log` (ลงท้าย `hw-38a-6aagwb`) ครบทุกรายการ
- **ข้อสังเกต 4 (P3 · ป้ายคลาสบนแถว `/results`):** ตัวเลขที่แสดงบน UI ของ `result-row` ใช้ตัวย่อ `P`, `H`, `M`, `V` (เช่น `P5 H0 M1 V3`) แทน `P`, `NH`, `NM`, `NV` ซึ่งอ่านง่ายดีแต่ผู้เขียน Test Case ที่ตรวจข้อความคลาสควรอ้างรูปแบบนี้ให้ตรง

---

## Charter C4 · หน้าผล · override · รายงาน · CSV · telemetry

### คำสั่ง `playwright-cli` ที่ใช้จริง

```bash
playwright-cli -s=c4 open http://127.0.0.1:3430/login --config=.playwright-cli/cli.config.json
playwright-cli -s=c4adm open http://127.0.0.1:3430/login --config=.playwright-cli/cli.config.json
playwright-cli -s=c4 run-code "async (page) => { /* ส่งชุด 12 ภาพ (9 OK + 1 WARN + 1 INVALID + 1 ERROR) → ล็อกอิน reviewer1 → ตรวจ /report + CSV + วันย้อนหลัง → ทดสอบ override เหตุผล 4/9/9ไทย/10trim/11ไทย/12ไทย และลองแก้แถว ERROR → ตรวจรายงานและ CSV หลังแก้ */ }"
playwright-cli -s=c4 run-code "async (page) => { /* ตรวจ /report และ /results หลัง seed SQL 3 ชุด (899/900/901/89.95%/66.7/NA และ 2,000 แถว) */ }"
playwright-cli -s=c4adm eval "() => ({pending: document.querySelector('[data-testid=\"telemetry-pending\"]')?.textContent?.trim(), upstreams: Array.from(document.querySelectorAll('[data-testid=\"upstream-row\"]')).map(r => ({u: r.dataset.upstream, state: r.dataset.state, count: r.dataset.count}))})"
playwright-cli -s=c4 close
playwright-cli -s=c4adm close
```

### ผลที่คาด → ผลที่พบ

| กติกา / กรณี | ผลที่คาด | ผลที่พบ | ผล |
|---|---|---|---|
| **G8** เหตุผลสั้น: `"ผ่าน"` (4) · `"123456789"` (9) · `"คนยืนไกลม"` (9 ไทย = 27 ไบต์) | ปฏิเสธทั้งหน้าเว็บ (`override-error`) และ API (`400`) · สถานะยังคง `WARN` | หน้าเว็บปฏิเสธด้วย `override-error`: `"เหตุผลต้องมีอย่างน้อย 10 ตัวอักษร"` · ยิง API ตรงทั้ง `123456789` และ `คนยืนไกลม` ได้ `HTTP 400` ข้อความเดียวกัน (ยืนยันนับ Unicode code point ไม่ใช่ byte) · สถานะยัง `WARN` | ✅ |
| **G8** เหตุผลผ่านเกณฑ์: `"  1234567890  "` (10 หลัง trim) → `OK`, `"คนยืนไกลมาก"` (11 ไทย) → `WARN`, `"คนยืนไกลมากๆ"` (12 ไทย) แก้ `r1.jpg` (`OK` → `ALERT`) | รับ (`200`) · `data-original-status` คงค่าเดิมไม่ถูกเขียนทับ · ตาราง `overrides` เป็น append-only เก็บผู้แก้ เวลา เหตุผล | ทั้ง 3 รายการได้ `HTTP 200` · `data-original-status` ของแถว `WARN` ยังคง `"WARN"` หลังแก้ 2 รอบ · ตาราง `overrides` ใน DB มี 3 แถวครบ (`reviewer1`, `status_before`/`after`, เหตุผลถูก trim เป็น `"1234567890"`, มี `edited_at`) | ✅ |
| **G8 (แถว `ERROR`)** ลองแก้รายการ `p3_nh0_nm0_nv0_poison_r.jpg` (`ERROR`) | ไม่ควรแก้รายการ `ERROR` ได้ (`DESIGN.md` ข้อ 4) | **พบข้อสังเกต:** ปุ่ม `[data-testid="override-open"]` ยังแสดงและเปิดกล่องแก้ผลบนแถว `ERROR` ได้ แต่เมื่อกดส่ง API ปฏิเสธ `HTTP 400` แสดง `override-error`: `"แก้ผลรายการที่เป็น ERROR ไม่ได้"` และสถานะยังคง `ERROR` | ⚠️ |
| **G9–G10 · G11 (ผ่าน UI)** ไซต์ `U1`: 9 OK + 1 WARN + 1 INVALID + 1 ERROR แล้วแก้ 1 OK → ALERT | ก่อนแก้: `total=12`, `ok_rate=90.0`, `alert=none` (ไม่นับ INVALID/ERROR) · หลังแก้: `total=12`, `ok_rate=80.0`, `alert=red` · CSV ตรง `report-row` และหัว 9 คอลัมน์ตาม G11 · วันเริ่มต้นเป็นวันนี้ (Asia/Bangkok) | `report-date` ค่าเริ่มต้น `2026-12-22` · ก่อนแก้: `total=12, ok=9, warn=1, alert=0, invalid=1, error=1, ok_rate=90.0, alert=none` · หลังแก้: `total=12, ok=8, warn=1, alert=1, ok_rate=80.0, alert=red` · CSV `Content-Type: text/csv; charset=utf-8` หัวตาราง `date,unit,total,ok,warn,alert,invalid,error,ok_rate` ตัวเลขตรงทุกช่อง | ✅ |
| **G9–G10 (วันย้อนหลัง)** เปลี่ยน `report-date` เป็น `2026-12-21` | ไม่มีรายการ → `total=0`, `ok_rate=NA`, `alert=none` | ทั้ง `U1` และ `U2` แสดง `total=0, ok_rate=NA, alert=none` | ✅ |
| **G9–G10 (SQL Seed)** 899/1000 · 900/1000 · 901/1000 · 1,799/2,000 (89.95%) · 2/3 · 0 ตัวหาร (1 INVALID + 1 ERROR) | `89.9 red` · `90.0 none` · `90.1 none` · `90.0 none` (ปัดครึ่งขึ้น) · `66.7 red` · `NA none total=2` | ตรงทุกกรณี: `U1(899/1000)→89.9 red`, `U2(900/1000)→90.0 none`, `U1(901/1000)→90.1 none`, `U2(1799/2000)→90.0 none`, `U1(2/3)→66.7 red`, `U2(1 INV+1 ERR)→NA none total=2` และ CSV ตรงทุกค่า | ✅ |
| **FR-06** `/results` กับข้อมูลจำนวนมาก (2,000 แถวจาก seed Case A) | แสดงครบ ≥ 300 แถวในหน้าเดียว ไม่แบ่งหน้า และรายการใหม่อยู่บนสุด | แสดงครบ **2,000 แถว** ในหน้าเดียว (`firstItem="u2_w_100.jpg"`, `lastItem="u1_ok_1.jpg"` เรียงใหม่อยู่บน) | ✅ |
| **FR-09** `/telemetry` ขณะส่งชุด 30 ไฟล์ (ไม่รีโหลดหน้า) | `telemetry-pending` และ `upstream-row` อัปเดตอัตโนมัติทุก 2 วินาที | ก่อนส่ง `pending=0, count=0/0` → หลังส่ง 2 วินาที (ไม่รีโหลด) `pending=6, count=12/12` → หลังส่ง 4 วินาที `pending=0, count=15/15` | ✅ |

### สรุป Charter C4 และข้อสังเกต

- การแก้ผล (G8), อัตราปกติ/ปัดครึ่งขึ้น/NA/สีแดง (G9–G10), ไฟล์ CSV (G11), หน้า `/results` 2,000 แถวไม่แบ่งหน้า และ `/telemetry` auto-poll ทุก 2 วินาที ทำงานถูกต้องตามข้อกำหนดทุกจุด
- **สิ่งผิดปกติ / UX (P3 · ปุ่ม `override-open` บนแถว `ERROR`):** หน้า `/results` ยังแสดงปุ่ม `override-open` บนแถวสถานะ `ERROR` แม้ `DESIGN.md` ระบุไม่แก้รายการ `ERROR` ทำให้ผู้ใช้ต้องกดเปิดกล่องและพิมพ์เหตุผลก่อนจะเจอ error จาก API (`400 "แก้ผลรายการที่เป็น ERROR ไม่ได้"`) ควรเพิ่ม Test Case ตรวจสอบการปฏิเสธนี้ใน Test Plan และเสนอให้ซ่อนหรือ disable ปุ่มบนแถว `ERROR`

---

## Charter C5 · โหมดจำลอง · ความพร้อมใช้ · Test API (เสริม)

### คำสั่ง `playwright-cli` ที่ใช้จริง

```bash
playwright-cli -s=c5 open http://127.0.0.1:3430/login --config=.playwright-cli/cli.config.json
playwright-cli -s=c5adm open http://127.0.0.1:3430/login --config=.playwright-cli/cli.config.json
playwright-cli -s=c5 run-code "async (page) => { /* ส่งชุด 30 ไฟล์วัดเวลา (V15) → หยุด mock-ai-1 รอ 10 วิ ส่ง 20 ไฟล์ (V16) */ }"
playwright-cli -s=c5adm goto http://127.0.0.1:3430/telemetry
playwright-cli -s=c5adm eval "() => ({pending: document.querySelector('[data-testid=\"telemetry-pending\"]')?.textContent?.trim(), upstreams: Array.from(document.querySelectorAll('[data-testid=\"upstream-row\"]')).map(r => ({u: r.dataset.upstream, state: r.dataset.state, count: r.dataset.count}))})"
playwright-cli -s=c5v open http://127.0.0.1:3430/login --config=.playwright-cli/cli.config.json  # ยืนยัน mock-ai-1 กลับมารับงานหลัง start
playwright-cli close-all
```

### ผลที่คาด → ผลที่พบ

| กรณีสำรวจ | ผลที่คาด | ผลที่พบ | ผล |
|---|---|---|---|
| **C5-1** `GET /api/health` | ตอบ `200 {"status":"ok"}` | ตอบ `HTTP 200 {"status":"ok"}` | ✅ |
| **C5-2** เรียก `POST /api/test/reset` และ `/api/test/dispatcher` โดยไม่ใส่ key และใส่ key ผิด | ปฏิเสธด้วย `403` ทั้งหมด · ใส่ key ถูกตอบ `200` | ไม่มี key → `403` ทั้ง 2 API · key ผิด → `403` ทั้ง 2 API · key ถูก → `200 {"ok":true}` | ✅ |
| **C5-3 (V15 / NFR-04)** ส่งชุดปกติ 30 ไฟล์ (`lb01..lb30.jpg`) วัดเวลาและการกระจายโหลด | ได้สถานะสุดท้ายครบ 30 ภายใน 60 วินาที · `upstream-row` 2 แถว `data-count > 0` ทั้งคู่ · ล็อก NGINX มี 2 upstream | ครบ 30 รายการ (`OK: 30`) ใน **1,589 ms (~1.6 วินาที)** · `/telemetry` แสดง `172.19.0.2:8101 (up, count=15)` และ `172.19.0.3:8201 (up, count=15)` · `nginx_access.log` มี 15+15 บรรทัด (`200`) | ✅ |
| **C5-4 (V16 / NFR-03)** `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 ไฟล์ (`fo01..fo20.jpg`) | ครบ 20 ได้ `OK` ไม่มี `ERROR` ไม่ค้าง `PROCESSING` · `upstream-row` ของ `mock-ai-1` เป็น `down` | `pending = 0` · `/telemetry` แสดง `172.19.0.2:8101 (up, count=35)` (+20 พอดี) และ `172.19.0.3:8201 (down, count=15)` · ล็อก NGINX มี 17 บรรทัดตรงไป `:8101` (`200`) และ 3 บรรทัด failover `172.19.0.3:8201, 172.19.0.2:8101` (`200`) ไม่มี `ERROR` เลย | ✅ |
| **C5-5** คืนสภาพ `docker compose start mock-ai-1` แล้วส่ง 6 ไฟล์ตรวจสอบ | `mock-ai-1` กลับมา `Up` และรับงานได้อีกครั้ง | `sitegate-mock-ai-1-1` สถานะ `Up` · ส่ง 6 ไฟล์ได้ `OK` ทั้ง 6 โดยกระจายไปทั้ง `:8101` (5) และ `:8201` (1) | ✅ |
| **C5-6 (ไม่ได้ทำในรอบนี้)** หยุด `db` เพื่อตรวจ `/api/health` ตอนฐานข้อมูลล่ม | `/api/health` ควรตอบ 5xx เมื่อ DB ล่ม | ข้ามในรอบสำรวจเพื่อไม่กระทบสภาพแวดล้อมฐานข้อมูลกลางของทีม (บันทึกเป็นข้อจำกัดไว้ตรวจเฉพาะจุดหากจำเป็น) | ⚠️ |

### สรุป Charter C5 และข้อสังเกต

- Test API ป้องกันด้วย `X-Test-Key` ครบถ้วน โหลดบาลานซ์ `least_conn` กระจาย 15/15 พอดีและเสร็จใน 1.6 วินาที และ Passive Failover (`proxy_next_upstream`) สลับงานจาก `mock-ai-1` ไป `mock-ai-0` ได้โดยไม่มี `ERROR` พร้อมอัปเดตสถานะ `data-state="down"` บน `/telemetry`

---

## สรุปสิ่งผิดปกติ ข้อสังเกต และตารางความเสี่ยงสำหรับ Test Plan

ไม่พบข้อบกพร่องร้ายแรง (P0/P1) ในโหมดปกติ (`BUG_MODE=0`) ของทั้ง 16 กติกา (G1–G12, R1–R4) พบข้อสังเกตและประเด็น UX/สคริปต์ทดสอบระดับ P3 ดังนี้:

| ระดับ | ประเด็นที่พบ | ที่มา | แนวทางต่อในระยะ D (Test Plan / Playwright) |
|---|---|---|---|
| **P3** | ปุ่ม `override-open` ยังแสดงและกดได้บนแถวสถานะ `ERROR` แม้ API จะปฏิเสธ `400` ถูกต้อง | C4 | เพิ่ม Test Case ยืนยันว่าแก้แถว `ERROR` ถูกปฏิเสธและสถานะคง `ERROR` · เสนอปรับ UX ซ่อน/ปิดปุ่ม |
| **P3** | `[data-testid="build-stamp"]` มีแท็ก `<script>` อยู่ข้างใน ทำให้ `textContent` ติดโค้ด JS และรหัส commit แสดงเป็น `dev` | C1 · C4 | สคริปต์ Playwright ตรวจด้วย `innerText()` หรือ `toContainText("hw-38a-6aagwb")` |
| **P3** | `data-upstream` ในโหมดจำลองเป็น IP ของ Docker network (`172.19.0.x:8101` / `:8201`) ไม่ใช่ชื่อ service | C2 · C5 | สคริปต์ Playwright ตรวจความต่างของ 2 upstream หรือพอร์ต `:8101`/`:8201` แทนการฮาร์ดโค้ด IP |
| **P3** | แถว `/results` แสดงตัวเลข 4 คลาสด้วยตัวย่อ `P H M V` แทน `P NH NM NV` | C3 | ระบุรูปแบบข้อความ `P<n> H<n> M<n> V<n>` ใน Test Plan |
| **P3** | เส้นเวลา 60 วินาทีของ G5 และกรณี DB ล่มของ `/api/health` ยังไม่ได้ทดสอบผ่าน UI ในรอบนี้ | C3 · C5 | เส้น 59/60/61 วินาทีของ G5 ตรวจด้วย unit test ตาม `TEST-DATA.md` · เส้นเปลี่ยนวัน Asia/Bangkok ตรวจด้วย SQL seed |

---

## สภาพระบบหลังจบการสำรวจ

- `docker compose` ทุกบริการ (`web`, `db`, `nginx`, `mock-ai-0`, `mock-ai-1`) ทำงานปกติ · `GET /api/health` → `200 {"status":"ok"}`
- รีเซ็ตข้อมูลด้วย `POST /api/test/reset` กลับเป็นคิวว่างและ `data-seq = 0` แล้ว
- ปิดเบราว์เซอร์ทุก session ด้วย `playwright-cli close-all` และลบโฟลเดอร์ `.playwright-cli/` เรียบร้อย
