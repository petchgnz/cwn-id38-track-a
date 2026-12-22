# รอบ 1 จาก yolo2

เขียน/ตรวจ `web/lib/rules.ts` แล้ว พร้อม `web/lib/auth.ts`, `web/lib/access.ts`, `web/lib/report.ts` และ `web/tests/rules.test.ts` ผ่านเกณฑ์เสร็จครบ: vitest ผ่าน 101/101 ข้อ (4 ไฟล์), `tsc --noEmit` ไม่มี error, `BUG_MODE=1` ทำให้ผิดแค่ R2/R3/G3 ตาม BUGS-SECRET.md และไม่มีคอมเมนต์หรือชื่อตัวแปรที่ใบ้บั๊ก
รอบนี้ไม่ได้แก้ไฟล์ เพราะงานที่แก้ตาม review รอบ 1 (ล็อกอินด้วย bcrypt และห้ามแก้ผลรายการ `ERROR`) ครบอยู่แล้ว ส่วนการล็อกอินกับ `crypt()` ของ PostgreSQL จริงยังไม่ได้ทดสอบ เพราะ test ใช้ฐานข้อมูลจำลอง
