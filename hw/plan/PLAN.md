# PLAN · sitegate

**โจทย์:** สร้างระบบ SiteGate (โจทย์ 7 แทร็ก A · ป้ายเครื่อง hw-38a-6aagwb · NONCE 6aagwb3d9ukn · SEED 2880341677) ครบ: เว็บ Next.js + PostgreSQL Outbox + Dispatcher พอร์ต 3430 โหมดจำลอง (NGINX least_conn + mock-ai-0/1) และโหมด GPU, ชุด AI เทรน YOLO11s 10 คลาส (baseline = epoch 3), GPU Serving FastAPI Micro-batching 8101-8104/8201-8204 หลัง NGINX 8080 (c1/c2/c3), สคริปต์วัดชุดลับ loadgen failover summarize และ Live Training Dashboard + เครื่องมือหลักฐาน (timelapse, ภาพ Vast.ai, วิดีโอ backcheck, GIF) · สเปกทั้งหมดอยู่ใน /workspace/plans/sitegate/ref/ (README.md = โจทย์กลาง, PROBLEM.md = โจทย์ข้อ 7, docs/ = REQUIREMENTS/DESIGN/TEST-DATA/BUGS-SECRET ของงานนี้) ต้องทำตาม docs/DESIGN.md ตรงตัว

วางแผนเมื่อ 21/12/2026 14:50 · MAX_AGENTS 5 · บัญชี ayolo1, ayolo4, yolo1, yolo2 · ตัวปรับเวลา k {"yolo": 0.5079, "ayolo": 0.3817, "review": 0.5375, "*": 0.4639}

> แผนนี้ยังไม่ได้รันจริง — KC-QUEST เลือกบัญชีจากโควตา แล้วจำลองเวลาตาม dependency

## 1) โควตาของแต่ละบัญชี

| บัญชี | แพลน | ใช้ไป 5 ชม. | ใช้ไปสัปดาห์ | headroom | รีเซ็ต/หมดอายุ (ชม.) | U | slot | ที่มา |
|---|---|---|---|---|---|---|---|---|
| ayolo1 | default | 0% | 0% | **100%** | 168.0 | 0.125 | 3 | team.py quota |
| ayolo4 | default | 0% | 0% | **100%** | 168.0 | 0.125 | 3 | team.py quota |
| yolo1 | default | 0% | 0% | **100%** | 168.0 | 0.125 | 3 | team.py quota |
| yolo2 | default | 0% | 0% | **100%** | 168.0 | 0.125 | 3 | team.py quota |


## 2) DAG + สกิล + บัญชี

![DAG](dag.png)

**สายวิกฤต:** B01 → B03 → B07 → B08 → B13 · ยาว 9.6M tok

## 3) ตารางแจกงาน (เหตุผล KC-QUEST ทุกบล็อก)

| บล็อก | สกิล | ชื่อ | ขนาด · c | รอ | rank | บัญชี (บทบาท) | เริ่ม–จบ (นาที) | เหตุผล KC-QUEST |
|---|---|---|---|---|---|---|---|---|
| **B01** | ✨ ayolo | โครงโปรเจกต์ docker-compose, .env.example และ Next.js scaffold | S · 0.6 | – | 9.6 | ayolo1 (ทำ) | 0.0–2.5 | ทำ: ayolo1 31.8 (U=0.125 F=0.002 S=0.984 S=0.8 L=0.0) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% · อันดับ 2 ayolo4 31.8 |
| B02 | 🏆 best_of | โลโก้ SiteGate (SVG) | S · 0.6 | – | 5.1 | yolo1 (ตอบ), yolo2 (ตอบ), ayolo4 (ตัดสิน) | 0.0–3.2 | ตอบ: yolo1 27.8 (U=0.125 F=0.002 S=0.984 S=0.531 L=0.0) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% · อันดับ 2 yolo2 27.8 <br> ตอบ: yolo2 27.8 (U=0.125 F=0.002 S=0.984 S=0.531 L=0.0) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% · อันดับ 2 ayolo4 26.2 <br> ตัดสิน: ayolo4 26.3 (U=0.125 F=0.001 S=0.995 S=0.425 L=0.0) · 0.18M ≈ 5ชม. 0.47% / สัปดาห์ 0.06% · อันดับ 2 ayolo1 22.8 |
| **B03** | ✨ ayolo | PostgreSQL schema, migration และ seed บัญชีทดสอบ | M · 1.5 | B01 | 9 | ayolo1 (ทำ) | 2.5–8.7 | ทำ: ayolo1 30.5 (U=0.125 F=0.005 S=0.945 S=0.75 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 ayolo4 27.4 |
| B09 | 🧠 yolo | ชุดเทรน YOLO11s: ดาวน์โหลด, split.json, DATA-CARD, train พร้อมล็อกทุก step, baseline epoch 3, เลือก conf_threshold, val_predictions | L · 3 | B01 | 7.5 | yolo1 (ทำ) | 2.5–15.2 | ทำ: yolo1 27.2 (U=0.125 F=0.01 S=0.906 S=0.781 L=0.333) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo2 27.2 |
| B04 | 🔍 review | กติกา R1-R4, G1-G12, BUG_MODE=1, RBAC และ unit test | M · 1.5 | B01 | 9 | yolo2 (ทำ), ayolo4 (ตรวจ) | 3.2–12.6 | ทำ: yolo2 33.3 (U=0.125 F=0.005 S=0.945 S=0.938 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 yolo1 28.8 <br> ตรวจ: ayolo4 31.0 (U=0.125 F=0.001 S=0.984 S=0.75 L=0.0) · 0.45M ≈ 5ชม. 1.17% / สัปดาห์ 0.15% · อันดับ 2 ayolo1 27.0 |
| B05 | ✨ ayolo | mock-ai-0/1 และ NGINX โหมดจำลอง | S · 0.6 | B01 | 5.1 | ayolo4 (ทำ) | 3.2–5.7 | ทำ: ayolo4 22.6 (U=0.125 F=0.002 S=0.968 S=0.425 L=0.333) · 0.60M ≈ 5ชม. 1.56% / สัปดาห์ 0.2% · อันดับ 2 ayolo1 22.0 |
| B12 | 🔍 review | Live Training Dashboard และเครื่องมือหลักฐาน (Vast screenshot, timelapse, backcheck, GIF) | M · 1.5 | B01 | 3 | yolo2 (ทำ), ayolo1 (ตรวจ) | 8.7–18.1 | ทำ: yolo2 20.0 (U=0.125 F=0.005 S=0.906 S=0.312 L=0.333) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 yolo1 19.5 <br> ตรวจ: ayolo1 22.8 (U=0.125 F=0.001 S=0.934 S=0.25 L=0.0) · 0.45M ≈ 5ชม. 1.17% / สัปดาห์ 0.15% · อันดับ 2 ayolo4 19.8 |
| **B07** | 🧠 yolo | Next.js API routes (auth, submit, results, override, report, CSV, telemetry, health, test API) | L · 3 | B03, B04 | 7.5 | yolo1 (ทำ) | 12.6–25.3 | ทำ: yolo1 26.0 (U=0.125 F=0.01 S=0.828 S=0.781 L=0.333) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo2 26.0 |
| B06 | 🔍 review | Outbox Dispatcher (G4 4:1, G5 ลองซ้ำ 3 ครั้ง, telemetry) | L · 3 | B03, B04, B05 | 4.5 | yolo2 (ทำ), ayolo4 (ตรวจ) | 15.2–33.9 | ทำ: yolo2 21.3 (U=0.125 F=0.01 S=0.828 S=0.469 L=0.333) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo1 20.2 <br> ตรวจ: ayolo4 24.9 (U=0.125 F=0.003 S=0.945 S=0.375 L=0.0) · 0.90M ≈ 5ชม. 2.34% / สัปดาห์ 0.29% · อันดับ 2 ayolo1 21.0 |
| B10 | 🔍 review | GPU serving: FastAPI micro-batching, cluster.sh c1/c2/c3, nginx GPU และ run_eval.py | M · 1.5 | B09 | 4.5 | ayolo1 (ทำ), yolo1 (ตรวจ) | 18.1–28.9 | ทำ: ayolo1 24.1 (U=0.125 F=0.005 S=0.895 S=0.375 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 ayolo4 21.0 <br> ตรวจ: yolo1 21.0 (U=0.125 F=0.001 S=0.817 S=0.469 L=0.333) · 0.45M ≈ 5ชม. 1.17% / สัปดาห์ 0.15% · อันดับ 2 yolo2 21.0 |
| **B08** | 🧠 yolo | หน้าเว็บทุกเส้นทางพร้อม data-testid และ build-stamp | L · 3 | B02, B07 | 4.5 | yolo2 (ทำ) | 25.3–38.0 | ทำ: yolo2 20.2 (U=0.125 F=0.01 S=0.75 S=0.469 L=0.333) · 3.00M ≈ 5ชม. 7.8% / สัปดาห์ 0.98% · อันดับ 2 yolo1 20.0 |
| B11 | 🧠 yolo | loadgen, failover, summarize (คำนวณ summary.json ตามนิยาม hw_checker) | M · 1.5 | B10 | 3 | yolo1 (ทำ) | 28.9–35.3 | ทำ: yolo1 21.4 (U=0.125 F=0.005 S=0.778 S=0.312 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 yolo2 13.8 |
| **B13** | 🧠 yolo | รวมระบบ เปิดโหมดจำลองด้วย 3 คำสั่ง และ smoke test V1-V17 | M · 1.5 | B06, B08, B11, B12 | 1.5 | yolo1 (ทำ) | 38.0–44.3 | ทำ: yolo1 18.5 (U=0.125 F=0.005 S=0.739 S=0.156 L=0.0) · 1.50M ≈ 5ชม. 3.9% / สัปดาห์ 0.49% · อันดับ 2 yolo2 18.1 |

## 4) Gantt แผน

![Gantt](gantt-plan.png)

## 5) รอบแจกงาน

| นาทีที่ | บล็อกที่เริ่ม |
|---|---|
| 0 | B01→ayolo1, B02→yolo1+yolo2+ayolo4 |
| 2.5 | B03→ayolo1, B09→yolo1 |
| 3.2 | B04→yolo2+ayolo4, B05→ayolo4 |
| 8.7 | B12→yolo2+ayolo1 |
| 12.6 | B07→yolo1 |
| 15.2 | B06→yolo2+ayolo4 |
| 18.1 | B10→ayolo1+yolo1 |
| 25.3 | B08→yolo2 |
| 28.9 | B11→yolo1 |
| 38 | B13→yolo1 |

## 6) สรุป

- บล็อก 13 · แจกได้ 13 · agent พร้อมกันสูงสุด 5/5
- เวลาประมาณ 44.3 นาที (แท่ง Gantt) · ไฟล์ผลของทีม: `/workspace/plans/sitegate/app/`

ต่อไป: `dagplan.py export sitegate` → `dagplan.py run sitegate` → `dagplan.py report sitegate`
