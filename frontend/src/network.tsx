import { useEffect, useRef } from "react";

type Node = { x: number; y: number; computer: boolean };

const NODES: Node[] = [
  { x: 0.18, y: 0.32, computer: true },
  { x: 0.34, y: 0.58, computer: false },
  { x: 0.5, y: 0.28, computer: true },
  { x: 0.62, y: 0.62, computer: false },
  { x: 0.78, y: 0.36, computer: true },
  { x: 0.42, y: 0.78, computer: false },
  { x: 0.7, y: 0.8, computer: false },
];

const EDGES: [number, number][] = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [1, 5],
  [5, 3],
  [3, 6],
  [6, 4],
  [2, 4],
  [0, 2],
];

export function NetworkField() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let alive = true;

    const paint = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);
      const points = NODES.map((node) => ({ ...node, px: node.x * width, py: node.y * height }));

      for (const [a, b] of EDGES) {
        const from = points[a];
        const to = points[b];
        context.strokeStyle = "rgba(66, 191, 255, 0.28)";
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(from.px, from.py);
        context.lineTo(to.px, to.py);
        context.stroke();
      }

      const travel = reduce ? 0.35 : (now / 6000) % 1;
      EDGES.forEach(([a, b], index) => {
        const from = points[a];
        const to = points[b];
        const t = (travel + index / EDGES.length) % 1;
        const x = from.px + (to.px - from.px) * t;
        const y = from.py + (to.py - from.py) * t;
        context.fillStyle = "rgba(34, 211, 238, 0.9)";
        context.beginPath();
        context.arc(x, y, 2.2, 0, Math.PI * 2);
        context.fill();
      });

      if (!reduce) {
        const pulse = (now / 4200) % 1;
        const origin = points[Math.floor(now / 4200) % points.length];
        context.strokeStyle = `rgba(167, 139, 250, ${0.45 * (1 - pulse)})`;
        context.beginPath();
        context.arc(origin.px, origin.py, 8 + pulse * 36, 0, Math.PI * 2);
        context.stroke();
      }

      for (const point of points) {
        if (point.computer) {
          context.fillStyle = "#1E2D43";
          context.strokeStyle = "rgba(66, 191, 255, 0.8)";
          context.lineWidth = 1.2;
          context.beginPath();
          context.roundRect(point.px - 11, point.py - 8, 22, 16, 3);
          context.fill();
          context.stroke();
          context.fillStyle = "#42BFFF";
          context.fillRect(point.px - 7, point.py - 4, 14, 7);
        } else {
          context.fillStyle = "#22D3EE";
          context.beginPath();
          context.arc(point.px, point.py, 3.2, 0, Math.PI * 2);
          context.fill();
        }
      }
    };

    const loop = (now: number) => {
      if (!alive) return;
      paint(now);
      frame = window.requestAnimationFrame(loop);
    };
    if (reduce) paint(0);
    else frame = window.requestAnimationFrame(loop);
    const onResize = () => paint(performance.now());
    window.addEventListener("resize", onResize);
    return () => {
      alive = false;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, []);

  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden />;
}
