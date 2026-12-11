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
      <div className="overflow-hidden rounded-2xl border border-line bg-card/80 p-4">
        <Table headers={["Task", "Work", "Status", "Worker", "Attempt", "Time"]}>
          {data.tasks.map((task) => {
            const job = jobs.get(task.job_id);
            const accepted = [...task.attempts].reverse().find((attempt) => attempt.elapsed_ms != null && attempt.result_valid);
            const worker = task.assigned_worker_id ? names.get(task.assigned_worker_id) ?? shortId(task.assigned_worker_id) : "—";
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
                <Cell>{formatMs(accepted?.elapsed_ms)}</Cell>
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
