type WorkerNode = { id: string; display_name: string; status: string };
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
