import { useState } from "react";
import { ago, formatMs, shortId } from "../format";
import { Button, Empty } from "../ui";
import type { DashboardData, Task, Worker } from "../types";
import type { PanelProps } from "./props";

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

export function connectionBadge(worker: Worker, activeTasks: Task[], nowMs: number): "Online" | "Disconnected" | "Left" {
  if (worker.status === "left") return "Left";
  const state = ownerContributorState(worker, activeTasks, nowMs);
  if (state === "Online and Working") return "Online";
  return "Disconnected";
}

export type ContributorWorkStats = {
  active: number;
  completed: number;
  failed: number;
  totalAssigned: number;
  percent: number | null;
};

/** Server-confirmed contribution counts for one worker. Failed/invalid results are not counted as completed. */
export function contributorWorkStats(workerId: string, tasks: Task[]): ContributorWorkStats {
  const active = tasks.filter(
    (task) => task.assigned_worker_id === workerId && (task.status === "ASSIGNED" || task.status === "RUNNING"),
  ).length;
  const completed = tasks.filter((task) =>
    task.attempts.some((attempt) => attempt.worker_id === workerId && attempt.result_valid === true),
  ).length;
  const failed = tasks.filter((task) =>
    task.attempts.some((attempt) => attempt.worker_id === workerId && attempt.result_valid === false),
  ).length;
  const touched = new Set<string>();
  for (const task of tasks) {
    if (task.assigned_worker_id === workerId && (task.status === "ASSIGNED" || task.status === "RUNNING")) {
      touched.add(task.id);
    }
    if (task.attempts.some((attempt) => attempt.worker_id === workerId)) {
      touched.add(task.id);
    }
  }
  const totalAssigned = touched.size;
  const percent = totalAssigned === 0 ? null : Math.min(100, Math.round((completed / totalAssigned) * 1000) / 10);
  return { active, completed, failed, totalAssigned, percent };
}

export function fleetSummary(data: DashboardData, nowMs: number) {
  const workers = data.workers.filter((worker) => worker.status !== "left");
  let online = 0;
  let offline = 0;
  let active = 0;
  let completedTasks = 0;
  for (const worker of data.workers) {
    const activeTasks = data.tasks.filter(
      (task) => task.assigned_worker_id === worker.id && (task.status === "ASSIGNED" || task.status === "RUNNING"),
    );
    const badge = connectionBadge(worker, activeTasks, nowMs);
    if (badge === "Online") online += 1;
    else if (badge === "Disconnected") offline += 1;
    if (activeTasks.length > 0 && worker.status !== "left") active += 1;
    completedTasks += contributorWorkStats(worker.id, data.tasks).completed;
  }
  return {
    total: workers.length,
    online,
    offline,
    active,
    completedTasks,
  };
}

function deviceLabel(value: string): string {
  const lower = value.toLowerCase();
  if (lower === "mobile") return "Mobile";
  if (lower === "tablet") return "Tablet";
  if (lower === "desktop") return "Desktop";
  return value || "Device";
}

function serverConfirmedProgress(task: Task | undefined): string {
  if (!task) return "None";
  if (task.checkpoint_step != null) return `Checkpoint unit ${task.checkpoint_step} (server-confirmed)`;
  if (task.status === "COMPLETED") return "Task completed (server-confirmed)";
  return `${task.status} · no server checkpoint yet`;
}

function badgeTone(value: string): string {
  if (value === "Online" || value === "Online and Working") return "bg-ok/15 text-ok";
  if (value === "Working Offline" || value === "Recovery Required") return "bg-warn/15 text-warn";
  if (value === "Left" || value === "Completed") return "bg-white/10 text-muted";
  return "bg-bad/15 text-bad";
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

  const summary = fleetSummary(data, now);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5" data-testid="fleet-summary">
        <SummaryBox label="Total Contributors" value={String(summary.total)} />
        <SummaryBox label="Online" value={String(summary.online)} />
        <SummaryBox label="Offline" value={String(summary.offline)} />
        <SummaryBox label="Active" value={String(summary.active)} />
        <SummaryBox label="Completed Tasks" value={String(summary.completedTasks)} />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {data.workers.map((worker) => {
          const activeTasks = data.tasks.filter(
            (task) => task.assigned_worker_id === worker.id && (task.status === "ASSIGNED" || task.status === "RUNNING"),
          );
          const stats = contributorWorkStats(worker.id, data.tasks);
          const activeJob = activeTasks[0] ? data.jobs.find((job) => job.id === activeTasks[0].job_id) : null;
          const open = openId === worker.id;
          const presence = ownerContributorState(worker, activeTasks, now);
          const badge = connectionBadge(worker, activeTasks, now);
          return (
            <article key={worker.id} className="rounded-2xl border border-line bg-card/90 p-4">
              <header className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{worker.display_name}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-muted">
                    {shortId(worker.id)} · {deviceLabel(worker.device_type)}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-medium ${badgeTone(badge)}`}>
                    {badge}
                  </span>
                  <p className="mt-1 text-[11px] text-muted">{ago(worker.last_seen_at, now)}</p>
                </div>
              </header>

              <div className="mt-3 grid grid-cols-3 gap-2">
                <CapabilityBox
                  title="CPU"
                  value={worker.hardware_concurrency == null ? "—" : String(worker.hardware_concurrency)}
                  unit={worker.hardware_concurrency == null ? undefined : "cores"}
                  detail={worker.benchmark_ms == null ? "Benchmark not reported" : formatMs(worker.benchmark_ms)}
                />
                <CapabilityBox
                  title="GPU"
                  value={worker.gpu_available ? "WebGPU" : "None"}
                  detail={worker.gpu_available ? "Available · no util. telemetry" : "Not reported"}
                />
                <CapabilityBox
                  title="Memory"
                  value={worker.device_memory_gb == null ? "—" : String(worker.device_memory_gb)}
                  unit={worker.device_memory_gb == null ? undefined : "GB approx"}
                  detail={worker.device_memory_gb == null ? "Not reported" : "deviceMemory hint"}
                />
              </div>

              <div className="mt-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                  <p className="font-medium text-text">Verified contribution</p>
                  <p className="text-muted">
                    {stats.completed} done · {stats.active} active · {stats.failed} failed
                    {stats.percent != null ? ` · ${stats.percent}%` : ""}
                  </p>
                </div>
                {stats.percent != null ? (
                  <div
                    className="mt-2 h-2 overflow-hidden rounded-full bg-ink"
                    role="progressbar"
                    aria-valuenow={stats.percent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Verified contribution progress"
                  >
                    <div className="h-full rounded-full bg-ok" style={{ width: `${stats.percent}%` }} />
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-muted">No assigned tasks yet · percentage hidden</p>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="truncate text-[11px] text-muted">
                  {activeJob ? activeJob.name : "No active workload"}
                </p>
                <Button tone="ghost" onClick={() => setOpenId(open ? null : worker.id)}>
                  {open ? "Hide details" : "View details"}
                </Button>
              </div>

              {open ? (
                <div className="mt-3 space-y-2 rounded-xl border border-line bg-ink/40 p-3 text-xs text-muted" data-testid="fleet-details">
                  <DetailRow label="Presence" value={presence} />
                  <DetailRow label="Browser" value={worker.browser || "—"} />
                  <DetailRow label="Device" value={deviceLabel(worker.device_type)} />
                  <DetailRow
                    label="Logical processors"
                    value={worker.hardware_concurrency == null ? "Not reported" : String(worker.hardware_concurrency)}
                  />
                  <DetailRow
                    label="Memory"
                    value={
                      worker.device_memory_gb == null
                        ? "Not reported"
                        : `${worker.device_memory_gb} GB approximate (navigator.deviceMemory)`
                    }
                  />
                  <DetailRow
                    label="WebGPU"
                    value={worker.gpu_available ? "Adapter reported · not proof of GPU execution" : "Not reported"}
                  />
                  <DetailRow label="CPU benchmark" value={formatMs(worker.benchmark_ms)} />
                  <DetailRow label="GPU benchmark" value="Not collected by coordinator" />
                  <DetailRow label="Last task speed" value={formatMs(worker.last_task_ms)} />
                  <DetailRow label="Last heartbeat" value={ago(worker.last_seen_at, now)} />
                  <DetailRow
                    label="Connection"
                    value={`${worker.socket_connected ? "socket open" : "socket closed"} · missed ${worker.missed_heartbeats}`}
                  />
                  <DetailRow label="Active workload" value={activeJob ? `${activeJob.name} (${activeJob.kind})` : "None"} />
                  <DetailRow label="Assigned task" value={activeTasks[0] ? shortId(activeTasks[0].id) : "None"} />
                  <DetailRow label="Current tasks" value={String(stats.active)} />
                  <DetailRow label="Completed tasks (server-confirmed)" value={String(stats.completed)} />
                  <DetailRow label="Failed tasks" value={String(stats.failed)} />
                  <DetailRow label="Server-confirmed progress" value={serverConfirmedProgress(activeTasks[0])} />
                  <DetailRow label="Local unsynced progress" value="Not visible to owner until Java accepts" />
                  <DetailRow
                    label="Joined"
                    value={`${ago(worker.joined_at, now)}${worker.left_at ? ` · left ${ago(worker.left_at, now)}` : ""}`}
                  />
                  <p className="pt-1 text-[11px] leading-4">
                    CPU/GPU utilization and free RAM are not collected. Capability figures are browser reports, not live usage.
                  </p>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
    </div>
  );
}

function SummaryBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-card/90 px-3 py-3">
      <p className="text-[11px] uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function CapabilityBox({
  title,
  value,
  unit,
  detail,
}: {
  title: string;
  value: string;
  unit?: string;
  detail: string;
}) {
  return (
    <div className="rounded-xl border border-line bg-elevated/40 px-2.5 py-2">
      <p className="text-[10px] font-medium uppercase tracking-[0.12em] text-muted">{title}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums leading-none">
        {value}
        {unit ? <span className="ml-1 text-[10px] font-medium text-muted">{unit}</span> : null}
      </p>
      <p className="mt-1 truncate text-[10px] text-muted">{detail}</p>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span>{label}</span>
      <span className="max-w-[60%] text-right text-text">{value}</span>
    </div>
  );
}
