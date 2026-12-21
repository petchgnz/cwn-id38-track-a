# System Design Document · SiteGate (โจทย์ 7 · แทร็ก A)

**ระบบ:** SiteGate — ตรวจอุปกรณ์ความปลอดภัย 3 อย่าง (หมวก · หน้ากาก · เสื้อสะท้อนแสง) จากภาพคนงานหน้าประตูไซต์  
**แทร็ก:** A · YOLO11s Fine-tune · FastAPI Micro-batching · NGINX `least_conn` + Passive Failover  
**เลขผู้สอบ:** 38 · **Nonce:** `6aagwb3d9ukn` · **SEED:** `2880341677` · **ป้ายเครื่อง (`STUDENT_TAG`):** `hw-38a-6aagwb`  
**อ้างอิง:** [REQUIREMENTS.md](REQUIREMENTS.md) · [USER-STORIES.md](USER-STORIES.md) · [TEST-DATA.md](TEST-DATA.md) · ไฟล์โจทย์ `problems/07_sitegate.md` · โจทย์กลาง `README.md`

---

## 1. สถาปัตยกรรมระบบ (Architecture · Mermaid 1/4)

ระบบมี 2 ฝั่งคุยกันด้วย HTTP โดยตรง **ไม่มี message broker**

1. **เครื่องเรา** (`hw/app/docker-compose.yml`): เว็บ Next.js พอร์ต `3430` (มี Dispatcher ทำงานใน process เดียวกัน) · PostgreSQL 16 (ข้อมูลหลัก + Outbox) · ชุดโหมดจำลอง `nginx` + `mock-ai-0` + `mock-ai-1`
2. **เครื่องที่เช่า** (Vast.ai 1 โหนด × 2 GPU รุ่นเดียวกัน VRAM ≥ 24 GB, label `hw-38a-6aagwb`, `AI_MODE=gpu`): NGINX พอร์ต `8080` (พอร์ตเดียวที่เปิดออกอินเทอร์เน็ต) → FastAPI micro-batching 8 process: GPU 0 `127.0.0.1:8101–8104` (`CUDA_VISIBLE_DEVICES=0`) · GPU 1 `127.0.0.1:8201–8204` (`CUDA_VISIBLE_DEVICES=1`)

```mermaid
flowchart LR
    U["Browser or Playwright"] -->|"HTTP 3430"| WEB["Next.js Web 3430 + rules.ts"]

    subgraph LOCAL["Local machine - docker compose"]
        WEB <-->|"SQL"| DB[("PostgreSQL 16 - Outbox + Audit")]
        WEB -->|"save upload"| VOL["Volume /data/uploads"]
        DISP["Dispatcher - G4 4 to 1, G5 retry"] <-->|"FOR UPDATE SKIP LOCKED"| DB
        DISP -->|"read image"| VOL
        MNGX["nginx container 8080 - least_conn + failover"]
        M0["mock-ai-0 port 8101"]
        M1["mock-ai-1 port 8201"]
        MNGX --> M0
        MNGX --> M1
        MNGX -->|"log_format hw"| MLOG["hw/app/logs/nginx_access.log"]
    end

    subgraph GPU["Rented node hw-38a-6aagwb - 2 GPU"]
        NGX["NGINX 8080 - least_conn + failover + API key"]
        G0["GPU 0 FastAPI 8101-8104"]
        G1["GPU 1 FastAPI 8201-8204"]
        NGX --> G0
        NGX --> G1
        NGX -->|"log_format hw"| GLOG["results/serving/nginx_access.log"]
    end

    DISP -->|"AI_MODE=mock, HTTP + Bearer"| MNGX
    DISP -->|"AI_MODE=gpu, HTTP + Bearer"| NGX
```

**หลักการออกแบบ**
- เครื่องที่เช่าเรียกกลับมาหาเครื่องเราไม่ได้ → **Dispatcher เป็นฝ่ายเรียก NGINX เสมอ** (ดึงจาก Outbox แล้วส่ง HTTP ออกไป)
- **กติกา R1–R4 และ G7 คิดที่เว็บ** (`web/lib/rules.ts` ที่เดียว) ฝั่ง GPU/mock ส่งกลับเฉพาะผลของโมเดล (`raw` + `answer`) · โค้ดกติกาชุดเดียวกันทั้ง 2 โหมด
- เปลี่ยนโหมดด้วย `.env`: `AI_MODE=mock` → `AI_BASE_URL=http://nginx:8080` · `AI_MODE=gpu` → `AI_BASE_URL=http://<VAST_IP>:<PORT ที่ map กับ 8080>`

---

## 2. แบบจำลองข้อมูล (ER Diagram · Mermaid 2/4)

```mermaid
erDiagram
    UNITS |o--o{ USERS : assigns
    UNITS ||--o{ BATCHES : owns
    UNITS ||--o{ ITEMS : belongs_to
    USERS ||--o{ SESSIONS : holds
    USERS ||--o{ BATCHES : submits
    USERS ||--o{ OVERRIDES : performs
    BATCHES ||--|{ ITEMS : contains
    ITEMS ||--o{ DETECTIONS : produces
    ITEMS ||--o{ OVERRIDES : audited_by
    ITEMS ||--o{ ATTEMPTS : tried_by

    UNITS {
        text code PK
        text name
    }
    USERS {
        int id PK
        text username UK
        text password_hash
        text role
        text unit_code FK
    }
    SESSIONS {
        text token_hash PK
        int user_id FK
        timestamptz expires_at
    }
    BATCHES {
        uuid id PK
        text unit_code FK
        int submitted_by FK
        boolean urgent
        int item_count
        timestamptz created_at
    }
    ITEMS {
        uuid id PK
        uuid batch_id FK
        text unit_code FK
        date submit_date
        text original_filename
        text mime_type
        bigint size_bytes
        text storage_path
        boolean urgent
        text status
        text original_status
        bigint enqueue_order UK
        int seq
        int attempts
        int p
        int nh
        int nm
        int nv
        text model
        numeric conf_threshold
        text x_upstream
        text x_request_id
        text last_error
        timestamptz created_at
        timestamptz picked_at
        timestamptz finished_at
    }
    DETECTIONS {
        bigint id PK
        uuid item_id FK
        text cls
        numeric conf
        int x1
        int y1
        int x2
        int y2
    }
    ATTEMPTS {
        bigint id PK
        uuid item_id FK
        int attempt_no
        int http_status
        text x_upstream
        text x_request_id
        int latency_ms
        text error
        timestamptz sent_at
    }
    OVERRIDES {
        bigint id PK
        uuid item_id FK
        int edited_by FK
        text status_before
        text status_after
        text reason
        timestamptz edited_at
    }
    DISPATCHER_STATE {
        int id PK
        boolean paused
        int consecutive_urgent
        int next_seq
        timestamptz heartbeat_at
    }
    UPSTREAM_STATS {
        text upstream PK
        int response_count
        timestamptz last_response_at
        timestamptz last_ok_at
        timestamptz last_fail_at
    }
```

**ดัชนีและข้อบังคับ**
- `items_outbox_idx ON items (urgent, created_at, enqueue_order) WHERE status = 'QUEUED'` — หยิบรายการเก่าสุดของแต่ละกลุ่มได้เร็ว
- `items_pending_normal_idx ON items (status) WHERE urgent = false AND status IN ('QUEUED','PROCESSING')` — นับ `P_queue` ของ G6 และ `telemetry-pending`
- `items_unit_date_idx ON items (unit_code, submit_date, status)` — รายงานรายวัน G9–G11
- `items_created_desc_idx ON items (created_at DESC, enqueue_order DESC)` — `/results` รายการใหม่อยู่บน
- `CHECK (status IN ('QUEUED','PROCESSING','OK','WARN','ALERT','INVALID','ERROR'))` · `CHECK (attempts BETWEEN 0 AND 3)`
- `items.submit_date = (now() AT TIME ZONE 'Asia/Bangkok')::date` เมื่อ INSERT (G9)
- `items.original_status` เขียนครั้งเดียวเมื่อได้สถานะสุดท้ายครั้งแรก ไม่ถูกเขียนทับเมื่อแก้ผล · `overrides` เป็น append-only (G8)
- `dispatcher_state` มีแถวเดียว `id = 1`

---

## 3. ลำดับการทำงาน (Sequence Diagram · Mermaid 3/4)

```mermaid
sequenceDiagram
    actor S as Shift lead staff1 or staff2
    participant W as Next.js Web 3430
    participant DB as PostgreSQL Outbox
    participant D as Dispatcher
    participant N as NGINX 8080 least_conn
    participant G as Upstream GPU or mock-ai
    actor R as Safety manager reviewer1

    S->>W: 1 POST /api/submit with files and urgent flag
    W->>W: 2 Check G1 batch size, G2 type and size, G3 urgent size
    W->>DB: 3 Advisory lock then count P_queue for G6 if normal batch
    alt Rule broken
        W-->>S: 400 or 429 with Retry-After, zero rows saved
    else Batch accepted
        W->>DB: 4 INSERT batch and items as QUEUED
        W-->>S: 201 Created
    end

    loop While dispatcher not paused
        D->>DB: 5 Claim next item by G4 using FOR UPDATE SKIP LOCKED
        Note over D,DB: First claim sets seq, PROCESSING and attempts 1
        loop Until success or attempts reach 3
            D->>N: 6 POST /v1/detect with Bearer key and X-Attempt
            N->>G: 7 least_conn forward, next upstream on error or timeout
            alt HTTP 200 within 60 s
                G-->>N: raw boxes and answer P NH NM NV
                N-->>D: 200 plus X-Request-Id and X-Upstream
                D->>D: 8 rules.ts evaluates R1 to R4 then G7
                D->>DB: 9 Save status, original_status, counts, detections
            else Non 200 or timeout
                N-->>D: 5xx or timeout
                D->>DB: 10 Log attempt, retry if attempts below 3 else ERROR
            end
        end
    end

    S->>W: 11 GET /results for own unit
    R->>W: 12 POST /api/items/id/override with reason
    W->>DB: 13 INSERT overrides and UPDATE status, keep original_status
    R->>W: 14 GET /report and /api/report/csv
```

---

## 4. แผนภาพสถานะของรายการ (State Diagram · Mermaid 4/4)

```mermaid
stateDiagram-v2
    [*] --> QUEUED : batch passes G1 G2 G3 G6
    QUEUED --> PROCESSING : claimed by G4, seq assigned, attempts 1
    PROCESSING --> PROCESSING : send failed and attempts below 3, retry
    PROCESSING --> ERROR : third send failed G5
    PROCESSING --> INVALID : P is 0 or P at least 16 R4
    PROCESSING --> ALERT : NH at least 1 or NM at least 2 or NV over half of P
    PROCESSING --> WARN : NM is 1 or NV at most half of P, no ALERT
    PROCESSING --> OK : no rule matched
    OK --> WARN : reviewer override G8
    OK --> ALERT : reviewer override G8
    OK --> INVALID : reviewer override G8
    WARN --> OK : reviewer override G8
    WARN --> ALERT : reviewer override G8
    WARN --> INVALID : reviewer override G8
    ALERT --> OK : reviewer override G8
    ALERT --> WARN : reviewer override G8
    ALERT --> INVALID : reviewer override G8
    INVALID --> OK : reviewer override G8
    INVALID --> WARN : reviewer override G8
    INVALID --> ALERT : reviewer override G8
    ERROR --> [*] : final, staff may resubmit as new item
```

- `QUEUED` · `PROCESSING` เป็นสถานะระหว่างทาง · `OK` · `WARN` · `ALERT` · `INVALID` · `ERROR` เป็นสถานะสุดท้าย
- การแก้ผลไม่เปลี่ยน `original_status` · ตัวเลือกใน `override-status` คือ `OK` · `WARN` · `ALERT` · `INVALID` (ไม่แก้รายการ `ERROR` · ไม่แก้รายการที่ยังไม่ได้สถานะสุดท้าย)

---

## 5. API Contract · Dispatcher ↔ NGINX ↔ Upstream

ใช้สัญญาเดียวกันทั้ง **โหมด GPU** และ **โหมดจำลอง** (mock-ai ทำตามสัญญานี้ทุกข้อ)

### 5.1 Endpoints

| Method และ Path | ผู้ตอบ | Auth | ผล |
|---|---|---|---|
| `POST /v1/detect` | NGINX → upstream (`least_conn`) | `Authorization: Bearer <AI_API_KEY>` | ตรวจภาพ 1 ภาพ คืน `raw` + `answer` |
| `GET /health` | upstream (`8101–8104`, `8201–8204` หรือ `mock-ai-0/1`) | ไม่ต้อง | `200 {"status":"ok"}` |

### 5.2 Request · `POST http://<AI_BASE_URL>/v1/detect`

| ส่วน | ค่า |
|---|---|
| `Authorization` | `Bearer <AI_API_KEY>` — NGINX ตรวจค่า ไม่มีหรือไม่ตรง → `401` (ไม่ส่งต่อ upstream) |
| `X-Attempt` | `1` · `2` · `3` = เลขครั้งที่ส่งของรายการนี้ (เท่ากับ `items.attempts` ขณะส่ง) — mock ใช้ตัดสิน `fail2` |
| `Content-Type` | `application/json` |
| Body | `{"image_b64": "<base64 ของไฟล์ภาพ>", "filename": "<ชื่อไฟล์เดิม เช่น p5_nh1_nm0_nv0.jpg>", "model": "trained"}` · `model` เป็น `"trained"` หรือ `"baseline"` (เว็บส่ง `"trained"` เสมอ · `"baseline"` ใช้ในสคริปต์วัดคุณภาพ) |
| Timeout ฝั่ง Dispatcher | 60,000 ms นับจนได้ body ครบ |
| NGINX | `client_max_body_size 32m` · `proxy_read_timeout 60s` · `proxy_next_upstream error timeout non_idempotent` |

### 5.3 Response · `200 OK`

Header ที่ NGINX แนบ (`always`): `X-Request-Id` (`$request_id` 32 ตัวอักษรฐาน 16) · `X-Upstream` (`$upstream_addr` เช่น `127.0.0.1:8201`)

```json
{
  "model": "trained",
  "raw": {
    "boxes": [
      {"cls": "Person", "conf": 0.9134, "xyxy": [12, 40, 118, 296]},
      {"cls": "NO-Hardhat", "conf": 0.6120, "xyxy": [30, 40, 80, 90]},
      {"cls": "Safety Vest", "conf": 0.1530, "xyxy": [20, 120, 110, 220]}
    ],
    "conf_threshold": 0.25,
    "imgsz": 640
  },
  "answer": {"P": 1, "NH": 1, "NM": 0, "NV": 0}
}
```

- `raw.boxes` = **ทุกกรอบที่ `conf ≥ 0.10`** ของ 10 คลาสของ Dataset (`cls` เป็นชื่อคลาส) · `conf` ทศนิยม 4 ตำแหน่ง · `xyxy` พิกเซลของภาพต้นฉบับ
- `raw.conf_threshold` = ค่าเดียวที่เลือกใน `train-config.json` (0.10–0.90) ใช้ตลอด ทั้ง Baseline และโมเดลที่เทรน · `raw.imgsz = 640`
- `answer` = จำนวนกรอบที่ `conf ≥ conf_threshold` ของ `Person` → `P` · `NO-Hardhat` → `NH` · `NO-Mask` → `NM` · `NO-Safety Vest` → `NV` (จำนวนเต็ม 0–999)
- **ล้มเหลว** = HTTP ไม่ใช่ 200 · เกิน 60 วินาที · เชื่อมต่อไม่ได้ · JSON แปลงไม่ได้หรือ `answer` ไม่ครบ 4 ช่อง → นับเป็นความพยายามที่ล้มเหลวของ G5
- รหัสผิดพลาด: `400` ภาพอ่านไม่ได้ · `401` key ผิด · `413` body ใหญ่เกิน · `500` inference ล้มเหลวหรือ mock `poison`/`fail2` · `502`/`504` upstream ล้มหรือ timeout
- **สถานะ (R1–R4 · G7) ไม่อยู่ในคำตอบ** เว็บคำนวณจาก `answer` ด้วย `web/lib/rules.ts`

### 5.4 NGINX (ทั้ง 2 โหมด)

```nginx
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-38a-6aagwb';
access_log /root/hw/results/serving/nginx_access.log hw;   # โหมดจำลอง: /var/log/nginx/nginx_access.log -> hw/app/logs/nginx_access.log
error_log  /root/hw/results/serving/nginx_error.log warn;
add_header X-Request-Id $request_id always;
add_header X-Upstream   $upstream_addr always;
client_max_body_size 32m;

upstream detect_servers {
    least_conn;
    server 127.0.0.1:8101 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8102 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8103 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8104 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8201 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8202 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8203 max_fails=1 fail_timeout=10s;
    server 127.0.0.1:8204 max_fails=1 fail_timeout=10s;
    keepalive 64;
}
# location /v1/ : include api_key.conf (ไม่ commit) -> if ($http_authorization != "Bearer <AI_API_KEY>") { return 401; }
#                 proxy_pass http://detect_servers; proxy_next_upstream error timeout non_idempotent; proxy_read_timeout 60s;
```

- `nginx_c1.conf`: upstream `127.0.0.1:8101` ตัวเดียว `MAX_BATCH=1` · `nginx_c2.conf`: `127.0.0.1:8101` ตัวเดียว เปิด micro-batching (`MAX_BATCH=32` รอ 5 ms) · `nginx.conf` (แบบที่ 3): 8 upstream ตามด้านบน
- โหมดจำลอง: upstream เป็น `mock-ai-0:8101` และ `mock-ai-1:8201` (ชื่อ service ใน compose) ใช้ `least_conn` + `max_fails=1 fail_timeout=10s` + `proxy_next_upstream error timeout non_idempotent` เหมือนกัน
- ไฟล์ conf ที่ commit ห้ามมี key จริง (ใช้ `include` ไฟล์แยกหรือแทนด้วย `<AI_API_KEY>`)

---

## 6. การออกแบบ Outbox และ Dispatcher (G3 · G4 · G5 · G6)

Outbox = ตาราง `items` (`status = 'QUEUED'`) · Dispatcher = loop ใน process ของ `web` ที่มี worker พร้อมกัน 6 ตัว (`DISPATCH_CONCURRENCY=6`) · ทุก worker หยิบงานผ่านธุรกรรมเดียวกันจึงได้ลำดับ `seq` ถูกต้อง

### 6.1 G3 · ชุดด่วนไม่เกิน 5 รายการ (ที่ `POST /api/submit`)
1. ตรวจสิทธิ์: เฉพาะบทบาท `staff` (`staff1`/`staff2`) · ไซต์ของรายการ = `unit_code` ของผู้ส่ง
2. อ่าน `urgent` (`submit-urgent`) และ `n` = จำนวนไฟล์
3. `urgent = true` → ต้อง `1 ≤ n ≤ MAX_URGENT_BATCH` (= 5 จาก `rules.ts`) · `urgent = false` → `1 ≤ n ≤ 30` (G1)
4. ทุกไฟล์ตรวจ magic bytes (JPEG `FF D8 FF` · PNG `89 50 4E 47 0D 0A 1A 0A`) และ `size ≤ 5,242,880` (G2)
5. ผิดข้อใด → ตอบ `400 {"error": "..."}` ทันที ไม่เขียนฐานข้อมูลและไม่เก็บไฟล์ใด · เว็บแสดงใน `submit-error`
6. ชุดด่วนที่ผ่านข้อ 3–4 **ไม่ผ่านการตรวจ G6** และ INSERT ทุกแถวด้วย `urgent = true`

### 6.2 G6 · เพดานคิวปกติ 200 และ HTTP 429
ทำในธุรกรรมเดียวกับการ INSERT:
1. `BEGIN` · `SELECT pg_advisory_xact_lock(7006)` (กัน `staff1` กับ `staff2` ส่งพร้อมกันแล้วเกิน 200)
2. ถ้า `urgent = false`: `P_queue = SELECT count(*) FROM items WHERE urgent = false AND status IN ('QUEUED','PROCESSING')`
3. ถ้า `P_queue + n > 200`:
   - `excess = P_queue + n − 200` · `retryAfter = max(60, ceil(excess / 8) * 60)`
   - `ROLLBACK` · ตอบ **HTTP 429** header `Retry-After: <retryAfter>` body `{"error": "คิวงานปกติเต็ม", "retry_after": retryAfter}`
4. มิฉะนั้น INSERT `batches` + `items` (`QUEUED`, `attempts = 0`, `seq = NULL`, `enqueue_order = nextval(...)` ตามลำดับไฟล์) แล้ว `COMMIT` → `201`
5. ตัวอย่าง: 199 → รับ · 200 → รับ · 201 → 429 `Retry-After: 60` · 209 → 120 · 217 → 180
6. `telemetry-pending` ใช้คิวรีเดียวกับข้อ 2

### 6.3 G4 · ลำดับด่วน 4 : ปกติ 1 และ `data-seq`
`dispatcher_state (id = 1)` เก็บ `paused` · `consecutive_urgent` · `next_seq`. ธุรกรรมหยิบงาน (claim) 1 ครั้ง:
1. `SELECT * FROM dispatcher_state WHERE id = 1 FOR UPDATE` (serialize การหยิบของทุก worker)
2. `paused = true` → `COMMIT` แล้วรอ 200 ms
3. `normal_waiting = EXISTS (SELECT 1 FROM items WHERE status = 'QUEUED' AND urgent = false)`
4. เลือกกลุ่ม:
   - ถ้า `normal_waiting` **และ** `consecutive_urgent ≥ 4` → หยิบ **ปกติ** ที่เก่าที่สุด แล้วตั้ง `consecutive_urgent = 0`
   - มิฉะนั้นลองหยิบ **ด่วน** ที่เก่าที่สุด → เจอ: `consecutive_urgent += 1` · ไม่เจอ: หยิบปกติที่เก่าที่สุด ตั้ง `consecutive_urgent = 0`
   - คิวรีหยิบ: `SELECT id FROM items WHERE status = 'QUEUED' AND urgent = $1 ORDER BY created_at, enqueue_order FOR UPDATE SKIP LOCKED LIMIT 1`
5. `next_seq += 1` · `UPDATE items SET status = 'PROCESSING', seq = next_seq, attempts = 1, picked_at = now()` · `COMMIT` แล้วจึงส่ง HTTP นอกธุรกรรม
6. `seq` ให้เฉพาะการหยิบครั้งแรก รอบลองซ้ำของ G5 ไม่หยิบใหม่จึงไม่เปลี่ยน `seq` และไม่นับใน `consecutive_urgent`
7. `POST /api/test/reset` ตั้ง `next_seq = 0`, `consecutive_urgent = 0`, `paused = false` → รายการแรกได้ `data-seq = 1`
8. ตัวอย่าง V9 (ปกติ 10 · ด่วน 5 + 5): seq 1–4 ด่วน · 5 ปกติ · 6–9 ด่วน · 10 ปกติ · 11–12 ด่วน · 13–20 ปกติ → ด่วนครบ 10 ก่อนปกติรายการที่ 3

### 6.4 G5 · ลองรวมไม่เกิน 3 ครั้ง
1. worker ที่หยิบรายการเป็นผู้ส่งเองทุกครั้ง: `POST /v1/detect` + `Authorization: Bearer <AI_API_KEY>` + `X-Attempt: <attempts>` · `AbortController` timeout **60 วินาที**
2. ทุกครั้งบันทึกแถว `attempts` (เลขครั้ง · HTTP status · `X-Upstream` · `X-Request-Id` · latency · error) และอัปเดต `upstream_stats`
3. **สำเร็จ** (200 + JSON ถูก): `evaluateStatus(answer)` จาก `rules.ts` → บันทึก `status = original_status = ผล`, `p/nh/nm/nv`, `detections`, `x_upstream`, `x_request_id`, `finished_at`
4. **ล้มเหลว** และ `attempts < 3`: บันทึก `last_error` คง `PROCESSING` · `UPDATE attempts = attempts + 1` ในฐานข้อมูล **ก่อน** ส่งครั้งถัดไป (ส่ง `X-Attempt` เป็นค่าใหม่) · รอ 200 ms
5. **ล้มเหลว** และ `attempts = 3`: `status = original_status = 'ERROR'` · `finished_at = now()` · ไม่มีครั้งที่ 4 · หัวหน้ากะส่งภาพเดิมใหม่ได้เป็นรายการใหม่
6. กู้คืนหลัง restart: รายการ `PROCESSING` ที่ `picked_at` เก่ากว่า 3 นาที ถูกส่งต่อจาก `attempts` เดิม (ไม่รีเซ็ต) จึงไม่เกิน 3 ครั้ง
7. ร่วมกับ failover ของ NGINX: `proxy_next_upstream` ลองอีก upstream ภายในคำขอเดียว จึงนับเป็น 1 ความพยายามของ G5

### 6.5 `data-state` ของ `upstream-row`
- รายชื่อ upstream มาจาก `UPSTREAM_LIST` ใน `.env` (โหมดจำลอง 2 ตัว · โหมด GPU 8 ตัว) รวมกับค่าที่เคยเห็นใน `X-Upstream` (ค่าที่มีหลายที่อยู่คั่นด้วย `, ` แยกเป็นรายตัว)
- `data-count` = `response_count` ตั้งแต่ reset · `data-state = "down"` เมื่อคำขอล่าสุดที่ส่งไป upstream นั้นล้มเหลว (`last_fail_at > last_ok_at`) หรือไม่มีคำตอบใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี · มิฉะนั้น `"up"`

### 6.6 R1–R4 และ G7 ใน `web/lib/rules.ts`
```ts
export function evaluateStatus(a: {P: number; NH: number; NM: number; NV: number}): Status {
  if (a.P === 0 || a.P >= 16) return 'INVALID';                 // R4 (G7: สำคัญที่สุด)
  let s: Status = 'OK';
  if (a.NH >= 1) s = 'ALERT';                                    // R1
  if (a.NM >= 2) s = 'ALERT'; else if (a.NM === 1) s = max(s, 'WARN');   // R2
  if (a.NV >= 1) s = a.NV * 100 > 50 * a.P ? 'ALERT' : max(s, 'WARN');  // R3 (จำนวนเต็ม)
  return s;                                                      // G7: INVALID > ALERT > WARN > OK
}
```
(ค่าขอบทุกตัวเป็นค่าคงที่ที่ export จากไฟล์นี้ · `BUG_MODE` อ่านที่ไฟล์นี้ที่เดียว)

---

## 7. ข้อกำหนดของเว็บเพื่อการตรวจ (ครบ 5 ส่วน)

### ส่วนที่ 1 · การเปิดระบบ

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

- หลังคำสั่งที่ 3 จบ `GET http://127.0.0.1:3430/api/health` ต้องตอบ 200 พร้อม `{"status":"ok"}` ภายใน **600 วินาที** โดยไม่ต้องแก้ไฟล์ใด
- ค่าใน `.env.example` (โหมดจำลอง): `AI_MODE=mock` · `ENABLE_TEST_API=1` · `TEST_KEY=hw-test-key` · `BUG_MODE=0` · `MOCK_DELAY_MS=200` · `STUDENT_TAG=hw-38a-6aagwb` · และค่าที่ระบบนี้ใช้เพิ่ม `AI_BASE_URL=http://nginx:8080` · `AI_API_KEY=hw-mock-api-key` · `DISPATCH_CONCURRENCY=6` · `TZ=Asia/Bangkok` · `VAST_INSTANCE_ID=` (ว่างในโหมดจำลอง)
- service ใน `docker-compose.yml` ต้องใช้ชื่อ: `web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1` (Dispatcher อยู่ใน `web` จึงไม่มี service เกิน)
- NGINX ของโหมดจำลองใช้ `least_conn` + Failover และรูปแบบล็อก `hw` (ลงท้าย `hw-38a-6aagwb`) เขียนล็อกที่ `hw/app/logs/nginx_access.log` (mount ออกนอก container)
- ชุดขนาด 30 รายการต้องได้สถานะสุดท้ายครบภายใน **60 วินาที** (200 ms × 30 ÷ 6 worker ≈ 1–2 วินาที)
- `web` รอ `db` พร้อม (healthcheck) แล้ว migrate + seed บัญชีอัตโนมัติ

### ส่วนที่ 2 · บัญชีทดสอบ

รหัสผ่านของทุกบัญชีคือ `Hw-test-pass` (ใช้ได้เฉพาะโหมดจำลอง)

| ชื่อผู้ใช้ | บทบาท | หน่วยงาน | ในเรื่องนี้ | หน้าที่เข้าได้ |
|---|---|---|---|---|
| `staff1` | ผู้ส่งงาน | `U1` | หัวหน้ากะไซต์ 1 | `/submit` · `/results` (เฉพาะ `U1`) |
| `staff2` | ผู้ส่งงาน | `U2` | หัวหน้ากะไซต์ 2 | `/submit` · `/results` (เฉพาะ `U2`) |
| `reviewer1` | ผู้ตรวจทาน | ทุกหน่วยงาน | ผู้จัดการความปลอดภัย | `/results` (ทุกไซต์ + แก้ผล) · `/report` (+ CSV) |
| `admin1` | ผู้ดูแลระบบ | — | เจ้าหน้าที่ไอที | `/telemetry` เท่านั้น |

### ส่วนที่ 3 · ตัวประมวลผลจำลองและ API สำหรับทดสอบ

- `mock-ai-0` และ `mock-ai-1` ใช้ API contract เดียวกับฝั่ง GPU (หัวข้อ 5) · ตรวจ `Authorization` · หน่วง `MOCK_DELAY_MS` มิลลิวินาทีต่อรายการ
- ลำดับการตัดสินจาก `filename` (ตัด path และนามสกุลก่อน ไม่สนตัวพิมพ์เล็กใหญ่):
  1. มีคำว่า `poison` → HTTP 500 ทุกครั้ง
  2. มีคำว่า `fail2` → HTTP 500 เมื่อ `X-Attempt` = 1 หรือ 2 · ครั้งที่ 3 ตอบปกติ (ใช้ `X-Attempt` จึงถูกต้องแม้ NGINX สลับ container)
  3. ตรงรูปแบบ `^p(\d+)_nh(\d+)_nm(\d+)_nv(\d+)` (มีข้อความต่อท้ายได้ เช่น `p6_nh0_nm1_nv3_a.jpg`) → `answer = {P, NH, NM, NV}`
  4. ไม่ตรงรูปแบบ → ค่าตั้งต้น `p3_nh0_nm0_nv0` (`{"P": 3, "NH": 0, "NM": 0, "NV": 0}`)
- mock สร้าง `raw.boxes` ตามจำนวนใน `answer` (`conf: 0.9000`, `conf_threshold: 0.25`, `imgsz: 640`) และ `model` ตามที่ขอ
- API ทดสอบ (เปิดเมื่อ `ENABLE_TEST_API=1` · ต้องมี header `X-Test-Key: hw-test-key` ไม่ตรง → 403 · ปิดอยู่ → 404)

| API | ผล |
|---|---|
| `POST /api/test/reset` | ล้างรายการ ผล และรายงานทั้งหมด (`items`, `batches`, `detections`, `attempts`, `overrides`, `upstream_stats`, ไฟล์อัปโหลด) คงบัญชีผู้ใช้ · ตั้ง Dispatcher เป็นทำงาน · ตั้งเลข `data-seq` กลับเป็น 0 → `200 {"ok": true}` |
| `POST /api/test/dispatcher` body `{"paused": true}` หรือ `{"paused": false}` | หยุดหรือเปิด Dispatcher (ใช้ทดสอบ G4 และ G6: หยุด → ส่งชุด → เปิด) → `200 {"paused": ...}` |

### ส่วนที่ 4 · หน้าเว็บและ data-testid

| หน้า | เส้นทาง | `data-testid` ที่ต้องมี |
|---|---|---|
| เข้าสู่ระบบ | `/login` | `login-username` · `login-password` · `login-submit` · `login-error` |
| ส่งงาน | `/submit` | `submit-files` (`<input type="file" multiple accept="image/jpeg,image/png">`) · `submit-urgent` (checkbox) · `submit-send` · `submit-error` |
| ผล | `/results` | `result-row` (1 แถวต่อ 1 รายการ) · ในแถวมีปุ่ม `override-open` (เห็นเฉพาะ `reviewer1`) |
| แก้ผล | กล่องโต้ตอบ | `override-status` (select) · `override-reason` · `override-submit` · `override-error` |
| รายงานรายวัน | `/report` | `report-date` (input type=date) · `report-row` (1 แถวต่อ 1 หน่วยงาน) · `report-export-csv` |
| สถานะระบบ | `/telemetry` | `telemetry-pending` (จำนวนรายการปกติที่ `QUEUED` + `PROCESSING`) · `upstream-row` (1 แถวต่อ 1 upstream) |
| ทุกหน้า | — | `build-stamp` ท้ายหน้า แสดง `STUDENT_TAG` · `AI_MODE` · รหัส commit แบบสั้น · เวลา UTC ของเซิร์ฟเวอร์ (โหมด GPU แสดง instance id ของ Vast.ai ด้วย) |

| องค์ประกอบ | แอตทริบิวต์ที่ต้องมี |
|---|---|
| `result-row` | `data-item` (ชื่อไฟล์) · `data-unit` · `data-urgent` (`true`/`false`) · `data-status` · `data-original-status` · `data-seq` (เลขลำดับที่ Dispatcher หยิบครั้งแรก เริ่มที่ 1 เพิ่มทีละ 1 ทั้งระบบ · ว่างเมื่อยังไม่ถูกหยิบ) · `data-attempts` (0–3) · `data-upstream` · `data-request-id` |
| `report-row` | `data-unit` · `data-ok-rate` (เช่น `90.0` หรือ `NA`) · `data-alert` (`red`/`none`) · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` |
| `upstream-row` | `data-upstream` (ค่าเดียวกับ `X-Upstream`) · `data-state` (`up` หรือ `down`: `down` เมื่อคำขอล่าสุดที่ส่งไป upstream นี้ล้มเหลว หรือไม่มีคำตอบจาก upstream นี้ใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี) · `data-count` (จำนวนคำตอบที่ได้จาก upstream นี้ตั้งแต่ reset) |

- หน้า `/results` แสดงทุกรายการที่ผู้ใช้มีสิทธิ์เห็นในหน้าเดียว **ไม่แบ่งหน้า** (อย่างน้อย 300 แถว) รายการใหม่อยู่บน · รีเฟรชข้อมูลทุก 1 วินาที
- หน้า `/report` เปิดมาเป็นวันนี้ตามเวลา Asia/Bangkok · `total` คือจำนวนรายการที่ได้สถานะสุดท้ายแล้ว (`OK` + `WARN` + `ALERT` + `INVALID` + `ERROR`)
- คำขอที่ถูกปฏิเสธต้องแสดงข้อความใน `submit-error` หรือ `override-error` และ **ไม่บันทึกรายการใดในชุดนั้น** · การปฏิเสธตาม G6 ต้องตอบ HTTP 429 พร้อม `Retry-After` ที่ API ส่งชุด
- ผู้ใช้ที่ไม่มีสิทธิ์เข้าหน้าใด ต้องถูกพากลับ `/login` หรือได้รหัส 403

### ส่วนที่ 5 · สิ่งที่ชุดทดสอบของผู้สอนตรวจ (หมวด V · 22 คะแนน · K14) และกลไกที่รองรับ

| รหัส | ทดสอบอะไร | กติกา | คะแนน | กลไกในระบบนี้ |
|---|---|---|---|---|
| V1 | เปิดระบบได้ · `/api/health` · ล็อกอินครบ 4 บัญชี · รหัสผิดเข้าไม่ได้ · รายการปกติได้ `OK` | — | 1 | compose + healthcheck + seed · `gate.jpg` → ค่าตั้งต้น `p3_nh0_nm0_nv0` → `OK` |
| V2 · V3 · V4 · V5 | กติกาเฉพาะของโจทย์ที่ค่าขอบ 3 จุดตามตารางในไฟล์โจทย์ | R1 · R2 · R3 · R4 | ข้อละ 2 | `evaluateStatus()` ใน `rules.ts` · R3 เทียบจำนวนเต็ม |
| V6 | รายการที่เข้าหลายเงื่อนไขได้สถานะตามลำดับ | G7 | 1 | R4 คืน `INVALID` ก่อน แล้วเลือกสถานะสูงสุด |
| V7 | ขนาดชุด 30 และ 31 · ขนาดรายการพอดีขีดจำกัดและเกิน | G1 · G2 | 1 | ตรวจทั้งชุดก่อน INSERT (6.1) |
| V8 | ชุดด่วน 5 รายการรับ · 6 รายการปฏิเสธ · `data-urgent` ถูก | G3 | 1 | `MAX_URGENT_BATCH = 5` (6.1) |
| V9 | หยุด Dispatcher → ส่งปกติ 10 และด่วน 5 + 5 → เปิด → ตรวจ `data-seq` ว่าไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ และด่วนทุกรายการถูกหยิบก่อนปกติรายการที่ 3 | G4 | 1 | `dispatcher_state` + claim transaction (6.3) |
| V10 | `fail2` ได้ผลปกติ `data-attempts` = 3 · `poison` ได้ `ERROR` `data-attempts` = 3 · รายการอื่นในชุดได้ผลครบ | G5 | 1 | `X-Attempt` + retry loop (6.4) |
| V11 | หยุด Dispatcher → ค้าง 200 รับ · รายการที่ 201 ได้ 429 + `Retry-After: 60` · ชุดด่วนยังรับ | G6 | 1 | advisory lock + สูตร `Retry-After` (6.2) |
| V12 | การแก้ผล: สิทธิ์ · เหตุผล 9 · 10 · 11 ตัวอักษร · สถานะเดิมยังอยู่ | G8 | 1 | `[...reason.trim()].length >= 10` + `original_status` ไม่ถูกเขียนทับ |
| V13 | อัตราปกติและสีแดงที่ค่าขอบ 3 จุด · ไม่นับ `INVALID` · เปลี่ยนตามการแก้ผล (1) · ไฟล์ CSV คอลัมน์ถูกและตัวเลขตรงกับ `report-row` (1) | G9 · G10 · G11 | 2 | `rate10 < 900` · รายงานและ CSV ใช้ฟังก์ชันเดียว `lib/report.ts` |
| V14 | `staff2` ไม่เห็นรายการของ `U1` · `admin1` ส่งงานและแก้ผลไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ | G12 | 1 | `lib/access.ts` ใน middleware + ทุก API route |
| V15 | ส่ง 30 รายการ → `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ และ `nginx_access.log` มี upstream 2 ที่อยู่ | — | 1 | `least_conn` + 6 worker พร้อมกัน + `upstream_stats` |
| V16 | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 รายการ → ได้สถานะสุดท้ายที่ไม่ใช่ `ERROR` ครบ 20 | — | 1 | `proxy_next_upstream error timeout non_idempotent` + `max_fails=1 fail_timeout=10s` + G5 |
| V17 | เปิดเว็บด้วย `BUG_MODE=1` แล้วชุดทดสอบของผู้สอนไม่ผ่านอย่างน้อย 3 กติกา (ในกลุ่ม R1–R4 และ G3–G6) | — | 1 | บั๊ก R2 · R3 · G3 ตาม `BUGS-SECRET.md` |

V2–V5: ถูกครบ 3 จุดได้ 2 · ผิด 1 จุดได้ 1 · ผิดตั้งแต่ 2 จุดได้ 0 · V13: ได้ส่วนละ 1 ตามวงเล็บในแถว · ข้ออื่นได้คะแนนเมื่อผ่านทุกเงื่อนไขในแถว

---

## 8. Web API (เบราว์เซอร์ ↔ เว็บ)

| Method และ Path | สิทธิ์ | ผล |
|---|---|---|
| `GET /api/health` | ทุกคน | `200 {"status":"ok"}` |
| `POST /api/auth/login` · `POST /api/auth/logout` · `GET /api/auth/me` | ทุกคน / ล็อกอินแล้ว | เซสชัน |
| `POST /api/submit` | `staff` | `201` · `400` (G1/G2/G3) · `429` + `Retry-After` (G6) |
| `GET /api/items` | `staff` (ไซต์ตัวเอง) · `reviewer` | รายการทั้งหมด ใหม่อยู่บน |
| `POST /api/items/:id/override` | `reviewer` | `200` · `400` เหตุผลสั้น · `403` ไม่มีสิทธิ์ |
| `GET /api/report?date=` · `GET /api/report/csv?date=` | `reviewer` | รายงานรายวันและ CSV |
| `GET /api/telemetry` | `admin` | `pending` + upstream |
| `POST /api/test/reset` · `POST /api/test/dispatcher` | `X-Test-Key` | ส่วนที่ 3 |

---

## 9. โครงสร้างซอร์สโค้ดเป้าหมายใต้ `hw/app/`

```text
hw/app/
├── docker-compose.yml        # web (:3430), db, nginx (:8080), mock-ai-0, mock-ai-1
├── .env.example              # AI_MODE=mock, STUDENT_TAG=hw-38a-6aagwb, TEST_KEY=hw-test-key, BUG_MODE=0
├── logs/                     # nginx_access.log, nginx_error.log (โหมดจำลอง)
├── nginx/nginx.conf          # least_conn + failover + log_format hw
├── mock-ai/                  # server ตอบจากชื่อไฟล์ p_nh_nm_nv, poison, fail2
├── web/
│   ├── db/                   # schema.sql, migrate, seed
│   ├── lib/                  # rules.ts (กติกา + BUG_MODE), report.ts, access.ts, auth.ts, db.ts
│   ├── dispatcher/           # Outbox claim (G4), retry (G5), upstream_stats
│   ├── app/                  # /login /submit /results /report /telemetry /api/*
│   └── tests/                # unit test ของ rules / report / access
└── ai/
    ├── train/                # prepare_data.py, train.py (SEED 2880341677, baseline.pt ที่ epoch 3), eval_val.py
    ├── serving/              # server.py (FastAPI micro-batch), nginx.conf, nginx_c1.conf, nginx_c2.conf, start_cluster.sh
    └── bench/                # eval_hidden.py, loadgen.py, failover_test.py
```
