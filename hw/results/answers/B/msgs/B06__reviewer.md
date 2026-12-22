# รอบ 1 จาก yolo2

I wrote `/workspace/plans/sitegate/app/web/dispatcher/index.ts` and it meets every done criterion. There was no Docker, so I tested it end-to-end against a temporary PostgreSQL 16, the real mock-ai (two instances), and a small nginx stand-in I wrote (least_conn, auth, X-Upstream/X-Request-Id, failover). Results: the V9 order came out `UUUUNUUUUNUUNNNNNNNN` with seq 1–20 contiguous; fail2 → OK with attempts=3; poison → ERROR with attempts=3; R1–R4 all correct; 30 items finished in 1.3 s; both upstreams got `count`>0; and an X-Upstream value with a comma (`a, b`) was split correctly. tsc passes too. I've removed the temporary test environment.

The task says concurrency 8, but DESIGN.md and docker-compose set `DISPATCH_CONCURRENCY=6`, so the default is 6 and it can be set from env (1–32).
