# E2E · ขั้น C1 (โหมด GPU) · `hw-38a-6aagwb`

- **เวลา:** 2026-12-21 22:33:12 UTC · phase `serve` · Vast.ai instance `67196424` (2× RTX 3090)
- **เส้นทาง:** เว็บบนเครื่องเรา (`AI_MODE=gpu`, `AI_BASE_URL=http://host.docker.internal:18080`) → SSH tunnel → NGINX `:8080` (c3: 2 GPU × 4 process) → `serve.py`
- **รายการที่ส่ง:** 10 รายการแรกของ `ORDER` (ไอดีของชุดวัดผลลับเรียงตาม `sha256("6aagwb3d9ukn:<id>")`) ส่งเป็นชุดปกติ 1 ชุดโดย `staff1`
- **ภาพ:** [`evidence/gif/gpu-e2e.gif`](../../../evidence/gif/gpu-e2e.gif) · เห็น `build-stamp` (ป้ายเครื่อง · `AI_MODE=gpu` · commit · instance id · เวลา UTC) และหน้า `/telemetry` ที่ upstream ทั้ง 8 ตัวของ 2 กลุ่ม GPU เป็น `up`
- **ตรวจกับล็อก:** `request_id` ทั้ง 10 รายการพบใน `results/serving/nginx_access.log` รายการละ 1 บรรทัด (`grep -c "^<request_id>|"` = 1 ทุกตัว)

| ลำดับ ORDER | ไฟล์ | สถานะ | upstream | request_id |
|---|---|---|---|---|
| 1 | `af093afe.jpg` | `INVALID` | `127.0.0.1:8103` | `2820a227f91d99a3723207d63d18a375` |
| 2 | `c8776659.jpg` | `INVALID` | `127.0.0.1:8202` | `59191898e1a7b6a3908fa8ae0221de59` |
| 3 | `b26feb38.jpg` | `OK` | `127.0.0.1:8104` | `0140f98b72400a18c9911c1f130185ef` |
| 4 | `d4e25c74.jpg` | `ALERT` | `127.0.0.1:8204` | `cb8908b846c10dbe043d6d83689edb72` |
| 5 | `d23923aa.jpg` | `INVALID` | `127.0.0.1:8203` | `238ee3390b8dbe5736536a3f2869fd4a` |
| 6 | `fe046639.jpg` | `INVALID` | `127.0.0.1:8202` | `8a72697a772dfd485c9c9e35c5a02ef8` |
| 7 | `87e7b037.jpg` | `ALERT` | `127.0.0.1:8101` | `211ae2e40707b042d2e4e71d49cd5fd3` |
| 8 | `bc613a54.jpg` | `INVALID` | `127.0.0.1:8201` | `00325f46124fb2f89837ec817b39165d` |
| 9 | `dfba7327.jpg` | `ALERT` | `127.0.0.1:8103` | `59a7e1af38f3bf79df6ecdd1ac703cbd` |
| 10 | `9f631a82.jpg` | `INVALID` | `127.0.0.1:8102` | `917abd252ce2bcf42ea3c4af311cf39c` |

หมายเหตุ: รอบแรก (22:49 เวลาไทย) ภาพไม่เห็น `build-stamp` เพราะอยู่ใต้ขอบจอ จึงแก้ให้ติดมุมล่างของจอ แล้วส่ง 10 รายการเดิมซ้ำหลังช่วง `failover` (phase กลับเป็น `serve` ชั่วคราว) ตารางนี้เป็นรอบที่สอง · request_id ของรอบแรกก็อยู่ใน `nginx_access.log` เช่นกัน
