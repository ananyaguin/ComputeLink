/** Deterministic image filters — must stay aligned with Java ImageOps. */

export type ImageOp = "grayscale" | "blur" | "edge" | "brightness" | "contrast" | "sharpen";

function clamp(value: number): number {
  return Math.max(0, Math.min(255, value | 0));
}

function luma(r: number, g: number, b: number): number {
  return Math.floor((r * 30 + g * 59 + b * 11) / 100);
}

function map(src: Int32Array, fn: (v: number) => number): Int32Array {
  const out = new Int32Array(src.length);
  for (let i = 0; i < src.length; i += 1) out[i] = fn(src[i]);
  return out;
}

function convolve(src: Int32Array, w: number, h: number, kernel: number[], divisor: number): Int32Array {
  const out = new Int32Array(src.length);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let acc = 0;
      let k = 0;
      for (let ky = -1; ky <= 1; ky += 1) {
        for (let kx = -1; kx <= 1; kx += 1) {
          const sx = Math.min(w - 1, Math.max(0, x + kx));
          const sy = Math.min(h - 1, Math.max(0, y + ky));
          acc += src[sy * w + sx] * kernel[k++];
        }
      }
      out[y * w + x] = clamp(Math.floor(acc / Math.max(1, divisor)));
    }
  }
  return out;
}

function apply(src: Int32Array, w: number, h: number, op: ImageOp): Int32Array {
  switch (op) {
    case "grayscale":
      return Int32Array.from(src);
    case "brightness":
      return map(src, (v) => clamp(v + 28));
    case "contrast":
      return map(src, (v) => clamp(Math.round((v - 128) * 1.35 + 128)));
    case "blur":
      return convolve(src, w, h, [1, 2, 1, 2, 4, 2, 1, 2, 1], 16);
    case "sharpen":
      return convolve(src, w, h, [0, -1, 0, -1, 5, -1, 0, -1, 0], 1);
    case "edge":
      return convolve(src, w, h, [-1, -1, -1, -1, 8, -1, -1, -1, -1], 1);
    default: {
      const _exhaustive: never = op;
      return _exhaustive;
    }
  }
}

/** Process RGBA ImageData region; returns luminance for the inner tile [x0,y0)–(x1,y1). */
export function processTile(
  rgba: Uint8ClampedArray,
  fullWidth: number,
  fullHeight: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  overlap: number,
  operation: ImageOp,
  onProgress?: (fraction: number) => void,
): Uint8Array {
  const ox0 = Math.max(0, x0 - overlap);
  const oy0 = Math.max(0, y0 - overlap);
  const ox1 = Math.min(fullWidth, x1 + overlap);
  const oy1 = Math.min(fullHeight, y1 + overlap);
  const ow = ox1 - ox0;
  const oh = oy1 - oy0;
  const luminance = new Int32Array(ow * oh);
  for (let y = oy0; y < oy1; y += 1) {
    for (let x = ox0; x < ox1; x += 1) {
      const i = (y * fullWidth + x) * 4;
      luminance[(y - oy0) * ow + (x - ox0)] = luma(rgba[i], rgba[i + 1], rgba[i + 2]);
    }
  }
  const filtered = apply(luminance, ow, oh, operation);
  const span = x1 - x0;
  const high = y1 - y0;
  const out = new Uint8Array(span * high);
  let cursor = 0;
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      out[cursor++] = filtered[(y - oy0) * ow + (x - ox0)] & 255;
    }
    onProgress?.((y - y0 + 1) / Math.max(1, high));
  }
  return out;
}

export function foldBytes(data: Uint8Array): number {
  const MULTIPLIER = 1664525;
  const INCREMENT = 1013904223;
  let acc = 0;
  for (let i = 0; i < data.length; i += 1) {
    acc = (Math.imul(acc, MULTIPLIER) + (data[i] & 255) + INCREMENT) >>> 0;
  }
  return acc;
}
