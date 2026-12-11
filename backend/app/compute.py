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
MAX_TILE_PIXELS = 160_000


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


def escape(px: int, py: int, width: int, height: int, max_iter: int, zoom: int = 1) -> int:
    span_re = 3_000_000 // zoom
    span_im = 2_400_000 // zoom
    cr = -2_000_000 + (3_000_000 - span_re) // 2 + (px * span_re) // width
    ci = -1_200_000 + (2_400_000 - span_im) // 2 + (py * span_im) // height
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


def render_tile(
    index: int, cols: int, rows: int, width: int, height: int, max_iter: int, zoom: int = 1
) -> bytes:
    x0, y0, x1, y1 = tile_rect(index, cols, rows, width, height)
    out = bytearray()
    for py in range(y0, y1):
        for px in range(x0, x1):
            out.append(escape(px, py, width, height, max_iter, zoom) & 255)
    return bytes(out)


def spot_ok(
    raw: bytes, index: int, cols: int, rows: int, width: int, height: int, max_iter: int, zoom: int = 1
) -> bool:
    x0, y0, x1, y1 = tile_rect(index, cols, rows, width, height)
    span = x1 - x0
    high = y1 - y0
    if span <= 0 or high <= 0 or len(raw) != span * high:
        return False
    points = {(0, 0), (span - 1, 0), (0, high - 1), (span - 1, high - 1), (span // 2, high // 2)}
    for sx, sy in points:
        if raw[sy * span + sx] != (escape(x0 + sx, y0 + sy, width, height, max_iter, zoom) & 255):
            return False
    return True


def fold_bytes(data: bytes) -> int:
    acc = 0
    for byte in data:
        acc = (acc * MULTIPLIER + byte + INCREMENT) & MASK
    return acc
