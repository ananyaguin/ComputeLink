/** Deterministic CPU raytracer — must stay aligned with Java RenderMath. */

const EPS = 1e-4;

type Sphere = { cx: number; cy: number; cz: number; r: number; albedo: number };
type Hit = { nx: number; ny: number; nz: number; albedo: number };

function normalize(x: number, y: number, z: number): [number, number, number] {
  const len = Math.sqrt(x * x + y * y + z * z);
  if (len < EPS) return [0, 1, 0];
  return [x / len, y / len, z / len];
}

function spheresFor(scene: string): Sphere[] {
  if (scene === "twin") {
    return [
      { cx: -0.7, cy: 0.0, cz: 0.2, r: 0.7, albedo: 220 },
      { cx: 0.85, cy: -0.2, cz: -0.4, r: 0.55, albedo: 160 },
    ];
  }
  return [
    { cx: 0, cy: 0.1, cz: 0, r: 0.9, albedo: 200 },
    { cx: -1.1, cy: -0.4, cz: -0.6, r: 0.45, albedo: 140 },
    { cx: 1.15, cy: -0.55, cz: 0.3, r: 0.35, albedo: 240 },
  ];
}

function intersect(o: number[], d: number[], s: Sphere): number {
  const ox = o[0] - s.cx;
  const oy = o[1] - s.cy;
  const oz = o[2] - s.cz;
  const a = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const b = 2 * (ox * d[0] + oy * d[1] + oz * d[2]);
  const c = ox * ox + oy * oy + oz * oz - s.r * s.r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const sqrt = Math.sqrt(disc);
  const t0 = (-b - sqrt) / (2 * a);
  if (t0 > EPS) return t0;
  const t1 = (-b + sqrt) / (2 * a);
  return t1 > EPS ? t1 : -1;
}

function closest(origin: number[], dir: number[], scene: string): Hit | null {
  const spheres = spheresFor(scene);
  let best: Hit | null = null;
  let bestT = Number.POSITIVE_INFINITY;
  for (const sphere of spheres) {
    const t = intersect(origin, dir, sphere);
    if (t > EPS && t < bestT) {
      bestT = t;
      const hx = origin[0] + dir[0] * t;
      const hy = origin[1] + dir[1] * t;
      const hz = origin[2] + dir[2] * t;
      const n = normalize(hx - sphere.cx, hy - sphere.cy, hz - sphere.cz);
      best = { nx: n[0], ny: n[1], nz: n[2], albedo: sphere.albedo };
    }
  }
  if (Math.abs(dir[1]) > EPS) {
    const t = (-1.2 - origin[1]) / dir[1];
    if (t > EPS && t < bestT) {
      const hx = origin[0] + dir[0] * t;
      const hz = origin[2] + dir[2] * t;
      if (hx * hx + hz * hz < 18) {
        const checker = ((Math.floor(hx) + Math.floor(hz)) & 1) === 0 ? 210 : 90;
        best = { nx: 0, ny: 1, nz: 0, albedo: checker };
      }
    }
  }
  return best;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(255, value));
}

export function shade(u: number, v: number, scene: string): number {
  const x = (u - 0.5) * 2.2;
  const y = (0.5 - v) * 1.65;
  const origin = [0, 0, -4];
  const dir = normalize(x - origin[0], y - origin[1], 0 - origin[2]);
  const hit = closest(origin, dir, scene);
  if (!hit) {
    const t = 0.5 * (dir[1] + 1);
    return clamp(Math.round(40 + 140 * t));
  }
  const light = normalize(0.4, 0.85, -0.3);
  const diffuse = Math.max(0, hit.nx * light[0] + hit.ny * light[1] + hit.nz * light[2]);
  const intensity = 0.18 + 0.82 * diffuse;
  return clamp(Math.round(hit.albedo * intensity));
}

export function tileRect(index: number, cols: number, rows: number, width: number, height: number): [number, number, number, number] {
  const col = index % cols;
  const row = Math.floor(index / cols);
  return [Math.floor((col * width) / cols), Math.floor((row * height) / rows), Math.floor(((col + 1) * width) / cols), Math.floor(((row + 1) * height) / rows)];
}

export function renderTile(
  index: number,
  cols: number,
  rows: number,
  width: number,
  height: number,
  samples: number,
  scene: string,
  onProgress?: (fraction: number) => void,
): Uint8Array {
  const [x0, y0, x1, y1] = tileRect(index, cols, rows, width, height);
  const out = new Uint8Array((x1 - x0) * (y1 - y0));
  const spp = Math.max(1, Math.min(4, samples));
  let cursor = 0;
  const total = Math.max(1, y1 - y0);
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      let sum = 0;
      for (let s = 0; s < spp; s += 1) {
        const u = (px + (s + 0.5) / spp) / width;
        const v = (py + 0.5) / height;
        sum += shade(u, v, scene);
      }
      out[cursor++] = Math.floor(sum / spp);
    }
    if (onProgress && (py - y0) % 4 === 0) onProgress((py - y0 + 1) / total);
  }
  onProgress?.(1);
  return out;
}

export function foldBytes(data: Uint8Array): number {
  const MASK = 0xffffffff;
  const MULTIPLIER = 1664525;
  const INCREMENT = 1013904223;
  let acc = 0;
  for (let i = 0; i < data.length; i += 1) {
    acc = (Math.imul(acc, MULTIPLIER) + (data[i] & 255) + INCREMENT) >>> 0;
  }
  return acc;
}
