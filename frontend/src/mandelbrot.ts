/** Keep this lockstep with backend/app/compute.py. Floor division matches Python //. */

const SCALE = 1_000_000;

function idiv(a: number, b: number): number {
  return Math.floor(a / b);
}

export function tileRect(
  index: number,
  cols: number,
  rows: number,
  width: number,
  height: number,
): [number, number, number, number] {
  const col = index % cols;
  const row = idiv(index, cols);
  return [
    idiv(col * width, cols),
    idiv(row * height, rows),
    idiv((col + 1) * width, cols),
    idiv((row + 1) * height, rows),
  ];
}

function escape(px: number, py: number, width: number, height: number, maxIter: number, zoom: number): number {
  const spanRe = idiv(3_000_000, zoom);
  const spanIm = idiv(2_400_000, zoom);
  const cr = -2_000_000 + idiv(3_000_000 - spanRe, 2) + idiv(px * spanRe, width);
  const ci = -1_200_000 + idiv(2_400_000 - spanIm, 2) + idiv(py * spanIm, height);
  let zr = 0;
  let zi = 0;
  let n = 0;
  const limit = 4 * SCALE;
  while (n < maxIter) {
    const zr2 = idiv(zr * zr, SCALE);
    const zi2 = idiv(zi * zi, SCALE);
    if (zr2 + zi2 > limit) return n;
    zi = idiv(2 * zr * zi, SCALE) + ci;
    zr = zr2 - zi2 + cr;
    n += 1;
  }
  return n;
}

export function renderTile(
  index: number,
  cols: number,
  rows: number,
  width: number,
  height: number,
  maxIter: number,
  zoom = 1,
  onProgress?: (fraction: number) => void,
): Uint8Array {
  const [x0, y0, x1, y1] = tileRect(index, cols, rows, width, height);
  const out = new Uint8Array((x1 - x0) * (y1 - y0));
  let cursor = 0;
  const rowsHigh = Math.max(1, y1 - y0);
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      out[cursor] = escape(px, py, width, height, maxIter, zoom) & 255;
      cursor += 1;
    }
    onProgress?.((py - y0 + 1) / rowsHigh);
  }
  return out;
}

export function foldBytes(data: Uint8Array): number {
  let acc = 0;
  for (let i = 0; i < data.length; i += 1) {
    acc = (((Math.imul(acc, 1664525) >>> 0) + data[i] + 1013904223) >>> 0);
  }
  return acc >>> 0;
}

export function tileChecksum(
  index: number,
  cols: number,
  rows: number,
  width: number,
  height: number,
  maxIter: number,
  zoom = 1,
): number {
  return foldBytes(renderTile(index, cols, rows, width, height, maxIter, zoom));
}
