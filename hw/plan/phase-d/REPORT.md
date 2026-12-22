# REPORT · sitegate-d

**run:** `sitegate-d-20261222-075224` · `/workspace/.agent-team/sitegate-d-20261222-075224` · โจทย์: ระยะ D (ทดสอบ) ของการบ้านข้อ 7 SiteGate: Charter · สำรวจ · Test Plan · ตรวจไขว้ · Playwright + GIF · รายงาน · Bug hunt

## ตารางบล็อก (แผน vs จริง)

| บล็อก | สกิล | บัญชีแผน | บัญชีจริง | นาทีแผน | นาทีจริง | tokens (ไม่รวม cache read) | ครั้ง | สถานะ | ไฟล์ผล |
|---|---|---|---|---|---|---|---|---|---|
| **D01** | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ) | 2.36 | 0.90 | 54,527 | 1 | ok | ✅ hw/test/CHARTERS.md |
| **D02** | ✨ ayolo | ayolo1(ทำ) | ayolo1(ทำ) | 4.36 | 18.78 | 253,948 | 1 | ok | ✅ hw/test/EXPLORATION.md |
| **D03** | 🧠 yolo | yolo2(ทำ) | yolo2(ทำ) | 11.82 | 13.22 | 311,990 | 1 | ok | ✅ hw/test/TEST-PLAN.md |
| **D04** | ✨ ayolo | ayolo2(ทำ) | ayolo2(ทำ) | 1.74 | 9.33 | 275,294 | 1 | ok | ✅ hw/test/PLAN-REVIEW.md |
| **D05** | 🧠 yolo | yolo1(ทำ) | yolo1(ทำ) | 2.36 | 2.03 | 100,259 | 1 | ok | ✅ hw/test/TEST-PLAN.md |
| **D06** | ✨ ayolo | ayolo3(ทำ) | ayolo3(ทำ) | 4.36 | 8.07 | 227,566 | 1 | ok | ✅ hw/test/e2e/ |
| D07 | ✨ ayolo | ayolo2(ทำ) | ayolo1(ทำ) | 4.36 | 10.42 | 261,978 | 1 | ok | ✅ hw/test/e2e/ |
| **D08** | 🧠 yolo | yolo1(ทำ) | yolo2(ทำ) | 11.82 | 16.77 | 169,664 | 1 | ok | ✅ hw/test/TEST-REPORT.md |
| **D09** | ✨ ayolo | ayolo1(ทำ) | ayolo2(ทำ) | 4.36 | 8.77 | 164,533 | 1 | ok | ✅ hw/test/BUG-HUNT.md |

- tokens รวมของบล็อก **1,819,759** = ผลรวมจาก ledger ของ run (9 การเรียก) **1,819,759** ✅ ตรงกัน
- การเรียกที่ไม่ใช่บล็อก (ตรวจความพร้อม ฯลฯ): 11 ครั้ง · 71,207 tokens (ไม่นับในตาราง)
- เวลารวม: แผน 43.2 นาที · จริง 194.2 นาที
- บล็อกเสร็จ 9/9

## ภาพ

![Gantt จริง](gantt-actual.png)

![แผน vs จริง](compare.png)

## ความต่างระหว่างแผนกับของจริง

- D07: แผน ayolo2(ทำ) → จริง ayolo1(ทำ)
- D08: แผน yolo1(ทำ) → จริง yolo2(ทำ)
- D09: แผน ayolo1(ทำ) → จริง ayolo2(ทำ)
- (export ส่งเป็นฝั่ง yolo/cyolo ไม่ผูกบัญชี เพื่อให้ failover ของ agent-team ทำงาน → agent-team เลือกบัญชีในฝั่งเองตามโหลด/โควตา ดู references/run.md)

## ตัวปรับเวลา k (calib.json)

`/workspace/plans/calib.json`: {"yolo": 0.5486, "ayolo": 0.769}

k = นาทีจริง ÷ นาทีแผน (ก่อนคูณ k) แยกตามสกิล · `plan` ครั้งถัดไปคูณเวลาแต่ละบล็อกด้วย k ของสกิลนั้น
