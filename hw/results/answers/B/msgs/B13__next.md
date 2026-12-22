# B13 progress (yolo2)
- dockerd was a zombie: `mv /var/run/docker.pid /tmp; nohup dockerd &` brings Docker up.
- Added: web/instrumentation.ts (migrate + startDispatcher), health checks the DB, app/_components/{chrome,session,LogoutButton}, pages /login /submit /report /telemetry, / redirect, public/logo.svg, api/_lib/telemetry.ts (shared by route + page), wakeDispatcher in submit/test-dispatcher, next 15.5.4→15.5.31.
- Smoke: python3 test/smoke.py (V1–V17, writes test/smoke-results.json). V1–V16 all PASS on the first full pass; next is the clean run + V17 + TEST.md.
- DONE: clean run health 100 s · smoke 149/149 (V1–V17) · TEST.md written. Fixed: mock-ai shared image tag race (removed `image:` from the mocks).
