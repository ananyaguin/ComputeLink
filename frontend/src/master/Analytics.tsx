import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Empty } from "../ui";
import type { PanelProps } from "./props";

const tooltip = {
  contentStyle: { background: "#172235", border: "1px solid rgba(158,173,196,0.2)", borderRadius: 12, color: "#F1F5FC" },
  labelStyle: { color: "#F1F5FC" },
};

export function Analytics({ data }: PanelProps) {
  const names = new Map(data.workers.map((worker) => [worker.id, worker.display_name]));
  const totals = new Map<string, { tasks: number; ms: number; retries: number }>();
  for (const task of data.tasks) {
    for (const attempt of task.attempts) {
      if (attempt.status === "expired" || attempt.status === "rejected" || attempt.result_valid === false) {
        const row = totals.get(attempt.worker_id) ?? { tasks: 0, ms: 0, retries: 0 };
        row.retries += 1;
        totals.set(attempt.worker_id, row);
      }
    }
    if (task.status !== "COMPLETED") continue;
    const attempt = [...task.attempts].reverse().find((item) => item.result_valid && item.elapsed_ms != null);
    if (!attempt || attempt.elapsed_ms == null) continue;
    const row = totals.get(attempt.worker_id) ?? { tasks: 0, ms: 0, retries: 0 };
    row.tasks += 1;
    row.ms += attempt.elapsed_ms;
    totals.set(attempt.worker_id, row);
  }
  const rows = [...totals.entries()]
    .filter(([, row]) => row.tasks > 0 || row.retries > 0)
    .map(([id, row]) => ({
      name: names.get(id) ?? id.slice(0, 8),
      tasks: row.tasks,
      avgMs: row.tasks === 0 ? 0 : Math.round(row.ms / row.tasks),
      retries: row.retries,
    }));
  const waits = data.tasks
    .filter((task) => task.started_at)
    .map((task) => Date.parse(task.started_at ?? "") - Date.parse(task.created_at))
    .filter((ms) => Number.isFinite(ms) && ms >= 0);
  const avgWait = waits.length === 0 ? null : Math.round(waits.reduce((sum, ms) => sum + ms, 0) / waits.length);
  const failedAttempts = data.tasks.reduce(
    (sum, task) =>
      sum + task.attempts.filter((attempt) => attempt.status === "expired" || attempt.status === "rejected" || attempt.result_valid === false).length,
    0,
  );
  const jobs = data.jobs
    .filter((job) => job.completed_at)
    .map((job) => ({
      name: job.name,
      seconds: Math.max(0, Math.round((Date.parse(job.completed_at ?? "") - Date.parse(job.created_at)) / 1000)),
    }));

  if (rows.length === 0 && jobs.length === 0) {
    return (
      <Empty
        title="No completed work yet."
        body="Charts use verified task times and job timestamps. They stay empty until a real task finishes."
      />
    );
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Chart title="Task completion per worker" data={rows} dataKey="tasks" color="#42BFFF" empty="No verified tasks yet." />
      <Chart title="Average task duration (ms)" data={rows.filter((row) => row.tasks > 0)} dataKey="avgMs" color="#22D3EE" empty="No measured durations yet." />
      <Chart title="Retry count" data={rows} dataKey="retries" color="#F5B942" empty="No rejected or expired attempts yet." />
      <Chart title="Job execution time (s)" data={jobs} dataKey="seconds" color="#A78BFA" empty="No job has completed yet." />
      <section className="rounded-2xl border border-line bg-card p-4 xl:col-span-2">
        <h2 className="text-sm font-semibold">Measured timing</h2>
        <p className="mt-2 text-sm text-muted">
          Average wait before a task started: {avgWait == null ? "no started tasks yet" : `${avgWait} ms`}. Failed or expired attempts: {failedAttempts}. Job bars above are wall-clock time for the distributed run. Use Measure local baseline on a Mandelbrot job to time the same parameters in this browser. Distributed time includes waiting and network transfer, so it is not always shorter. Round-robin and AI-assisted times are not charted here: no recorded comparison runs are stored.
        </p>
      </section>
    </div>
  );
}

function Chart({
  title,
  data,
  dataKey,
  color,
  empty,
}: {
  title: string;
  data: Record<string, string | number>[];
  dataKey: string;
  color: string;
  empty: string;
}) {
  const has = data.some((row) => Number(row[dataKey]) > 0);
  return (
    <section className="rounded-2xl border border-line bg-card p-4">
      <h2 className="mb-3 text-sm font-semibold">{title}</h2>
      {has ? (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data}>
              <XAxis dataKey="name" stroke="#9EADC4" fontSize={12} tickLine={false} axisLine={false} />
              <YAxis stroke="#9EADC4" fontSize={12} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip {...tooltip} />
              <Bar dataKey={dataKey} fill={color} radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}
