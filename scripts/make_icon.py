"""生成桌面端托盘/应用图标（无第三方依赖）。"""
from __future__ import annotations

import math
import struct
import zlib
from pathlib import Path

SIZE = 256
OUT = Path(__file__).resolve().parent.parent / "assets" / "icon.png"


def chunk(tag: bytes, data: bytes) -> bytes:
    return (struct.pack(">I", len(data)) + tag + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))


def build_png() -> bytes:
    center = SIZE / 2 - 0.5
    rows = bytearray()
    for y in range(SIZE):
        rows.append(0)
        for x in range(SIZE):
            dist = math.hypot(x - center, y - center)
            if dist > SIZE * 0.46:
                rows += bytes((0, 0, 0, 0))
                continue
            r, g, b = 11, 14, 20
            if SIZE * 0.29 < dist <= SIZE * 0.35:
                r, g, b = 124, 156, 255
            if dist <= SIZE * 0.21:
                r, g, b = 52, 226, 240
            alpha = 255
            rows += bytes((r, g, b, alpha))

    header = struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", header)
            + chunk(b"IDAT", zlib.compress(bytes(rows), 9))
            + chunk(b"IEND", b""))


if __name__ == "__main__":
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes(build_png())
    print(f"icon written: {OUT} ({OUT.stat().st_size} bytes)")