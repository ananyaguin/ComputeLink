import { useState } from "react";
import { ago, formatMs, shortId } from "../format";
import { Button, Card, Empty, Pill } from "../ui";
import type { Task, Worker } from "../types";
import type { PanelProps } from "./props";

function memory(worker: Worker): string {
  if (worker.device_memory_gb == null) return "not reported";
  return `${worker.device_memory_gb} GB hint`;
}

/** Owner-visible contributor state from server facts only (never invents unsynced local progress). */
export function ownerContributorState(worker: Worker, activeTasks: Task[], nowMs: number): string {
  if (worker.status === "left") return "Completed";
  if (worker.status === "paused") return "Disconnected";
  const hasWork = activeTasks.length > 0;
  const leaseOpen = activeTasks.some((task) => {
    if (!task.lease_expires_at) return true;
    return Date.parse(task.lease_expires_at) > nowMs;
  });
  const contactLost = worker.status === "offline" || (!worker.socket_connected && worker.missed_heartbeats > 0);
  if (hasWork && contactLost && leaseOpen) return "Working Offline";
  if (hasWork && contactLost && !leaseOpen) return "Recovery Required";
  if (contactLost) return "Disconnected";
  if (hasWork && worker.status === "online") return "Online and Working";
  if (worker.status === "online") return "Online and Working";
  return "Disconnected";
}

function serverConfirmedProgress(task: Task | undefined): string {
  if (!task) return "None";
  if (task.checkpoint_step != null) return `Checkpoint unit ${task.checkpoint_step} (server-confirmed)`;
  if (task.status === "COMPLETED") return "Task completed (server-confirmed)";
  return `${task.status} · no server checkpoint yet`;
}

export function Fleet({ data, now }: PanelProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (data.workers.length === 0) {
    return (
      <Empty
        title="No workers have joined."
        body="Share the invite from Overview. A device appears here only after that person consents and joins."
      />
    );
  }

  const nowMs = Date.parse(now);

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {data.workers.map((worker) => {
        const activeTasks = data.tasks.filter(
          (task) => task.assigned_worker_id === worker.id && (task.status === "ASSIGNED" || task.status === "RUNNING"),
        );
        const assigned = activeTasks.length;
        const completed = data.tasks.filter((task) =>
          task.attempts.some((attempt) => attempt.worker_id === worker.id && attempt.result_valid),
        ).length;
        const failed = data.tasks.filter((task) =>
          task.attempts.some((attempt) => attempt.worker_id === worker.id && attempt.result_valid === false),
        ).length;
        const activeJob = activeTasks[0]
          ? data.jobs.find((job) => job.id === activeTasks[0].job_id)
          : null;
        const open = openId === worker.id;
        const presence = ownerContributorState(worker, activeTasks, Number.isFinite(nowMs) ? nowMs : Date.now());
        return (
          <Card key={worker.id}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-medium">{worker.display_name}</p>
                <p className="font-mono text-xs text-muted">{shortId(worker.id)}</p>
              </div>
              <div className="space-y-1 text-right">
                <Pill value={presence} />
                <p className="text-[10px] text-muted">raw · {worker.status}</p>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
              <Fact label="Device" value={worker.device_type} />
              <Fact label="Browser" value={worker.browser || "—"} />
              <Fact label="Logical processors" value={worker.hardware_concurrency == null ? "not reported" : String(worker.hardware_concurrency)} />
              <Fact label="Memory hint" value={memory(worker)} />
              <Fact label="Memory source" value={worker.device_memory_gb == null ? "unavailable" : "navigator.deviceMemory (coarse)"} />
              <Fact label="WebGPU" value={worker.gpu_available ? "Adapter reported by this browser" : "Not reported"} />
              <Fact label="CPU benchmark" value={formatMs(worker.benchmark_ms)} />
              <Fact label="Last task speed" value={formatMs(worker.last_task_ms)} />
              <Fact label="Last heartbeat" value={ago(worker.last_seen_at, now)} />
              <Fact label="Connection" value={worker.socket_connected ? "socket open" : "socket closed"} />
              <Fact label="Active workload" value={activeJob ? `${activeJob.name} (${activeJob.kind})` : "None"} />
              <Fact label="Assigned task" value={activeTasks[0] ? shortId(activeTasks[0].id) : "None"} />
              <Fact label="Server-confirmed progress" value={serverConfirmedProgress(activeTasks[0])} />
              <Fact label="Local unsynced progress" value="Not visible to owner until Java accepts" />
              <Fact label="Current tasks" value={String(assigned)} />
              <Fact label="Completed tasks" value={String(completed)} />
              <Fact label="Failed tasks" value={String(failed)} />
            </dl>
            <p className="mt-3 text-xs text-muted">
              Core and memory figures are browser capability hints, not utilization or free RAM. WebGPU availability is not proof of GPU execution. Offline local chunks are never shown as confirmed until the coordinator accepts them.
            </p>
            <div className="mt-3 flex gap-2">
              <Button tone="ghost" onClick={() => setOpenId(open ? null : worker.id)}>
                {open ? "Hide details" : "View details"}
              </Button>
            </div>
            {open ? (
              <div className="mt-3 space-y-1 rounded-xl bg-ink/50 p-3 text-xs text-muted">
                <p>Socket {worker.socket_connected ? "open" : "closed"} · missed beats {worker.missed_heartbeats}</p>
                <p>Joined {ago(worker.joined_at, now)}{worker.left_at ? ` · left ${ago(worker.left_at, now)}` : ""}</p>
                <p>Last measured task {formatMs(worker.last_task_ms)}</p>
                <p>Pause and resume stay on the worker device. This console cannot impersonate that browser.</p>
              </div>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
