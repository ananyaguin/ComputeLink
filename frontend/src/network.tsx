import { useEffect, useRef } from "react";

type WorkerNode = { id: string; display_name: string; status: string };
type TaskNode = { assigned_worker_id: string | null; status: string };

type Node = { x: number; y: number; phase: number; pulse: number };
type Edge = { a: number; b: number; life: number };
type Particle = { edge: number; t: number; speed: number };

/** Shared animated network topology for owner and contributor dashboards. */
export function NetworkBackground({ density = "auto" }: { density?: "auto" | "low" | "full" }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let alive = true;
    let last = 0;

    const mobile = () => window.matchMedia("(max-width: 768px)").matches;
    const count = () => {
      if (density === "low" || (density === "auto" && mobile())) return 10;
      return 22;
    };

    let nodes: Node[] = [];
    let edges: Edge[] = [];
    let particles: Particle[] = [];

    const seed = () => {
      const n = count();
      nodes = Array.from({ length: n }, (_, index) => ({
        x: ((index * 47) % 97) + 1.5,
        y: ((index * 29) % 93) + 3.5,
        phase: index / Math.max(1, n),
        pulse: Math.random(),
      }));
      edges = [];
      for (let a = 0; a < nodes.length; a += 1) {
        for (let b = a + 1; b < nodes.length; b += 1) {
          const dx = nodes[a].x - nodes[b].x;
          const dy = nodes[a].y - nodes[b].y;
          if (Math.hypot(dx, dy) < 28) {
            edges.push({ a, b, life: 0.4 + Math.random() * 0.6 });
          }
        }
      }
      particles = edges.slice(0, Math.min(edges.length, mobile() ? 6 : 14)).map((_, index) => ({
        edge: index % edges.length,
        t: Math.random(),
        speed: 0.08 + (index % 5) * 0.02,
      }));
    };
    seed();

    const draw = (time: number) => {
      if (!alive) return;
      const hidden = document.visibilityState === "hidden";
      const reduced = media?.matches ?? false;
      if (hidden || reduced) {
        paint(time, true);
        frame = window.requestAnimationFrame(draw);
        return;
      }
      const dt = last === 0 ? 0.016 : Math.min(0.05, (time - last) / 1000);
      last = time;
      for (const node of nodes) {
        node.pulse = (node.pulse + dt * 0.35) % 1;
        node.x += Math.sin(time / 1000 + node.phase * 6) * 0.004;
        node.y += Math.cos(time / 1100 + node.phase * 4) * 0.004;
      }
      for (const edge of edges) {
        edge.life += Math.sin(time / 900 + edge.a) * 0.002;
        edge.life = Math.max(0.15, Math.min(1, edge.life));
      }
      for (const particle of particles) {
        particle.t = (particle.t + particle.speed * dt) % 1;
      }
      paint(time, false);
      frame = window.requestAnimationFrame(draw);
    };

    const paint = (time: number, still: boolean) => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width < 2 || height < 2) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const pixelWidth = Math.floor(width * ratio);
      const pixelHeight = Math.floor(height * ratio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);

      // Soft technical grid
      context.strokeStyle = "rgba(66,120,180,0.05)";
      context.lineWidth = 1;
      const step = 48;
      for (let x = 0; x < width; x += step) {
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x, height);
        context.stroke();
      }
      for (let y = 0; y < height; y += step) {
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(width, y);
        context.stroke();
      }

      const tick = still ? 0 : time / 1000;
      const points = nodes.map((node) => ({
        x: (node.x / 100) * width,
        y: (node.y / 100) * height,
        pulse: node.pulse,
      }));

      for (const edge of edges) {
        const left = points[edge.a];
        const right = points[edge.b];
        if (!left || !right) continue;
        const alpha = edge.life * 0.22;
        context.strokeStyle = `rgba(66,191,255,${alpha})`;
        context.beginPath();
        context.moveTo(left.x, left.y);
        context.lineTo(right.x, right.y);
        context.stroke();
      }

      if (!still) {
        for (const particle of particles) {
          const edge = edges[particle.edge];
          if (!edge) continue;
          const left = points[edge.a];
          const right = points[edge.b];
          if (!left || !right) continue;
          const x = left.x + (right.x - left.x) * particle.t;
          const y = left.y + (right.y - left.y) * particle.t;
          context.fillStyle = "rgba(167,139,250,0.55)";
          context.beginPath();
          context.arc(x, y, 1.4, 0, Math.PI * 2);
          context.fill();
        }
      }

      points.forEach((point, index) => {
        const glow = still ? 0.4 : 0.28 + 0.22 * Math.sin(tick * 1.4 + point.pulse * 6);
        context.fillStyle = `rgba(241,245,252,${glow})`;
        context.beginPath();
        context.arc(point.x, point.y, index % 5 === 0 ? 2.4 : 1.5, 0, Math.PI * 2);
        context.fill();
        if (index % 5 === 0) {
          context.strokeStyle = `rgba(66,191,255,${glow * 0.5})`;
          context.beginPath();
          context.arc(point.x, point.y, 5 + (still ? 0 : Math.sin(tick + index) * 1.2), 0, Math.PI * 2);
          context.stroke();
        }
      });
    };

    frame = window.requestAnimationFrame(draw);
    const onResize = () => {
      seed();
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(draw);
    };
    const onVisibility = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(draw);
    };
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    media?.addEventListener("change", onResize);
    return () => {
      alive = false;
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      media?.removeEventListener("change", onResize);
    };
  }, [density]);

  return <canvas ref={ref} className="network-backdrop" aria-hidden="true" />;
}

/** @deprecated Prefer NetworkBackground — kept for existing imports. */
export function NetworkBackdrop(props: { density?: "auto" | "low" | "full" }) {
  return <NetworkBackground {...props} />;
}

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
