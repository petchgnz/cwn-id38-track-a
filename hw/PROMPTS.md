# PROMPTS · พรอมต์ที่ใช้จริงทุกขั้น

- ทุกขั้นสั่งงานผ่าน Claude Code (Opus) บนเครื่องพนักงาน · ขั้นที่ใช้ทีม agent รันใน container `devtools` ด้วยสกิล `dag-planner` + `agent-team` บัญชี Claude = `yolo1–5` · Google agy = `ayolo1–5` (โควตา Codex หมดจึงใช้ agy แทนเป็น CLI ค่ายที่สอง)
- คำตอบของ AI แต่ละขั้นอยู่ใน `results/answers/` (ระยะ B และ D: `out/<บล็อก>.md` และข้อความระหว่าง worker/reviewer ใน `msgs/`)

## ระยะ A · A1–A4 (USER-STORIES · REQUIREMENTS · DESIGN · TEST-DATA · BUGS-SECRET)

- ผู้ทำ: subagent ของ Claude Code (Opus) 1 ตัวต่อข้อ · พนักงานสั่งให้ Claude Code อ่านโจทย์และวางแผน แล้ว Claude Code ส่งพรอมต์ด้านล่างให้ subagent · ผลคือไฟล์ใน `docs/` (สรุปที่ [`results/answers/A/README.md`](results/answers/A/README.md))

```text
You are writing the "phase A" design documents (Thai language, Markdown) for a graded final homework. Write ONLY these 5 files under /home/z3p/track4/cwn-id38-track-a/hw/docs/: USER-STORIES.md, REQUIREMENTS.md, DESIGN.md, TEST-DATA.md, BUGS-SECRET.md. Do not touch anything else, do not run git.

Sources to read first (read fully):
- Central spec: /home/z3p/track4/Teaching_CWN2026/05_Final_Homework/README.md (sections: ระบบที่ต้องสร้าง, กติกากลาง G1–G12, ข้อกำหนดของเว็บเพื่อการตรวจ, การวัด Serving, รูปแบบล็อก NGINX, schema ของ predictions.jsonl, เกณฑ์คะแนน A1–A4)
- Problem file: /home/z3p/track4/Teaching_CWN2026/05_Final_Homework/problems/07_sitegate.md (interview 1.1, R1–R4, boundary table, mock filename format, metric, SLO, minimum test cases)
- Worked example of the same kind of docs (track A, different problem): /home/z3p/track4/Teaching_CWN2026/05_Final_Homework/example/A_sitefleet/docs/*.md — mirror its structure and depth.
- Same dataset lesson docs: /home/z3p/track4/Teaching_CWN2026/03_week03/03_Agent_Team_End_to_End/01_sitesafe_inspect/docs/*.md

Fixed facts: problem 7 SiteGate, track A, examinee 38, STUDENT_TAG / machine tag = hw-38a-6aagwb, nonce 6aagwb3d9ukn, SEED=2880341677. Web port 3430, NGINX 8080, upstream GPU0 127.0.0.1:8101–8104, GPU1 127.0.0.1:8201–8204. Mock mode services: web, db, nginx, mock-ai-0, mock-ai-1.

Grading criteria that MUST be met (graded by eye, all-or-nothing):
- A1: USER-STORIES.md ≥ 15 stories (aim 18), each with priority Must/Should/Could, user is one of the 3 roles (หัวหน้ากะ=ผู้ส่งงาน staff1/staff2, ผู้จัดการความปลอดภัย=reviewer1, เจ้าหน้าที่ไอที=admin1), each quotes the interview line it came from, plus acceptance criteria.
- A2a: REQUIREMENTS.md BR section with all 16 rules G1–G12 and R1–R4; every numeric rule has 3 boundary points (below/at/above) EXACTLY matching the central README and problem table (copy values verbatim, e.g. G6 199/200/201 with Retry-After 60, G8 9/10/11, G10 89.9/90.0/90.1, R4 at P=1 and P=16 lines).
- A2b: NFR ≥ 6 incl. SLO p95 latency ≤ 500 ms & error < 1%, quality f1_no_hardhat ≥ 0.800 and trained − baseline ≥ 0.050, /api/health within 600 s, 30-item batch done within 60 s.
- A2c: FR list + table User Story → Requirement where every Must story maps to ≥1 requirement.
- A3a: DESIGN.md has 4 Mermaid diagrams (Architecture flowchart, ER diagram, Sequence, State diagram of item status QUEUED→PROCESSING→OK/WARN/ALERT/INVALID/ERROR) that GitHub renders (avoid special chars that break mermaid; quote labels).
- A3b: API contract Dispatcher↔NGINX and Outbox/Dispatcher design explaining exactly how G3, G4 (4:1 with data-seq, FOR UPDATE SKIP LOCKED), G5 (≤3 attempts, 60 s timeout, X-Attempt header), G6 (count P, Retry-After formula) are implemented.
- A3c: include the full "ข้อกำหนดของเว็บเพื่อการตรวจ" 5 parts (startup 3 commands, test accounts, mock & test API, pages+data-testid+attributes, V1–V17 table).
- A4: TEST-DATA.md with data for every boundary of R1–R4 (mock filenames like p5_nh1_nm0_nv0.jpg) plus G1–G12 data (file sizes 5242880/5242881 bytes, 30/31 items, poison/fail2, etc.). BUGS-SECRET.md with exactly these 3 BUG_MODE=1 bugs and the wrong boundary each: (1) R2: NM = 2 gives WARN instead of ALERT (threshold for ALERT becomes NM ≥ 3); (2) R3: 50% boundary uses < instead of ≤ so p4_nh0_nm0_nv2 → ALERT instead of WARN; (3) G3: urgent batch of 6 items accepted (limit becomes 6).

API contract to fix in DESIGN.md (the implementation team will follow it exactly):
- POST /v1/detect via NGINX http://<AI_BASE_URL>/v1/detect, header Authorization: Bearer <AI_API_KEY>, X-Attempt: <1..3>; JSON body {"image_b64": "<base64>", "filename": "<name>", "model": "trained"|"baseline"}.
- 200 response JSON {"model": "...", "raw": {"boxes": [{"cls": "...", "conf": 0.1234, "xyxy": [x1,y1,x2,y2]}], "conf_threshold": <float>, "imgsz": 640}, "answer": {"P": int, "NH": int, "NM": int, "NV": int}}; boxes include every box with conf ≥ 0.10; answer counts boxes with conf ≥ conf_threshold. Response headers X-Request-Id and X-Upstream added by NGINX. GET /health → 200 {"status":"ok"}. Non-200 or >60 s = failure. Status rules R1–R4/G7 computed in the web (lib/rules.ts) from answer, identical code in mock and gpu mode.
- Mock servers implement the same contract, answer parsed from filename p<P>_nh<NH>_nm<NM>_nv<NV> (suffix allowed), default p3_nh0_nm0_nv0, "poison" → 500 always, "fail2" → 500 for attempts 1–2 (use X-Attempt), delay MOCK_DELAY_MS.

Write clear Thai prose like the example. Keep Mermaid valid. When done, reply with a short list of files and line counts and anything you were unsure about.
```

## ระยะ B · B1–B3 (แผน DAG + ทีม agent สร้างเว็บ)

- B1 วางแผน: `dagplan.py dag/plan` จาก `plan/blocks.json` → `plan/PLAN.md` · `dag.png` · `gantt-plan.png` · B2 รันทีม: `dagplan.py run` → `agent-team/` · B3 รายงานแผนเทียบจริง: `plan/REPORT.md` · `gantt-actual.png`
- พรอมต์ของแต่ละบล็อก (ช่อง `detail` ที่ agent-team ส่งให้ worker พร้อมเกณฑ์เสร็จ):

### B01 · โครงโปรเจกต์ docker-compose, .env.example และ Next.js scaffold

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo1 (agy) · คำตอบ: [`results/answers/B/B01.md`](results/answers/B/B01.md)
- เกณฑ์เสร็จ: docker-compose.yml มี 5 service ชื่อ web db nginx mock-ai-0 mock-ai-1 (web 127.0.0.1:3430, mount ./logs สำหรับ nginx_access.log) · .env.example มี AI_MODE=mock ENABLE_TEST_API=1 TEST_KEY=hw-test-key BUG_MODE=0 MOCK_DELAY_MS=200 STUDENT_TAG=hw-38a-6aagwb AI_BASE_URL AI_API_KEY · web/ มี package.json Dockerfile next.config tsconfig

```text
อ่าน ref/docs/DESIGN.md หัวข้อข้อกำหนดของเว็บเพื่อการตรวจ และดูโครงจาก ref/code_reference/sitesafe_app/ และ ref/example_web/ · สร้างโครง Next.js 15 + TypeScript (App Router) ใน web/ ที่ build ได้ใน Docker (node:20-alpine, output standalone) · ใส่ .gitignore กัน .env node_modules .next · ห้ามใส่ค่าลับจริง · ตอบสั้นว่าสร้างไฟล์อะไร
```

### B02 · โลโก้ SiteGate (SVG)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo1 (agy), yolo1 (claude), yolo2 (claude) · คำตอบ: [`results/answers/B/B02.md`](results/answers/B/B02.md)
- เกณฑ์เสร็จ: SVG เดียว viewBox 0 0 64 64 รูปหมวกนิรภัยกับประตูไซต์ โทนเหลือง-เทาเข้ม ไม่มีข้อความยาว ขนาดไฟล์ < 4 KB และเป็น SVG ที่ถูกต้อง

```text
ตอบเป็นโค้ด SVG ล้วนเพียงก้อนเดียว
```

### B03 · PostgreSQL schema, migration และ seed บัญชีทดสอบ

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo4 (agy) · คำตอบ: [`results/answers/B/B03.md`](results/answers/B/B03.md)
- เกณฑ์เสร็จ: web/db/schema.sql + web/lib/db.ts + web/db/migrate.ts รันตอน start แบบ idempotent: ตาราง users units batches items (status original_status seq attempts urgent submit_date Asia/Bangkok upstream request_id answer raw) overrides dispatcher_state upstream_stats และ seed staff1/staff2/reviewer1/admin1 รหัส Hw-test-pass (bcrypt)

```text
ทำตาม ER diagram ใน ref/docs/DESIGN.md · ดูตัวอย่าง ref/code_reference/sitesafe_app/web/db/ · มี index สำหรับ Outbox (status, urgent, created_at)
```

### B04 · กติกา R1-R4, G1-G12, BUG_MODE=1, RBAC และ unit test

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo4 (agy), ayolo5 (agy), yolo1 (claude), yolo2 (claude) · คำตอบ: [`results/answers/B/B04.md`](results/answers/B/B04.md)
- เกณฑ์เสร็จ: web/lib/rules.ts เป็นที่เดียวของกติกา: evaluateStatus(answer) ตาม R1-R4 + G7, ตรวจ G1 G2 G3, G6 Retry-After = max(60, ceil((P+n-200)/8)*60), G8 นับ code point หลัง trim >= 10, G9 ปัดครึ่งขึ้นทศนิยม 1 ด้วยเลขจำนวนเต็ม, G10 < 90.0, BUG_MODE=1 ฝังบั๊ก 3 ข้อตาม ref/docs/BUGS-SECRET.md เท่านั้น · web/lib/auth.ts web/lib/access.ts web/lib/report.ts · web/tests/rules.test.ts (vitest) ครอบทุกค่าขอบใน ref/docs/TEST-DATA.md และผ่านทั้งหมด

```text
อ่าน ref/docs/REQUIREMENTS.md ref/docs/TEST-DATA.md ref/docs/BUGS-SECRET.md · ห้ามมีคอมเมนต์หรือชื่อตัวแปรที่บอกใบ้บั๊กในโค้ด (เช่น ไม่เขียนคำว่า bug ข้างเงื่อนไข) · ใช้เลขจำนวนเต็มเทียบค่าขอบร้อยละ
```

### B05 · mock-ai-0/1 และ NGINX โหมดจำลอง

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo1 (agy) · คำตอบ: [`results/answers/B/B05.md`](results/answers/B/B05.md)
- เกณฑ์เสร็จ: nginx/nginx.conf: upstream least_conn mock-ai-0 mock-ai-1 + proxy_next_upstream error timeout non_idempotent + max_fails=1 fail_timeout=10s + ตรวจ Bearer + log_format hw (ช่องท้าย hw-38a-6aagwb) เขียน /var/log/nginx/nginx_access.log + add_header X-Request-Id/X-Upstream + client_max_body_size 32m · mock-ai/server.py (หรือ .js) + Dockerfile ตอบ GET /health และ POST /v1/detect ตาม API contract ใน DESIGN.md จากชื่อไฟล์ p<P>_nh<NH>_nm<NM>_nv<NV> ค่าตั้งต้น p3_nh0_nm0_nv0, poison=500 เสมอ, fail2=500 ใน X-Attempt 1-2, หน่วง MOCK_DELAY_MS

```text
อ่าน ref/docs/DESIGN.md (API contract + mock) และ ref/README.md หัวข้อรูปแบบล็อก NGINX · mock ต้องคืน raw.boxes ที่สอดคล้องกับ answer (สร้างกรอบปลอมตามจำนวน) · upstream ใน NGINX โหมดจำลองตั้งชื่อ mock-ai-0:8000 และ mock-ai-1:8000
```

### B06 · Outbox Dispatcher (G4 4:1, G5 ลองซ้ำ 3 ครั้ง, telemetry)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo5 (agy), yolo2 (claude) · คำตอบ: [`results/answers/B/B06.md`](results/answers/B/B06.md)
- เกณฑ์เสร็จ: web/dispatcher/index.ts รันเป็น loop ใน container web: หยิบด้วย FOR UPDATE SKIP LOCKED ตาม G4 (ด่วนก่อน ด่วนติดกันไม่เกิน 4 เมื่อมีปกติรอ), ตั้ง data-seq ครั้งแรกเท่านั้น, ส่ง POST /v1/detect ผ่าน AI_BASE_URL พร้อม Bearer + X-Attempt, timeout 60 s, ลองซ้ำรวมไม่เกิน 3 ครั้งแล้ว ERROR, บันทึก X-Request-Id X-Upstream answer raw แล้วคิดสถานะด้วย rules.ts, อัปเดต upstream_stats (count, last_ok, last_fail) ต่อ upstream โดยแยกค่า X-Upstream ที่มีจุลภาค, หยุด/เปิดได้ด้วย dispatcher_state, งานพร้อมกันได้หลายรายการ (concurrency 8) แต่ลำดับการหยิบยังถูก G4 และชุด 30 รายการเสร็จใน 60 s

```text
อ่าน ref/docs/DESIGN.md หัวข้อ Outbox/Dispatcher · ดู ref/code_reference/sitesafe_app/web/dispatcher/
```

### B07 · Next.js API routes (auth, submit, results, override, report, CSV, telemetry, health, test API)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo2 (claude) · คำตอบ: [`results/answers/B/B07.md`](results/answers/B/B07.md)
- เกณฑ์เสร็จ: API ครบตาม DESIGN.md: /api/health {status:ok}, login/logout (cookie session), POST /api/submit (G1 G2 G3 G6 ปฏิเสธทั้งชุดไม่บันทึกอะไร, 429 + Retry-After), GET results ตามสิทธิ์ G12, POST override (G8), report + CSV คอลัมน์ date,unit,total,ok,warn,alert,invalid,error,ok_rate, telemetry (เฉพาะ admin1), POST /api/test/reset และ /api/test/dispatcher ต้องมี X-Test-Key และ ENABLE_TEST_API=1, ผู้ไม่มีสิทธิ์ได้ 403

```text
อ่าน ref/docs/DESIGN.md และ ref/docs/REQUIREMENTS.md · reset ต้องล้างรายการ ผล รายงาน คงบัญชี ตั้ง seq กลับ 0 และเปิด dispatcher
```

### B08 · หน้าเว็บทุกเส้นทางพร้อม data-testid และ build-stamp

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo2 (claude) · คำตอบ: [`results/answers/B/B08.md`](results/answers/B/B08.md)
- เกณฑ์เสร็จ: หน้า /login /submit /results (+กล่อง override) /report /telemetry มี data-testid และ data-* ครบตามตารางใน DESIGN.md, /results ไม่แบ่งหน้า (>=300 แถว) ใหม่อยู่บนและรีเฟรชเองทุก 2 s, /report เปิดเป็นวันนี้ Asia/Bangkok มี data-alert red/none, build-stamp ท้ายทุกหน้าแสดง STUDENT_TAG AI_MODE commit สั้น (GIT_COMMIT env) เวลา UTC และ VAST_INSTANCE_ID เมื่อโหมด gpu, ผู้ไม่มีสิทธิ์ถูกพาไป /login

```text
ใช้ logo.svg จาก web/public/ (ถ้ายังไม่มีให้ใช้ไฟล์ที่ B02 ตอบไว้ใน {{file:B02}}) · UI เรียบ อ่านง่าย ภาษาไทย
```

### B09 · ชุดเทรน YOLO11s: ดาวน์โหลด, split.json, DATA-CARD, train พร้อมล็อกทุก step, baseline epoch 3, เลือก conf_threshold, val_predictions

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo1 (claude) · คำตอบ: [`results/answers/B/B09.md`](results/answers/B/B09.md)
- เกณฑ์เสร็จ: ai/train/ มี download.py (Roboflow construction-site-safety v28 YOLO ด้วย ROBOFLOW_API_KEY ใช้ train 2605 + valid 114 ห้ามแตะ test) make_split.py (split.json {train,val:[{id,sha256}]} + DATA-CARD.md นับภาพ/กรอบต่อคลาส + คัดลอก data.yaml) train.py (yolo11s.pt, seed=SEED, epochs ตั้งได้ >=10, imgsz 640, ห้ามใช้ time=, callback เขียน ~/hw/results/train/train-log.csv ทุก batch tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb และ val-log.csv ทุก epoch tag,ts_utc,epoch,step,val_loss,val_metric(mAP50) ขณะรัน, คัดลอก weights epoch 3 เป็น baseline.pt, จบแล้วคัดลอก best.pt baseline.pt ไป ~/hw/results/train/weights/, เขียน train-config.json model-card.json curves.png) val_eval.py (เลือก conf_threshold ค่าเดียวบน validation ให้ f1_no_hardhat สูงสุด, เขียน val_predictions.jsonl ตาม schema พร้อม truth ของทั้ง baseline และ trained และ val_summary.json ตามสูตรโจทย์ ปัดตามโจทย์) · ทดสอบ train.py --smoke (2 epoch ภาพ 16 ภาพ CPU) ผ่าน

```text
อ่าน ref/README.md (ค่าที่ได้จาก nonce, schema ของไฟล์ผล, ข้อควรระวัง Ultralytics) ref/PROBLEM.md และดู ref/code_reference/lab1/ · ทุกสคริปต์อ่าน NONCE STUDENT_TAG SEED จาก env · ทุกบรรทัดมีช่อง tag · คลาสยึดตามชื่อใน data.yaml
```

### B10 · GPU serving: FastAPI micro-batching, cluster.sh c1/c2/c3, nginx GPU และ run_eval.py

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo4 (agy), yolo2 (claude) · คำตอบ: [`results/answers/B/B10.md`](results/answers/B/B10.md)
- เกณฑ์เสร็จ: ai/serve/serve.py (FastAPI POST /v1/detect + /health ตาม contract, โหลดทั้ง best.pt และ baseline.pt เลือกตามช่อง model, micro-batch MAX_BATCH รอ 5 ms, raw.boxes ทุกกรอบ conf>=0.10 + conf_threshold + imgsz, answer นับ P NH NM NV ที่ conf>=threshold) · ai/serve/cluster.sh {c1|c2|c3|stop|stop-gpu1} เปิด process ด้วย CUDA_VISIBLE_DEVICES 0 ที่ 8101-8104 และ 1 ที่ 8201-8204 · ai/serve/nginx.conf nginx_c1.conf nginx_c2.conf (log ไป /root/hw/results/serving/, key จากไฟล์ include ที่ไม่ commit) · ai/eval/run_eval.py ยิงชุดลับตาม ORDER ผ่าน 127.0.0.1:8080 พร้อมกัน 4 คำขอ model baseline หรือ trained เขียน predictions.jsonl ตาม schema โดยอ่าน X-Request-Id X-Upstream จาก header ห้ามสร้างเอง error บันทึก answer null

```text
อ่าน ref/README.md (2 แทร็ก, การวัดคุณภาพบนชุดลับ, schema predictions.jsonl, รูปแบบล็อก NGINX) และดู ref/code_reference/sitesafe_lb/ ref/code_reference/lab6/ · ไม่มีเครื่อง GPU ตอนนี้ ให้ทดสอบด้วย CPU และ yolo11n สั้น ๆ ได้
```

### B11 · loadgen, failover, summarize (คำนวณ summary.json ตามนิยาม hw_checker)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo2 (claude) · คำตอบ: [`results/answers/B/B11.md`](results/answers/B/B11.md)
- เกณฑ์เสร็จ: ai/loadgen/loadgen.py closed-loop think 0 ขั้น N 1,2,4,8,16,32,48,64,96,128,192,256 warm-up 10 s + วัด 60 s หยุดเมื่อไม่ผ่าน SLO (p95<=500ms, error<1%) 2 ขั้นติดกัน ผู้ใช้ u ครั้ง j ใช้ ORDER[(u+j)%len] เขียน loadgen_raw.jsonl ครบทุกช่อง (tag request_id x_upstream status error config n run user item_id level_start t_start t_first t_end) · failover.py N_f=max(1,floor(cap_c3*0.5)) 90 s หยุดกลุ่ม GPU 1 ที่วินาที 30 ด้วย cluster.sh stop-gpu1 เขียน failover_timeline.json · summarize.py คำนวณ summary.json (nearest-rank, นับตาม t_start ในช่วง [start+10,start+70), รอบแรก, failover 3 ช่วง) · tests/test_summarize.py ผ่าน

```text
อ่าน ref/README.md หัวข้อการวัด Serving ทั้งหมดและ schema ของ loadgen_raw/summary/failover_timeline · ดู ref/code_reference/sitesafe_lb/loadgen.py และ ref/code_reference/lab7/
```

### B12 · Live Training Dashboard และเครื่องมือหลักฐาน (Vast screenshot, timelapse, backcheck, GIF)

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo4 (agy), yolo1 (claude) · คำตอบ: [`results/answers/B/B12.md`](results/answers/B/B12.md)
- เกณฑ์เสร็จ: dashboard/server.mjs หน้า 1280x720 4 ช่อง (1 ภาพล่าสุด vast.png, 2 nvidia-smi GPU 0/1 ผ่าน ssh ทุก <=5 s, 3 กราฟ train/val loss + val_metric จาก train-log.csv val-log.csv ที่ดึงผ่าน ssh, 4 eval progress นับบรรทัด/error/ต่อ upstream ของ baseline_predictions predictions) มุมจอ นาฬิกา UTC วินาที nonce sha สั้นของ ~/evidence phase · dashboard/vast_shot.mjs (Playwright storageState จาก VAST_STATE นอก repo ฉีด CSS เบลออีเมล ยอดเงิน API key ทุกภาพ) · dashboard/timelapse.mjs (ทุก 20 s JPEG q70 1280px ≤150KB ชื่อ <phase>_0001.jpg แล้ว scp ไป ~/evidence/evidence/live/timelapse/frames/ ทันที) · dashboard/backcheck.mjs (วิดีโอ ≤60 s Billing → Instances ว่าง มีนาฬิกา UTC + nonce เบลอข้อมูลส่วนตัว แปลงเป็น mp4 h264 1280x720 ≤10MB) · dashboard/gif.sh (webm→gif 10fps กว้าง 960 ≤20s ≤3MB) · README.md วิธีใช้

```text
อ่าน ref/README.md หัวข้อระบบหลักฐาน ขั้นที่ 4 6 7 และเพดานขนาดไฟล์ · ค่า SSH host/port/key, NONCE, VAST_STATE อ่านจาก env · ห้าม commit storage state
```

### B13 · รวมระบบ เปิดโหมดจำลองด้วย 3 คำสั่ง และ smoke test V1-V17

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo2 (claude) · คำตอบ: [`results/answers/B/B13.md`](results/answers/B/B13.md)
- เกณฑ์เสร็จ: cp .env.example .env && docker compose up -d --build แล้ว /api/health ตอบ 200 ภายใน 600 s · ทดสอบด้วย curl/สคริปต์: ล็อกอิน 4 บัญชี ค่าขอบ R1-R4 ทุกจุดตาม TEST-DATA ได้สถานะถูก, G1 30/31, G3 5/6, G4 data-seq, G5 fail2/poison attempts=3, G6 200/201 + Retry-After 60, G8 9/10/11, report+CSV, สิทธิ์ G12, upstream 2 แถว และ nginx_access.log มี 2 upstream, docker compose stop mock-ai-1 แล้ว 20 รายการไม่ ERROR, BUG_MODE=1 ทำให้ผิด 3 กติกา · บันทึกผลใน TEST.md · แก้ไฟล์ของบล็อกอื่นได้

```text
ถ้าเจอ docker ใน container ให้รันจริง · แก้ปัญหาจน smoke ผ่านทั้งหมด
```

## ระยะ M และ C · บนเครื่องที่เช่า

- ผู้ทำ: Claude Code (Opus) ในบทสนทนาหลัก ตามคำสั่งพนักงาน “start container ใหม่และเริ่มทำการเช่าเครื่องได้เลย” · ไม่ได้ส่งข้อมูลชุดวัดผลลับให้ AI ภายนอก (รันบนเครื่องเช่าเท่านั้น)
- สคริปต์ที่ใช้จริงอยู่ใน `app/ai/vast/` (`remote_recorder.sh` · `remote_setup.sh` · `remote_train.sh` · `remote_eval.sh`/`remote_load.sh`) และฉากเว็บใน `app/dashboard/gpu_scene.mjs` · `web_feeder.py` · ผลและคำอธิบายอยู่ใน `results/` (`train/` · `quality/` · `serving/SERVING.md` · `deploy/E2E.md`) สรุปที่ [`results/answers/MC/README.md`](results/answers/MC/README.md)

## ระยะ D · D1–D5 (ทดสอบ)

- รันด้วย `dagplan.py` + `agent-team` (แผน `plan/phase-d/`) · ผู้เขียน Test Plan = Claude (`yolo`) · ผู้ตรวจไขว้ = Google agy (`ayolo`) ต่างค่ายตาม D3

### D01 · Test Charter ≥ 4 ใบ

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo1 (claude) · คำตอบ: [`results/answers/D/D01.md`](results/answers/D/D01.md)
- เกณฑ์เสร็จ: hw/test/CHARTERS.md มี Charter ≥ 4 ใบ แต่ละใบมี ภารกิจ (Explore … With … To discover …) · ขอบเขต · เวลา · ความเสี่ยงที่มุ่งหา · ผูกกับ FR/BR

```text
เขียน hw/test/CHARTERS.md ≥ 4 ใบ ครอบคลุม: สิทธิ์ 3 บทบาทและการเข้าถึงหน้า · การส่งงาน/ชุดด่วนและคิว · ค่าขอบของกติกาสถานะ R1–R4 และ G-rules · หน้าผลลัพธ์/override/report/telemetry · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3430 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/sitegate-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/sitegate-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/sitegate-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D02 · สำรวจเว็บด้วย playwright-cli ตาม Charter

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo1 (agy) · คำตอบ: [`results/answers/D/D02.md`](results/answers/D/D02.md)
- เกณฑ์เสร็จ: hw/test/EXPLORATION.md มีหัวข้อของทุก Charter และแต่ละข้อเขียน 'ผลที่คาด' ก่อน 'ผลที่พบ' พร้อมคำสั่ง playwright-cli ที่ใช้จริง และสิ่งผิดปกติที่พบ (ถ้ามี)

```text
ติดตั้งถ้ายังไม่มี: npm install -g @playwright/cli@latest · ใช้ session ของตัวเอง (playwright-cli -s=<charter> open <url>) สำรวจตามทุก Charter ใน hw/test/CHARTERS.md · ห้ามรัน npx playwright test · บันทึกลง hw/test/EXPLORATION.md รูปแบบ ผลที่คาด → ผลที่พบ → สรุป · ลบโฟลเดอร์ .playwright-cli/ เมื่อเสร็จ · สั่ง playwright-cli close-all · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3430 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/sitegate-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/sitegate-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/sitegate-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D03 · Test Plan ≥ 30 Test Case + Traceability + Exit Criteria

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo2 (claude) · คำตอบ: [`results/answers/D/D03.md`](results/answers/D/D03.md)
- เกณฑ์เสร็จ: hw/test/TEST-PLAN.md มี Test Case รหัส TC-xx ≥ 30 ข้อ (แต่ละข้อ: ขั้นตอน · ข้อมูล · ผลที่คาด · FR/BR ที่ผูก) · มีทุก Test Case ขั้นต่ำของหัวข้อ 9 ในโจทย์ (ระบุว่า TC ไหนตรงข้อไหน) · ตาราง Traceability ที่ทุก FR และทุก BR (G1–G12, R1–R4) มี TC ≥ 1 · Exit Criteria เป็นตัวเลข ≥ 2 ข้อ (เช่น ผ่าน ≥ 95% และ Must ผ่าน 100%)

```text
อ่าน CHARTERS.md, EXPLORATION.md และเอกสาร hw/docs แล้วเขียน hw/test/TEST-PLAN.md · Test Case ต้องรันอัตโนมัติด้วย Playwright ได้จริงกับเว็บโหมดจำลอง (ใช้ data-testid ที่มีจริง) · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3430 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/sitegate-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/sitegate-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/sitegate-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D04 · ตรวจไขว้ Test Plan โดย CLI อีกค่าย

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo2 (agy) · คำตอบ: [`results/answers/D/D04.md`](results/answers/D/D04.md)
- เกณฑ์เสร็จ: hw/test/PLAN-REVIEW.md ระบุผู้ตรวจ (บัญชี ayolo · CLI agy · ค่าย Google) และผู้เขียน Test Plan (Claude) · ตารางข้อค้นพบ แต่ละข้อมี รหัส · ความรุนแรง (สูง/กลาง/ต่ำ) · TC/ส่วนที่เกี่ยว · ข้อเสนอแก้ · คอลัมน์ 'ผลการแก้' เว้นว่างไว้ให้ผู้เขียนเติม

```text
ตรวจ hw/test/TEST-PLAN.md เทียบกับโจทย์หัวข้อ 9, REQUIREMENTS.md (FR/BR ครบไหม · ค่าขอบตรงไหม) และ Exit Criteria · ห้ามแก้ TEST-PLAN.md เอง · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3430 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/sitegate-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/sitegate-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/sitegate-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D05 · แก้ Test Plan ตามข้อรุนแรงสูง

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo1 (claude) · คำตอบ: [`results/answers/D/D05.md`](results/answers/D/D05.md)
- เกณฑ์เสร็จ: ทุกข้อความรุนแรงสูงใน PLAN-REVIEW.md มีผลการแก้ (แก้แล้วที่ TC ไหน หรือเหตุผลที่ไม่แก้) และ TEST-PLAN.md ถูกแก้ตามนั้น · ข้อกลาง/ต่ำแก้ตามเหมาะสม

```text
แก้ hw/test/TEST-PLAN.md ตาม hw/test/PLAN-REVIEW.md แล้วเติมคอลัมน์ผลการแก้ใน PLAN-REVIEW.md · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3430 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/sitegate-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/sitegate-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/sitegate-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D06 · Playwright spec ครึ่งแรกของ Test Case

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo3 (agy) · คำตอบ: [`results/answers/D/D06.md`](results/answers/D/D06.md)
- เกณฑ์เสร็จ: hw/test/e2e/ มี package.json · playwright.config.ts (baseURL จาก env BASE_URL ค่าเริ่มต้น http://127.0.0.1:3430 · video: 'on' · workers 1 · outputDir test-results) และไฟล์ spec ของ TC ครึ่งแรกตามลำดับรหัส ชื่อ test ขึ้นต้นด้วยรหัส TC-xx · รันแล้วอย่างน้อยไม่ error จาก syntax

```text
เขียน spec ของ TC ครึ่งแรก (เช่น TC-01 ถึงกลาง) ใน hw/test/e2e/ ตาม TEST-PLAN.md · reset ข้อมูลก่อนแต่ละ test ด้วย /api/test/reset · ใช้ data-testid · หนึ่ง test ต่อหนึ่ง TC และใส่รหัส TC ในชื่อ test · ติดตั้ง npm i -D @playwright/test แล้ว npx playwright install chromium · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3430 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/sitegate-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/sitegate-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/sitegate-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D07 · Playwright spec ครึ่งหลังของ Test Case

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo1 (agy) · คำตอบ: [`results/answers/D/D07.md`](results/answers/D/D07.md)
- เกณฑ์เสร็จ: hw/test/e2e/ มีไฟล์ spec ของ TC ครึ่งหลังทั้งหมด ชื่อ test ขึ้นต้นด้วยรหัส TC-xx · ไม่ชนกับไฟล์ของครึ่งแรก (ตั้งชื่อไฟล์ tc-part2-*.spec.ts)

```text
เขียน spec ของ TC ครึ่งหลังใน hw/test/e2e/ (ไฟล์ชื่อ tc-part2-*.spec.ts · ถ้ายังไม่มี playwright.config.ts ให้รอใช้ของครึ่งแรก อย่าสร้างซ้ำ) · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3430 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/sitegate-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/sitegate-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/sitegate-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D08 · รันทุก Test Case · GIF รายข้อ · TEST-REPORT

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): yolo2 (claude) · คำตอบ: [`results/answers/D/D08.md`](results/answers/D/D08.md)
- เกณฑ์เสร็จ: รัน npx playwright test ครบทุก TC กับเว็บโหมดจำลอง (BUG_MODE=0) · hw/evidence/gif/TC-xx.gif ครบทุก TC (สร้างจากวิดีโอของ test ด้วย bash hw/app/dashboard/gif.sh <video.webm> <out.gif> 0 20 → 10 fps กว้าง 960 ≤ 3 MB ≤ 20 s) · hw/test/TEST-REPORT.md มีตารางผลรายข้อของทุก TC (ผ่าน/ไม่ผ่าน · GIF) และทุกข้อที่ไม่ผ่านจัดเป็น เว็บผิด/แผนผิด/สคริปต์ผิด พร้อมเหตุผล · สรุปเทียบ Exit Criteria เป็นตัวเลข · บันทึกผลดิบ JSON (reporter json) ไว้ที่ hw/test/evidence/run/results.json

```text
แก้ spec ที่ผิดเพราะสคริปต์ได้ (บันทึกว่าแก้อะไร) แต่ห้ามแก้เว็บ · ffmpeg ใช้ได้ถ้ามี ถ้าไม่มีให้ติดตั้ง (apt-get install -y ffmpeg) · ห้าม commit โฟลเดอร์ test-results/ node_modules/ · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3430 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/sitegate-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/sitegate-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/sitegate-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

### D09 · Bug hunt กับ BUG_MODE=1

- ผู้ทำ (จาก `agent-team/ledger.jsonl`): ayolo2 (agy) · คำตอบ: [`results/answers/D/D09.md`](results/answers/D/D09.md)
- เกณฑ์เสร็จ: รันชุดทดสอบเดิมทั้งหมดกับเว็บที่เปิด BUG_MODE=1 · เก็บผลดิบใน hw/test/evidence/bughunt/ (results.json และ log) · hw/test/BUG-HUNT.md ระบุว่าจับได้กี่ข้อจาก 3 พร้อมรหัส TC ที่ fail เพิ่มขึ้นเมื่อเทียบกับ BUG_MODE=0 และอธิบายบั๊กที่สงสัยจากอาการ · ข้อที่คิดว่ายังจับไม่ได้ให้เสนอ TC ที่ควรเพิ่ม · เสร็จแล้วคืนเว็บเป็น BUG_MODE=0

```text
สลับเว็บ: cd hw/app && BUG_MODE=1 docker compose up -d web (รอ /api/health 200) แล้วรัน npx playwright test ใน hw/test/e2e ด้วย reporter json → hw/test/evidence/bughunt/results.json · เทียบกับ hw/test/evidence/run/results.json · จากนั้น BUG_MODE=0 docker compose up -d web · โฟลเดอร์งานคือ repo ของข้อนี้ (cwd) · เว็บโหมดจำลองเปิดรออยู่แล้วที่ http://127.0.0.1:3430 (ผู้ใช้ทดสอบ: ดู hw/docs/TEST-DATA.md รหัสผ่าน Hw-test-pass · reset ข้อมูลด้วย POST /api/test/reset หัวข้อ X-Test-Key: hw-test-key) · โจทย์อยู่ที่ /workspace/plans/sitegate-d/ref/PROBLEM.md (หัวข้อ 9 = Test Case ขั้นต่ำ) และกติการะยะ D ใน /workspace/plans/sitegate-d/ref/HOMEWORK-README.md (ตาราง D1–D5 และเกณฑ์คะแนน D) · ตัวอย่างรูปแบบไฟล์อยู่ใน /workspace/plans/sitegate-d/ref/examples/ · ข้อกำหนด: FR/BR อยู่ใน hw/docs/REQUIREMENTS.md · User Story ใน hw/docs/USER-STORIES.md · DESIGN ใน hw/docs/DESIGN.md · ห้ามเปิดหรือค้นไฟล์ชื่อ BUGS-SECRET.md เด็ดขาด (กติกา D5) · ห้ามแก้โค้ดเว็บใน hw/app/ · ห้ามใส่ key/token จริงในไฟล์ใด · เขียนเอกสารเป็นภาษาไทย · ตอบสั้นว่าสร้าง/แก้ไฟล์อะไร
```

## ระยะ E · ปิดงาน

- Claude Code (Opus) ในบทสนทนาหลัก: ลบเครื่อง · อัด `vast_backcheck.mp4` · export `vast_billing.csv` · เขียน `results/cost.md` · ตรวจรายการก่อนส่ง · เขียน `DELIVERY.md` · ออก Release `hw-final`
