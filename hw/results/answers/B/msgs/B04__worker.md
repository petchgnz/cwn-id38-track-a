# ความเห็นรอบ 1 จาก ayolo5

APPROVED

ตรวจสอบไฟล์ [rules.ts](file:///workspace/plans/sitegate/app/web/lib/rules.ts), [auth.ts](file:///workspace/plans/sitegate/app/web/lib/auth.ts), [access.ts](file:///workspace/plans/sitegate/app/web/lib/access.ts), [report.ts](file:///workspace/plans/sitegate/app/web/lib/report.ts) และชุดทดสอบ ([rules.test.ts](file:///workspace/plans/sitegate/app/web/tests/rules.test.ts), [access.test.ts](file:///workspace/plans/sitegate/app/web/tests/access.test.ts), [auth.test.ts](file:///workspace/plans/sitegate/app/web/tests/auth.test.ts), [report.test.ts](file:///workspace/plans/sitegate/app/web/tests/report.test.ts)) แล้ว ผ่านครบทุกเกณฑ์:
- กติกา R1–R4, G1–G12 รวมศูนย์อยู่ที่ `web/lib/rules.ts` ใช้เลขจำนวนเต็มเทียบค่าขอบร้อยละ (R3, G9/G10), นับ code point หลัง trim (G8) และห้ามแก้ผลรายการ `ERROR`/ยังไม่จบ, สูตร `Retry-After` (G6) ตรงสเปก
- `BUG_MODE=1` กระทบเฉพาะค่าขอบ 3 ข้อ (R2 `NM=2`, R3 `50%`, G3 ชุดด่วน 6 ภาพ) ตาม `BUGS-SECRET.md` และไม่มีคอมเมนต์หรือชื่อตัวแปรใบ้บั๊ก
- `auth.ts` รองรับทั้ง `scrypt$` และ bcrypt (`$2a$/$2b$/$2y$`) ของ `pgcrypto` ที่ตรงกับ `web/db/schema.sql`
- รัน `npm test` (vitest) ผ่าน 101/101 ข้อ (4 ไฟล์) ครอบคลุมค่าขอบใน `TEST-DATA.md` และ `npm run typecheck` (`tsc --noEmit`) ไม่มี error
