import { useEffect, useMemo, useRef } from "react";
import type { ImageTile } from "./types";
import { Button } from "./ui";

function paint(data: Uint8ClampedArray, index: number, n: number, maxIter: number, tint: [number, number, number] | null) {
  const offset = index * 4;
  if (n >= maxIter) {
    data[offset] = 11;
    data[offset + 1] = 18;
    data[offset + 2] = 32;
  } else {
    const t = n / Math.max(1, maxIter);
    let r = Math.round(66 * (1 - t) + 167 * t);
    let g = Math.round(191 * (1 - t) + 139 * t);
    let b = Math.round(255 * (1 - t) + 250 * t);
    if (tint) {
      r = Math.round(r * 0.55 + tint[0] * 0.45);
      g = Math.round(g * 0.55 + tint[1] * 0.45);
      b = Math.round(b * 0.55 + tint[2] * 0.45);
    }
    data[offset] = r;
    data[offset + 1] = g;
    data[offset + 2] = b;
  }
  data[offset + 3] = 255;
}

const PALETTE: [number, number, number][] = [
  [20, 184, 166],
  [56, 189, 248],
  [251, 146, 60],
  [244, 114, 182],
  [163, 230, 53],
  [251, 191, 36],
  [129, 140, 248],
  [248, 113, 113],
];

function tintFor(workerId: string | null, map: Map<string, [number, number, number]>): [number, number, number] | null {
  if (!workerId) return null;
  const existing = map.get(workerId);
  if (existing) return existing;
  const color = PALETTE[map.size % PALETTE.length];
  map.set(workerId, color);
  return color;
}

export function FractalCanvas({
  width,
  height,
  maxIter,
  tiles,
}: {
  width: number;
  height: number;
  maxIter: number;
  tiles: ImageTile[];
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const legend = useMemo(() => {
    const map = new Map<string, [number, number, number]>();
    for (const tile of tiles) {
      tintFor(tile.worker_id, map);
    }
    return [...map.entries()];
  }, [tiles]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = width;
    canvas.height = height;
    const image = ctx.createImageData(width, height);
    const colors = new Map<string, [number, number, number]>();
    for (const tile of tiles) {
      const tint = tintFor(tile.worker_id, colors);
      const raw = Uint8Array.from(atob(tile.pixels), (char) => char.charCodeAt(0));
      const span = tile.x1 - tile.x0;
      let cursor = 0;
      for (let py = tile.y0; py < tile.y1; py += 1) {
        for (let px = tile.x0; px < tile.x1; px += 1) {
          paint(image.data, py * width + px, raw[cursor] ?? 0, maxIter, tint);
          cursor += 1;
        }
        if (span <= 0) break;
      }
    }
    ctx.putImageData(image, 0, 0);
  }, [width, height, maxIter, tiles]);

  function download() {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "mandelbrot.png";
      link.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  }

  return (
    <div>
      <canvas
        ref={ref}
        className="h-auto w-full max-w-md rounded-xl border border-line bg-ink"
        style={{ imageRendering: "pixelated" }}
      />
      {legend.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted">
          {legend.map(([id, color]) => (
            <span key={id} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ background: `rgb(${color[0]}, ${color[1]}, ${color[2]})` }}
              />
              Worker {id.slice(0, 8)}
            </span>
          ))}
        </div>
      ) : null}
      <Button tone="ghost" className="mt-3" onClick={download} disabled={tiles.length === 0}>
        Download final PNG
      </Button>
    </div>
  );
}

/** Assemble luminance tiles (3D render / image processing) into a grayscale preview. */
export function LuminanceCanvas({
  width,
  height,
  tiles,
  label = "result.png",
}: {
  width: number;
  height: number;
  tiles: ImageTile[];
  label?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const legend = useMemo(() => {
    const map = new Map<string, [number, number, number]>();
    for (const tile of tiles) {
      tintFor(tile.worker_id, map);
    }
    return [...map.entries()];
  }, [tiles]);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = width;
    canvas.height = height;
    const image = ctx.createImageData(width, height);
    const colors = new Map<string, [number, number, number]>();
    for (const tile of tiles) {
      const tint = tintFor(tile.worker_id, colors);
      const raw = Uint8Array.from(atob(tile.pixels), (char) => char.charCodeAt(0));
      let cursor = 0;
      for (let py = tile.y0; py < tile.y1; py += 1) {
        for (let px = tile.x0; px < tile.x1; px += 1) {
          const n = raw[cursor++] ?? 0;
          const offset = (py * width + px) * 4;
          if (tint) {
            image.data[offset] = Math.round(n * 0.55 + tint[0] * 0.45);
            image.data[offset + 1] = Math.round(n * 0.55 + tint[1] * 0.45);
            image.data[offset + 2] = Math.round(n * 0.55 + tint[2] * 0.45);
          } else {
            image.data[offset] = n;
            image.data[offset + 1] = n;
            image.data[offset + 2] = n;
          }
          image.data[offset + 3] = 255;
        }
      }
    }
    ctx.putImageData(image, 0, 0);
  }, [width, height, tiles]);

  function download() {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = label;
      link.click();
      URL.revokeObjectURL(url);
    }, "image/png");
  }

  return (
    <div>
      <canvas
        ref={ref}
        className="h-auto w-full max-w-md rounded-xl border border-line bg-ink"
        style={{ imageRendering: "pixelated" }}
      />
      {legend.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted">
          {legend.map(([id, color]) => (
            <span key={id} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{ background: `rgb(${color[0]}, ${color[1]}, ${color[2]})` }}
              />
              Worker {id.slice(0, 8)}
            </span>
          ))}
        </div>
      ) : null}
      <Button tone="ghost" className="mt-3" onClick={download} disabled={tiles.length === 0}>
        Download final PNG
      </Button>
    </div>
  );
}
