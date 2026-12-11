import { useEffect, useRef } from "react";
import type { ImageTile } from "./types";
import { Button } from "./ui";

function paint(data: Uint8ClampedArray, index: number, n: number, maxIter: number) {
  const offset = index * 4;
  if (n >= maxIter) {
    data[offset] = 11;
    data[offset + 1] = 18;
    data[offset + 2] = 32;
  } else {
    const t = n / Math.max(1, maxIter);
    data[offset] = Math.round(66 * (1 - t) + 167 * t);
    data[offset + 1] = Math.round(191 * (1 - t) + 139 * t);
    data[offset + 2] = Math.round(255 * (1 - t) + 250 * t);
  }
  data[offset + 3] = 255;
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

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.width = width;
    canvas.height = height;
    const image = ctx.createImageData(width, height);
    for (const tile of tiles) {
      const raw = Uint8Array.from(atob(tile.pixels), (char) => char.charCodeAt(0));
      const span = tile.x1 - tile.x0;
      let cursor = 0;
      for (let py = tile.y0; py < tile.y1; py += 1) {
        for (let px = tile.x0; px < tile.x1; px += 1) {
          paint(image.data, py * width + px, raw[cursor] ?? 0, maxIter);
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
      <Button tone="ghost" className="mt-3" onClick={download} disabled={tiles.length === 0}>
        Download final PNG
      </Button>
    </div>
  );
}
