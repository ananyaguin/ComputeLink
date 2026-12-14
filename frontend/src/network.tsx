import { useEffect, useRef } from "react";

type WorkerNode = { id: string; display_name: string; status: string };

export function NetworkBackdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const small = window.matchMedia?.("(max-width: 640px)");
    let frame = 0;
    let alive = true;
    const count = small?.matches ? 8 : 18;
    const nodes = Array.from({ length: count }, (_, index) => ({
      x: (index * 53) % 100,
      y: (index * 31) % 100,
      phase: index / count,
    }));
    const draw = (time: number) => {
      if (!alive) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.floor(width * ratio);
      const pixelHeight = Math.floor(height * ratio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      const reduced = media?.matches ?? false;
      const tick = reduced ? 0 : time / 1000;
      const points = nodes.map((node, index) => ({
        x: ((node.x + Math.sin(tick * 0.15 + index) * 1.1) / 100) * width,
        y: ((node.y + Math.cos(tick * 0.11 + index) * 1.1) / 100) * height,
      }));
      context.lineWidth = 1;
      for (let left = 0; left < points.length; left += 1) {
        for (let right = left + 1; right < points.length; right += 1) {
          const dx = points[left].x - points[right].x;
          const dy = points[left].y - points[right].y;
          const distance = Math.hypot(dx, dy);
          if (distance > 170) continue;
          context.strokeStyle = `rgba(66,191,255,${(1 - distance / 170) * 0.2})`;
          context.beginPath();
          context.moveTo(points[left].x, points[left].y);
          context.lineTo(points[right].x, points[right].y);
          context.stroke();
          if (!reduced && (left + right) % 6 === 0) {
            const along = (tick * 0.2 + nodes[left].phase) % 1;
            context.fillStyle = "rgba(34,211,238,0.5)";
            context.beginPath();
            context.arc(
              points[left].x + (points[right].x - points[left].x) * along,
              points[left].y + (points[right].y - points[left].y) * along,
              1.3,
              0,
              Math.PI * 2,
            );
            context.fill();
          }
        }
      }
      points.forEach((point, index) => {
        const pulse = reduced ? 0.45 : 0.3 + 0.25 * Math.sin(tick * 1.3 + index);
        context.fillStyle = `rgba(241,245,252,${pulse})`;
        context.beginPath();
        context.arc(point.x, point.y, index % 7 === 0 ? 2.2 : 1.5, 0, Math.PI * 2);
        context.fill();
      });
      if (!reduced && document.visibilityState !== "hidden") frame = window.requestAnimationFrame(draw);
    };
    frame = window.requestAnimationFrame(draw);
    const redraw = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(draw);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") window.cancelAnimationFrame(frame);
      else redraw();
    };
    window.addEventListener("resize", redraw);
    document.addEventListener("visibilitychange", onHide);
    media?.addEventListener("change", redraw);
    return () => {
      alive = false;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", redraw);
      document.removeEventListener("visibilitychange", onHide);
      media?.removeEventListener("change", redraw);
    };
  }, []);
  return <canvas ref={ref} className="network-backdrop" aria-hidden="true" />;
}

type TaskNode = { assigned_worker_id: string | null; status: string };

export function SessionTopology({ workers, tasks }: { workers: WorkerNode[]; tasks: TaskNode[] }) {
  const live = workers.filter((worker) => worker.status !== "left").slice(0, 8);
  return (
    <div>
      <svg viewBox="0 0 640 220" className="w-full" role="img" aria-label="Coordinator and the contributors currently in this session">
        <rect x="16" y="82" width="128" height="52" rx="10" fill="#172235" stroke="#9eadc433" />
        <text x="80" y="112" textAnchor="middle" fill="#f1f5fc" fontSize="13">
          Coordinator
        </text>
        {live.map((worker, index) => {
          const column = index % 4;
          const row = index < 4 ? 0 : 1;
          const x = 210 + column * 104;
          const y = 18 + row * 108;
          const assigned = tasks.filter(
            (task) => task.assigned_worker_id === worker.id && (task.status === "ASSIGNED" || task.status === "RUNNING"),
          ).length;
          return (
            <g key={worker.id}>
              <line x1="144" y1="108" x2={x} y2={y + 26} stroke="#9eadc444" />
              <rect x={x} y={y} width="92" height="52" rx="10" fill="#172235" stroke="#9eadc433" />
              <text x={x + 46} y={y + 22} textAnchor="middle" fill="#f1f5fc" fontSize="11">
                {worker.display_name.slice(0, 12)}
              </text>
              <text x={x + 46} y={y + 38} textAnchor="middle" fill="#9eadc4" fontSize="10">
                {worker.status} · {assigned} task{assigned === 1 ? "" : "s"}
              </text>
            </g>
          );
        })}
      </svg>
      {live.length === 0 ? <p className="text-sm text-muted">No contributors are in this session.</p> : null}
      {workers.filter((worker) => worker.status !== "left").length > 8 ? (
        <p className="text-xs text-muted">Showing the first 8 contributors.</p>
      ) : null}
    </div>
  );
}
