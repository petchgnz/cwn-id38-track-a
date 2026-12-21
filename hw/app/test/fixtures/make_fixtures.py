#!/usr/bin/env python3
"""Test fixtures for SiteGate mock mode (TEST-DATA.md §5).

Library use (smoke.py): jpeg(), sized_jpeg(n), png(), gif(), FAKE.
CLI: python test/fixtures/make_fixtures.py [outdir]  -> writes every named file of TEST-DATA §2–§4
(the 5 MB files are generated, never committed).
"""
import io
import os
import sys

from PIL import Image

_CACHE = {}


def _img():
    return Image.new("RGB", (640, 640), (200, 200, 200))


def jpeg() -> bytes:
    if "jpg" not in _CACHE:
        b = io.BytesIO()
        _img().save(b, "JPEG")
        _CACHE["jpg"] = b.getvalue()
    return _CACHE["jpg"]


def sized_jpeg(size: int) -> bytes:
    """Valid JPEG padded with 0x00 after the FF D9 marker to exactly `size` bytes."""
    base = jpeg()
    assert size >= len(base)
    return base + b"\x00" * (size - len(base))


def png() -> bytes:
    b = io.BytesIO()
    _img().save(b, "PNG")
    return b.getvalue()


def gif() -> bytes:
    b = io.BytesIO()
    _img().save(b, "GIF")
    return b.getvalue()


FAKE = b"not an image"

MB5 = 5 * 1024 * 1024

R_CASES = [
    ("p5_nh0_nm0_nv0.jpg", "OK"), ("p5_nh1_nm0_nv0.jpg", "ALERT"), ("p5_nh2_nm0_nv0.jpg", "ALERT"),
    ("p5_nh0_nm0_nv0_r2.jpg", "OK"), ("p5_nh0_nm1_nv0.jpg", "WARN"), ("p5_nh0_nm2_nv0.jpg", "ALERT"),
    ("p5_nh0_nm3_nv0.jpg", "ALERT"), ("p4_nh0_nm0_nv1.jpg", "WARN"), ("p4_nh0_nm0_nv2.jpg", "WARN"),
    ("p4_nh0_nm0_nv3.jpg", "ALERT"), ("p0_nh0_nm0_nv0.jpg", "INVALID"), ("p1_nh0_nm0_nv0.jpg", "OK"),
    ("p2_nh0_nm0_nv0.jpg", "OK"), ("p15_nh0_nm0_nv0.jpg", "OK"), ("p16_nh0_nm0_nv0.jpg", "INVALID"),
    ("p17_nh0_nm0_nv0.jpg", "INVALID"), ("p16_nh1_nm0_nv0.jpg", "INVALID"), ("p5_nh0_nm1_nv3.jpg", "ALERT"),
    ("gate.jpg", "OK"),
    # supplementary (R3 integer compare) + G7
    ("p5_nh0_nm0_nv2.jpg", "WARN"), ("p5_nh0_nm0_nv3.jpg", "ALERT"), ("p2_nh0_nm0_nv1.jpg", "WARN"),
    ("p1_nh0_nm0_nv1.jpg", "ALERT"), ("p0_nh0_nm0_nv1.jpg", "INVALID"), ("p5_nh0_nm1_nv1.jpg", "WARN"),
    ("p20_nh3_nm3_nv3.jpg", "INVALID"),
]


def main(out: str) -> None:
    os.makedirs(out, exist_ok=True)
    files = {name: jpeg() for name, _ in R_CASES}
    for n in range(1, 32):
        files[f"p3_nh0_nm0_nv0_g1_{n:02d}.jpg"] = jpeg()
    files["p3_nh0_nm0_nv0_5mb_m1.jpg"] = sized_jpeg(MB5 - 1)
    files["p3_nh0_nm0_nv0_5mb.jpg"] = sized_jpeg(MB5)
    files["p3_nh0_nm0_nv0_5mb_p1.jpg"] = sized_jpeg(MB5 + 1)
    files["p3_nh0_nm0_nv0_png.png"] = png()
    files["p3_nh0_nm0_nv0_fake.jpg"] = FAKE
    files["p3_nh0_nm0_nv0.gif"] = gif()
    for s in ("ok", "fail2", "poison"):
        files[f"p3_nh0_nm0_nv0_{s}.jpg"] = jpeg()
    for i in range(1, 11):
        files[f"p3_nh0_nm0_nv0_n{i:02d}.jpg"] = jpeg()
        files[f"p3_nh0_nm0_nv0_u{i:02d}.jpg"] = jpeg()
    for i in range(1, 7):
        files[f"p3_nh0_nm0_nv0_u{i}.jpg"] = jpeg()
    for i in range(1, 31):
        files[f"p3_nh0_nm0_nv0_lb{i:02d}.jpg"] = jpeg()
    for i in range(1, 21):
        files[f"p3_nh0_nm0_nv0_fo{i:02d}.jpg"] = jpeg()
    for name, data in files.items():
        with open(os.path.join(out, name), "wb") as f:
            f.write(data)
    print(f"wrote {len(files)} files to {out}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), "out"))
