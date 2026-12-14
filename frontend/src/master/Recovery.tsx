import { useState } from "react";
import { api } from "../api";
import { ago, shortId } from "../format";
import { Button, Card, Empty, Pill, inputClass } from "../ui";
import type { RecoverAck } from "../types";
import type { PanelProps } from "./props";

export function Recovery({ data, now, masterToken, reload, reportError }: PanelProps) {
  const [pending, setPending] = useState("");
  const [last, setLast] = useState<RecoverAck | null>(null);
  const [target, setTarget] = useState("");
  const names = new Map(data.workers.map((worker) => [worker.id, worker.display_name]));
  const offline = data.workers.filter((worker) => worker.status === "offline");
  const expired = data.tasks.filter((task) => task.attempts.some((attempt) => attempt.status === "expired"));
  const requeued = data.tasks.filter((task) => task.status === "REQUEUED");
  const failed = data.tasks.filter((task) => task.status === "FAILED");
  const timeline = data.events.filter((event) =>
    /requeue|offline|failed|expired|reject|recover|disconnect|checkpoint|straggler|reassign/i.test(
      `${event.kind} ${event.message}`,
    ),
  );
  const checkpoints = data.events.filter((event) => event.kind === "checkpoint.saved");
  const reassignments = data.events.filter((event) => event.kind === "task.reassigned");
  const actionable = data.tasks.filter((task) => task.status === "FAILED" || task.status === "ASSIGNED" || task.status === "RUNNING");

  async function run(name: string, action: () => Promise<void>) {
    setPending(name);
    try {
      await action();
      await reload();
    } catch (error) {
      reportError(error instanceof Error ? error.message : "Recovery failed.");
    } finally {
      setPending("");
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Count label="Offline workers" value={offline.length} />
        <Count label="Expired leases" value={expired.length} />
        <Count label="Requeued tasks" value={requeued.length} />
        <Count label="Failed tasks" value={failed.length} />
      </div>
      <Card title="Recovery">
        <p className="text-sm text-muted">
          Heartbeat timeout {data.settings.heartbeat_timeout_s}s. Task lease {data.settings.lease_s}s. A worker goes offline only after the timeout, not after one missed beat.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            disabled={pending !== ""}
            onClick={() =>
              void run("recover", async () => {
                setLast(await api.recover(data.session.id, masterToken));
              })
            }
          >
            Recover expired work
          </Button>
          {last ? (
            <p className="text-sm text-muted">
              Marked {last.workers_marked_offline} offline. Requeued {last.tasks_requeued}.
            </p>
          ) : null}
        </div>
      </Card>
      <Card title="Simulate Worker Disconnect">
        <p className="text-sm text-muted">
          Test operation. It closes the selected worker’s connection and returns unfinished tasks to the queue. It is not a hardware-failure detector. Closing that browser tab does the same thing after the heartbeat timeout.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <select className={inputClass} value={target} onChange={(event) => setTarget(event.target.value)}>
            <option value="">Select a worker</option>
            {data.workers
              .filter((worker) => worker.left_at == null)
              .map((worker) => (
                <option key={worker.id} value={worker.id}>
                  {worker.display_name} · {worker.status}
                </option>
              ))}
          </select>
          <Button
            tone="warn"
            disabled={pending !== "" || target === ""}
            onClick={() =>
              void run("disconnect", async () => {
                await api.testDisconnect(data.session.id, masterToken, target);
              })
            }
          >
            Simulate Worker Disconnect
          </Button>
        </div>
      </Card>
      <Card title="Checkpoint and handoff">
        <p className="text-sm text-muted">
          Hash chain and sum of squares persist validated intermediate state. Mandelbrot stores a row checksum for integrity but restarts the tile on reclaim. Reassignment events show when unfinished work moves to another worker.
        </p>
        <dl className="mt-3 grid gap-3 sm:grid-cols-2 text-sm">
          <div>
            <dt className="text-xs text-muted">Checkpoints saved</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{checkpoints.length}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Reassignments</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums">{reassignments.length}</dd>
          </div>
        </dl>
        {reassignments.length > 0 ? (
          <ul className="mt-3 space-y-2 text-sm text-muted">
            {reassignments.slice(0, 6).map((event) => (
              <li key={event.id}>
                {ago(event.created_at, now)} · {event.message}
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
      <Card title="Recovery timeline">
        {timeline.length === 0 ? (
          <p className="text-sm text-muted">No recovery events yet.</p>
        ) : (
          <ol className="space-y-3 border-l border-line pl-4">
            {timeline.slice(0, 16).map((event) => (
              <li key={event.id} className="relative text-sm">
                <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-accent" />
                <time className="text-xs text-muted">{ago(event.created_at, now)}</time>
                <p className={event.level === "warn" ? "text-warn" : ""}>
                  <span className="font-mono text-xs text-muted">{event.kind}</span> · {event.message}
                </p>
              </li>
            ))}
          </ol>
        )}
      </Card>
      {actionable.length === 0 ? (
        <Empty title="Nothing waiting to be requeued." body="Failed tasks and tasks still under a lease can be returned to the queue here." />
      ) : (
        <Card title="Requeue">
          <ul className="space-y-2">
            {actionable.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2">
                  <span className="font-mono text-xs">{shortId(task.id)}</span>
                  <Pill value={task.status} />
                  <span className="text-muted">{task.assigned_worker_id ? names.get(task.assigned_worker_id) ?? shortId(task.assigned_worker_id) : "unassigned"}</span>
                </span>
                <Button
                  tone="ghost"
                  disabled={pending !== ""}
                  onClick={() => void run(task.id, () => api.requeue(task.id, masterToken).then(() => undefined))}
                >
                  Requeue
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
