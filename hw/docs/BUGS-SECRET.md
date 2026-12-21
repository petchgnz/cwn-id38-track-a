# Secret Bugs Specification (`BUG_MODE=1`) · SiteGate (โจทย์ 7 · แทร็ก A)

> [!CAUTION]
> **เอกสารลับสำหรับระยะ D5 (Bug Hunt) และ V17** — ห้ามมีคำใบ้ของบั๊กเหล่านี้ในหน้าเว็บ ล็อก หรือข้อความตอบกลับของ API · ระยะ D5 ต้องรันชุดทดสอบกับเว็บที่เปิด `BUG_MODE=1` **ก่อน** เปิดอ่านไฟล์นี้

**กติกาที่เลือก:** 3 ข้อ (**R2 · R3 · G3**) จากกลุ่มที่โจทย์อนุญาต (R1–R4 และ G3–G6) · ทุกข้อผิด **ที่ค่าขอบ** พอดี · ควบคุมด้วยตัวแปร `BUG_MODE=1` ที่อ่านในไฟล์เดียว `web/lib/rules.ts` · เมื่อ `BUG_MODE=0` หรือไม่ตั้งค่า ระบบทำงานถูกต้องทั้งหมด

---

## ตารางสรุป 3 บั๊ก

| # | กติกา | ค่าคงที่ใน `rules.ts` | ถูกต้อง (`BUG_MODE=0`) | ผิด (`BUG_MODE=1`) | ค่าขอบที่ผิดและไฟล์ตัวอย่าง | จุดที่ยังถูก | TC / ชุดตรวจที่จับได้ |
|---|---|---|---|---|---|---|---|
| **BUG-01** | **R2** หน้ากาก (เส้น NM = 2) | `MASK_ALERT_MIN` | `NM ≥ 2` → `ALERT` · `NM = 1` → `WARN` | เส้น `ALERT` เลื่อนเป็น `NM ≥ 3` (`2 + MODE`) ทำให้ `NM = 2` ได้ `WARN` | `p5_nh0_nm2_nv0.jpg` ควรได้ `ALERT` แต่ได้ **`WARN`** | `nm0` → `OK` · `nm1` → `WARN` · `nm3` → `ALERT` | `TC-R2-3` · ผู้สอน **V3** |
| **BUG-02** | **R3** เสื้อสะท้อนแสง (เส้น 50%) | `VEST_WARN_MAX_PCT` + ตัวเปรียบเทียบ | `NV × 100 ≤ 50 × P` → `WARN` (50% พอดียังเตือน) | ใช้ `<` แทน `≤`: `NV × 100 < 50 × P` → `WARN` ทำให้ 50% พอดีกลายเป็น `ALERT` | `p4_nh0_nm0_nv2.jpg` (50%) ควรได้ `WARN` แต่ได้ **`ALERT`** | `nv1` (25%) → `WARN` · `nv3` (75%) → `ALERT` | `TC-R3-2` · ผู้สอน **V4** |
| **BUG-03** | **G3** ชุดด่วน (เส้น 5 รายการ) | `MAX_URGENT_BATCH` | ชุดด่วน 1–5 รับ · 6 ปฏิเสธทั้งชุด | เพดานเป็น `5 + MODE` = 6 ทำให้ชุดด่วน 6 รายการถูกรับ | ติ๊ก `submit-urgent` ส่ง 6 ไฟล์ (`p3_nh0_nm0_nv0_u1..u6.jpg`) ควรได้ `submit-error` แต่ระบบ **รับเข้าคิว 6 แถว** (`201`) | 5 → รับ · 7 → ปฏิเสธ | `TC-G3-3` · ผู้สอน **V8** |

---

## รูปแบบในโค้ด `web/lib/rules.ts` (ที่เดียว)

```ts
const MODE: 0 | 1 = process.env.BUG_MODE?.trim() === '1' ? 1 : 0;

// BUG-01 (R2 เส้น NM = 2): ปกติ 2 · BUG_MODE=1 -> 3
export const MASK_ALERT_MIN = 2;
const maskAlertMin = MASK_ALERT_MIN + MODE;

// BUG-02 (R3 เส้น 50%): ปกติ NV*100 <= 50*P เป็น WARN · BUG_MODE=1 -> NV*100 < 50*P
export const VEST_WARN_MAX_PCT = 50;
const vestIsWarn = (nv: number, p: number) =>
  MODE ? nv * 100 < VEST_WARN_MAX_PCT * p : nv * 100 <= VEST_WARN_MAX_PCT * p;

// BUG-03 (G3 เส้น 5 รายการ): ปกติ <= 5 · BUG_MODE=1 -> <= 6
export const MAX_URGENT_BATCH = 5;
export const maxUrgentBatch = MAX_URGENT_BATCH + MODE;
```

- `POST /api/submit` เรียก `maxUrgentBatch` จาก `rules.ts` · ฝั่งหน้าเว็บไม่ฮาร์ดโค้ดเพดาน (ให้ API ตัดสิน) เพื่อให้บั๊กเห็นผ่าน UI จริงตอนรัน Playwright
- Dispatcher และ `evaluateStatus()` ใช้ `maskAlertMin` และ `vestIsWarn` · ไม่มีบั๊กใดกระทบ G4 · G5 · G6 · R1 · R4

## ตรวจความสอดคล้องกับ V17 และ D5

1. ทั้ง 3 บั๊กอยู่ในกลุ่มที่อนุญาต: **R2** · **R3** · **G3**
2. ทุกบั๊กผิดเฉพาะจุดเดียวที่ค่าขอบ (off-by-one หรือ `<` แทน `≤`) · รายการปกติ (`gate.jpg` → `OK`) ยังผ่าน V1 · ค่าขอบอีก 2 จุดของแต่ละเส้นยังถูก
3. เมื่อเปิด `BUG_MODE=1` ชุดทดสอบของผู้สอนไม่ผ่าน 3 กติกา: **V3 (R2)** · **V4 (R3)** · **V8 (G3)** ≥ 3 ตามเกณฑ์ V17
4. วิธีเปิด: แก้ `.env` เป็น `BUG_MODE=1` แล้ว `docker compose up -d --build web` · ปิดด้วย `BUG_MODE=0`
