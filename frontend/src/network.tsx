import { useEffect, useRef } from "react";

type WorkerNode = { id: string; display_name: string; status: string; device_type?: string };
type TaskNode = { assigned_worker_id: string | null; status: string };

type Node = { x: number; y: number; phase: number; pulse: number; hub?: boolean };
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
      if (density === "low" || (density === "auto" && mobile())) return 12;
      return 26;
    };

    let nodes: Node[] = [];
    let edges: Edge[] = [];
    let particles: Particle[] = [];

    const seed = () => {
      const n = count();
      nodes = Array.from({ length: n }, (_, index) => ({
        x: index === 0 ? 50 : ((index * 47) % 97) + 1.5,
        y: index === 0 ? 48 : ((index * 29) % 93) + 3.5,
        phase: index / Math.max(1, n),
        pulse: Math.random(),
        hub: index === 0,
      }));
      edges = [];
      for (let a = 0; a < nodes.length; a += 1) {
        for (let b = a + 1; b < nodes.length; b += 1) {
          const dx = nodes[a].x - nodes[b].x;
          const dy = nodes[a].y - nodes[b].y;
          const dist = Math.hypot(dx, dy);
          const hubLink = nodes[a].hub || nodes[b].hub;
          if (dist < (hubLink ? 42 : 26)) {
            edges.push({ a, b, life: 0.35 + Math.random() * 0.65 });
          }
        }
      }
      particles = edges.slice(0, Math.min(edges.length, mobile() ? 8 : 18)).map((_, index) => ({
        edge: index % edges.length,
        t: Math.random(),
        speed: 0.1 + (index % 5) * 0.025,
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
        node.pulse = (node.pulse + dt * 0.4) % 1;
        if (!node.hub) {
          node.x += Math.sin(time / 1000 + node.phase * 6) * 0.004;
          node.y += Math.cos(time / 1100 + node.phase * 4) * 0.004;
        }
      }
      for (const edge of edges) {
        edge.life += Math.sin(time / 900 + edge.a) * 0.002;
        edge.life = Math.max(0.2, Math.min(1, edge.life));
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

      context.strokeStyle = "rgba(66,205,176,0.04)";
      context.lineWidth = 1;
      const step = 40;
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
        hub: Boolean(node.hub),
      }));

      for (const edge of edges) {
        const left = points[edge.a];
        const right = points[edge.b];
        if (!left || !right) continue;
        const hub = left.hub || right.hub;
        const alpha = edge.life * (hub ? 0.35 : 0.18);
        context.strokeStyle = hub ? `rgba(66,205,176,${alpha})` : `rgba(95,180,210,${alpha * 0.8})`;
        context.lineWidth = hub ? 1.4 : 1;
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
          context.fillStyle = "rgba(94,234,212,0.7)";
          context.beginPath();
          context.arc(x, y, 1.6, 0, Math.PI * 2);
          context.fill();
        }
      }

      points.forEach((point, index) => {
        const glow = still ? 0.45 : 0.3 + 0.25 * Math.sin(tick * 1.4 + point.pulse * 6);
        if (point.hub) {
          context.strokeStyle = `rgba(66,205,176,${0.35 + glow * 0.3})`;
          context.lineWidth = 1.5;
          context.beginPath();
          context.arc(point.x, point.y, 10 + (still ? 0 : Math.sin(tick) * 1.5), 0, Math.PI * 2);
          context.stroke();
          context.fillStyle = "rgba(66,205,176,0.9)";
          context.beginPath();
          context.arc(point.x, point.y, 3.2, 0, Math.PI * 2);
          context.fill();
          return;
        }
        context.fillStyle = `rgba(243,247,250,${glow})`;
        context.beginPath();
        context.arc(point.x, point.y, index % 5 === 0 ? 2.3 : 1.4, 0, Math.PI * 2);
        context.fill();
        if (index % 5 === 0) {
          context.strokeStyle = `rgba(66,205,176,${glow * 0.45})`;
          context.beginPath();
          context.arc(point.x, point.y, 5 + (still ? 0 : Math.sin(tick + index) * 1.1), 0, Math.PI * 2);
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

function deviceGlyph(type: string | undefined): string {
  switch (type) {
    case "mobile":
      return "Phone";
    case "tablet":
      return "Tablet";
    case "desktop":
      return "Desktop";
    default:
      return "Device";
  }
}

function statusFill(status: string): string {
  switch (status) {
    case "online":
      return "#42CDB0";
    case "paused":
      return "#E8B84A";
    case "offline":
      return "#F07178";
    default:
      return "#9FB2C4";
  }
}

export function SessionTopology({ workers, tasks }: { workers: WorkerNode[]; tasks: TaskNode[] }) {
  const live = workers.filter((worker) => worker.status !== "left").slice(0, 8);
  const cx = 120;
  const cy = 120;
  return (
    <div className="surface-card overflow-hidden rounded-2xl p-3">
      <svg viewBox="0 0 640 240" className="w-full" role="img" aria-label="Coordinator and the contributors currently in this session">
        <defs>
          <radialGradient id="hubGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#42CDB0" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#42CDB0" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="linkGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#42CDB0" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#5EEAD4" stopOpacity="0.2" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width="640" height="240" fill="#0A1B2D" opacity="0.35" />
        {[0, 1, 2, 3, 4].map((ring) => (
          <circle key={ring} cx={cx} cy={cy} r={28 + ring * 18} fill="none" stroke="rgba(66,205,176,0.08)" />
        ))}
        <circle cx={cx} cy={cy} r="48" fill="url(#hubGlow)" />
        <rect x={cx - 52} y={cy - 28} width="104" height="56" rx="12" fill="#10263B" stroke="#42CDB0" strokeOpacity="0.55" />
        <text x={cx} y={cy - 4} textAnchor="middle" fill="#F3F7FA" fontSize="13" fontWeight="600">
          Coordinator
        </text>
        <text x={cx} y={cy + 14} textAnchor="middle" fill="#9FB2C4" fontSize="10">
          Java lease authority
        </text>
        {live.length === 0 ? (
          <text x="360" y="120" textAnchor="middle" fill="#9FB2C4" fontSize="13">
            No contributors connected
          </text>
        ) : null}
        {live.map((worker, index) => {
          const column = index % 4;
          const row = index < 4 ? 0 : 1;
          const x = 250 + column * 95;
          const y = 28 + row * 110;
          const assigned = tasks.filter(
            (task) => task.assigned_worker_id === worker.id && (task.status === "ASSIGNED" || task.status === "RUNNING"),
          ).length;
          const active = worker.status === "online" || worker.status === "paused";
          return (
            <g key={worker.id}>
              <line
                x1={cx + 52}
                y1={cy}
                x2={x}
                y2={y + 28}
                stroke={active ? "url(#linkGrad)" : "rgba(159,178,196,0.25)"}
                strokeWidth={active ? 1.6 : 1}
                strokeDasharray={active ? undefined : "4 4"}
              />
              {active && assigned > 0 ? (
                <circle r="2.2" fill="#5EEAD4">
                  <animateMotion dur={`${2.4 + (index % 3) * 0.4}s`} repeatCount="indefinite" path={`M${cx + 52},${cy} L${x},${y + 28}`} />
                </circle>
              ) : null}
              <rect
                x={x}
                y={y}
                width="88"
                height="56"
                rx="12"
                fill="#10263B"
                stroke={statusFill(worker.status)}
                strokeOpacity="0.65"
              />
              <circle cx={x + 14} cy={y + 16} r="3.5" fill={statusFill(worker.status)} />
              <text x={x + 44} y={y + 20} textAnchor="middle" fill="#F3F7FA" fontSize="11">
                {worker.display_name.slice(0, 10)}
              </text>
              <text x={x + 44} y={y + 36} textAnchor="middle" fill="#9FB2C4" fontSize="9">
                {deviceGlyph(worker.device_type)} · {worker.status}
              </text>
              <text x={x + 44} y={y + 48} textAnchor="middle" fill="#42CDB0" fontSize="9">
                {assigned} active task{assigned === 1 ? "" : "s"}
              </text>
            </g>
          );
        })}
      </svg>
      {live.length === 0 ? (
        <p className="mt-2 px-1 text-sm text-muted">Waiting for contributors to join this session.</p>
      ) : null}
      {workers.filter((worker) => worker.status !== "left").length > 8 ? (
        <p className="mt-1 px-1 text-xs text-muted">Showing the first 8 contributors.</p>
      ) : null}
    </div>
  );
}
