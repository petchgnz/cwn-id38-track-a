# app/dashboard · Live Training Dashboard และเครื่องมือหลักฐาน (B12)

ตามหัวข้อ **ระบบหลักฐาน** ของ `ref/README.md` ขั้นที่ 4 (timelapse) · ขั้นที่ 6 (GIF) · ขั้นที่ 7 (vast_backcheck.mp4) และ **เพดานขนาดไฟล์**
ทุกตัวรันบน **เครื่องเรา** · ค่าทุกค่าอ่านจาก env · ไม่มีความลับใน repo

| ไฟล์ | ทำอะไร |
|---|---|
| `server.mjs` | หน้า dashboard 1280×720 4 ช่อง + มุมจอ (นาฬิกา UTC วินาที · nonce · sha สั้นของ `~/evidence` · `phase`) ที่ `http://127.0.0.1:8787/` |
| `vast_shot.mjs` | Playwright เปิด `https://cloud.vast.ai/instances/` ด้วย storageState จาก `VAST_STATE` ฉีด CSS/สคริปต์เบลอ อีเมล · ยอดเงินคงเหลือ · API key ก่อนจับทุกภาพ → `.cache/vast.png` (ช่อง 1) |
| `timelapse.mjs` | จับหน้า dashboard ทุก 20 s · JPEG q70 · 1280 px · ≤ 150 KB · ชื่อ `<phase>_0001.jpg` แล้ว `scp` ไป `~/evidence/evidence/live/timelapse/frames/` ทันที · `video <phase>` รวมเป็น mp4 บนเครื่องที่เช่า |
| `backcheck.mjs` | วิดีโอ ≤ 60 s: Billing (แถวของป้ายเครื่อง) → Instances ว่าง · มุมจอมีนาฬิกา UTC + nonce · เบลอข้อมูลส่วนตัว → MP4 H.264 1280×720 ≤ 10 MB |
| `gif.sh` | webm/mp4 → GIF 10 fps กว้าง 960 ≤ 20 s ≤ 3 MB (ลดจำนวนสีอัตโนมัติจนไม่เกิน) |
| `common.mjs` | ssh/scp แบบ ControlMaster · ตัวเบลอ · overlay · ตัวกัน `VAST_STATE` อยู่ใน repo |

## 4 ช่องของ dashboard

| ช่อง | เนื้อหา | ที่มา |
|---|---|---|
| 1 ซ้ายบน | ภาพล่าสุดของหน้า Instances (ป้ายเครื่อง · จำนวน GPU · uptime · $/hr) + เวลาที่จับ | `vast_shot.mjs --loop` (server เปิดให้เองเมื่อมี `VAST_STATE`) ทุก `VAST_EVERY`=30 s |
| 2 ขวาบน | GPU 0 / GPU 1: util · memory · power · temp · uuid ท้าย | `/usr/bin/nvidia-smi --query-gpu` ผ่าน ssh ทุก `POLL_MS`=3000 (ตั้งได้ไม่เกิน 5000) |
| 3 ซ้ายล่าง | กราฟ train loss + val loss (แกนเดียว) และ val_metric (mAP50, แกน 0–1 แยกด้านล่าง) แกน x = step | `~/hw/results/train/train-log.csv` · `val-log.csv` ดึงแบบต่อท้าย (byte offset) ผ่าน ssh |
| 4 ขวาล่าง | `baseline_predictions.jsonl` และ `predictions.jsonl`: id ที่ตอบแล้ว ÷ ทั้งหมด · errors (status≠200 / error / answer null) · จำนวนคำตอบต่อ `x_upstream` | `~/hw/results/quality/` · ทั้งหมด = แถวของ `manifest.csv` (หาที่ `~/hw/hidden_eval/`, `~/hidden_eval/` หรือ `EVAL_MANIFEST`) ไม่พบใช้ `EVAL_TOTAL`=82 |

ทุก poll เป็น ssh 1 ครั้ง (สคริปต์ python3 ส่งทาง stdin) · ถ้า ssh ล้ม หน้าแสดง `last ok N s ago` เป็นสีแดง (ไม่แสดงข้อมูลเก่าเหมือนข้อมูลสด)

## env

| ตัวแปร | ค่าเริ่ม | ใช้กับ |
|---|---|---|
| `NONCE` | (บังคับ) | ทุกตัว |
| `STUDENT_TAG` | `hw-38a-6aagwb` | ทุกตัว |
| `SSH_HOST` `SSH_PORT` `SSH_USER` `SSH_KEY` | – · 22 · root · – | server · timelapse (`SSH_HOST=local` = dry run บนเครื่องนี้) |
| `REMOTE_HW` · `REMOTE_EVIDENCE` | `~/hw` · `~/evidence` | server · timelapse |
| `VAST_STATE` | (บังคับสำหรับ vast_shot/backcheck) | path ของ storageState **นอก repo** — สคริปต์ปฏิเสธถ้าอยู่ใน `app/`, โฟลเดอร์แผน หรือ git work tree ใด ๆ |
| `VAST_INSTANCE_ID` | – | ใช้หาแถวในหน้า Billing/Instances เพิ่มจากป้ายเครื่อง |
| `DASH_PORT` · `DASH_URL` · `POLL_MS` · `VAST_EVERY` · `EVAL_TOTAL` | 8787 · `http://127.0.0.1:8787/` · 3000 · 30 · 82 | |
| `VAST_BLUR_SELECTORS` · `VAST_BLUR_REGEX` | – | เพิ่ม selector / regex ที่ต้องเบลอถ้าหน้า Vast.ai เปลี่ยน |
| `BILLING_HOLD` · `INSTANCES_HOLD` | 24 · 16 (วินาที) | backcheck (ตัดที่ 58 s เสมอ) |

## วิธีใช้

```bash
cd app/dashboard && npm install && npx playwright install chromium   # ครั้งแรก

# ขั้นที่ 1.4 · ทำ storageState นอก repo (ล็อกอินเองในหน้าต่างที่เปิดขึ้น แล้วปิดหน้าต่าง)
npx playwright codegen --save-storage="$HOME/.secrets/vast_state.json" https://cloud.vast.ai/instances/

export NONCE=6aagwb3d9ukn STUDENT_TAG=hw-38a-6aagwb
export SSH_HOST=<ip> SSH_PORT=<port> SSH_KEY=~/.ssh/id_vast VAST_STATE=$HOME/.secrets/vast_state.json

# ขั้นที่ 4 · dashboard + timelapse (2 terminal)
node server.mjs                       # เปิด http://127.0.0.1:8787/ ดูได้ · vast_shot --loop ถูกเปิดให้เอง
node timelapse.mjs                    # ตาม phase บนเครื่อง: จับเฉพาะ train / eval ทุก 20 s แล้ว scp ทันที
#   --phase train  บังคับชื่อช่วง · --no-upload ไม่ scp · --once จับภาพเดียว
node timelapse.mjs video train        # ก่อน teardown: ffmpeg 1 fps บนเครื่องที่เช่า → ~/evidence/evidence/live/timelapse/train.mp4 (≤10 MB, crf 28→32→กว้าง 960)
node timelapse.mjs video eval

# ขั้นที่ 6 / D4 · GIF
./gif.sh test-results/.../video.webm ../../evidence/gif/gpu-load.gif 0 20

# ขั้นที่ 7.4 · ภายใน 60 นาทีหลังลบเครื่อง
VAST_INSTANCE_ID=<id> node backcheck.mjs --out <repo>/evidence/live/vast_backcheck.mp4
```

dry run ไม่ต้องมีเครื่องเช่า: `SSH_HOST=local REMOTE_HW=/tmp/fakehw REMOTE_EVIDENCE=/tmp/fakeev NVIDIA_SMI=/tmp/fake-smi node server.mjs`

## ข้อควรระวัง

- **ห้าม commit storage state** และห้ามคัดลอกขึ้นเครื่องที่เช่า · `.gitignore` ของโฟลเดอร์นี้กัน `.cache/ .frames/ .out/` และชื่อไฟล์แบบ `*storage*state*.json` ไว้อีกชั้น
- ตัวเบลอใช้ทั้ง CSS (class/id ที่มี email · balance · credit · api-key · avatar · password) และการสแกนข้อความทุกครั้งที่ DOM เปลี่ยน (อีเมล · token ยาว ≥ 32 ตัว · ยอดเงินในแถบหัว/เมนู · ป้าย Balance/Credit) · ราคา $/hr และยอดของแถวใน Billing ไม่ถูกเบลอเพราะเป็นหลักฐาน · **เปิดดูภาพ/วิดีโอก่อน commit ทุกครั้ง** ถ้าหน้า Vast.ai เปลี่ยนให้เพิ่ม `VAST_BLUR_SELECTORS`
- timelapse อัปโหลดเป็น `.<ชื่อ>.part` แล้ว `mv` จึงไม่มีไฟล์ครึ่งไฟล์ใน `frames/` · log บอกเวลาที่ภาพไปถึงหลังจับ (เกิน 60 s = ไม่อยู่ในโซ่) · เลขภาพต่อจากเลขสูงสุดที่มีทั้งในเครื่องเราและเครื่องเช่า (รีสตาร์ตได้)
- ภาพเกิน 150 KB ที่ q70 → ลด quality ทีละ 10 (ไม่ต่ำกว่า 40) และเขียน log บอก
