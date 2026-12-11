"""32-bit hash chain.

The same loop lives in frontend/src/hashchain.ts. Workers run that file.
The coordinator recomputes the range and rejects anything that does not match.
No task payload is executable code.
"""

import math

MASK = 0xFFFFFFFF
MULTIPLIER = 1664525
INCREMENT = 1013904223


def hash_chain(start: int, end: int, seed: int) -> int:
    if end < start:
        raise ValueError("end before start")
    acc = seed & MASK
    for i in range(start, end):
        acc = (acc * MULTIPLIER + i + INCREMENT) & MASK
    return acc


# Fixed-point Mandelbrot. The same arithmetic is in frontend/src/mandelbrot.ts.
# Integer division is floor division so Python and JavaScript match.
SCALE = 1_000_000
MAX_TILE_PIXELS = 8192


def choose_grid(width: int, height: int, tiles: int, task_limit: int) -> tuple[int, int]:
    tiles = max(1, min(tiles, task_limit, width * height))
    cols = max(1, round(math.sqrt(tiles * width / height)))
    rows = max(1, math.ceil(tiles / cols))
    while cols * rows > task_limit:
        if cols >= rows and cols > 1:
            cols -= 1
        elif rows > 1:
            rows -= 1
        else:
            break
    return cols, rows


def tile_rect(index: int, cols: int, rows: int, width: int, height: int) -> tuple[int, int, int, int]:
    col = index % cols
    row = index // cols
    return (
        col * width // cols,
        row * height // rows,
        (col + 1) * width // cols,
        (row + 1) * height // rows,
    )


def escape(px: int, py: int, width: int, height: int, max_iter: int) -> int:
    cr = -2_000_000 + (px * 3_000_000) // width
    ci = -1_200_000 + (py * 2_400_000) // height
    zr = 0
    zi = 0
    n = 0
    limit = 4 * SCALE
    while n < max_iter:
        zr2 = (zr * zr) // SCALE
        zi2 = (zi * zi) // SCALE
        if zr2 + zi2 > limit:
            return n
        zi = (2 * zr * zi) // SCALE + ci
        zr = zr2 - zi2 + cr
        n += 1
    return n


def render_tile(index: int, cols: int, rows: int, width: int, height: int, max_iter: int) -> bytes:
    x0, y0, x1, y1 = tile_rect(index, cols, rows, width, height)
    out = bytearray()
    for py in range(y0, y1):
        for px in range(x0, x1):
            out.append(escape(px, py, width, height, max_iter) & 255)
    return bytes(out)


def fold_bytes(data: bytes) -> int:
    acc = 0
    for byte in data:
        acc = (acc * MULTIPLIER + byte + INCREMENT) & MASK
    return acc
