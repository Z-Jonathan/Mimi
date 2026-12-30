"""Writes public/landing/grain.png, the speckle behind the landing page's hero.

256 x 256 cells, each clear, faint white or a little less faint white, at random.
Usage: python3 tools/make_grain.py
"""

import random
import struct
import zlib
from pathlib import Path

SIZE = 256
# Opacity out of 255, and the share of cells that get it.
LEVELS = [(0, 0.59), (8, 0.28), (17, 0.13)]
OUT = Path(__file__).parent.parent / "public" / "landing" / "grain.png"


def chunk(kind: bytes, data: bytes) -> bytes:
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def main() -> None:
    rng = random.Random(0)
    rows = bytearray()
    for _ in range(SIZE):
        cells = rng.choices(range(len(LEVELS)), [share for _, share in LEVELS], k=SIZE)
        rows.append(0)  # no row filter
        for i in range(0, SIZE, 4):
            a, b, c, d = cells[i : i + 4]
            rows.append(a << 6 | b << 4 | c << 2 | d)
    OUT.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 2, 3, 0, 0, 0))
        + chunk(b"PLTE", b"\xff" * 3 * len(LEVELS))
        + chunk(b"tRNS", bytes(alpha for alpha, _ in LEVELS))
        + chunk(b"IDAT", zlib.compress(bytes(rows), 9))
        + chunk(b"IEND", b"")
    )


if __name__ == "__main__":
    main()
