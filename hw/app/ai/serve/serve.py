"""SiteGate GPU Serving API (Problem 7 · Track A · hw-38a-6aagwb).

FastAPI + single-thread micro-batching YOLO11s inference server.
Loads BOTH best.pt ("trained") and baseline.pt ("baseline") and selects by
request field `model`, matching `ai/train/val_eval.py` prediction parameters:
  - imgsz: 640 (from train-config.json or IMGSZ env)
  - raw.boxes: all boxes with conf >= 0.10 (conf rounded to 4 decimals, xyxy ints, cls = class name)
  - iou: 0.7, max_det: 300
  - conf_threshold: loaded from train-config.json (or CONF_THRESHOLD env)
  - answer: counts of Person (P), NO-Hardhat (NH), NO-Mask (NM), NO-Safety Vest (NV)
            computed from the 4-decimal conf in raw.boxes with conf >= conf_threshold

Endpoints (DESIGN.md §5):
  GET  /health
  POST /v1/detect   body: {"image_b64": "...", "filename": "...", "model": "trained"|"baseline"}
"""
from __future__ import annotations

import asyncio
import base64
import binascii
import hmac
import json
import os
import queue
import threading
import time
from collections import Counter
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

# ------------------------------------------------------------------ constants (parity with val_eval.py)
RAW_MIN_CONF = 0.10
IOU_NMS = 0.7
MAX_DET = 300
ANSWER_CLASSES: dict[str, str] = {
    "P": "Person",
    "NH": "NO-Hardhat",
    "NM": "NO-Mask",
    "NV": "NO-Safety Vest",
}
VALID_MODELS = ("trained", "baseline")


# ------------------------------------------------------------------ configuration
def _load_train_config(path: Path) -> dict[str, Any]:
    if path.is_file():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception as exc:
            print(f"[serve] warning: failed to parse {path}: {exc}", flush=True)
    return {}


HW_ROOT = Path(os.environ.get("HW_ROOT", str(Path.home() / "hw"))).expanduser()
RESULTS_TRAIN_DIR = Path(
    os.environ.get("RESULTS_TRAIN_DIR", str(HW_ROOT / "results" / "train"))
).expanduser()
TRAIN_CONFIG_PATH = Path(
    os.environ.get("TRAIN_CONFIG_PATH", str(RESULTS_TRAIN_DIR / "train-config.json"))
).expanduser()

_train_cfg = _load_train_config(TRAIN_CONFIG_PATH)

TRAINED_MODEL_PATH = Path(
    os.environ.get("TRAINED_MODEL_PATH", str(RESULTS_TRAIN_DIR / "weights" / "best.pt"))
).expanduser()
BASELINE_MODEL_PATH = Path(
    os.environ.get("BASELINE_MODEL_PATH", str(RESULTS_TRAIN_DIR / "weights" / "baseline.pt"))
).expanduser()
LOAD_BASELINE = os.environ.get("LOAD_BASELINE", "1").strip().lower() not in ("0", "false", "no")

_conf_env = os.environ.get("CONF_THRESHOLD", "").strip()
CONF_THRESHOLD = round(
    float(_conf_env) if _conf_env else float(_train_cfg.get("conf_threshold", 0.25)),
    4,
)
if not (0.10 <= CONF_THRESHOLD <= 0.90):
    raise SystemExit(f"CONF_THRESHOLD must be in [0.10, 0.90], got {CONF_THRESHOLD}")

_imgsz_env = os.environ.get("IMGSZ", "").strip()
IMGSZ = int(_imgsz_env) if _imgsz_env else int(_train_cfg.get("image_size", 640))

MAX_BATCH = int(os.environ.get("MAX_BATCH", "32"))
if MAX_BATCH < 1:
    raise SystemExit(f"MAX_BATCH must be >= 1, got {MAX_BATCH}")

MAX_WAIT_MS = 0.0 if MAX_BATCH == 1 else float(os.environ.get("MAX_WAIT_MS", "5"))
if MAX_WAIT_MS < 0:
    raise SystemExit(f"MAX_WAIT_MS must be >= 0, got {MAX_WAIT_MS}")

SERVER_ID = os.environ.get("SERVER_ID", f"serve-{os.getpid()}")
AI_API_KEY = os.environ.get("AI_API_KEY", "").strip()
MAX_BODY_BYTES = int(os.environ.get("MAX_BODY_MB", "32")) * 1024 * 1024
MAX_IMAGE_BYTES = int(os.environ.get("MAX_IMAGE_MB", "20")) * 1024 * 1024
GPU_MEM_FRACTION = float(os.environ.get("GPU_MEM_FRACTION", "0") or "0")
DEVICE_ENV = os.environ.get("DEVICE", "").strip()


# ------------------------------------------------------------------ formatting helpers
def answer_from_raw(boxes: list[dict[str, Any]], thr: float) -> dict[str, int]:
    """Count P/NH/NM/NV from 4-decimal conf in raw.boxes (exact match with val_eval.py)."""
    counts = Counter(b["cls"] for b in boxes if b["conf"] >= thr)
    return {k: min(int(counts.get(cls_name, 0)), 999) for k, cls_name in ANSWER_CLASSES.items()}


def format_result(res: Any, names: dict[int, str], model_key: str) -> dict[str, Any]:
    boxes: list[dict[str, Any]] = []
    if res.boxes is not None and len(res.boxes) > 0:
        clss = res.boxes.cls.tolist()
        confs = res.boxes.conf.tolist()
        xyxys = res.boxes.xyxy.tolist()
        for c, cf, xy in zip(clss, confs, xyxys):
            conf = round(float(cf), 4)
            if conf >= RAW_MIN_CONF:
                boxes.append(
                    {
                        "cls": names[int(c)],
                        "conf": conf,
                        "xyxy": [int(round(v)) for v in xy],
                    }
                )
        boxes.sort(key=lambda b: -b["conf"])
    return {
        "model": model_key,
        "raw": {
            "boxes": boxes,
            "conf_threshold": CONF_THRESHOLD,
            "imgsz": IMGSZ,
        },
        "answer": answer_from_raw(boxes, CONF_THRESHOLD),
    }


def _decode_image(raw_bytes: bytes) -> np.ndarray | None:
    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    if arr.size == 0:
        return None
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None or img.size == 0:
        return None
    return img


# ------------------------------------------------------------------ micro-batching worker
class Job:
    __slots__ = ("image", "model_key", "loop", "future", "t_enqueue")

    def __init__(self, image: np.ndarray, model_key: str, loop: asyncio.AbstractEventLoop):
        self.image = image
        self.model_key = model_key
        self.loop = loop
        self.future: asyncio.Future[dict[str, Any]] = loop.create_future()
        self.t_enqueue = time.perf_counter()


def _resolve(future: asyncio.Future[dict[str, Any]], value: dict[str, Any] | None, exc: BaseException | None) -> None:
    if future.done():
        return
    if exc is not None:
        future.set_exception(exc)
    else:
        future.set_result(value)  # type: ignore[arg-type]


class InferenceWorker(threading.Thread):
    """Single dedicated thread owning model loading, warmup, and batched inference."""

    def __init__(self) -> None:
        super().__init__(name="inference-worker", daemon=True)
        self.jobs: queue.Queue[Job | None] = queue.Queue()
        self.ready = threading.Event()
        self.error: str | None = None
        self.device: str = "cpu"
        self.models: dict[str, Any] = {}
        self.names: dict[str, dict[int, str]] = {}
        self.warmup_ms: dict[str, dict[int, float]] = {}

    def _predict(self, model_key: str, images: list[np.ndarray]) -> list[Any]:
        model = self.models[model_key]
        return model.predict(
            images,
            imgsz=IMGSZ,
            conf=RAW_MIN_CONF,
            iou=IOU_NMS,
            max_det=MAX_DET,
            device=self.device,
            verbose=False,
        )

    def _load_and_warmup(self) -> None:
        import torch
        from ultralytics import YOLO

        if DEVICE_ENV:
            self.device = DEVICE_ENV
        else:
            self.device = "cuda:0" if torch.cuda.is_available() else "cpu"

        if self.device.startswith("cuda") and 0.0 < GPU_MEM_FRACTION < 1.0:
            torch.cuda.set_per_process_memory_fraction(GPU_MEM_FRACTION, 0)

        if not TRAINED_MODEL_PATH.is_file():
            raise FileNotFoundError(f"trained weights not found: {TRAINED_MODEL_PATH}")

        trained_model = YOLO(str(TRAINED_MODEL_PATH))
        trained_model.to(self.device)
        self.models["trained"] = trained_model
        self.names["trained"] = {int(k): str(v) for k, v in trained_model.names.items()}

        if LOAD_BASELINE:
            if not BASELINE_MODEL_PATH.is_file():
                raise FileNotFoundError(f"baseline weights not found: {BASELINE_MODEL_PATH}")
            if BASELINE_MODEL_PATH.resolve() == TRAINED_MODEL_PATH.resolve():
                self.models["baseline"] = trained_model
                self.names["baseline"] = self.names["trained"]
            else:
                base_model = YOLO(str(BASELINE_MODEL_PATH))
                base_model.to(self.device)
                self.models["baseline"] = base_model
                self.names["baseline"] = {int(k): str(v) for k, v in base_model.names.items()}

        dummy = np.random.default_rng(0).integers(0, 255, (IMGSZ, IMGSZ, 3), dtype=np.uint8)
        is_cuda = self.device.startswith("cuda")
        if is_cuda and MAX_BATCH > 1:
            trained_sizes = sorted({1, min(4, MAX_BATCH), min(16, MAX_BATCH), MAX_BATCH})
            baseline_sizes = sorted({1, min(4, MAX_BATCH)})
        else:
            trained_sizes = [1]
            baseline_sizes = [1]

        for model_key in self.models:
            sizes = trained_sizes if model_key == "trained" else baseline_sizes
            self.warmup_ms[model_key] = {}
            for n in sizes:
                t0 = time.perf_counter()
                self._predict(model_key, [dummy] * n)
                self.warmup_ms[model_key][n] = round((time.perf_counter() - t0) * 1000.0, 2)

        print(
            f"[serve] {SERVER_ID} ready device={self.device} models={list(self.models.keys())} "
            f"conf_threshold={CONF_THRESHOLD} imgsz={IMGSZ} max_batch={MAX_BATCH} "
            f"max_wait_ms={MAX_WAIT_MS} warmup_ms={self.warmup_ms}",
            flush=True,
        )

    def _take_batch(self) -> list[Job] | None:
        first = self.jobs.get()
        if first is None:
            return None
        batch = [first]
        if MAX_BATCH > 1:
            deadline = time.perf_counter() + MAX_WAIT_MS / 1000.0
            while len(batch) < MAX_BATCH:
                remaining = deadline - time.perf_counter()
                try:
                    job = self.jobs.get_nowait() if remaining <= 0 else self.jobs.get(timeout=remaining)
                except queue.Empty:
                    break
                if job is None:
                    self.jobs.put(None)
                    break
                batch.append(job)
        return batch

    def run(self) -> None:
        try:
            self._load_and_warmup()
        except Exception as exc:
            self.error = f"{type(exc).__name__}: {exc}"
            print(f"[serve] {SERVER_ID} startup failed: {self.error}", flush=True)
            self.ready.set()
            return
        self.ready.set()

        while True:
            batch = self._take_batch()
            if batch is None:
                return
            # Group by model_key (usually 1 group; handles mixed trained/baseline safely)
            groups: dict[str, list[Job]] = {}
            for job in batch:
                groups.setdefault(job.model_key, []).append(job)

            for model_key, sub_batch in groups.items():
                try:
                    results = self._predict(model_key, [j.image for j in sub_batch])
                    names = self.names[model_key]
                    for job, res in zip(sub_batch, results):
                        out = format_result(res, names, model_key)
                        job.loop.call_soon_threadsafe(_resolve, job.future, out, None)
                except Exception as exc:
                    for job in sub_batch:
                        job.loop.call_soon_threadsafe(_resolve, job.future, None, exc)


worker = InferenceWorker()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    worker.start()
    await asyncio.to_thread(worker.ready.wait)
    if worker.error:
        raise RuntimeError(f"model startup failed: {worker.error}")
    yield
    worker.jobs.put(None)


app = FastAPI(title="SiteGate GPU Detect API", lifespan=lifespan)


def _check_auth(request: Request) -> None:
    if not AI_API_KEY:
        return
    auth = request.headers.get("authorization", "")
    scheme, _, token = auth.partition(" ")
    if scheme.lower() != "bearer" or not hmac.compare_digest(token.strip().encode(), AI_API_KEY.encode()):
        raise HTTPException(
            status_code=401,
            detail="missing or invalid API key",
            headers={"WWW-Authenticate": "Bearer"},
        )


@app.get("/health")
async def health() -> JSONResponse:
    ok = worker.ready.is_set() and worker.error is None and worker.is_alive()
    payload = {
        "status": "ok" if ok else "not_ready",
        "server_id": SERVER_ID,
        "models": sorted(worker.models.keys()),
        "conf_threshold": CONF_THRESHOLD,
        "imgsz": IMGSZ,
        "max_batch": MAX_BATCH,
        "max_wait_ms": MAX_WAIT_MS,
        "device": worker.device,
        "queue_len": worker.jobs.qsize(),
    }
    if worker.error:
        payload["error"] = worker.error
    return JSONResponse(payload, status_code=200 if ok else 503)


@app.post("/v1/detect")
async def detect(request: Request) -> JSONResponse:
    _check_auth(request)

    raw_body = await request.body()
    if len(raw_body) > MAX_BODY_BYTES:
        raise HTTPException(status_code=413, detail="request body too large")

    try:
        payload = json.loads(raw_body)
        if not isinstance(payload, dict):
            raise ValueError("JSON body must be an object")
    except Exception:
        raise HTTPException(status_code=400, detail="invalid JSON body")

    model_key = str(payload.get("model") or "trained").strip()
    if model_key not in VALID_MODELS:
        raise HTTPException(status_code=400, detail=f"invalid model {model_key!r}; expected 'trained' or 'baseline'")
    if model_key not in worker.models:
        raise HTTPException(status_code=400, detail=f"model {model_key!r} is not loaded on this server")

    image_b64 = payload.get("image_b64")
    if not isinstance(image_b64, str) or not image_b64.strip():
        raise HTTPException(status_code=400, detail="missing image_b64")

    b64_str = image_b64.strip()
    if b64_str.startswith("data:") and "," in b64_str:
        b64_str = b64_str.split(",", 1)[1]

    try:
        img_bytes = base64.b64decode(b64_str, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=400, detail="invalid base64 image_b64")

    if len(img_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="decoded image too large")

    image = await asyncio.to_thread(_decode_image, img_bytes)
    if image is None:
        raise HTTPException(status_code=400, detail="unreadable image")

    job = Job(image, model_key, asyncio.get_running_loop())
    worker.jobs.put(job)
    try:
        result = await job.future
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"inference failed: {type(exc).__name__}")

    return JSONResponse(result, status_code=200)
