# D03 ความคืบหน้า
- อ่านครบ: CHARTERS, EXPLORATION, REQUIREMENTS, TEST-DATA, DESIGN §4/§6/§7/§8, PROBLEM §9, HOMEWORK D2
- ข้อเท็จจริงที่ใช้: field submit = files[] หรือ files · body override {status,reason} · home: staff→/submit reviewer→/results admin→/telemetry · result-row มี data-id · /submit มี submit-success · nginx 8080 ไม่ expose ออก host · logs/nginx_access.log อ่านได้
- G10 ข้อมูลผ่านแอป: 62 OK+7 WARN → 89.9 · 9/10 → 90.0 · 64 OK+7 WARN → 90.1 · 89.95 ต้อง seed SQL 1799/2000
- TEST-DATA เขียน `คนยืนไกลมากๆ` = 11 แต่จริง 12 code point → ใช้ `คนยืนไกลมาก` (11)
- สถานะ: กำลังเขียน hw/test/TEST-PLAN.md
- เสร็จแล้ว: hw/test/TEST-PLAN.md · 64 TC (P1 56 · P2 8) · 18 ข้อขั้นต่ำครบ · FR 15/15 · BR 16/16 · Exit X-1..X-8 · ตรวจ ref TC ทุกตัวมีนิยาม
