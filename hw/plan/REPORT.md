# REPORT · sitegate

**run:** `sitegate-20261221-145027` · `/workspace/.agent-team/sitegate-20261221-145027` · โจทย์: สร้างระบบ SiteGate (โจทย์ 7 แทร็ก A · ป้ายเครื่อง hw-38a-6aagwb · NONCE 6aagwb3d9ukn · SEED 2880341677) ครบ: เว็บ Next.js + PostgreSQL Outbox + Dispatcher พอร์ต 3430 โหมดจำลอง (NGINX least_conn + mock-ai-0/1) และโหมด GPU, ชุด AI เทรน YOLO11s 10 คลาส (baseline = epoch 3), GPU Serving FastAPI Micro-batching 8101-8104/8201-8204 หลัง NGINX 8080 (c1/c2/c3), สคริปต์วัดชุดลับ loadgen failover summarize และ Live Training Dashboard + เครื่องมือหลักฐาน (timelapse, ภาพ Vast.ai, วิดีโอ backcheck, GIF) · สเปกทั้งหมดอยู่ใน /workspace/plans/sitegate/ref/ (README.md = โจทย์กลาง, PROBLEM.md = โจทย์ข้อ 7, docs/ = REQUIREMENTS/DESIGN/TEST-DATA/BUGS-SECRET ของงานนี้) ต้องทำตาม docs/DESIGN.md ตรงตัว

## ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | ครั้ง | สถานะ | ไฟล์ผล |
|---|---|---|---|---|---|---|---|---|---|
| **B01** | ✨ ayolo | ayolo1(ทำ) | ayolo1(ทำ) | 2.50 | 2.98 | 78,327 | 1 | ok | ✅ docker-compose.yml |
| B02 | 🏆 best_of | yolo1(ตอบ), yolo2(ตอบ), ayolo4(ตัดสิน) | yolo1(ตอบ), yolo2(ตอบ), ayolo1(ตัดสิน) | 3.23 | 0.32 | 49,897 | 3 | ok | ✅ web/public/logo.svg |
| **B03** | ✨ ayolo | ayolo1(ทำ) | ayolo4(ทำ) | 6.25 | 1.87 | 79,704 | 1 | ok | ✅ web/db/schema.sql |
| B04 | 🔍 review | yolo2(ทำ), ayolo4(ตรวจ) | yolo2(ทำ), ayolo4(ตรวจ), yolo1(ทำ), ayolo1(ตรวจ), ayolo5(ตรวจ) | 9.36 | 1.87 | 434,677 | 6 | ok | ✅ web/lib/rules.ts |
| B05 | ✨ ayolo | ayolo4(ทำ) | ayolo1(ทำ) | 2.50 | 2.12 | 75,875 | 1 | ok | ✅ nginx/nginx.conf |
| B06 | 🔍 review | yolo2(ทำ), ayolo4(ตรวจ) | yolo2(ทำ), ayolo5(ตรวจ) | 18.71 | 7.40 | 200,793 | 2 | ok | ✅ web/dispatcher/index.ts |
| **B07** | 🧠 yolo | yolo1(ทำ) | yolo2(ทำ) | 12.70 | 4.95 | 140,467 | 1 | ok | ✅ web/app/api/submit/route.ts |
| **B08** | 🧠 yolo | yolo2(ทำ) | yolo2(ทำ) | 12.70 | 3.53 | 84,762 | 1 | ok | ✅ web/app/results/page.tsx |
| B09 | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ) | 12.70 | 21.88 | 172,175 | 1 | ok | ✅ ai/train/train.py |
| B10 | 🔍 review | ayolo1(ทำ), yolo1(ตรวจ) | ayolo4(ทำ), yolo2(ตรวจ) | 10.81 | 13.68 | 308,635 | 2 | ok | ✅ ai/serve/serve.py |
| B11 | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ), yolo2(ทำ) | 6.35 | 3.28 | 201,122 | 2 | ok | ✅ ai/loadgen/loadgen.py |
| B12 | 🔍 review | yolo2(ทำ), ayolo1(ตรวจ) | yolo1(ทำ), ayolo4(ตรวจ) | 9.36 | 17.78 | 285,504 | 2 | ok | ✅ dashboard/server.mjs |
| **B13** | 🧠 yolo | yolo1(ทำ) | yolo2(ทำ) | 6.35 | 30.35 | 269,089 | 1 | ok | ✅ TEST.md |

- tokens รวมของบล็อก **2,381,027** = ผลรวมจาก ledger ของ run (24 การเรียก) **2,381,027** ✅ ตรงกัน
- การเรียกที่ไม่ใช่บล็อก (ตรวจความพร้อม ฯลฯ): 13 ครั้ง · 71,253 tokens (ไม่นับในตาราง)
- เวลารวม: แผน 44.3 นาที · จริง 330.1 นาที
- บล็อกเสร็จ 13/13

## ภาพ

![Gantt จริง](gantt-actual.png)

![แผน vs จริง](compare.png)

## ความต่างระหว่างแผนกับของจริง

- B02: แผน yolo1(ตอบ), yolo2(ตอบ), ayolo4(ตัดสิน) → จริง yolo1(ตอบ), yolo2(ตอบ), ayolo1(ตัดสิน)
- B03: แผน ayolo1(ทำ) → จริง ayolo4(ทำ)
- B04: แผน yolo2(ทำ), ayolo4(ตรวจ) → จริง yolo2(ทำ), ayolo4(ตรวจ), yolo1(ทำ), ayolo1(ตรวจ), ayolo5(ตรวจ)
- B05: แผน ayolo4(ทำ) → จริง ayolo1(ทำ)
- B06: แผน yolo2(ทำ), ayolo4(ตรวจ) → จริง yolo2(ทำ), ayolo5(ตรวจ)
- B07: แผน yolo1(ทำ) → จริง yolo2(ทำ)
- B10: แผน ayolo1(ทำ), yolo1(ตรวจ) → จริง ayolo4(ทำ), yolo2(ตรวจ)
- B11: แผน yolo1(ทำ) → จริง yolo1(ทำ), yolo2(ทำ)
- B12: แผน yolo2(ทำ), ayolo1(ตรวจ) → จริง yolo1(ทำ), ayolo4(ตรวจ)
- B13: แผน yolo1(ทำ) → จริง yolo2(ทำ)
- (export ส่งเป็นฝั่ง yolo/cyolo ไม่ผูกบัญชี เพื่อให้ failover ของ agent-team ทำงาน → agent-team เลือกบัญชีในฝั่งเองตามโหลด/โควตา ดู references/run.md)

## ตัวปรับเวลา k (calib.json)

`/workspace/plans/calib.json`: {"ayolo": 0.2365, "best_of": 0.0455, "review": 0.4538, "yolo": 0.64}

k = นาทีจริง ÷ นาทีแผน (ก่อนคูณ k) แยกตามสกิล · `plan` ครั้งถัดไปคูณเวลาแต่ละบล็อกด้วย k ของสกิลนั้น
