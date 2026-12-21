#!/usr/bin/env python3
"""SiteGate mock AI inference server (mock-ai-0 / mock-ai-1).

Implements the same HTTP API contract as the GPU serving cluster:
  - GET  /health
  - POST /v1/detect
"""

import json
import os
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get("PORT", "8101"))
MOCK_ID = os.environ.get("MOCK_ID", "mock-ai-0")
MOCK_DELAY_MS = max(0, int(os.environ.get("MOCK_DELAY_MS", "200")))
AI_API_KEY = os.environ.get("AI_API_KEY", "")
CONF_THRESHOLD = 0.25
IMGSZ = 640

FILENAME_RE = re.compile(r"^p(\d+)_nh(\d+)_nm(\d+)_nv(\d+)")
DEFAULT_ANSWER = {"P": 3, "NH": 0, "NM": 0, "NV": 0}

CLASS_MAP = (
    ("P", "Person"),
    ("NH", "NO-Hardhat"),
    ("NM", "NO-Mask"),
    ("NV", "NO-Safety Vest"),
)


def extract_stem(filename: str) -> str:
    base = filename.replace("\\", "/").rsplit("/", 1)[-1]
    stem, _ = os.path.splitext(base)
    return stem.lower()


def parse_answer(stem: str) -> dict:
    match = FILENAME_RE.match(stem)
    if not match:
        return dict(DEFAULT_ANSWER)
    return {
        "P": int(match.group(1)),
        "NH": int(match.group(2)),
        "NM": int(match.group(3)),
        "NV": int(match.group(4)),
    }


def build_boxes(answer: dict) -> list:
    boxes = []
    idx = 0
    for key, cls_name in CLASS_MAP:
        count = max(0, int(answer.get(key, 0)))
        for _ in range(count):
            col = idx % 8
            row = (idx // 8) % 8
            x1 = 16 + col * 72
            y1 = 16 + row * 72
            x2 = min(IMGSZ - 4, x1 + 60)
            y2 = min(IMGSZ - 4, y1 + 60)
            boxes.append(
                {
                    "cls": cls_name,
                    "conf": 0.9,
                    "xyxy": [x1, y1, x2, y2],
                }
            )
            idx += 1
    return boxes


class MockAIHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        # Compact structured stdout log
        print(f"[{MOCK_ID}] {self.address_string()} - {format % args}", flush=True)

    def _send_json(self, status_code: int, payload: dict) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        if path == "/health":
            self._send_json(200, {"status": "ok"})
            return
        self._send_json(404, {"error": "not found"})

    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0]
        if path != "/v1/detect":
            self._send_json(404, {"error": "not found"})
            return

        if AI_API_KEY:
            auth = self.headers.get("Authorization", "")
            if auth != f"Bearer {AI_API_KEY}":
                self._send_json(401, {"error": "unauthorized"})
                return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"error": "invalid content-length"})
            return

        raw_body = self.rfile.read(content_length) if content_length > 0 else b"{}"
        try:
            data = json.loads(raw_body.decode("utf-8"))
            if not isinstance(data, dict):
                raise ValueError("JSON body must be an object")
        except Exception:
            self._send_json(400, {"error": "invalid json"})
            return

        if MOCK_DELAY_MS > 0:
            time.sleep(MOCK_DELAY_MS / 1000.0)

        filename = str(data.get("filename") or "")
        model = str(data.get("model") or "trained")
        stem = extract_stem(filename)

        if "poison" in stem:
            self._send_json(500, {"error": "mock poison error"})
            return

        if "fail2" in stem:
            try:
                attempt = int((self.headers.get("X-Attempt") or "1").strip())
            except ValueError:
                attempt = 1
            if attempt in (1, 2):
                self._send_json(500, {"error": f"mock fail2 error on attempt {attempt}"})
                return

        answer = parse_answer(stem)
        boxes = build_boxes(answer)

        self._send_json(
            200,
            {
                "model": model,
                "raw": {
                    "boxes": boxes,
                    "conf_threshold": CONF_THRESHOLD,
                    "imgsz": IMGSZ,
                },
                "answer": answer,
            },
        )


def main() -> None:
    server = ThreadingHTTPServer(("0.0.0.0", PORT), MockAIHandler)
    print(
        f"[{MOCK_ID}] listening on 0.0.0.0:{PORT} (delay={MOCK_DELAY_MS}ms)",
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
