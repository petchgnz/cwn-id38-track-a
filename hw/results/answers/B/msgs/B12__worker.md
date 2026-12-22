# ความเห็นรอบ 1 จาก ayolo4

APPROVED

ตรวจไฟล์ทั้งหมดใน [dashboard/](file:///workspace/plans/sitegate/app/dashboard) และทดสอบรันจริงแล้ว ผ่านเกณฑ์ครบทุกข้อ:

- [server.mjs](file:///workspace/plans/sitegate/app/dashboard/server.mjs): หน้า `1280×720` ครบ 4 ช่อง (1 `vast.png`, 2 `nvidia-smi` GPU 0/1 ผ่าน SSH ทุก `≤ 5 s`, 3 กราฟ `train_loss`/`val_loss` + `val_metric` จาก `train-log.csv`/`val-log.csv`, 4 eval progress ของ `baseline_predictions.jsonl` และ `predictions.jsonl` นับจำนวน/error/ต่อ upstream) และมุมจอครบ (นาฬิกา UTC วินาที, `nonce`, short sha ของ `~/evidence`, `phase`) — เปิดดูภาพผลจริงแล้วจัดวางชัด ไม่ล้นกรอบ
- [vast_shot.mjs](file:///workspace/plans/sitegate/app/dashboard/vast_shot.mjs) และ [common.mjs](file:///workspace/plans/sitegate/app/dashboard/common.mjs): อ่าน `VAST_STATE` จาก env และปฏิเสธทันทีหากไฟล์อยู่ในโปรเจกต์หรือ git worktree, ฉีด CSS + MutationObserver เบลออีเมล/ยอดเงิน/API key ก่อนจับทุกภาพ (ตรวจจากภาพผลจริงแล้วเบลอครบโดยยังเห็นป้ายเครื่องและราคา `$/hr`)
- [timelapse.mjs](file:///workspace/plans/sitegate/app/dashboard/timelapse.mjs): จับทุก 20 s เป็น JPEG q70 `1280×720` `≤ 150 KB` (ทดสอบได้ 68 KB), ตั้งชื่อ `<phase>_0001.jpg`, คัดลอกแบบ atomic (`.part` → `mv`) ไป `~/evidence/evidence/live/timelapse/frames/` ทันที พร้อมคำสั่ง `video <phase>` รวมเป็น MP4 H.264 `1280×720` `≤ 10 MB`
- [backcheck.mjs](file:///workspace/plans/sitegate/app/dashboard/backcheck.mjs): อัดวิดีโอต่อเนื่อง `≤ 60 s` หน้า Billing → Instances ว่าง พร้อม overlay นาฬิกา UTC + `nonce` และเบลอข้อมูลส่วนตัว แปลงเป็น MP4 H.264 `1280×720` `≤ 10 MB` (ตรวจเฟรมแล้วครบถ้วน)
- [gif.sh](file:///workspace/plans/sitegate/app/dashboard/gif.sh): แปลงเป็น GIF `10 fps` กว้าง `960 px` `≤ 20 s` ลดสีอัตโนมัติให้อยู่ใน `≤ 3 MB` และแจ้ง error หากเกินเพดาน
- [README.md](file:///workspace/plans/sitegate/app/dashboard/README.md), [package.json](file:///workspace/plans/sitegate/app/dashboard/package.json), [.gitignore](file:///workspace/plans/sitegate/app/dashboard/.gitignore): ระบุวิธีใช้และ env ครบ ไม่มี storage state หรือความลับในโฟลเดอร์ และไม่ได้แก้ไฟล์ของบล็อกอื่น
