# ความเห็นรอบ 1 จาก ayolo5

APPROVED

ตรวจสอบ [index.ts](file:///workspace/plans/sitegate/app/web/dispatcher/index.ts) เทียบกับ [DESIGN.md](file:///workspace/plans/sitegate/ref/docs/DESIGN.md), [schema.sql](file:///workspace/plans/sitegate/app/web/db/schema.sql), [rules.ts](file:///workspace/plans/sitegate/app/web/lib/rules.ts) และ [nginx.conf](file:///workspace/plans/sitegate/app/nginx/nginx.conf) แล้วผ่านครบทุกเกณฑ์:

- **G4 & `FOR UPDATE SKIP LOCKED`**: ล็อก `dispatcher_state (id = 1) FOR UPDATE` เพื่อจัดลำดับข้าม worker, เลือกกลุ่มด้วย `pickGroup`/`nextConsecutiveUrgent` จาก [rules.ts](file:///workspace/plans/sitegate/app/web/lib/rules.ts), หยิบด้วย `ORDER BY created_at, enqueue_order FOR UPDATE SKIP LOCKED LIMIT 1`, และตั้ง `seq` เฉพาะการหยิบครั้งแรกเท่านั้น (รวมถึงกู้คืนรายการ `PROCESSING` ที่ค้างเกิน 3 นาทีโดยคง `seq` และ `attempts` เดิม)
- **G5 & API Contract**: ส่ง `POST /v1/detect` ผ่าน `AI_BASE_URL` พร้อม `Authorization: Bearer` และ `X-Attempt`, timeout 60 วินาทีครอบคลุมทั้งการอ่าน body, อัปเดต `attempts` ก่อนส่งซ้ำทุกครั้ง, ลองซ้ำสูงสุด 3 ครั้ง (เว้น 200 ms) แล้วตั้ง `status`/`original_status = 'ERROR'`
- **ผลตรวจ & `upstream_stats`**: บันทึก `x_request_id`, `x_upstream`, `answer`, `raw`, `detections`, ประเมินสถานะด้วย `evaluateStatus()` (write-once `original_status`) และแยกค่า `X-Upstream` ที่มีจุลภาคด้วย `splitUpstreams()` เพื่ออัปเดต `response_count`, `last_response_at`, `last_ok_at`, `last_fail_at` ต่อ upstream ถูกต้อง
- **Control & Concurrency**: หยุด/เปิดได้ผ่าน `dispatcher_state.paused`, รันแบบ worker pool (`DISPATCH_CONCURRENCY` ค่าตั้งต้น 6 ตาม `DESIGN.md`/compose และปรับผ่าน env ได้ถึง 32), และผ่าน `tsc --noEmit` กับ unit test ทั้งหมด (101/101)
