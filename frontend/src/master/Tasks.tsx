import { useMemo, useState } from "react";
import { formatMs, leaseLeft, shortId } from "../format";
import { Cell, Empty, Pill, Row, Table } from "../ui";
import type { TaskStatus } from "../types";
import type { PanelProps } from "./props";

const ORDER: TaskStatus[] = ["PENDING", "ASSIGNED", "RUNNING", "COMPLETED", "FAILED", "REQUEUED"];

const swatch: Record<TaskStatus, string> = {
  PENDING: "bg-white/10",
  ASSIGNED: "bg-accent",
  RUNNING: "bg-cyan",
  COMPLETED: "bg-ok",
  FAILED: "bg-bad",
  REQUEUED: "bg-warn",
};

export function Tasks({ data, now }: PanelProps) {
  const [status, setStatus] = useState<TaskStatus | "ALL">("ALL");
  const [page, setPage] = useState(0);
  const rows = useMemo(() => {
    const filtered = status === "ALL" ? data.tasks : data.tasks.filter((task) => task.status === status);
    return [...filtered].sort((left, right) => ORDER.indexOf(left.status) - ORDER.indexOf(right.status) || left.id.localeCompare(right.id));
  }, [data.tasks, status]);
  const pageSize = 25;
  const visible = rows.slice(page * pageSize, page * pageSize + pageSize);
  if (data.tasks.length === 0) {
    return <Empty title="No tasks yet." body="Tasks appear when you create a job. Each cell below is one real task, colored by its current status." />;
  }
  const names = new Map(data.workers.map((worker) => [worker.id, worker.display_name]));
  const jobs = new Map(data.jobs.map((job) => [job.id, job]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <span className="rounded-full border border-line bg-card px-3 py-1 text-xs text-muted">
          Reassigned {data.tasks.filter((task) => task.attempt_number > 1).length}
        </span>
        {ORDER.map((status) => (
          <span key={status} className="rounded-full border border-line bg-card px-3 py-1 text-xs text-muted">
            <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${swatch[status]}`} />
            {statusLabelSafe(status)} {data.session.task_counts[status] ?? 0}
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-1 rounded-2xl border border-line bg-card/80 p-3">
        {data.tasks.map((task) => (
          <span
            key={task.id}
            title={`${shortId(task.id)} ${task.status}`}
            className={`h-3 w-3 rounded-sm ${swatch[task.status]} ${task.status === "RUNNING" ? "live-dot" : ""}`}
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm text-muted" htmlFor="task-status">
          Status
        </label>
        <select
          id="task-status"
          className="rounded-xl border border-line bg-ink px-3 py-2 text-sm"
          value={status}
          onChange={(event) => {
            const next = event.target.value;
            setStatus(next === "ALL" || ORDER.includes(next as TaskStatus) ? (next as TaskStatus | "ALL") : "ALL");
            setPage(0);
          }}
        >
          <option value="ALL">All</option>
          {ORDER.map((item) => (
            <option key={item} value={item}>
              {statusLabelSafe(item)}
            </option>
          ))}
        </select>
        <span className="text-xs text-muted">
          {rows.length} shown · page {page + 1} of {Math.max(1, Math.ceil(rows.length / pageSize))}
        </span>
        <button type="button" className="text-sm text-muted underline-offset-2 hover:underline" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>
          Previous
        </button>
        <button
          type="button"
          className="text-sm text-muted underline-offset-2 hover:underline"
          disabled={(page + 1) * pageSize >= rows.length}
          onClick={() => setPage((value) => value + 1)}
        >
          Next
        </button>
      </div>
      <div className="overflow-hidden rounded-2xl border border-line bg-card/80 p-4">
        <Table headers={["Task", "Work", "Status", "Worker", "Attempt", "Result", "Checkpoint"]}>
          {visible.map((task) => {
            const job = jobs.get(task.job_id);
            const accepted = [...task.attempts].reverse().find((attempt) => attempt.elapsed_ms != null && attempt.result_valid);
            const worker = task.assigned_worker_id
              ? `${names.get(task.assigned_worker_id) ?? "Worker"} ${shortId(task.assigned_worker_id)}`
              : "—";
            const work =
              job?.kind === "mandelbrot" ? `Tile ${task.start_unit}` : `${task.start_unit.toLocaleString()}–${task.end_unit.toLocaleString()}`;
            return (
              <Row key={task.id}>
                <Cell mono>{shortId(task.id)}</Cell>
                <Cell>{work}</Cell>
                <Cell>
                  <Pill value={task.status} />
                </Cell>
                <Cell>{worker}</Cell>
                <Cell>
                  {task.attempt_number}
                  <span className="ml-2 text-xs text-muted">{leaseLeft(task.lease_expires_at, now)}</span>
                </Cell>
                <Cell>
                  {accepted?.result_valid ? `${accepted.result_value ?? "—"} · ${formatMs(accepted.elapsed_ms)}` : accepted?.result_valid === false ? "Rejected" : "—"}
                </Cell>
                <Cell>{task.checkpoint_step == null ? "—" : `step ${task.checkpoint_step}`}</Cell>
              </Row>
            );
          })}
        </Table>
      </div>
    </div>
  );
}

function statusLabelSafe(status: TaskStatus): string {
  switch (status) {
    case "PENDING":
      return "Pending";
    case "ASSIGNED":
      return "Assigned";
    case "RUNNING":
      return "Running";
    case "COMPLETED":
      return "Completed";
    case "FAILED":
      return "Failed";
    case "REQUEUED":
      return "Requeued";
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}
