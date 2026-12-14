import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { formatMs, shortId } from "../format";
import { Button, Card, Empty, Pill, inputClass } from "../ui";
import type { PanelProps } from "./props";

type Trial = {
  id: string;
  mode: string;
  workload: string;
  job_id: string | null;
  worker_count: number;
  task_count: number;
  completed_tasks: number;
  failed_tasks: number;
  straggler_events: number;
  wall_ms: number | null;
  median_task_ms: number | null;
  average_task_ms: number | null;
  single_device_baseline_ms: number | null;
  note: string;
  created_at: string;
};

type ModeView = { mode: string; source: string; note: string };

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export function BenchmarkLab({ data, masterToken, reportError, reload }: PanelProps) {
  const [mode, setMode] = useState<ModeView | null>(null);
  const [trials, setTrials] = useState<Trial[]>([]);
  const [busy, setBusy] = useState("");
  const [baselineMs, setBaselineMs] = useState<number | "">("");
  const [jobId, setJobId] = useState(data.jobs[0]?.id ?? "");

  useEffect(() => {
    void api.scheduleMode(data.session.id, masterToken).then(setMode).catch(() => setMode(null));
    void api.listBenchmarkTrials(data.session.id, masterToken).then(setTrials).catch(() => setTrials([]));
  }, [data.session.id, masterToken, data.config.scheduler, data.tasks.length]);

  const job = data.jobs.find((row) => row.id === jobId) ?? data.jobs[0];
  const jobTasks = useMemo(() => data.tasks.filter((task) => task.job_id === job?.id), [data.tasks, job?.id]);
  const elapsed = jobTasks.flatMap((task) =>
    task.attempts.filter((attempt) => attempt.elapsed_ms != null && attempt.result_valid === true).map((attempt) => attempt.elapsed_ms as number),
  );
  const workers = new Set(
    jobTasks.flatMap((task) => task.attempts.filter((attempt) => attempt.result_valid === true).map((attempt) => attempt.worker_id)),
  ).size;
  const stragglers = data.events.filter((event) => event.kind === "schedule.straggler" || event.kind === "schedule.speculative").length;
  const wall =
    job?.completed_at && job.created_at
      ? Math.max(0, new Date(job.completed_at).getTime() - new Date(job.created_at).getTime())
      : null;

  async function switchMode(next: string) {
    setBusy(next);
    try {
      const view = await api.setScheduleMode(data.session.id, masterToken, next);
      setMode(view);
      await reload();
    } catch (error) {
      reportError(error instanceof Error ? error.message : "Could not change scheduler mode.");
    } finally {
      setBusy("");
    }
  }

  async function recordTrial() {
    if (!job) {
      reportError("Create and complete a job before recording a trial.");
      return;
    }
    setBusy("record");
    try {
      const avg = elapsed.length === 0 ? null : elapsed.reduce((a, b) => a + b, 0) / elapsed.length;
      const row = await api.saveBenchmarkTrial(data.session.id, masterToken, {
        mode: mode?.mode ?? data.config.scheduler ?? "eager",
        workload: job.kind,
        job_id: job.id,
        worker_count: workers,
        task_count: jobTasks.length,
        completed_tasks: jobTasks.filter((task) => task.status === "COMPLETED").length,
        failed_tasks: jobTasks.filter((task) => task.status === "FAILED").length,
        straggler_events: stragglers,
        wall_ms: wall,
        median_task_ms: median(elapsed),
        average_task_ms: avg,
        single_device_baseline_ms: baselineMs === "" ? null : Number(baselineMs),
        note: `${workers} workers · ${jobTasks.length} tasks · measured from this session`,
      });
      setTrials((rows) => [row, ...rows]);
    } catch (error) {
      reportError(error instanceof Error ? error.message : "Could not save the trial.");
    } finally {
      setBusy("");
    }
  }

  const byMode = useMemo(() => {
    const map = new Map<string, Trial[]>();
    for (const trial of trials) {
      const list = map.get(trial.mode) ?? [];
      list.push(trial);
      map.set(trial.mode, list);
    }
    return map;
  }, [trials]);

  return (
    <div className="space-y-4">
      <Card title="AI vs Round-Robin">
        <p className="text-sm text-muted">
          Switch the live scheduler, run the same workload with the same connected devices, then record each trial. Figures come from Java task results — nothing is invented.
        </p>
        <dl className="mt-3 grid gap-3 sm:grid-cols-3 text-sm">
          <div>
            <dt className="text-xs text-muted">Active mode</dt>
            <dd className="mt-1 font-medium">{mode?.mode ?? data.config.scheduler ?? "eager"}</dd>
            <dd className="text-xs text-muted">{mode?.source ?? "env"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Connected workers</dt>
            <dd className="mt-1 font-medium">{data.workers.filter((worker) => worker.status === "online").length}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Recorded trials</dt>
            <dd className="mt-1 font-medium">{trials.length}</dd>
          </div>
        </dl>
        <div className="mt-3 flex flex-wrap gap-2">
          {(["round_robin", "ai", "rule", "eager"] as const).map((item) => (
            <Button key={item} tone="ghost" disabled={busy !== ""} onClick={() => void switchMode(item)}>
              Use {item}
            </Button>
          ))}
        </div>
      </Card>

      <Card title="Capture current job">
        {data.jobs.length === 0 ? (
          <Empty title="No jobs yet." body="Create a workload under Workloads, let contributors finish it, then record the trial." />
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              <select className={inputClass} value={job?.id ?? ""} onChange={(event) => setJobId(event.target.value)}>
                {data.jobs.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name} · {row.kind} · {row.status}
                  </option>
                ))}
              </select>
              <input
                className={inputClass}
                type="number"
                min={0}
                placeholder="Optional single-device baseline ms"
                value={baselineMs}
                onChange={(event) => setBaselineMs(event.target.value === "" ? "" : Number(event.target.value))}
              />
              <Button disabled={busy !== "" || !job} onClick={() => void recordTrial()}>
                Record measured trial
              </Button>
            </div>
            {job ? (
              <dl className="mt-4 grid gap-3 sm:grid-cols-4 text-sm">
                <Stat label="Wall time" value={wall == null ? "Job not completed" : formatMs(wall)} />
                <Stat label="Median task" value={formatMs(median(elapsed))} />
                <Stat label="Average task" value={elapsed.length === 0 ? "—" : formatMs(elapsed.reduce((a, b) => a + b, 0) / elapsed.length)} />
                <Stat label="Workers / tasks" value={`${workers} / ${jobTasks.length}`} />
              </dl>
            ) : null}
          </>
        )}
      </Card>

      <Card title="Comparison">
        {trials.length === 0 ? (
          <p className="text-sm text-muted">No trials recorded yet. Alternate AI and round_robin with the same devices before comparing.</p>
        ) : (
          <div className="space-y-4">
            {[...byMode.entries()].map(([key, rows]) => {
              const walls = rows.map((row) => row.wall_ms).filter((value): value is number => value != null);
              const medians = rows.map((row) => row.median_task_ms).filter((value): value is number => value != null);
              const maxWall = Math.max(...walls, 1);
              return (
                <div key={key}>
                  <div className="mb-2 flex items-center gap-2">
                    <Pill value={key} />
                    <span className="text-sm text-muted">{rows.length} trial(s)</span>
                  </div>
                  <div className="space-y-2">
                    {rows.slice(0, 6).map((row) => (
                      <div key={row.id} className="text-sm">
                        <div className="mb-1 flex justify-between gap-3 text-xs text-muted">
                          <span>
                            {row.workload} · {row.worker_count} workers · {shortId(row.id)}
                          </span>
                          <span>{row.wall_ms == null ? "—" : formatMs(row.wall_ms)}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-ink">
                          <div
                            className="h-full rounded-full bg-accent"
                            style={{ width: `${row.wall_ms == null ? 0 : Math.max(4, (row.wall_ms / maxWall) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    Avg wall {formatMs(walls.length === 0 ? null : walls.reduce((a, b) => a + b, 0) / walls.length)} · median task{" "}
                    {formatMs(median(medians))}
                  </p>
                </div>
              );
            })}
            {byMode.has("ai") && byMode.has("round_robin") ? (
              <p className="text-sm text-muted">
                Both modes have measured trials. Compare averages above — do not claim AI is faster unless the measured walls support it.
              </p>
            ) : (
              <p className="text-sm text-muted">Record at least one AI trial and one round_robin trial for a fair comparison.</p>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 font-medium">{value}</dd>
    </div>
  );
}
