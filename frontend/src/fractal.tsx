import { useEffect, useRef } from "react";

export function FractalImage({
  image,
  width,
  height,
  maxIter,
}: {
  image: string;
  width: number;
  height: number;
  maxIter: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const raw = Uint8Array.from(atob(image), (char) => char.charCodeAt(0));
    canvas.width = width;
    canvas.height = height;
    const pixels = ctx.createImageData(width, height);
    const count = Math.min(raw.length, width * height);
    for (let i = 0; i < count; i += 1) {
      const n = raw[i];
      const offset = i * 4;
      if (n >= maxIter) {
        pixels.data[offset] = 11;
        pixels.data[offset + 1] = 18;
        pixels.data[offset + 2] = 32;
      } else {
        const t = n / Math.max(1, maxIter);
        pixels.data[offset] = Math.round(66 * (1 - t) + 167 * t);
        pixels.data[offset + 1] = Math.round(191 * (1 - t) + 139 * t);
        pixels.data[offset + 2] = Math.round(255 * (1 - t) + 250 * t);
      }
      pixels.data[offset + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
  }, [image, width, height, maxIter]);

  return (
    <canvas
      ref={ref}
      className="h-auto w-full max-w-md rounded-xl border border-line bg-ink"
      style={{ imageRendering: "pixelated" }}
    />
  );
}
