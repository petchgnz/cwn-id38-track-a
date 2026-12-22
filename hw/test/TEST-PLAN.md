# Test Plan · SiteGate (โจทย์ 7 · แทร็ก A)

- **ที่มา:** `hw/docs/REQUIREMENTS.md` (FR-01–FR-15 · G1–G12 · R1–R4 · NFR-01–NFR-08) · `hw/docs/TEST-DATA.md` · `hw/docs/DESIGN.md` (หัวข้อ 4 สถานะ · 6 Outbox/Dispatcher · 7 data-testid · 8 Web API) · `hw/docs/USER-STORIES.md` · โจทย์หัวข้อ 9 (Test Case ขั้นต่ำ) · `hw/test/CHARTERS.md` (C1–C5) · `hw/test/EXPLORATION.md` (ผลสำรวจ 98 กรณี ข้อสังเกต P3 6 ข้อ)
- **หลักของแผน:** ผลที่คาดหวังทุกข้อ**คำนวณจาก Requirement และ TEST-DATA** ไม่คัดลอกจากสิ่งที่เว็บแสดงตอนสำรวจ · ถ้าเว็บต่างจากผลที่คาด → ข้อบกพร่อง (เว็บผิด) หรือแผนผิด (ต้องระบุเหตุผล) · ส่วนที่ Requirement ไม่ได้กำหนดและแผนตั้งเอง ติดป้าย **[ข้อสมมติของแผน]**
- **รุ่น:** v1.1 · 2026-12-22 · ผู้เขียน: บล็อก D03 (Claude Code) · ผู้ตรวจไขว้: ระยะ D3 (CLI ค่ายอื่น ผลที่ `hw/test/PLAN-REVIEW.md`) · v1.1 = แก้ตาม PLAN-REVIEW PR-01–PR-14 (บล็อก D05)
- **ทุก Test Case รันอัตโนมัติได้ด้วย Playwright (`@playwright/test`)** กับเว็บโหมดจำลองที่ `http://127.0.0.1:3430` โดยใช้ `data-testid` และ `data-*` ที่มีจริงในเว็บ (ตรวจจากซอร์ส `hw/app/web/app/**` และผลสำรวจ D02)

---

## 1. ภาพรวม

| เรื่อง | รายละเอียด |
|---|---|
| ระบบที่ทดสอบ | SiteGate: หัวหน้ากะส่งภาพคนงานหน้าประตูไซต์ → Outbox ใน PostgreSQL → Dispatcher (ลำดับด่วน 4 : 1 · ลองซ้ำ 3 ครั้ง · เพดาน 200) → NGINX `least_conn` + failover → `mock-ai-0`/`mock-ai-1` (หรือ GPU) → Rule Engine R1–R4/G7 → หน้าผล · แก้ผล · รายงานรายวัน · CSV · `/telemetry` |
| สภาพแวดล้อม **M** (รอบหลัก D4) | `hw/app` · `docker compose` (`web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1`) · `AI_MODE=mock` · `BUG_MODE=0` · `ENABLE_TEST_API=1` · `MOCK_DELAY_MS=200` · `STUDENT_TAG=hw-38a-6aagwb` |
| สภาพแวดล้อม **B** (รอบ D5) | เหมือน M แต่ `BUG_MODE=1` · รันชุดทดสอบเดียวกันทั้งชุดโดยไม่แก้สคริปต์ · ไม่เปิด `BUGS-SECRET.md` |
| เป้าหมาย | (1) กติกา 16 ข้อ (G1–G12 · R1–R4) ถูกที่ค่าขอบทุกจุดที่ทดสอบได้ในโหมดจำลอง (2) ทุกบทบาททำได้เฉพาะที่มีสิทธิ์ทั้งระดับหน้าและ API (3) ชุดที่ถูกปฏิเสธไม่ทิ้งแถวใด (4) รายงาน/CSV ตรงกับสถานะหลังแก้ผล (5) ระบบไม่เสียรายการเมื่อ upstream ล้ม |
| ความเสี่ยงที่นำ | ผลสำรวจไม่พบ P0/P1 ใน `BUG_MODE=0` · ความเสี่ยงหลักจึงเป็นค่าขอบ off-by-one (30/31 · 5/6 · 5,242,880/881 · 200/201 · NM = 2 · NV ÷ P = 50% · P = 16 · เหตุผล 9/10 · 89.9/90.0) ที่รอบ D5 จะเปิดบั๊กจงใจ และข้อสังเกต P3 จากการสำรวจ (หัวข้อ 9.6) |
| จำนวน Test Case | **64 ข้อ** ใน 7 กลุ่ม · **P1 (Must) = 56** · **P2 (Should) = 8** · มี Test Case ขั้นต่ำของโจทย์หัวข้อ 9 ครบ 18 ข้อ (รหัสตรงตามโจทย์) |

---

## 2. ขอบเขต

### 2.1 ในขอบเขต

| กลุ่ม (หัวข้อ) | Requirement | Charter ต้นทาง |
|---|---|---|
| 6.1 เข้าสู่ระบบ สิทธิ์ `build-stamp` | FR-01 · FR-10 · FR-11 · G12 · NFR-05 · NFR-08 | C1 |
| 6.2 ส่งงานและ Outbox | FR-02 · FR-03 · G1 · G2 · G3 · NFR-06 | C2 |
| 6.3 Dispatcher: ลำดับ 4 : 1 · ลองซ้ำ · เพดาน 429 | FR-04 · G4 · G5 · G6 · NFR-06 | C2 · C3 |
| 6.4 กติกาสถานะ R1–R4 · G7 · ค่าตั้งต้น mock | FR-05 · FR-12 · R1–R4 · G7 | C3 |
| 6.5 หน้าผลและการแก้ผล | FR-06 · FR-07 · G8 | C4 |
| 6.6 รายงาน CSV telemetry ความพร้อมใช้ Test API | FR-08 · FR-09 · FR-12 · FR-13 · G9 · G10 · G11 · NFR-03 · NFR-04 · NFR-05 | C4 · C5 |
| 6.7 ไฟล์ผลของระยะ M/C (ตรวจไฟล์ด้วย Playwright test runner) | FR-14 · FR-15 · NFR-01 · NFR-07 | — |

### 2.2 นอกขอบเขต / ตรวจด้วยวิธีอื่น (ไม่ใช่ TC ของ Playwright)

| เรื่อง | เหตุผล | วิธีจัดการ |
|---|---|---|
| G5 เส้นเวลา 59 / 60 / 61 วินาที | mock ไม่มีโหมดหน่วงเกิน 60 วินาที · รอจริง 61 วินาทีต่อจุดทำให้ชุดช้าเกิน | ตรวจระดับฟังก์ชันด้วย Vitest: `npm test` ใน `hw/app/web` → `tests/rules.test.ts` กลุ่ม `G5 retries and timeout` (`isWithinTimeout` 59/60/61 วินาที · `canRetry` 1/2/3) · **ไม่ใช่การทดสอบ retry loop ของ Dispatcher** · ผลบันทึกใน `TEST-REPORT.md` (หัวข้อ 4 · X-4) |
| G5 "ล้มเหลว 1 ครั้งแล้วครั้งที่ 2 สำเร็จ → `data-attempts=2`" | mock มีเฉพาะ `fail2` (ล้ม 2 ครั้ง) และ `poison` (ล้มทุกครั้ง) | `canRetry` ใน `rules.test.ts` (ตรวจฟังก์ชัน ไม่ใช่ retry loop ของ `dispatcher/index.ts` ที่ไม่มี unit test แยก) · ผลของ loop จริงตรวจผ่าน `fail2` (ล้ม 2 ครั้ง → ครั้งที่ 3 สำเร็จ) และ `poison` ใน TC-G5-01 · จุด "ล้ม 1 ครั้ง" ยังไม่มีตัวทดสอบระดับ loop (ข้อจำกัดที่ยอมรับ) |
| `/api/health` เมื่อฐานข้อมูลล่ม | ต้องหยุด `db` ซึ่งทำลายสภาพแวดล้อมร่วม (EXPLORATION C5-6) | ตรวจเฉพาะจุดด้วยมือหลังจบรอบ D4 |
| NFR-04 เปิดระบบใหม่ ≤ 600 วินาที | ต้อง `docker compose up -d --build` ใหม่ทั้งชุด | ตรวจในระยะ E / `hw_checker` · ส่วน "ชุด 30 รายการ ≤ 60 วินาที" อยู่ใน TC-LB-01 |
| NFR-01 · NFR-02 ค่าตัวชี้วัดบน GPU (p95 ≤ 500 ms · `f1_no_hardhat` ≥ 0.800) | วัดบนเครื่อง GPU ระยะ M/C · ไม่ใช่โหมดจำลอง | TC-ART-01/02 ตรวจเฉพาะความครบและรูปแบบไฟล์ผล ไม่ตัดสินค่าตัวชี้วัด |
| ปุ่ม `override-open` ยังแสดงบนแถว `ERROR` (EXPLORATION P3) | Requirement ไม่บังคับซ่อนปุ่ม บังคับเพียงไม่ให้แก้ | TC-G8-03 ตรวจว่า API ปฏิเสธ · การซ่อนปุ่มบันทึกเป็นข้อเสนอแนะ UX |

---

## 3. เทคนิคการออกแบบ

| เทคนิค | ใช้กับ | ตัวอย่าง TC |
|---|---|---|
| Boundary Value Analysis 3 จุด (ต่ำกว่า · เท่ากับ · สูงกว่า) | G1 · G2 · G3 · G4 · G5 · G6 · G8 · G10 · R1–R4 | TC-G1-02 (29/30/31) · TC-G6-01 (199/200/201) · TC-R3-1–3 (25/50/75%) · TC-G10-01 (89.9/90.0/90.1) |
| Equivalence Partitioning | ชนิดไฟล์ · บทบาท · ชื่อไฟล์ไม่ตรงรูปแบบ | TC-G2-02 (PNG/GIF/ไฟล์ปลอม) · TC-ACL-01–05 · TC-MOCK-1 |
| Decision Table | ลำดับความสำคัญ G7 เมื่อเข้าหลายกติกา | TC-PRI-1–3 · TC-R3-4 |
| State Transition | `QUEUED → PROCESSING → สถานะสุดท้าย` · แก้ผลได้เฉพาะสถานะสุดท้ายที่ไม่ใช่ `ERROR` | TC-OUTBOX-01 · TC-G8-03 |
| Error Guessing จาก Exploration | ปัดเศษ float (89.95) · นับ byte แทน code point · race ที่เพดาน · วันตาม UTC | TC-G9-03 · TC-G8-01 · TC-G6-03 · TC-RPT-01 |
| Concurrency | ส่ง 2 ชุดพร้อมกันที่ `P_queue = 195` | TC-G6-03 |
| Fault Injection | หยุด `mock-ai-1` · `poison` · `fail2` | TC-FO-01 · TC-G5-01–02 |

## 4. ระดับและเครื่องมือ

| ระดับ | สิ่งที่ทดสอบ | เครื่องมือ (ทั้งหมดอยู่ใน `@playwright/test`) | TC |
|---|---|---|---|
| System (UI) | หน้าเว็บ 5 หน้า · `data-testid` · กล่องแก้ผล · ดาวน์โหลด CSV | `page` + Chromium | ส่วนใหญ่ของ 6.1–6.6 |
| API (เว็บ) | `401/403/429` · `Retry-After` · Test API · ส่งชุดจำนวนมาก | `APIRequestContext` (`page.request` / `request.newContext`) | TC-ACL-* · TC-G6-* · TC-TAPI-01 |
| Integration (ร่องรอย) | `data-request-id`/`data-upstream` เทียบล็อก NGINX · failover | อ่าน `hw/app/logs/nginx_access.log` ด้วย `fs` · `child_process` สั่ง `docker compose` | TC-RES-02 · TC-G5-01–02 · TC-LB-01 · TC-FO-01 · TC-SEC-01 |
| Unit (Vitest · นอก Playwright) | ฟังก์ชันค่าขอบ G5 (`isWithinTimeout` · `canRetry`) และกติกาอื่นใน `rules.test.ts` | `npm test` ใน `hw/app/web` (ต้องผ่านทุกข้อ · บันทึกผลลง `TEST-REPORT.md` · ไม่นับเป็น TC 64 ข้อ) | จุดค่าขอบ G5 ในตาราง 9.3 |
| Artifact | ไฟล์ผลระยะ M/C | test runner อ่านไฟล์ (`fs`) · แสดงสรุปผลด้วย `page.setContent()` เพื่ออัด GIF | TC-ART-01 · TC-ART-02 |

---

## 5. สภาพแวดล้อมและขั้นร่วมของสคริปต์

### 5.1 การตั้งค่า Playwright

- `baseURL: 'http://127.0.0.1:3430'` · `workers: 1` · `fullyParallel: false` (ทุก TC ใช้ฐานข้อมูลและ Dispatcher ร่วมกัน) · `retries: 0` · `timeout: 120_000` (TC-RES-01 · TC-G9-03 · TC-G10-01 · TC-FO-01 ตั้ง `test.setTimeout(240_000)`)
- `video: 'on'` (แปลงเป็น `hw/evidence/gif/TC-*.gif`) · `trace: 'retain-on-failure'`
- Chromium ของเครื่องนี้: `/root/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome` (ใส่ `launchOptions.executablePath` เมื่อยังไม่ได้ `npx playwright install`)
- ค่าลับไม่เขียนลงสคริปต์: `TEST_KEY` และ `AI_API_KEY` อ่านจาก `hw/app/.env` ตอนรัน · รหัสผ่านบัญชีทดสอบอ่านจาก env `SG_PASSWORD` (ค่าตาม `hw/docs/TEST-DATA.md`)
- ระหว่างรันชุด เว็บที่ 3430 ต้องใช้เฉพาะชุดทดสอบนี้ (reset ล้างข้อมูลทั้งระบบ)

### 5.2 ขั้นร่วม (อ้างในตาราง TC ด้วยรหัส S-x)

| รหัส | ขั้นร่วม | รายละเอียดที่ใช้ทำอัตโนมัติ |
|---|---|---|
| **S-1** | reset | `beforeEach`: `POST /api/test/reset` header `X-Test-Key: <TEST_KEY>` → ต้องได้ `200 {"ok":true}` ถ้าไม่ใช่ให้หยุดทั้งชุด (Dispatcher กลับเป็นทำงาน · `data-seq` เริ่ม 1 ใหม่) · **ทุก TC เป็นอิสระต่อกัน**: ห้ามใช้ข้อมูลที่ TC อื่นสร้างไว้ · รันเดี่ยวได้ · ห้ามใช้ `beforeAll` สร้างข้อมูลข้าม `test()` (ข้อยกเว้นเดียว: กลุ่ม 6.4 ดูหัวข้อ 6.4) |
| **S-2** | ล็อกอิน | บริบทเบราว์เซอร์ใหม่ต่อ 1 บัญชี (`browser.newContext()`) · `/login` → `fill [data-testid=login-username]` · `fill [data-testid=login-password]` · `click [data-testid=login-submit]` → รอ URL หน้าแรกของบทบาท: `staff1`/`staff2` → `/submit` · `reviewer1` → `/results` · `admin1` → `/telemetry` |
| **S-3** | ส่งผ่าน UI | `/submit` → `setInputFiles('[data-testid=submit-files]', [{name, mimeType, buffer}, …])` · **ตั้งค่า checkbox `[data-testid=submit-urgent]` ทุกครั้งก่อนกดส่ง: `urgent ? check() : uncheck()`** (ห้ามพึ่งสถานะเดิม: เว็บเรียก `formEl.reset()` เฉพาะเมื่อตอบ `201` · เมื่อตอบ `400` ฟอร์มและ checkbox ค้างอยู่) หลังตอบ `400` ให้ตรวจสถานะ checkbox ก่อนส่งชุดถัดไปเสมอ · `click [data-testid=submit-send]` พร้อม `page.waitForResponse('**/api/submit')` เก็บ HTTP status และ header `Retry-After` · ผ่าน → เห็น `[data-testid=submit-success]` · ไม่ผ่าน → เห็น `[data-testid=submit-error]` ข้อความไม่ว่าง |
| **S-4** | ส่งผ่าน API (ชุดจำนวนมาก) | ใช้ `context.request` ของบัญชีที่ล็อกอินแล้ว: `post('/api/submit', {multipart: fd})` โดย `fd = new FormData()` · `fd.append('files', new Blob([buf], {type}), name)` ต่อไฟล์ · `fd.append('urgent', 'true'/'false')` (Playwright ≥ 1.43) · ส่งทีละชุดและรอคำตอบก่อนส่งชุดถัดไป (ลำดับ `created_at` แน่นอน) |
| **S-5** | รอสถานะสุดท้าย | `expect.poll` ทุก 500 ms บน `GET /api/items` จนทุกรายการของ TC มี `status` ∈ {`OK`,`WARN`,`ALERT`,`INVALID`,`ERROR`} ภายใน 60 วินาที แล้วอ่าน `[data-testid=result-row]` ที่ `/results` (หน้ารีเฟรชเองทุก 1 วินาที ใช้การรอแบบ auto-wait ห้าม `sleep` ตายตัว) |
| **S-6** | นับแถว | "แถว +k" = จำนวนรายการจาก `GET /api/items` ของ `reviewer1` (เห็นทุกไซต์) หลังขั้น − ก่อนขั้น |
| **S-7** | อ่านรายงาน | `reviewer1` → `/report` → `[data-testid=report-row][data-unit=U1]` อ่าน `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` · `data-ok-rate` · `data-alert` |
| **S-8** | ไฟล์ทดสอบ | สร้างใน `globalSetup` ด้วย `python3 hw/app/test/fixtures/make_fixtures.py <outdir>` (TEST-DATA หัวข้อ 5) หรือสร้างใน Node: ภาพ JPEG 640 × 640 จาก `gate.jpg` แล้วตั้งชื่อใหม่ตาม TC (เนื้อภาพไม่มีผลในโหมดจำลอง) · ไฟล์ขนาดแม่นยำ = JPEG + `0x00` ต่อท้ายจนครบไบต์ · ไม่ commit ไฟล์ 5 MB |
| **S-9** | ล็อก NGINX | ก่อนส่งชุด (หลัง S-1 · หลังรอให้ไม่มีรายการ `PROCESSING` ค้างจาก TC ก่อน) บันทึก **byte offset** ของ `hw/app/logs/nginx_access.log` (`fs.statSync(...).size`) · หลังจบอ่านเฉพาะส่วนที่เพิ่มต่อจาก offset นั้น · กรองเฉพาะบรรทัด `uri === '/v1/detect'` (ตัด `/health` และอื่นออก) · จับคู่ด้วย `request_id` ของแถวที่ทราบเมื่อทำได้ (ไม่ใช้เวลา `$msec` เป็นตัวกรองหลัก เพราะเป็นเวลาจบคำขอ) · ช่องคั่นด้วยขีดตั้ง: `request_id` · `msec` · `upstream_addr` · `upstream_response_time` · `request_time` · `status` · `method` · `uri` · ป้าย `hw-38a-6aagwb` |
| **S-10** | สั่ง Docker | `child_process.spawnSync('docker', ['compose', …], {cwd: 'hw/app'})` · ทุก TC ที่หยุด service ต้องคืนสภาพใน `finally` / `afterAll` · การรอ `mock-ai-N` พร้อมใช้: `docker compose exec -T nginx wget -qO- http://mock-ai-N:<พอร์ต>/health` ตอบ OK (ไม่ใช้ `/api/health` ของเว็บ เพราะตรวจเฉพาะ `web` + `db`) |
| **S-12** | คืน Dispatcher | **ทุก TC ที่สั่ง `POST /api/test/dispatcher {"paused":true}`** (TC-OUTBOX-01 · TC-G4-01 · TC-G4-02 · TC-G6-01 · TC-G6-02 · TC-G6-03 · TC-G8-03 (ข) · TC-TEL-01 · TC-G9-03 ถ้าใช้) ต้องครอบด้วย `try/finally` หรือ `afterEach` ที่สั่ง `{"paused":false}` เสมอ แม้ TC ล้มกลางทาง (กันระบบที่ `:3430` ค้างสถานะหยุดเมื่อรัน TC เดี่ยว) |
| **S-11** | วันที่ไทย | `today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Bangkok'}).format(new Date())` · `yesterday` = today − 1 วัน |

ข้อควรรู้จากผลสำรวจ (ใช้ในสคริปต์): `build-stamp` มี `<script>` ภายใน ให้อ่านด้วย `innerText()`/`toContainText` · `data-upstream` ในโหมดจำลองเป็น IP ของ Docker network ให้ตรวจที่พอร์ต `:8101`/`:8201` · แถวผลแสดง 4 ค่าเป็นข้อความ `P<n> H<n> M<n> V<n>` · `result-row` มี `data-id` (UUID) ใช้เรียก `POST /api/items/:id/override` body `{"status": …, "reason": …}` · `GET /api/items` มีคีย์ `filename` · `unit` · `status` · `original_status` · `seq` · `attempts` · `upstream` · `request_id` · `submit_date` · `override_count`

---

## 6. Test Case

ระดับความสำคัญ: **P1 (Must)** = ข้อที่ชุดทดสอบผู้สอนตรวจ (V1–V16) · Test Case ขั้นต่ำของโจทย์ · ค่าขอบของกติกา G1–G12/R1–R4 · สิทธิ์และความปลอดภัย · **P2 (Should)** = ร่องรอย ความทนทาน ความครบของไฟล์ผล และข้อเสนอแนะจากการสำรวจ
ทุก TC เริ่มด้วย **S-1** และเป็นอิสระต่อกัน (ดู S-1) เว้นแต่ระบุ · TC ที่หยุด Dispatcher ใช้ **S-12** · "+k" = จำนวนแถวที่เพิ่มตาม S-6

### 6.1 เข้าสู่ระบบ สิทธิ์ และ `build-stamp` (FR-01 · FR-10 · FR-11 · G12 · NFR-05)

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาดหวัง (คำนวณจาก Requirement) | FR/BR | P |
|---|---|---|---|---|---|
| TC-AUTH-01 | S-2 ทีละบัญชีในบริบทใหม่ · อ่าน URL หลังล็อกอิน · `context.cookies()` หา `sg_session` · เรียก `GET /api/auth/me` | `staff1` · `staff2` · `reviewer1` · `admin1` + รหัสผ่านทดสอบ | 4 / 4 บัญชีเข้าได้ · หน้าแรก `staff1` `staff2` → `/submit` · `reviewer1` → `/results` · `admin1` → `/telemetry` · cookie `httpOnly = true` และ `sameSite = 'Lax'` · `/api/auth/me` → `200` | FR-01 · FR-10 · G12 · NFR-05 | P1 |
| TC-AUTH-02 | บริบทใหม่ `/login` กรอก 2 กรณีแยกกัน · ดักคำตอบ `POST /api/auth/login` | (ก) `staff1` + `wrong-pass` (ข) `nobody` + รหัสผ่านทดสอบ | ทั้ง 2 กรณี: HTTP 4xx · `[data-testid=login-error]` มองเห็นและ**ข้อความเหมือนกัน** (ไม่บอกว่าบัญชีมีจริงหรือไม่) · URL ยังเป็น `/login` · ไม่มี cookie `sg_session` | FR-01 | P1 |
| TC-AUTH-03 | S-2 `staff1` · เก็บค่า cookie `sg_session` · `GET /api/auth/me` (ตัวควบคุม) · `POST /api/auth/logout` · สร้าง `request.newContext` ใส่ header `Cookie` ค่าเดิม เรียก `GET /api/auth/me` และ `GET /api/items` · เปิด `/results` ด้วยบริบทเดิม | cookie ของ `staff1` | ก่อน logout `200` · logout `200` · cookie เดิม → `401` ทั้ง 2 API (เพิกถอนฝั่งเซิร์ฟเวอร์) · `/results` → URL `/login` | FR-01 · NFR-05 | P1 |
| TC-ACL-01 | บริบทไม่มี cookie: `page.goto` 4 หน้า · เรียก API 7 รายการ | หน้า `/submit` `/results` `/report` `/telemetry` · API `GET /api/auth/me` · `GET /api/items` · `GET /api/report?date=<today>` · `GET /api/report/csv?date=<today>` · `GET /api/telemetry` · `POST /api/submit` (1 JPEG) · `POST /api/items/<UUID สุ่ม>/override` | 4 / 4 หน้า: URL จบที่ `/login` หรือสถานะ `403` · 7 / 7 API → `401` · body ไม่มีข้อมูลรายการ · แถว +0 | FR-10 · G12 | P1 |
| TC-ACL-02 | S-2 `staff1` S-3 ส่ง 1 ไฟล์ · S-2 `staff2` S-3 ส่ง 1 ไฟล์ · S-5 · แต่ละบัญชีเปิด `/results` และเรียก `GET /api/items` | `p3_nh0_nm0_nv0_s1.jpg` (`staff1`) · `p3_nh0_nm0_nv0_s2.jpg` (`staff2`) | `staff2`: `result-row` = 1 แถว `data-unit="U2"` `data-item="p3_nh0_nm0_nv0_s2.jpg"` · แถว `data-unit="U1"` = 0 · API 1 รายการ `unit = "U2"` · `staff1` กลับกัน (1 แถว `U1` · `U2` = 0) · `[data-testid=override-open]` = 0 ปุ่มทั้ง 2 บัญชี | FR-06 · FR-10 · G12 | P1 |
| TC-ACL-03 | **อิสระ: S-1 ใหม่** · S-2 `staff1` S-3 ส่ง `s1` 1 ไฟล์ · S-5 · `staff1` เปิด `/report` `/telemetry` · เรียก API 4 รายการ · อ่านแถว `s1` อีกครั้ง | ไฟล์ `p3_nh0_nm0_nv0_s1.jpg` · `GET /api/report?date=<today>` · `GET /api/report/csv?date=<today>` · `GET /api/telemetry` · `POST /api/items/<id ของ s1>/override` `{"status":"WARN","reason":"ทดสอบสิทธิ์หัวหน้ากะ"}` | 2 หน้า → `/login` หรือ `403` · 4 API → `403` · แถว `s1` ยัง `data-status="OK"` `data-original-status="OK"` · `override_count = 0` | FR-07 · FR-10 · G8 · G12 | P1 |
| TC-ACL-04 | `staff1` ส่ง `s1` (S-3) S-5 · S-2 `admin1` · เปิด `/submit` `/results` `/report` `/telemetry` · เรียก `POST /api/submit` · `POST /api/items/<id ของ s1>/override` · `GET /api/items` · `GET /api/report?date=<today>` · `GET /api/report/csv?date=<today>` · S-6 | ไฟล์ `p3_nh0_nm0_nv0_adm.jpg` · body แก้ผล `{"status":"ALERT","reason":"ผู้ดูแลระบบลองแก้ผล"}` | 3 หน้าแรก → `/login` หรือ `403` · `/telemetry` เปิดได้และเห็น `[data-testid=telemetry-pending]` · `POST /api/submit` → `403` แถว +0 · override → `403` แถว `s1` ยัง `OK` · `GET /api/items` → `403` · `GET /api/report?date=<today>` → `403` · `GET /api/report/csv?date=<today>` → `403` | FR-02 · FR-07 · FR-08 · FR-09 · FR-10 · G8 · G12 | P1 |
| TC-ACL-05 | `staff1` ส่ง `s1` แล้ว `staff2` ส่ง `s2` · S-5 · S-2 `reviewer1` · `/results` · `/report` · เปิด `/submit` `/telemetry` · เรียก `POST /api/submit` · `GET /api/telemetry` | `s1` · `s2` ตาม TC-ACL-02 | `/results` 2 แถว: แถวบน `data-unit="U2"` (ส่งทีหลัง) · แถวล่าง `U1` · ทุกแถวมี `override-open` (2 ปุ่ม) · `/report` มี `report-row` 2 แถว (`U1` · `U2`) · `/submit` `/telemetry` → `/login` หรือ `403` · `POST /api/submit` → `403` · `GET /api/telemetry` → `403` | FR-06 · FR-08 · FR-10 · G12 | P1 |
| TC-SYS-01 | เปิด 5 หน้าด้วยบัญชีที่มีสิทธิ์ อ่าน `[data-testid=build-stamp]` ด้วย `innerText()` และ `data-student-tag` `data-ai-mode` `data-commit` · เรียก `GET /api/health` | `/login` (ไม่ล็อกอิน) · `/submit` (`staff1`) · `/results` `/report` (`reviewer1`) · `/telemetry` (`admin1`) | 5 / 5 หน้ามี `build-stamp` 1 ชิ้น · ข้อความมี `hw-38a-6aagwb` และ `AI_MODE=mock` · `data-commit` ไม่ว่าง · เวลา ตรงรูปแบบ `YYYY-MM-DD HH:MM:SS UTC` และห่างจากนาฬิกา UTC ของเครื่องทดสอบ ≤ 120 วินาที · `/api/health` → `200` body `{"status":"ok"}` | FR-11 · NFR-08 | P1 |
| TC-SYS-02 | อ่าน `data-commit` ของ `build-stamp` หน้า `/login` | — | ตรงรูปแบบรหัส commit แบบสั้น 7–12 ตัว `[0-9a-f]` ตาม FR-11 · (ผลสำรวจพบค่า `dev` → ถ้ายังเป็น `dev` จัดเป็น "เว็บผิด" P3) | FR-11 | P2 |

### 6.2 ส่งงานและ Outbox (FR-02 · FR-03 · G1 · G2 · G3)

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาดหวัง (คำนวณจาก Requirement) | FR/BR | P |
|---|---|---|---|---|---|
| TC-G1-01 | S-2 `staff1` · S-3 ส่ง 3 ครั้งแยกกัน: 0 ไฟล์ (กด `submit-send` โดยไม่เลือกไฟล์) · 1 ไฟล์ · 2 ไฟล์ · S-6 หลังแต่ละครั้ง · S-5 | `p3_nh0_nm0_nv0_g1_01.jpg` … `_g1_02.jpg` | เส้นล่าง 1: 0 → `400` + `submit-error` · +0 · 1 → `201` + `submit-success` · +1 · 2 → `201` · +2 · รวม 3 แถวได้ `OK` | FR-02 · FR-03 · G1 | P1 |
| TC-G1-02 | S-2 `staff1` · S-3 ส่ง 3 ชุดแยกกัน 29 · 30 · 31 ไฟล์ · S-6 · S-5 | `p3_nh0_nm0_nv0_g1_01.jpg` … `_g1_31.jpg` (ใช้ตามจำนวนของชุด) | เส้นบน 30: 29 → `201` +29 · 30 → `201` +30 · 31 → `400` + `submit-error` +0 (ปฏิเสธทั้งชุด) · รวม 59 แถว `OK` ทั้งหมด | FR-02 · FR-03 · G1 | P1 |
| TC-G2-01 | S-2 `staff1` · S-3 ส่ง 3 ชุด ชุดละ 1 ไฟล์ · S-6 | `p3_nh0_nm0_nv0_5mb_m1.jpg` 5,242,879 ไบต์ · `_5mb.jpg` 5,242,880 · `_5mb_p1.jpg` 5,242,881 (ทุกไฟล์ขึ้นต้น `FF D8 FF`) | 5 × 1024 × 1024 = 5,242,880 · 879 ≤ 880 → `201` +1 · 880 ≤ 880 → `201` +1 · 881 > 880 → `400` + `submit-error` มองเห็นและข้อความไม่ว่าง (เนื้อหาข้อความไม่บังคับ · ถ้ามีชื่อไฟล์ `_5mb_p1.jpg` เป็นข้อสังเกตเสริม **[ข้อสมมติของแผน]**) · +0 · 2 รายการที่รับได้ `OK` | FR-02 · G2 | P1 |
| TC-G2-02 | S-2 `staff1` · S-3 ส่ง 3 ชุด · S-6 | (ก) `p3_nh0_nm0_nv0_png.png` (PNG แท้) (ข) `p3_nh0_nm0_nv0.gif` (ค) ชุด 3 ไฟล์: `p3_nh0_nm0_nv0_fake.jpg` (ข้อความ `not an image`) + `p3_nh0_nm0_nv0_g2a.jpg` + `_g2b.jpg` (JPEG แท้) | (ก) PNG → `201` +1 → `OK` (ข) GIF → `400` + `submit-error` +0 (ค) มีไฟล์ผิด 1 ไฟล์ → `400` + `submit-error` · **+0 รวม JPEG ที่ถูก 2 ไฟล์** (ตรวจ magic bytes ไม่ใช่นามสกุล · ปฏิเสธแบบ atomic) | FR-02 · FR-03 · G2 · NFR-06 | P1 |
| TC-G3-01 | S-2 `staff1` · S-3 ส่ง 4 ชุดตามลำดับ โดย**ตั้ง `submit-urgent` ใหม่ทุกชุด**: ชุด 1–3 (4 · 5 · 6 ไฟล์) `check()` · ชุด 4 (6 ไฟล์) `uncheck()` + ตรวจ `toBeChecked({checked:false})` ก่อนกดส่ง (ชุดด่วน 6 ตอบ `400` ทำให้ติ๊กค้าง) · S-6 · S-5 · อ่าน `data-urgent` | `p3_nh0_nm0_nv0_u1.jpg` … `_u6.jpg` | เส้น 5: ด่วน 4 → `201` +4 · ด่วน 5 → `201` +5 · ด่วน 6 → `400` + `submit-error` +0 · ปกติ 6 → `201` +6 · `data-urgent="true"` = 4 + 5 = 9 แถว · `"false"` = 6 แถว | FR-02 · FR-03 · G3 | P1 |
| TC-OUTBOX-01 | หยุด Dispatcher (`POST /api/test/dispatcher {"paused":true}` · S-12) · `staff1` ส่งปกติ 3 + ด่วน 2 (S-3) · อ่าน `/results` · `GET /api/items` · `reviewer1` อ่าน `/report` (S-7) · `admin1` อ่าน `telemetry-pending` · เปิด Dispatcher · S-5 | ปกติ `p3_nh0_nm0_nv0_q1..q3.jpg` · ด่วน `p3_nh0_nm0_nv0_qu1..qu2.jpg` | ขณะหยุด: 5 แถว `data-status="QUEUED"` · `data-seq=""` · `data-original-status=""` · `data-attempts="0"` · `data-unit="U1"` · `data-urgent` true 2 / false 3 · `submit_date` = S-11 `today` · `telemetry-pending` = 3 (ด่วนไม่นับ) · `/report` ขณะ 5 แถว `QUEUED`: `U1` total = **0** · `NA` · `none` (total นับเฉพาะสถานะสุดท้าย · DESIGN §7 ส่วนที่ 4) · หลังเปิด: 5 แถว `OK` · `data-seq` 1–5 ไม่ซ้ำ · `data-attempts="1"` · `data-original-status="OK"` · pending = 0 | FR-03 · FR-09 · G6 | P1 |

### 6.3 Dispatcher: ลำดับ 4 : 1 · ลองซ้ำ 3 ครั้ง · เพดาน 429 (FR-04 · G4 · G5 · G6)

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาดหวัง (คำนวณจาก Requirement) | FR/BR | P |
|---|---|---|---|---|---|
| TC-G4-01 | หยุด Dispatcher (S-12) · `staff1` ส่ง (S-4 ตามลำดับ รอคำตอบทีละชุด) ปกติ 10 → ด่วน 5 → ด่วน 5 · เปิด Dispatcher · S-5 · เรียง 20 แถวตาม `data-seq` | ปกติ `p3_nh0_nm0_nv0_n01..n10.jpg` · ด่วน `p3_nh0_nm0_nv0_u01..u05.jpg` แล้ว `u06..u10.jpg` | ด่วนก่อน · ด่วนติดกันครบ 4 ขณะมีปกติรอ → ถัดไปต้องปกติ: seq 1–4 = `u01..u04` · 5 = `n01` · 6–9 = `u05..u08` · 10 = `n02` · 11–12 = `u09` `u10` · 13–20 = `n03..n10` · ด่วนติดกันสูงสุดขณะมีปกติรอ = 4 (ด่วนติดกัน 3 → ถัดไปเป็นด่วนได้) · ด่วนทั้ง 10 seq < seq ของ `n03` (13) · seq 1–20 ต่อเนื่องไม่ซ้ำ | FR-04 · G4 | P1 |
| TC-G4-02 | หยุด Dispatcher (S-12) · `staff1` ส่งด่วน 5 แล้วด่วน 3 · เปิด · S-5 | `p3_nh0_nm0_nv0_u01..u05.jpg` · `u06..u08.jpg` | ไม่มีปกติรอ → ด่วนติดกันได้ไม่จำกัด: seq 1–8 = `u01..u08` ตามลำดับรับ ทั้ง 8 `data-urgent="true"` | FR-04 · G4 | P1 |
| TC-G5-01 | บันทึกเวลาเริ่ม · `staff1` ส่ง 1 ชุดปกติ 3 ไฟล์ · S-5 · S-9 | `p3_nh0_nm0_nv0_ok.jpg` · `_fail2.jpg` · `_poison.jpg` | `ok` → `OK` `data-attempts="1"` · `fail2` (ล้ม 2 ครั้ง ครั้งที่ 3 สำเร็จ) → `OK` `data-attempts="3"` · `poison` (ล้ม 3 ครั้ง) → `ERROR` `data-attempts="3"` `data-original-status="ERROR"` · ทุกแถว attempts ≤ 3 · ครบภายใน 60 วินาที · ล็อกตั้งแต่เริ่ม TC: สถานะ `500` = 2 + 3 = **5** บรรทัด · `200` = 1 + 1 = **2** บรรทัด · ทุกบรรทัดลงท้าย `hw-38a-6aagwb` | FR-04 · FR-12 · G5 | P1 |
| TC-G5-02 | บันทึกเวลาเริ่ม · `staff1` ส่ง `poison` 1 ไฟล์ · S-5 · ส่งไฟล์เดิมอีกครั้งเป็นชุดใหม่ · S-5 · S-6 · S-9 | `p3_nh0_nm0_nv0_poison.jpg` × 2 ครั้ง | แต่ละครั้ง +1 → 2 แถวชื่อเดียวกัน `data-id` ต่างกัน · ทั้ง 2 `ERROR` `data-attempts="3"` (ส่งใหม่ได้เป็นรายการใหม่) · ล็อกตั้งแต่เริ่ม TC: `500` = 3 × 2 = **6** บรรทัด (ไม่มีครั้งที่ 4) | FR-04 · G5 | P1 |
| TC-G6-01 | หยุด Dispatcher (S-12) · S-4: `staff1` 30 × 3 · `staff2` 30 × 3 · `staff1` 19 (`P_queue` = 199) · `staff1` 1 (= 200) · `admin1` อ่าน `telemetry-pending` · S-3 (UI) `staff1` ส่งชุดปกติ 1 ไฟล์ · S-6 | `p3_nh0_nm0_nv0_g6_<ชุด>_<ลำดับ>.jpg` · ไฟล์สุดท้าย `p3_nh0_nm0_nv0_g6x.jpg` | ชุดที่ทำให้ `P_queue + n` = 199 → `201` · = 200 → `201` · pending = **200** (นับรวม 2 ไซต์) · ชุดสุดท้าย 200 + 1 = 201 > 200 → **HTTP 429** · `Retry-After` = max(60, ⌈1 ÷ 8⌉ × 60) = **60** · `submit-error` มองเห็น · +0 · pending ยัง 200 | FR-02 · FR-03 · FR-09 · G6 | P1 |
| TC-G6-02 | หยุด Dispatcher (S-12) · เตรียมคิว 200 ด้วยขั้นเดียวกับ TC-G6-01 (ทำซ้ำในขั้นจัดเตรียมของตัวเอง ไม่พึ่งข้อมูล TC อื่น) · S-4 `staff1` ส่งชุดปกติขนาด 8 · 9 · 16 · 17 (แยกชุด) · S-3 ติ๊กด่วนส่ง 5 ไฟล์ · S-6 · อ่าน pending | ปกติ `p3_nh0_nm0_nv0_r<n>_<k>.jpg` · ด่วน `p3_nh0_nm0_nv0_u1..u5.jpg` | 208 → ⌈8/8⌉ = 1 → `429` `Retry-After: 60` · 209 → ⌈9/8⌉ = 2 → `120` · 216 → 2 → `120` · 217 → ⌈17/8⌉ = 3 → `180` · ทั้ง 4 ชุด +0 · ด่วน 5 → `201` +5 `data-urgent="true"` (ไม่ถูกนับ/ไม่ถูกปฏิเสธ) · pending ยัง **200** | FR-02 · G3 · G6 | P1 |
| TC-G6-03 | หยุด Dispatcher (S-12) · เติม `P_queue` = 195 (`staff1` 30 × 3 · `staff2` 30 × 3 · `staff1` 15) · ส่งพร้อมกันด้วย `Promise.all`: `staff1` ปกติ 5 และ `staff2` ปกติ 5 · อ่าน pending · S-6 | `p3_nh0_nm0_nv0_race1_<k>.jpg` · `p3_nh0_nm0_nv0_race2_<k>.jpg` | รับได้ 1 ชุดเท่านั้น: ผล = { `201` × 1 · `429` × 1 } · ชุดที่ถูกปฏิเสธเห็น `P_queue` = 200 → 205 → `Retry-After: 60` · pending = **200** พอดี (ไม่เกิน) · แถวรวม 200 | FR-03 · G6 · NFR-06 | P2 |

### 6.4 กติกาสถานะ R1–R4 · G7 · ค่าตั้งต้น mock (FR-05 · FR-12) — Test Case ขั้นต่ำของโจทย์หัวข้อ 9

**ขั้นตอนร่วมของกลุ่มนี้ (ทุกแถว):** S-1 · S-2 `staff1` · S-3 ส่งไฟล์ในช่อง "ข้อมูล" (ส่งทีละ TC · หรือรวมเป็นชุดเดียว ≤ 30 ไฟล์ได้ เพราะแต่ละรายการตัดสินอิสระ) · S-5 · อ่านแถว `result-row[data-item="<ชื่อไฟล์>"]` · **ข้อยกเว้นการรวมชุด (ข้อเดียวที่ให้ใช้ `beforeAll`):** `describe` ของกลุ่ม 6.4 รัน S-1 + S-2 + ส่งชุดรวม **ครั้งเดียวใน `beforeAll`** แล้ว**ปิด S-1 ใน `beforeEach` ของ `describe` นี้** (ไม่เช่นนั้นข้อมูลถูกล้างทันที) · ชุดรวมแบ่งได้หลายชุดๆ ละ ≤ 30 ไฟล์ (กลุ่มมี 28 ไฟล์ จึงชุดเดียวพอ) · **แต่ละ `test()` ต้องเปิด `/results` เอง เลื่อนและไฮไลต์ (`locator.highlight()` / `scrollIntoViewIfNeeded`) แถว `result-row[data-item=…]` ของ TC นั้นเป็นเวลา ≥ 1 วินาที** เพื่อให้ได้ GIF ครบ 21 ข้อ (X-7) และรายงานผลแยกรายข้อ · ถ้า `beforeAll` ล้มให้ทุก `test()` ในกลุ่มนับเป็น "บล็อก" ไม่ใช่ "ผ่าน" · กลุ่มอื่นห้ามใช้วิธีนี้ · ตรวจ (1) `data-status` = ผลที่คาด (2) `data-original-status` = ค่าเดียวกัน (3) `data-attempts="1"` (4) ข้อความในแถวตรง `P<P> H<NH> M<NM> V<NV>` ของชื่อไฟล์
สูตร: R1 `NH ≥ 1` → `ALERT` · R2 `NM = 1` → `WARN` · `NM ≥ 2` → `ALERT` · R3 `NV ≥ 1` และ `NV × 100 ≤ 50 × P` → `WARN` · `> 50 × P` → `ALERT` · R4 `P = 0` หรือ `P ≥ 16` → `INVALID` · G7 `INVALID > ALERT > WARN > OK` · ไม่เข้ากติกาใด → `OK`

| รหัส | ขั้นตอน | ข้อมูล (ชื่อไฟล์ · P, NH, NM, NV) | ผลที่คาดหวัง (คำนวณ) | FR/BR | P |
|---|---|---|---|---|---|
| TC-R1-1 | ขั้นร่วมกลุ่ม 6.4 | `p5_nh0_nm0_nv0.jpg` · 5, 0, 0, 0 | เส้น NH = 1 ต่ำกว่า: NH 0 < 1 ไม่เข้ากติกาใด → **`OK`** · แถว `P5 H0 M0 V0` | FR-05 · R1 | P1 |
| TC-R1-2 | ขั้นร่วมกลุ่ม 6.4 | `p5_nh1_nm0_nv0.jpg` · 5, 1, 0, 0 | เท่ากับเส้น: NH 1 ≥ 1 → **`ALERT`** | FR-05 · R1 | P1 |
| TC-R1-3 | ขั้นร่วมกลุ่ม 6.4 | `p5_nh2_nm0_nv0.jpg` · 5, 2, 0, 0 | สูงกว่าเส้น: NH 2 ≥ 1 → **`ALERT`** | FR-05 · R1 | P1 |
| TC-R2-1 | ขั้นร่วมกลุ่ม 6.4 | `p5_nh0_nm0_nv0_r2.jpg` · 5, 0, 0, 0 (มีข้อความต่อท้าย) | เส้น NM = 1 ต่ำกว่า: NM 0 → **`OK`** | FR-05 · FR-12 · R2 | P1 |
| TC-R2-2 | ขั้นร่วมกลุ่ม 6.4 | `p5_nh0_nm1_nv0.jpg` · 5, 0, 1, 0 | เส้น NM = 1 เท่ากับ / เส้น NM = 2 ต่ำกว่า: NM = 1 → **`WARN`** | FR-05 · R2 | P1 |
| TC-R2-3 | ขั้นร่วมกลุ่ม 6.4 | `p5_nh0_nm2_nv0.jpg` · 5, 0, 2, 0 | เส้น NM = 1 สูงกว่า / เส้น NM = 2 เท่ากับ: NM 2 ≥ 2 → **`ALERT`** | FR-05 · R2 | P1 |
| TC-R2-4 | ขั้นร่วมกลุ่ม 6.4 | `p5_nh0_nm3_nv0.jpg` · 5, 0, 3, 0 | เส้น NM = 2 สูงกว่า: NM 3 ≥ 2 → **`ALERT`** | FR-05 · R2 | P1 |
| TC-R3-1 | ขั้นร่วมกลุ่ม 6.4 | `p4_nh0_nm0_nv1.jpg` · 4, 0, 0, 1 | เส้น 50% ต่ำกว่า (25%): 1 × 100 = 100 ≤ 50 × 4 = 200 → **`WARN`** | FR-05 · R3 | P1 |
| TC-R3-2 | ขั้นร่วมกลุ่ม 6.4 | `p4_nh0_nm0_nv2.jpg` · 4, 0, 0, 2 | เท่ากับเส้น (50%): 200 ≤ 200 → **`WARN`** | FR-05 · R3 | P1 |
| TC-R3-3 | ขั้นร่วมกลุ่ม 6.4 | `p4_nh0_nm0_nv3.jpg` · 4, 0, 0, 3 | สูงกว่าเส้น (75%): 300 > 200 → **`ALERT`** | FR-05 · R3 | P1 |
| TC-R3-4 | ขั้นร่วมกลุ่ม 6.4 (5 ไฟล์) — ยืนยันการเทียบจำนวนเต็มกับ P อื่น | `p5_nh0_nm0_nv2.jpg` · `p5_nh0_nm0_nv3.jpg` · `p2_nh0_nm0_nv1.jpg` · `p1_nh0_nm0_nv1.jpg` · `p0_nh0_nm0_nv1.jpg` | 200 ≤ 250 → **`WARN`** · 300 > 250 → **`ALERT`** · 100 ≤ 100 → **`WARN`** · 100 > 50 → **`ALERT`** · P = 0 → R4 ก่อน → **`INVALID`** (ไม่หารด้วยศูนย์ ไม่เป็น `ERROR`) | FR-05 · R3 · R4 · G7 | P1 |
| TC-R4-1 | ขั้นร่วมกลุ่ม 6.4 | `p0_nh0_nm0_nv0.jpg` · 0, 0, 0, 0 | เส้น P = 1 ต่ำกว่า: P = 0 → **`INVALID`** | FR-05 · R4 | P1 |
| TC-R4-2 | ขั้นร่วมกลุ่ม 6.4 | `p1_nh0_nm0_nv0.jpg` · 1, 0, 0, 0 | เท่ากับเส้น: P = 1 → **`OK`** | FR-05 · R4 | P1 |
| TC-R4-3 | ขั้นร่วมกลุ่ม 6.4 | `p2_nh0_nm0_nv0.jpg` · 2, 0, 0, 0 | สูงกว่าเส้น: P = 2 → **`OK`** | FR-05 · R4 | P1 |
| TC-R4-4 | ขั้นร่วมกลุ่ม 6.4 | `p15_nh0_nm0_nv0.jpg` · 15, 0, 0, 0 | เส้น P = 16 ต่ำกว่า: 15 < 16 → **`OK`** | FR-05 · R4 | P1 |
| TC-R4-5 | ขั้นร่วมกลุ่ม 6.4 | `p16_nh0_nm0_nv0.jpg` · 16, 0, 0, 0 | เท่ากับเส้น: 16 ≥ 16 → **`INVALID`** | FR-05 · R4 | P1 |
| TC-R4-6 | ขั้นร่วมกลุ่ม 6.4 | `p17_nh0_nm0_nv0.jpg` · 17, 0, 0, 0 | สูงกว่าเส้น: 17 ≥ 16 → **`INVALID`** | FR-05 · R4 | P1 |
| TC-PRI-1 | ขั้นร่วมกลุ่ม 6.4 | `p16_nh1_nm0_nv0.jpg` · 16, 1, 0, 0 | R4 `INVALID` + R1 `ALERT` → G7 → **`INVALID`** | FR-05 · G7 · R1 · R4 | P1 |
| TC-PRI-2 | ขั้นร่วมกลุ่ม 6.4 | `p5_nh0_nm1_nv3.jpg` · 5, 0, 1, 3 | R2 `WARN` + R3 (300 > 250) `ALERT` → **`ALERT`** | FR-05 · G7 · R2 · R3 | P1 |
| TC-PRI-3 | ขั้นร่วมกลุ่ม 6.4 (4 ไฟล์ · Decision Table) | `p5_nh0_nm1_nv1.jpg` · `p5_nh1_nm1_nv0.jpg` · `p5_nh0_nm2_nv1.jpg` · `p20_nh3_nm3_nv3.jpg` | R2 `WARN` + R3 (100 ≤ 250) `WARN` → **`WARN`** · R1 `ALERT` + R2 `WARN` → **`ALERT`** · R2 `ALERT` + R3 `WARN` → **`ALERT`** (WARN ต้องไม่ทับ ALERT) · R4 + R1 + R2 + R3 → **`INVALID`** | FR-05 · G7 · R1–R4 | P1 |
| TC-MOCK-1 | ขั้นร่วมกลุ่ม 6.4 | `gate.jpg` (ไม่ตรงรูปแบบ → ค่าตั้งต้น 3, 0, 0, 0) | **`OK`** · แถว `P3 H0 M0 V0` | FR-05 · FR-12 | P1 |

### 6.5 หน้าผลและการแก้ผล (FR-06 · FR-07 · G8)

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาดหวัง (คำนวณจาก Requirement) | FR/BR | P |
|---|---|---|---|---|---|
| TC-RES-01 | `staff1` S-4 ส่ง 10 ชุด × 30 + 1 ชุด × 5 (S-5 คั่นทุก 5 ชุดเพื่อไม่ชนเพดาน 200) · S-5 · `reviewer1` เปิด `/results` ครั้งเดียว ไม่เลื่อน/ไม่เปลี่ยนหน้า | `p3_nh0_nm0_nv0_v<ชุด 01–10>_<01–30>.jpg` · ชุดสุดท้าย `p3_nh0_nm0_nv0_last_<01–05>.jpg` | `result-row` = **305** แถวในหน้าเดียว (≥ 300 · ไม่แบ่งหน้า) · แถวแรก `data-item` อยู่ในชุด `last_*` (ใหม่อยู่บน) · แถวสุดท้าย `data-item` อยู่ในชุด `v01_*` · ทุกแถว `data-status="OK"` | FR-06 · NFR-08 | P1 |
| TC-RES-02 | บันทึกเวลาเริ่ม · `staff1` ส่ง 2 ไฟล์ · S-5 · อ่าน `data-*` ทั้ง 2 แถว · S-9 | `gate.jpg` · `p6_nh0_nm1_nv3_a.jpg` (6, 0, 1, 3) | ทุกแถว: `data-item` = ชื่อไฟล์ · `data-unit="U1"` · `data-urgent="false"` · `data-seq` เป็นจำนวนเต็ม ≥ 1 · `data-attempts="1"` · `data-upstream` ลงท้าย `:8101` หรือ `:8201` · `data-request-id` = 32 ตัว `[0-9a-f]` และมีในล็อก **1 บรรทัด** ที่ `upstream_addr` = `data-upstream` สถานะ `200` ลงท้าย `hw-38a-6aagwb` · `p6_nh0_nm1_nv3_a`: R2 `WARN` + R3 (300 ≤ 300) `WARN` → **`WARN`** แถว `P6 H0 M1 V3` | FR-04 · FR-05 · FR-06 · FR-15 · R2 · R3 · NFR-06 | P1 |
| TC-G8-01 | `staff1` ส่ง 1 ไฟล์ · S-5 (`WARN`) · `reviewer1` `/results` → `click override-open` ของแถวนั้น · `selectOption override-status = OK` · กรอก `override-reason` · `click override-submit` ทีละค่า · เรียก API ตรงด้วยค่าเดียวกัน | `p5_nh0_nm1_nv0.jpg` · เหตุผล `ผ่าน` (4) · `123456789` (9) · `คนยืนไกลม` (9 code point = 27 ไบต์ UTF-8) | เส้น 10 ต่ำกว่า: ทั้ง 3 ค่า → `[data-testid=override-error]` มองเห็น ข้อความไม่ว่าง · API → `400` · แถวยัง `data-status="WARN"` `data-original-status="WARN"` · `override_count = 0` | FR-07 · G8 | P1 |
| TC-G8-02 | ข้อมูลเดียวกับ TC-G8-01 (reset ใหม่) · `reviewer1` แก้ผล 2 ครั้งผ่านกล่องโต้ตอบ · อ่านแถวและ `GET /api/items` | (ก) `OK` + `"  1234567890  "` (10 หลังตัดช่องว่าง) (ข) `ALERT` + `คนยืนไกลมาก` (11 code point) | (ก) เท่ากับเส้น → รับ: `override-error` ไม่มองเห็น (`toBeHidden` · อิลิเมนต์ยังอยู่ใน DOM ด้วยแอตทริบิวต์ `hidden` ห้ามใช้ `toHaveCount(0)`) และกล่องแก้ผลปิดลง · `data-status="OK"` · `data-original-status="WARN"` (ข) สูงกว่าเส้น → รับ: `data-status="ALERT"` · `data-original-status` ยัง `"WARN"` (ไม่ถูกเขียนทับ) · `override_count = 2` (ประวัติเพิ่มอย่างเดียว) · [ตรวจเสริมด้วย SQL อ่านอย่างเดียว] `overrides` 2 แถว: `WARN→OK` · `OK→ALERT` · ผู้แก้ = `reviewer1` · มีเวลา · เหตุผลแถวแรกถูกตัดเป็น `1234567890` | FR-07 · G8 · NFR-06 | P1 |
| TC-G8-03 | (ก) `staff1` ส่ง `poison` · S-5 (`ERROR`) · `reviewer1` เปิดกล่องแก้ผลแถวนั้น (ถ้ามีปุ่ม) เลือก `OK` เหตุผลยาวพอ · ส่ง · เรียก API ตรง (ข) หยุด Dispatcher (S-12) · `staff1` ส่ง 1 ไฟล์ (`QUEUED`) · API แก้ผลด้วยเหตุผลยาวพอ · เปิด Dispatcher · S-5 | (ก) `p3_nh0_nm0_nv0_poison.jpg` · เหตุผล `ตรวจซ้ำแล้วภาพนี้ปกติดี` (ข) `p5_nh0_nm0_nv0_q.jpg` · `{"status":"ALERT","reason":"แก้ก่อนได้ผลสุดท้าย"}` | (ก) แก้ `ERROR` ไม่ได้ (DESIGN หัวข้อ 4): UI แสดง `override-error` · API → `400` · แถวยัง `ERROR` · `override_count = 0` (ข) ยังไม่ได้สถานะสุดท้าย → `400` · หลังเปิด Dispatcher ได้ `OK` / original `OK` · ปุ่ม `override-open` บนแถว `ERROR` ไม่ถือว่าไม่ผ่าน (บันทึกเป็นข้อเสนอแนะ UX) | FR-07 · G8 | P2 |

### 6.6 รายงาน CSV `/telemetry` ความพร้อมใช้ และ Test API (FR-08 · FR-09 · FR-12 · FR-13 · G9 · G10 · G11)

สูตรที่ใช้คำนวณ: `D = OK + WARN + ALERT` · อัตรา = `OK ÷ D × 100` ปัดครึ่งขึ้นทศนิยม 1 ตำแหน่ง · `rate10 = ⌊(2000 × OK + D) ÷ (2 × D)⌋` · แดงเมื่อ `rate10 < 900` · `D = 0` → `NA` ไม่แดง · `total = OK + WARN + ALERT + INVALID + ERROR`

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาดหวัง (คำนวณจาก Requirement) | FR/BR | P |
|---|---|---|---|---|---|
| TC-G9-01 | `staff1` ส่ง 1 ชุด 12 ไฟล์ · S-5 · S-7 (ไม่เปลี่ยนวัน) | OK 9: `p3_nh0_nm0_nv0_r1..r9.jpg` · WARN 1: `p5_nh0_nm1_nv0_r.jpg` · INVALID 1: `p0_nh0_nm0_nv0_r.jpg` · ERROR 1: `p3_nh0_nm0_nv0_poison_r.jpg` | `report-date` = S-11 `today` · `report-row` 2 แถว · `U1`: total **12** · ok 9 · warn 1 · alert 0 · invalid 1 · error 1 · D = 10 → 9 ÷ 10 = **`90.0`** (rate10 = 900) → `data-alert="none"` (ไม่นับ INVALID/ERROR) · `U2`: total 0 · **`NA`** · `none` | FR-08 · G9 · G10 | P1 |
| TC-G9-02 | **อิสระ: S-1 ใหม่** · เตรียมข้อมูลชุด 12 ไฟล์เดียวกับ TC-G9-01 ด้วยตัวเอง (S-3/S-4 · S-5) · `reviewer1` แก้ `p3_nh0_nm0_nv0_r1.jpg` `OK → ALERT` เหตุผล `ทดสอบรายงานหลังแก้ผล` · S-7 ใหม่ | ข้อมูลชุดเดียวกับ TC-G9-01 (สร้างใหม่ใน TC นี้) | ใช้สถานะหลังแก้: `U1` total ยัง **12** · ok 8 · alert 1 · warn 1 · 8 ÷ 10 = **`80.0`** (rate10 = 800 < 900) → **`red`** | FR-07 · FR-08 · G8 · G9 · G10 | P1 |
| TC-G10-01 | ระยะ A: S-4 `staff1` 3 ชุด (30 · 30 · 9) · `staff2` 3 ชุด (30 · 30 · 11) · S-5 · S-7 ทั้ง 2 แถว · ระยะ B: S-1 · `staff1` ส่ง 10 ไฟล์ · S-5 · S-7 | A: `U1` = OK 62 (`p3_nh0_nm0_nv0_a<k>.jpg`) + WARN 7 (`p5_nh0_nm1_nv0_a<k>.jpg`) · `U2` = OK 64 + WARN 7 · B: `U1` = OK 9 + WARN 1 | ต่ำกว่าเส้น: `U1` D = 69 · 62 ÷ 69 = 89.855… → **`89.9`** · rate10 = ⌊124,069 ÷ 138⌋ = 899 → **`red`** · สูงกว่าเส้น: `U2` D = 71 · 64 ÷ 71 = 90.140… → **`90.1`** · rate10 = ⌊128,071 ÷ 142⌋ = 901 → **`none`** · เท่ากับเส้น (B): 9 ÷ 10 → **`90.0`** · rate10 = 900 → **`none`** | FR-08 · G9 · G10 | P1 |
| TC-G9-03 | S-10 รัน SQL seed หัวข้อ 8.2 ผ่าน `docker compose exec -T db psql` (ใส่แถวสถานะสุดท้ายของวันนี้) · S-7 · ดาวน์โหลด CSV ตาม TC-G11-01 | `U1`: OK 1,799 + WARN 201 (TEST-DATA หัวข้อ 3 แถว G9 ปัด) | D = 2,000 · 1,799 ÷ 2,000 = 89.95 → ปัดครึ่งขึ้น **`90.0`** (ถ้าได้ `89.9` = ใช้ float/`toFixed` ผิด) · rate10 = ⌊3,600,000 ÷ 4,000⌋ = 900 → **`none`** · total 2,000 · CSV แถว `U1` `ok_rate` = `90.0` | FR-08 · G9 · G10 · G11 | P1 |
| TC-G9-04 | `staff1` ส่ง 3 ไฟล์ · `staff2` ส่ง 2 ไฟล์ · S-5 · S-7 ทั้ง 2 แถว | `U1`: `p3_nh0_nm0_nv0_x1.jpg` · `_x2.jpg` (OK) · `p5_nh0_nm1_nv0_x.jpg` (WARN) · `U2`: `p0_nh0_nm0_nv0_y.jpg` (INVALID) · `p3_nh0_nm0_nv0_poison_y.jpg` (ERROR) | `U1`: 2 ÷ 3 = 66.666… → **`66.7`** · rate10 = ⌊4,003 ÷ 6⌋ = 667 → **`red`** · total 3 · `U2`: D = 0 → **`NA`** · **`none`** (NA ไม่แดง) · total **2** · invalid 1 · error 1 | FR-08 · G9 · G10 | P1 |
| TC-RPT-01 | `staff1` ส่ง 2 ไฟล์ · S-5 · seed SQL หัวข้อ 8.3 (1 แถว `OK` ของ `U1` ที่ `submit_date = yesterday`) · `reviewer1` `/report` → `fill report-date = yesterday` → S-7 · กลับเป็น `today` → S-7 · `GET /api/items` อ่าน `submit_date` | `p3_nh0_nm0_nv0_d1.jpg` · `_d2.jpg` · แถว seed `seed_rpt_yesterday.jpg` | `yesterday`: `U1` total **1** · ok 1 · **`100.0`** · `none` (แถว seed · แยกจาก today ได้จริง) · `U2` total 0 · `NA` · `none` · `today`: `U1` total **2** (ไม่รวมแถวของเมื่อวาน) · `100.0` · `none` · `submit_date` = S-11 `today` (วันตาม Asia/Bangkok · ถ้ารันช่วง 00:00–06:59 น. ไทย ค่า UTC จะต่างวัน ใช้จับบั๊กวัน UTC) | FR-03 · FR-08 · G9 | P2 |
| TC-G11-01 | ข้อมูล: `staff1` ส่ง 12 ไฟล์ของ TC-G9-01 · `staff2` ส่ง 2 ไฟล์ของ `U2` ใน TC-G9-04 · S-5 · `reviewer1` `/report` → `page.waitForEvent('download')` + `click report-export-csv` · อ่านไฟล์ · เรียก `GET /api/report/csv?date=<today>` อ่าน header | ข้อมูล TC-G9-01 + `U2` ของ TC-G9-04 | บรรทัดแรก = `date,unit,total,ok,warn,alert,invalid,error,ok_rate` ตรงลำดับ 9 คอลัมน์ · มี 2 แถวข้อมูล: `<today>,U1,12,9,1,0,1,1,90.0` และ `<today>,U2,2,0,0,0,1,1,NA` · ทุกช่องเท่ากับ `data-*` ของ `report-row` ไซต์เดียวกัน · `total` = ผลรวม 5 สถานะ · `Content-Type` ขึ้นต้น `text/csv` | FR-08 · G11 | P1 |
| TC-TEL-01 | `admin1` เปิด `/telemetry` ค้างไว้ · ตั้ง `window.__tcMark = 1` · หยุด Dispatcher (S-12) · `staff1` S-4 ส่งปกติ 7 + ด่วน 3 · รอ ≤ 4 วินาทีอ่าน pending · เปิด Dispatcher · รอ ≤ 6 วินาที · อ่าน pending และ `upstream-row` · ตรวจ `window.__tcMark` | ปกติ `p3_nh0_nm0_nv0_t1..t7.jpg` · ด่วน `p3_nh0_nm0_nv0_tu1..tu3.jpg` | ไม่รีโหลดหน้า (`__tcMark` ยังเป็น 1) · ภายใน 2 รอบอัปเดต (≤ 4 วินาที): `telemetry-pending` = **7** (ด่วนไม่นับ) · หลังเปิด: pending = **0** · `upstream-row` = 2 แถว (`data-upstream` ลงท้าย `:8101` และ `:8201`) · ทั้งคู่ `data-state="up"` · ผลรวม `data-count` = **10** | FR-09 · G6 · G12 | P1 |
| TC-LB-01 | บันทึกเวลาเริ่ม · `staff1` ส่ง 1 ชุด 30 ไฟล์ · จับเวลาจาก `201` ถึงสถานะสุดท้ายครบ · `admin1` `/telemetry` · S-9 | `p3_nh0_nm0_nv0_lb01..lb30.jpg` | ครบ 30 ภายใน **60 วินาที** ทุกแถว `OK` · `upstream-row` 2 แถว `data-count > 0` ทั้งคู่ ผลรวม = 30 · ล็อกตั้งแต่เริ่ม: 30 บรรทัดสถานะ `200` · `upstream_addr` ต่างกัน **2 ที่อยู่** (พอร์ต 8101 · 8201) | FR-12 · FR-15 · NFR-04 | P1 |
| TC-FO-01 | S-10 `docker compose stop mock-ai-1` · รอ 10 วินาที · `staff1` ส่ง 20 ไฟล์ · S-5 · `admin1` `/telemetry` · `finally` (S-10): `docker compose start mock-ai-1` → รอจน `docker compose exec -T nginx wget -qO- http://mock-ai-1:8201/health` ตอบ OK (ไม่ใช้ `/api/health`) → รอพ้น `fail_timeout` ของ NGINX **≥ 10 วินาที** → ส่ง 2 ไฟล์ยืนยัน → S-5 → ตรวจ `/telemetry` ว่า `:8201` `data-state="up"` และ `data-count` ≥ 1 (พิสูจน์ว่ารับงานจริง ถ้ายังไม่ถึง ส่งเพิ่มอีก 10 ไฟล์ ไม่เกิน 3 รอบ) | `p3_nh0_nm0_nv0_fo01..fo20.jpg` · หลังคืนสภาพ `p3_nh0_nm0_nv0_fo_back1..2.jpg` | 20 / 20 ได้สถานะสุดท้าย · `ERROR` = **0** · ทุกแถว `OK` · `data-attempts` ≤ 3 · `upstream-row` พอร์ต `:8201` `data-state="down"` · `:8101` `up` และ `data-count` = 20 · หลังคืนสภาพ 2 ไฟล์ `OK` และ `:8201` กลับเป็น `up` พร้อม `data-count` ≥ 1 (ตรวจจาก `upstream-row` + ล็อก S-9 พบ `upstream_addr` ลงท้าย `:8201` สถานะ `200`) | FR-04 · FR-09 · FR-12 · G5 · NFR-03 | P1 |
| TC-TAPI-01 | เรียก Test API 3 แบบ · หลัง reset ที่ถูกต้อง `staff1` ส่ง 1 ไฟล์ · S-5 | (ก) ไม่มี `X-Test-Key` (ข) `X-Test-Key: wrong-key` (ค) key ถูก · ทั้ง `POST /api/test/reset` และ `POST /api/test/dispatcher {"paused":true}` · ไฟล์ `gate.jpg` | (ก)(ข) → `403` ทั้ง 2 API (4 คำขอ) และ Dispatcher ไม่ถูกหยุด · (ค) reset → `200 {"ok":true}` · dispatcher → `200` และ `{"paused":false}` เปิดคืนได้ · หลัง reset `/results` 0 แถว · ไฟล์แรกได้ `data-seq="1"` | FR-12 · G4 · NFR-05 | P1 |
| TC-SEC-01 | S-10 `docker compose exec -T nginx wget -S -O- --post-data='{}' --header='Content-Type: application/json' http://127.0.0.1:8080/v1/detect` 2 แบบ · ค้นข้อความ `Bearer ` ตามด้วย key จริงใน `hw/app/nginx/nginx.conf` | (ก) ไม่มี `Authorization` (ข) `Authorization: Bearer wrong-key` | (ก)(ข) → `HTTP/1.1 401` ทั้งคู่ (ไม่มี key/ผิด → 401) · ขณะที่ TC-LB-01 ได้ `200` ครบ (Dispatcher แนบ key ถูก) · `nginx.conf` ไม่มีค่า key จริง (ใช้ `include` หรือ `<AI_API_KEY>`) | FR-04 · NFR-05 | P2 |
| TC-BUG-01 | เปิด 5 หน้า (ตาม TC-SYS-01) อ่าน `page.content()` และ `innerText` · เรียก `/api/health` · รันซ้ำในรอบ D5 (`BUG_MODE=1`) | — | ทั้ง 2 รอบ: ไม่พบ `BUG_MODE` หรือ `bug mode` (ไม่สนตัวพิมพ์) ในหน้าใด · `/api/health` มีคีย์ `status` เท่านั้น · `build-stamp` แสดงเฉพาะ tag · AI_MODE · commit · เวลา | FR-13 | P2 |

### 6.7 ไฟล์ผลของระยะ M/C (FR-14 · FR-15) — ตรวจด้วย Playwright test runner

ไม่ใช้หน้าเว็บ · สคริปต์อ่านไฟล์ด้วย `fs` แล้วแสดงตารางผลตรวจด้วย `page.setContent()` เพื่อให้มี GIF เหมือน TC อื่น

| รหัส | ขั้นตอน | ข้อมูล | ผลที่คาดหวัง (คำนวณจาก Requirement) | FR/BR | P |
|---|---|---|---|---|---|
| TC-ART-01 | อ่านและแยกวิเคราะห์ไฟล์ใน `hw/results/train/` | `train-config.json` · `split.json` · `train-log.csv` · `DATA-CARD.md` · `val-log.csv` · `val_predictions.jsonl` · `data.yaml` | `seed` = **2880341677** · `base_model` = `yolo11s.pt` · `epochs` ≥ **10** (คีย์มาตรฐานของ `train-config.json`) · `classes` 10 ชื่อ มี `Person` `NO-Hardhat` `NO-Mask` `NO-Safety Vest` · `split.json` มีเฉพาะคีย์ `train` `val` · จำนวน **2,605** / **114** · train ∩ val = 0 ทั้ง **`id` และ `sha256`** (K6) · `train-log.csv` ทุกแถว `tag` = `hw-38a-6aagwb` · เวลาแถวสุดท้าย − แถวแรก ≤ **3,600** วินาที · 4 ไฟล์ที่เหลือมีอยู่และไม่ว่าง | FR-14 · NFR-07 | P2 |
| TC-ART-02 | อ่านไฟล์ใน `hw/results/quality/` และ `hw/results/serving/` | `predictions.jsonl` · `baseline_predictions.jsonl` · `manifest.csv` · `summary.json` · `failover_timeline.json` · `nginx.conf` · `nginx_c1.conf` · `nginx_c2.conf` · `loadgen_raw.jsonl(.gz)` | predictions ทั้ง 2 ไฟล์ **82** บรรทัด แยกวิเคราะห์ JSON ได้ทุกบรรทัด `id` ไม่ซ้ำ 82 ค่า เป็นชุดเดียวกันทั้ง 2 ไฟล์ และ**ตรงกับ `id` ใน `hw/results/quality/manifest.csv`** · `summary.json` มี `slo` ตรงโจทย์ (`500 ms` · `< 1%`) · `c1` `c2` `c3` แต่ละอันมี `capacity` และ `levels` ที่มี `n` `p95_ms` `error_rate_pct` `pass` · **`failover.errors_40_90 === 0`** (NFR-03) · `failover_timeline.json` แยกวิเคราะห์ได้และมีฟิลด์ `tag = hw-38a-6aagwb` · `t0_utc` · `stop_utc` · `restart_utc` · `stopped_upstreams` (4 พอร์ต 8201–8204) · `n_users` · มีไฟล์ `nginx_c1.conf` · `nginx_c2.conf` · `loadgen_raw.jsonl` (หรือ `.gz`) ในโฟลเดอร์ serving · `nginx.conf` มี `least_conn` · `proxy_next_upstream error timeout non_idempotent` · `log_format hw` · upstream 8 ตัว (8101–8104 · 8201–8204) · ไม่มีค่า key จริงหลัง `Bearer` | FR-15 · NFR-01 · NFR-03 · NFR-05 | P2 |

**สรุปจำนวน:** 6.1 = 10 · 6.2 = 6 · 6.3 = 7 · 6.4 = 21 · 6.5 = 5 · 6.6 = 13 · 6.7 = 2 · **รวม 64** · P1 = 56 · P2 = 8 (TC-SYS-02 · TC-G6-03 · TC-G8-03 · TC-RPT-01 · TC-SEC-01 · TC-BUG-01 · TC-ART-01 · TC-ART-02)

---

## 7. Entry / Exit Criteria

### 7.1 Entry (เริ่มรอบได้เมื่อครบทุกข้อ)

| # | เกณฑ์ | วิธีตรวจ |
|---|---|---|
| E-1 | `GET /api/health` → `200 {"status":"ok"}` และ `docker compose ps` แสดง 5 service ทำงาน | HTTP · Docker |
| E-2 | `POST /api/test/reset` → `200 {"ok":true}` และ `/api/test/dispatcher` หยุด/เปิดได้ | HTTP |
| E-3 | ล็อกอินได้ครบ 4 บัญชี | TC-AUTH-01 รันก่อน (smoke) |
| E-4 | ไฟล์ทดสอบขนาดตรงไบต์: 5,242,879 · 5,242,880 · 5,242,881 (ขึ้นต้น `FF D8 FF`) · PNG ขึ้นต้น `89 50 4E 47 0D 0A 1A 0A` · GIF · ไฟล์ปลอม `not an image` | `fs.statSync` ใน `globalSetup` |
| E-5 | เครื่องทดสอบสั่ง `docker compose` ใน `hw/app` ได้ และอ่าน `hw/app/logs/nginx_access.log` ได้ | `globalSetup` |
| E-6 | ไม่มีผู้ใช้/agent อื่นใช้เว็บที่ 3430 ระหว่างรัน · `BUG_MODE` ตรงกับรอบ (M = 0 · B = 1) | ตรวจ `.env` และประกาศในทีม |

### 7.2 Exit (จบรอบ D4 ได้เมื่อครบทุกข้อ)

| # | เกณฑ์ (ตัวเลข) | ค่า |
|---|---|---|
| **X-1** | Test Case **P1 (Must) ผ่าน 100%** | **56 / 56** |
| **X-2** | Test Case ได้รันครบ และ**ผ่านรวม ≥ 95%** | รัน 64 / 64 · ผ่าน ≥ ⌈0.95 × 64⌉ = **61 / 64** |
| **X-3** | Test Case ขั้นต่ำของโจทย์หัวข้อ 9 ผ่านครบ | **18 / 18** |
| **X-4** | ความครอบคลุม Requirement | FR **15 / 15** · BR **16 / 16** มี TC ≥ 1 (หัวข้อ 9.2–9.3) · จุดค่าขอบในตาราง 9.3 รันครบ **100%** (จุดของ Playwright ผ่านตาม TC · จุด G5 ล้ม 1 ครั้ง/59-60-61 วินาที ตรวจด้วย `npm test` (Vitest · `rules.test.ts` กลุ่ม `G5 retries and timeout`) **ผ่านทุกข้อ** และบันทึกผลใน `TEST-REPORT.md`) |
| **X-4b** | Vitest | `npm test` ใน `hw/app/web` ผ่าน **100%** (0 ล้ม) ทั้ง `BUG_MODE` ไม่ตั้งค่า · แนบผลลัพธ์ในรายงาน (รอบ D5 ใช้ผลที่ต่างเป็นหลักฐานเสริมได้) |
| **X-5** | ข้อบกพร่องที่เปิดอยู่ | P0 = **0** · P1 = **0** · TC ที่ไม่ผ่านจัดสาเหตุ (เว็บผิด / แผนผิด / สคริปต์ผิด) ครบ **100%** |
| **X-6** | ความเสถียรของชุดทดสอบ | รันชุดเต็มซ้ำ **2 รอบ** ติดกัน ผลต่างกัน **0** ข้อ (flaky = 0) · เวลารวมต่อรอบ ≤ **20 นาที** |
| **X-7** | หลักฐาน GIF | **64 / 64** ไฟล์ `hw/evidence/gif/TC-*.gif` · 10 fps · กว้าง 960 px · ไฟล์ละ ≤ **3 MB** และ ≤ **20 วินาที** (ตัดช่วงรอ) · เพดานตามโจทย์ ≤ **90 MB รวมทุกไฟล์ใน `hw/evidence/gif/*.gif`** (GIF ฉาก GPU 3 ไฟล์ **7.5 MB** ที่มีอยู่แล้ว + 64 ไฟล์ `TC-*.gif`) → งบเฉพาะ 64 ไฟล์ `TC-*.gif` ≤ **82 MB** (เฉลี่ย ≤ 1.28 MB/ไฟล์) · ตรวจด้วย `du`/ผลรวมขนาดจริงของทั้งโฟลเดอร์ |
| **X-8** (รอบ D5) | รันชุดเดิมกับ `BUG_MODE=1` | มี TC ไม่ผ่านใน ≥ **3** กติกาจากกลุ่ม R1–R4 · G3–G6 (เป้า V17) · บันทึกผลใน `test/BUG-HUNT.md` |

**เงื่อนไขหยุดกลางคัน:** `/api/health` ไม่ใช่ `200` นานกว่า 2 นาทีโดยไม่ได้ตั้งใจ (ไม่นับช่วง TC-FO-01) · reset ไม่ได้ `200` · `mock-ai-1` คืนสภาพไม่ได้หรือไม่รับงานหลัง TC-FO-01 → หยุดชุด คืนสภาพด้วย `docker compose start mock-ai-1` แล้วเริ่มกลุ่มที่ค้างใหม่
**ระดับข้อบกพร่อง:** P0 ระบบใช้ไม่ได้/ข้อมูลหาย · P1 กติกา BR ผิด สิทธิ์รั่ว หรือรับชุดที่ต้องปฏิเสธ · P2 ฟังก์ชันรองผิด · P3 UX/ข้อความ

---

## 8. ข้อมูลทดสอบ

### 8.1 สรุปที่มา

| ข้อมูล | ที่มา | ใช้ใน TC |
|---|---|---|
| บัญชี `staff1` (U1) · `staff2` (U2) · `reviewer1` · `admin1` | DESIGN หัวข้อ 7 ส่วนที่ 2 · TEST-DATA แถว Login | ทุกกลุ่ม |
| ไฟล์ค่าขอบ R1–R4 · G7 · `gate.jpg` | TEST-DATA หัวข้อ 2 (ตรงตารางค่าขอบของโจทย์) · `make_fixtures.py` `R_CASES` (ยกเว้น 3 ไฟล์ในแถวถัดไป) | 6.4 · TC-RES-02 |
| ไฟล์ G1 (`_g1_01..31`) · G2 (5 MB ± 1 · PNG · GIF · fake) · G3 (`_u1..u6`) · G4 (`_n01..n10` `_u01..u10`) · G5 (`_ok` `_fail2` `_poison`) · V15 (`_lb01..30`) · V16 (`_fo01..20`) | TEST-DATA หัวข้อ 3–5 · `make_fixtures.py` | 6.2 · 6.3 · TC-LB-01 · TC-FO-01 |
| ไฟล์ที่ `make_fixtures.py` `R_CASES` **ไม่มี** (ต้องสร้างเพิ่มด้วย Node ตาม S-8 โดยคัดลอก JPEG แล้วตั้งชื่อใหม่ · ห้ามพึ่ง `R_CASES`): `p5_nh1_nm1_nv0.jpg` · `p5_nh0_nm2_nv1.jpg` (TC-PRI-3) · `p6_nh0_nm1_nv3_a.jpg` (TC-RES-02) | S-8 (สร้างใน `globalSetup`) | TC-PRI-3 · TC-RES-02 |
| ไฟล์ชื่ออื่นที่แผนตั้งเพิ่ม (`_s1` `_s2` `_q*` `_g6*` `_race*` `_v*` `_last*` `_r*` `_a*` `_x*` `_y` `_d*` `_t*` …) | สร้างจากภาพ JPEG เดียวกันแล้วตั้งชื่อใหม่ (S-8) · ค่าจากชื่อไฟล์ตามกติกา mock | ตามตาราง |
| รายงานผ่านแอป 62/69 · 64/71 · 9/10 · 2/3 · NA | **แผนคำนวณเอง** (ค่า OK/D ที่เล็กที่สุดที่ให้ `rate10` = 899 · 900 · 901) แทน seed 899/900/901 ของ TEST-DATA เพื่อให้ผ่านเส้นทางจริงของระบบ · ใช้เวลาประมวลผล ~5 วินาที | TC-G10-01 · TC-G9-01 · TC-G9-04 |
| seed SQL 1,799 / 2,000 | TEST-DATA หัวข้อ 3 แถว G9 (ปัดและ NA) และหัวข้อ 5 | TC-G9-03 |

### 8.2 SQL seed ของ TC-G9-03 (รันหลัง S-1)

```sql
-- docker compose exec -T db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v ON_ERROR_STOP=1   (ค่าจาก hw/app/.env)
WITH u AS (SELECT id FROM users WHERE username = 'staff1'),
b AS (
  INSERT INTO batches (unit_code, submitted_by, urgent, item_count)
  SELECT 'U1', u.id, false, 2000 FROM u RETURNING id
)
INSERT INTO items (batch_id, unit_code, original_filename, mime_type, size_bytes, storage_path,
                   urgent, status, original_status, attempts, p, nh, nm, nv, finished_at)
SELECT b.id, 'U1', 'seed_g9_' || g || '.jpg', 'image/jpeg', 1, 'seed/none', false,
       CASE WHEN g <= 1799 THEN 'OK' ELSE 'WARN' END,
       CASE WHEN g <= 1799 THEN 'OK' ELSE 'WARN' END,
       1, 3, 0, CASE WHEN g <= 1799 THEN 0 ELSE 1 END, 0, now()
FROM b, generate_series(1, 2000) AS g;
-- submit_date ใช้ค่าเริ่มต้นของตาราง = วันที่ปัจจุบันตาม Asia/Bangkok · สถานะสุดท้ายแล้ว Dispatcher จึงไม่หยิบ
```

### 8.3 SQL seed ของ TC-RPT-01 (รันหลัง S-1 · แถวของเมื่อวาน)

```sql
WITH u AS (SELECT id FROM users WHERE username = 'staff1'),
b AS (INSERT INTO batches (unit_code, submitted_by, urgent, item_count)
      SELECT 'U1', u.id, false, 1 FROM u RETURNING id)
INSERT INTO items (batch_id, unit_code, original_filename, mime_type, size_bytes, storage_path,
                   urgent, status, original_status, attempts, p, nh, nm, nv, finished_at, submit_date)
SELECT b.id, 'U1', 'seed_rpt_yesterday.jpg', 'image/jpeg', 1, 'seed/none', false,
       'OK', 'OK', 1, 3, 0, 0, 0, now(),
       ((now() AT TIME ZONE 'Asia/Bangkok')::date - 1)
FROM b;
```

### 8.4 ข้อสังเกตต่อ TEST-DATA ที่แผนแก้ไว้

- TEST-DATA หัวข้อ 3 แถว G8 ระบุ `คนยืนไกลมากๆ` = 11 code point แต่นับจริงได้ **12** (ค·น·ย·ื·น·ไ·ก·ล·ม·า·ก·ๆ) · แผนนี้ใช้ `คนยืนไกลมาก` (**11**) สำหรับจุด "สูงกว่าเส้น" และ `คนยืนไกลม` (**9**) สำหรับจุด "ต่ำกว่าเส้น" ภาษาไทย (ตรงกับที่ EXPLORATION C4 ใช้) · เสนอให้แก้ TEST-DATA ในรอบถัดไป

---

## 9. Traceability

### 9.1 Test Case ขั้นต่ำของโจทย์หัวข้อ 9 → TC ในแผน (18 / 18)

| ข้อในโจทย์ | ทดสอบ | ผลที่คาดตามโจทย์ | TC ในแผน (หัวข้อ 6.4) |
|---|---|---|---|
| TC-R1-1 · TC-R1-2 · TC-R1-3 | NH = 0 · 1 · 2 | `OK` · `ALERT` · `ALERT` | **TC-R1-1** · **TC-R1-2** · **TC-R1-3** |
| TC-R2-1 · TC-R2-2 · TC-R2-3 · TC-R2-4 | NM = 0 · 1 · 2 · 3 | `OK` · `WARN` · `ALERT` · `ALERT` | **TC-R2-1** · **TC-R2-2** · **TC-R2-3** · **TC-R2-4** |
| TC-R3-1 · TC-R3-2 · TC-R3-3 | P = 4 และ NV = 1 · 2 · 3 | `WARN` · `WARN` · `ALERT` | **TC-R3-1** · **TC-R3-2** · **TC-R3-3** (+ เสริม TC-R3-4) |
| TC-R4-1 … TC-R4-6 | P = 0 · 1 · 2 · 15 · 16 · 17 | `INVALID` · `OK` · `OK` · `OK` · `INVALID` · `INVALID` | **TC-R4-1** · **TC-R4-2** · **TC-R4-3** · **TC-R4-4** · **TC-R4-5** · **TC-R4-6** |
| TC-PRI-1 | `p16_nh1_nm0_nv0` | `INVALID` (G7) | **TC-PRI-1** (+ เสริม TC-PRI-2 · TC-PRI-3) |
| TC-MOCK-1 | ชื่อไฟล์ไม่ตรงรูปแบบ `gate.jpg` | `OK` (ค่าตั้งต้น `p3_nh0_nm0_nv0`) | **TC-MOCK-1** |

### 9.2 Functional Requirement → TC (FR ที่ไม่มี TC = 0 / 15)

| FR | TC |
|---|---|
| FR-01 การยืนยันตัวตน | TC-AUTH-01 · TC-AUTH-02 · TC-AUTH-03 |
| FR-02 ส่งภาพเป็นชุดและงานด่วน | TC-G1-01 · TC-G1-02 · TC-G2-01 · TC-G2-02 · TC-G3-01 · TC-G6-01 · TC-G6-02 · TC-ACL-04 |
| FR-03 Outbox | TC-OUTBOX-01 · TC-G1-01 · TC-G1-02 · TC-G2-02 · TC-G3-01 · TC-G6-01 · TC-G6-03 · TC-RPT-01 |
| FR-04 Dispatcher | TC-G4-01 · TC-G4-02 · TC-G5-01 · TC-G5-02 · TC-RES-02 · TC-FO-01 · TC-SEC-01 |
| FR-05 Rule Engine | TC-R1-1–3 · TC-R2-1–4 · TC-R3-1–4 · TC-R4-1–6 · TC-PRI-1–3 · TC-MOCK-1 · TC-RES-02 |
| FR-06 หน้าผล `/results` | TC-RES-01 · TC-RES-02 · TC-ACL-02 · TC-ACL-05 (+ ทุก TC กลุ่ม 6.4 อ่าน `result-row`) |
| FR-07 การแก้ผลพร้อมประวัติ | TC-G8-01 · TC-G8-02 · TC-G8-03 · TC-G9-02 · TC-ACL-03 · TC-ACL-04 |
| FR-08 รายงานรายวันและ CSV | TC-G9-01 · TC-G9-02 · TC-G9-03 · TC-G9-04 · TC-G10-01 · TC-G11-01 · TC-RPT-01 · TC-ACL-05 |
| FR-09 `/telemetry` | TC-TEL-01 · TC-OUTBOX-01 · TC-G6-01 · TC-FO-01 · TC-ACL-04 |
| FR-10 การบังคับสิทธิ์ | TC-ACL-01 · TC-ACL-02 · TC-ACL-03 · TC-ACL-04 · TC-ACL-05 · TC-AUTH-01 |
| FR-11 `build-stamp` และ health | TC-SYS-01 · TC-SYS-02 |
| FR-12 โหมดจำลองและ Test API | TC-MOCK-1 · TC-R2-1 · TC-G5-01 · TC-TAPI-01 · TC-LB-01 · TC-FO-01 |
| FR-13 โหมดบั๊ก | TC-BUG-01 (+ รันทั้งชุดในรอบ D5 · X-8) |
| FR-14 เตรียมข้อมูลและเทรน | TC-ART-01 |
| FR-15 Serving 2 GPU และชุดวัดผล | TC-ART-02 · TC-LB-01 (ชั้น NGINX `least_conn` ที่ใช้ร่วมทั้ง 2 โหมด) · TC-RES-02 (`X-Request-Id`/`X-Upstream` ตรงล็อก `hw`) |

### 9.3 Business Rule → TC และจุดค่าขอบ (BR ที่ไม่มี TC = 0 / 16)

| BR | ต่ำกว่าเส้น | เท่ากับเส้น | สูงกว่าเส้น | TC อื่นที่ผูก |
|---|---|---|---|---|
| **G1** ขนาดชุด (1 · 30) | 0 → TC-G1-01 · 29 → TC-G1-02 | 1 → TC-G1-01 · 30 → TC-G1-02 | 2 → TC-G1-01 · 31 → TC-G1-02 | — |
| **G2** ขนาด/ชนิด (5,242,880) | 5,242,879 → TC-G2-01 | 5,242,880 → TC-G2-01 | 5,242,881 → TC-G2-01 | ชนิด PNG/GIF/ปลอม → TC-G2-02 |
| **G3** ชุดด่วน (5) | 4 → TC-G3-01 | 5 → TC-G3-01 | 6 → TC-G3-01 | ด่วน 5 ขณะคิวเต็ม → TC-G6-02 |
| **G4** ลำดับ 4 : 1 | ด่วนติดกัน 3 → TC-G4-01 | ด่วนติดกัน 4 → ปกติ TC-G4-01 | ไม่มีปกติรอ ด่วนติดกัน 8 → TC-G4-02 | seq เริ่ม 1 หลัง reset → TC-TAPI-01 |
| **G5** ลองซ้ำ 3 ครั้ง | (ล้ม 1 ครั้ง → Vitest `canRetry(1)` ระดับฟังก์ชัน · หัวข้อ 2.2 · X-4b) | ล้ม 2 ครั้ง ครั้งที่ 3 สำเร็จ → TC-G5-01 | ล้ม 3 ครั้ง → `ERROR` ไม่มีครั้งที่ 4 → TC-G5-01 · TC-G5-02 | failover นับ 1 ครั้ง → TC-FO-01 · 59/60/61 วินาที → Vitest `isWithinTimeout` (ระดับฟังก์ชัน · X-4b) |
| **G6** เพดาน 200 · `Retry-After` | 199 → TC-G6-01 | 200 → TC-G6-01 | 201 → `60` TC-G6-01 · 208/209/216/217 → `60/120/120/180` TC-G6-02 | ด่วนไม่ถูกนับ → TC-G6-02 · TC-OUTBOX-01 · TC-TEL-01 · race → TC-G6-03 |
| **G7** ลำดับสถานะ | — | — | — | TC-PRI-1 · TC-PRI-2 · TC-PRI-3 · TC-R3-4 |
| **G8** การแก้ผล (10 ตัวอักษร) | 9 (`123456789` · `คนยืนไกลม`) · 4 → TC-G8-01 | 10 (`  1234567890  `) → TC-G8-02 | 11 (`คนยืนไกลมาก`) → TC-G8-02 | สิทธิ์ → TC-ACL-03 · TC-ACL-04 · `ERROR`/ยังไม่จบ → TC-G8-03 · ผลต่อรายงาน → TC-G9-02 |
| **G9** อัตราปกติ | — | — | — | ไม่นับ INVALID/ERROR → TC-G9-01 · หลังแก้ผล → TC-G9-02 · ปัด 89.95 → TC-G9-03 · 66.7 และ NA → TC-G9-04 · วันไทย → TC-RPT-01 · TC-G10-01 |
| **G10** สีแดง (90.0) | 89.9 → TC-G10-01 | 90.0 → TC-G10-01 · TC-G9-01 · TC-G9-03 | 90.1 → TC-G10-01 | 80.0 แดง → TC-G9-02 · 66.7 แดง / NA ไม่แดง → TC-G9-04 |
| **G11** CSV | — | — | — | TC-G11-01 · TC-G9-03 |
| **G12** สิทธิ์ | — | — | — | TC-ACL-01 · TC-ACL-02 · TC-ACL-03 · TC-ACL-04 · TC-ACL-05 · TC-AUTH-01 · TC-TEL-01 |
| **R1** หมวก (NH = 1) | TC-R1-1 | TC-R1-2 | TC-R1-3 | TC-PRI-1 · TC-PRI-3 |
| **R2** หน้ากาก (NM = 1 · 2) | TC-R2-1 · (NM = 2) TC-R2-2 | TC-R2-2 · (NM = 2) TC-R2-3 | TC-R2-3 · (NM = 2) TC-R2-4 | TC-PRI-2 · TC-PRI-3 · TC-RES-02 |
| **R3** เสื้อ (50%) | TC-R3-1 | TC-R3-2 | TC-R3-3 | TC-R3-4 · TC-PRI-2 · TC-PRI-3 · TC-RES-02 (6 คน 50%) |
| **R4** จำนวนคน (P = 1 · 16) | TC-R4-1 · (P = 16) TC-R4-4 | TC-R4-2 · (P = 16) TC-R4-5 | TC-R4-3 · (P = 16) TC-R4-6 | TC-PRI-1 · TC-PRI-3 · TC-R3-4 |

### 9.4 Non-Functional Requirement → TC

| NFR | TC |
|---|---|
| NFR-01 Serving SLO | TC-ART-02 (ความครบของ `summary.json` · ค่า SLO ตัดสินในระยะ C) |
| NFR-02 คุณภาพโมเดล | นอกขอบเขต D (หัวข้อ 2.2) · TC-ART-02 ตรวจไฟล์ predictions |
| NFR-03 Failover | TC-FO-01 · TC-ART-02 |
| NFR-04 เวลาเริ่ม/ความเร็วโหมดจำลอง | TC-LB-01 (30 รายการ ≤ 60 วินาที) · 600 วินาที → ระยะ E |
| NFR-05 ความปลอดภัย | TC-AUTH-01 · TC-AUTH-03 · TC-TAPI-01 · TC-SEC-01 · TC-ART-02 |
| NFR-06 ความถูกต้องของข้อมูลและร่องรอย | TC-G2-02 · TC-G6-03 · TC-G8-02 · TC-RES-02 |
| NFR-07 ทำซ้ำได้ | TC-ART-01 |
| NFR-08 ทดสอบอัตโนมัติได้ | TC-SYS-01 · TC-RES-01 (+ ทุก TC ใช้ `data-testid`) |

### 9.5 ชุดทดสอบของผู้สอน (V1–V17) → TC

| V | TC | | V | TC |
|---|---|---|---|---|
| V1 | TC-SYS-01 · TC-AUTH-01 · TC-AUTH-02 · TC-MOCK-1 | | V10 | TC-G5-01 |
| V2 (R1) | TC-R1-1 · TC-R1-2 · TC-R1-3 | | V11 | TC-G6-01 · TC-G6-02 |
| V3 (R2) | TC-R2-1 · TC-R2-2 · TC-R2-3 · TC-R2-4 | | V12 | TC-G8-01 · TC-G8-02 · TC-ACL-03 · TC-ACL-04 |
| V4 (R3) | TC-R3-1 · TC-R3-2 · TC-R3-3 | | V13 | TC-G9-01 · TC-G9-02 · TC-G10-01 · TC-G11-01 |
| V5 (R4) | TC-R4-1 … TC-R4-6 | | V14 | TC-ACL-02 · TC-ACL-03 · TC-ACL-04 |
| V6 (G7) | TC-PRI-1 · TC-PRI-2 · TC-PRI-3 | | V15 | TC-LB-01 |
| V7 (G1 · G2) | TC-G1-02 · TC-G2-01 | | V16 | TC-FO-01 |
| V8 (G3) | TC-G3-01 | | V17 | รอบ D5 ทั้งชุด (X-8) · TC-BUG-01 |
| V9 (G4) | TC-G4-01 | | | |

### 9.6 ข้อสังเกตจาก Exploration → TC

| ข้อสังเกต (EXPLORATION) | TC ที่รองรับ |
|---|---|
| ปุ่ม `override-open` แสดงบนแถว `ERROR` แต่ API ปฏิเสธ `400` | TC-G8-03 |
| `build-stamp` มี `<script>` ภายใน · commit แสดง `dev` | TC-SYS-01 (ใช้ `innerText`) · TC-SYS-02 |
| `data-upstream` เป็น IP ของ Docker network | TC-RES-02 · TC-TEL-01 · TC-LB-01 · TC-FO-01 (ตรวจตามพอร์ต) |
| แถวผลแสดง `P H M V` | ขั้นร่วมกลุ่ม 6.4 · TC-RES-02 |
| เส้นเวลา G5 และ health ตอน DB ล่ม ยังไม่ได้ทดสอบ | หัวข้อ 2.2 (Vitest ระดับฟังก์ชัน / ตรวจมือ) |
| race ที่ `P_queue = 195` ผ่านในการสำรวจ | TC-G6-03 (ทำให้เป็นการทดสอบถดถอย) |

### 9.7 User Story → TC (ทุกเรื่อง Must มี TC)

US-01 → TC-AUTH-01–03 · TC-ACL-01 · US-02 → TC-G1-01–02 · US-03 → TC-G2-01–02 · US-04 → TC-G3-01 · US-05 → TC-G4-01–02 · US-06 → TC-G6-01–03 · US-07 → TC-G5-01–02 · US-08 → TC-R1-1–3 · US-09 → TC-R2-1–4 · US-10 → TC-R3-1–4 · US-11 → TC-R4-1–6 · TC-PRI-1–3 · US-12 → TC-ACL-02 · TC-RES-01 · US-13 → TC-G8-01–03 · US-14 → TC-G9-01–04 · TC-G10-01 · US-15 → TC-G11-01 · US-16 → TC-TEL-01 · TC-ACL-04 · US-17 (Should) → TC-LB-01 · US-18 (Should) → TC-FO-01 · US-19 (Could) → ขั้นร่วมกลุ่ม 6.4 · TC-RES-02

---

## 10. ความเสี่ยงของแผนและข้อสมมติ

| # | เรื่อง | ผลกระทบ | การจัดการ |
|---|---|---|---|
| K-1 | **[ข้อสมมติของแผน]** ล็อกอินผิดตอบ HTTP 4xx (Requirement กำหนดเพียง `login-error`) | TC-AUTH-02 | ถ้าตอบ 200 แต่แสดง `login-error` และไม่ได้ cookie → จัดเป็นแผนผิด ไม่ใช่เว็บผิด |
| K-2 | **[ข้อสมมติของแผน]** `data-original-status` ว่างขณะยังไม่ได้สถานะสุดท้าย | TC-OUTBOX-01 | ตาม DESIGN หัวข้อ 4 (`original_status` เขียนเมื่อจบ) · TC-OUTBOX-01 ตรวจ `data-original-status=""` ขณะ `QUEUED` แล้ว |
| K-3 | ล็อก NGINX ไม่ถูกล้างโดย reset | TC-G5-01 · TC-G5-02 · TC-RES-02 · TC-LB-01 | ใช้ byte offset ก่อนส่งชุด + กรอง `uri === '/v1/detect'` (S-9) · รอไม่มี `PROCESSING` ค้างก่อนเริ่ม · E-6 ห้ามมีงานอื่นพร้อมกัน |
| K-4 | TC ที่หยุด service ทำให้สภาพแวดล้อมค้าง | TC-FO-01 | คืนสภาพใน `finally` · เงื่อนไขหยุดกลางคันหัวข้อ 7.2 |
| K-5 | GIF รวมเกิน 90 MB (นับรวม GIF ฉาก GPU 7.5 MB → เหลืองบ `TC-*.gif` ≤ 82 MB) เมื่อมี 64 ไฟล์ | X-7 | ตัดเฉพาะช่วงสำคัญ ≤ 20 วินาที · กว้าง 960 px · ลดสี · TC กลุ่ม 6.4 เป็นภาพนิ่งสั้น |
| K-6 | เส้นวัน Asia/Bangkok ตรวจได้จริงเฉพาะเมื่อรันช่วง 00:00–06:59 น. ไทย | TC-RPT-01 | บันทึกเวลารันใน TEST-REPORT · ถ้าจำเป็นตรวจซ้ำในช่วงเวลานั้น |
| K-7 | TC-ART-01/02 ขึ้นกับไฟล์ผลระยะ M/C ที่ commit แล้ว | FR-14 · FR-15 | ถ้าไฟล์ยังไม่มี → TC "บล็อก" ไม่ใช่ "ผ่าน" |

## 11. การตรวจแผน

- v1.0 ผ่านการตรวจไขว้ระยะ D3 โดย CLI ค่ายอื่น (`agy` · Google) ได้ข้อค้นพบ 14 ข้อ (สูง 5 · กลาง 6 · ต่ำ 3) ที่ `hw/test/PLAN-REVIEW.md` · v1.1 (บล็อก D05) แก้ครบทั้ง 14 ข้อ พร้อมคอลัมน์ "ผลการแก้" · จำนวน TC ยังเท่าเดิม 64 (P1 = 56 · P2 = 8) · เพิ่มขั้นร่วม S-12 · ระดับ Unit (Vitest) · เกณฑ์ X-4b · SQL seed หัวข้อ 8.3
- ผู้เขียนตรวจเองแล้ว: นับ TC = 64 (≥ 30) · มี 18 ข้อขั้นต่ำครบ · FR 15/15 · BR 16/16 · ค่าที่คาดทุกข้อคำนวณจากสูตรใน REQUIREMENTS (แสดงตัวเลขในตาราง) · `data-testid` ทุกตัวที่อ้างมีในซอร์สเว็บ (`login-*` · `submit-*` รวม `submit-success` · `result-row` · `override-*` · `report-*` · `telemetry-pending` · `upstream-row` · `build-stamp`)
