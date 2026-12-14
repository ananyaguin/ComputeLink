import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { formatMs, shortId } from "../format";
import { aiOrigin } from "../origin";
import { Button, Empty } from "../ui";
import type { Job, Task, Worker } from "../types";
import { contributorWorkStats } from "./Fleet";
import type { PanelProps } from "./props";

type DecisionRow = {
  id: string;
  task_id: string;
  worker_id: string;
  mode: string;
  decision: string;
  reason: string;
  predicted_ms: number | null;
  created_at: string;
};

type AdviceWorker = {
  worker_id: string;
  eligible: boolean;
  suitability: number;
  failure_risk: number;
  predicted_ms: number | null;
  duration_method: string;
  expected_ms: number | null;
};

type Advice = {
  applied: boolean;
  recommended_worker_id: string | null;
  task_id: string | null;
  reasons: string[];
  workers: AdviceWorker[];
  models: {
    duration_trained: boolean;
    failure_trained: boolean;
    data_source?: string | null;
    duration_model?: string | null;
    duration_holdout_mae_ms?: number | null;
    duration_rows?: number | null;
  };
};

type ModeView = { mode: string; source: string; note: string };

type Trial = {
  id: string;
  mode: string;
  workload: string;
  worker_count: number;
  completed_tasks: number;
  failed_tasks: number;
  wall_ms: number | null;
  average_task_ms: number | null;
  median_task_ms: number | null;
  note: string;
  created_at: string;
};

const MODES = [
  {
    id: "eager",
    title: "Eager",
    blurb: "Oldest pending task goes to the worker requesting work.",
  },
  {
    id: "rule",
    title: "Rule-Based",
    blurb: "Uses benchmark and configured rules to select task sizes.",
  },
  {
    id: "round_robin",
    title: "Round Robin",
    blurb: "Distributes work using the existing round-robin policy.",
  },
  {
    id: "ai",
    title: "AI Scheduling",
    blurb: "Predicts which available contributor is likely to finish faster.",
  },
] as const;

function complexity(task: Task, job: Job | undefined): number {
  if (job?.kind === "mandelbrot" && job.params) {
    const cols = Math.max(1, job.params.cols ?? 1);
    const rows = Math.max(1, job.params.rows ?? 1);
    const maxIter = job.params.max_iter ?? 1;
    const tile = (job.params.width / cols) * (job.params.height / rows);
    return (tile * maxIter) / Math.max(1, job.params.zoom || 1);
  }
  return Math.max(0, task.end_unit - task.start_unit);
}

export function predictionSource(advice: Advice | null, aiState: "loading" | "ready" | "down"): string {
  if (aiState === "down") return "Deterministic Fallback";
  if (aiState === "loading" || advice == null) return "Loading…";
  if (advice.models.data_source === "synthetic") return "Demonstration Model";
  if (advice.models.duration_trained) return "Trained ML";
  return "Demonstration Prediction";
}

/** Verified attempts / (verified + failed/expired). Not completed/total tasks. */
export function workerReliability(workerId: string, tasks: Task[]): { label: string; note: string } {
  let ok = 0;
  let bad = 0;
  for (const task of tasks) {
    for (const attempt of task.attempts) {
      if (attempt.worker_id !== workerId) continue;
      if (attempt.result_valid === true) ok += 1;
      else if (attempt.result_valid === false || attempt.status === "expired") bad += 1;
    }
  }
  const decided = ok + bad;
  if (decided === 0) return { label: "Not enough data", note: "No finished attempts" };
  return {
    label: `${Math.round((ok / decided) * 100)}%`,
    note: `${ok} verified · ${bad} failed/expired`,
  };
}

function ruleEstimateMs(worker: Worker, tasks: Task[], jobs: Job[], benchmarkIters: number): number | null {
  if (worker.benchmark_ms == null) return null;
  let sampleUnits = 0;
  for (const task of tasks) {
    for (const attempt of task.attempts) {
      if (attempt.worker_id !== worker.id || attempt.result_valid !== true) continue;
      const job = jobs.find((item) => item.id === task.job_id);
      if (job?.kind === "hash_chain" || job?.kind === "sum_squares" || job?.kind === "monte_carlo_pi") {
        sampleUnits = Math.max(sampleUnits, task.end_unit - task.start_unit);
      }
    }
  }
  if (sampleUnits <= 0) return null;
  return worker.benchmark_ms * (sampleUnits / Math.max(1, benchmarkIters));
}

function actualDurationForDecision(row: DecisionRow, tasks: Task[]): number | null {
  const task = tasks.find((item) => item.id === row.task_id);
  if (!task) return null;
  const attempt = [...task.attempts]
    .reverse()
    .find((item) => item.worker_id === row.worker_id && item.elapsed_ms != null);
  return attempt?.elapsed_ms ?? null;
}

export function javaAppliedLabel(advice: Advice | null, decisions: DecisionRow[]): string {
  if (!advice?.recommended_worker_id) return "No recommendation";
  const latest = decisions.find((row) => row.decision.includes("ai") || row.mode === "ai");
  if (latest && latest.worker_id === advice.recommended_worker_id && latest.decision.includes("ai")) {
    return "Java recorded an AI-assisted claim";
  }
  return "Recommendation only · Java assigns at claim time";
}

/** Isolated synthetic rows for demo training — never written to coordinator history. */
export function demonstrationTrainRows(count = 48): Record<string, number | boolean>[] {
  const rows: Record<string, number | boolean>[] = [];
  for (let index = 0; index < count; index += 1) {
    const complexity = 1_000 * (index + 1);
    const benchmark = 20 + (index % 5) * 10;
    rows.push({
      elapsed_ms: Math.round(complexity / 40 + benchmark),
      complexity,
      benchmark_ms: benchmark,
      inflight: index % 3,
      missed_heartbeats: index % 2,
      heartbeat_reliability: 1,
      recent_failures: 0,
      disconnect_count: 0,
      became_unavailable: index % 2 === 0,
    });
  }
  return rows;
}

export function Scheduler({ data, masterToken, reportError, reload }: PanelProps) {
  const present = data.workers.filter((worker) => worker.status !== "left");
  const benchmarkIters = data.settings.benchmark_iters;
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [aiState, setAiState] = useState<"loading" | "ready" | "down">("loading");
  const [trainNote, setTrainNote] = useState("");
  const [training, setTraining] = useState(false);
  const [decisions, setDecisions] = useState<DecisionRow[]>([]);
  const [mode, setMode] = useState<ModeView | null>(null);
  const [trials, setTrials] = useState<Trial[]>([]);
  const [busyMode, setBusyMode] = useState("");
  const [showStrategyHelp, setShowStrategyHelp] = useState(false);
  const [demoTraining, setDemoTraining] = useState(false);
  const [adviceKey, setAdviceKey] = useState(0);

  const signature = [
    data.settings.benchmark_iters,
    data.config.scheduler,
    ...data.workers.map((worker) => `${worker.id}:${worker.status}:${worker.missed_heartbeats}:${worker.benchmark_ms}`),
    ...data.tasks.map((task) => `${task.id}:${task.status}:${task.attempt_number}`),
  ].join("|");

  const activeMode = mode?.mode ?? data.config.scheduler ?? "eager";

  useEffect(() => {
    void api.scheduleDecisions(data.session.id, masterToken).then(setDecisions).catch(() => setDecisions([]));
    void api.scheduleMode(data.session.id, masterToken).then(setMode).catch(() => setMode(null));
    void api
      .listBenchmarkTrials(data.session.id, masterToken)
      .then((rows) => setTrials(rows as Trial[]))
      .catch(() => setTrials([]));
  }, [data.session.id, masterToken, signature]);

  useEffect(() => {
    const jobs = new Map(data.jobs.map((job) => [job.id, job]));
    const controller = new AbortController();
    const workers = present.map((worker) => workerPayload(worker, data.tasks, data.events));
    const tasks = data.tasks.map((task) => ({
      id: task.id,
      kind: jobs.get(task.job_id)?.kind ?? "hash_chain",
      status: task.status,
      complexity: complexity(task, jobs.get(task.job_id)),
    }));
    const history = data.tasks.flatMap((task) => {
      const job = jobs.get(task.job_id);
      return task.attempts
        .filter((attempt) => attempt.elapsed_ms != null && attempt.result_valid === true)
        .map((attempt) => ({
          worker_id: attempt.worker_id,
          kind: job?.kind ?? "hash_chain",
          complexity: complexity(task, job),
          elapsed_ms: attempt.elapsed_ms,
        }));
    });
    setAiState("loading");
    void fetch(`${aiOrigin()}/v1/allocate/recommend`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        workers,
        tasks,
        history,
        benchmark_iters: data.settings.benchmark_iters,
      }),
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("prediction request failed");
        setAdvice((await response.json()) as Advice);
        setAiState("ready");
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setAdvice(null);
        setAiState("down");
      });
    return () => controller.abort();
  }, [signature, adviceKey]);

  const overview = useMemo(() => {
    const online = data.workers.filter((worker) => worker.status === "online").length;
    const active = data.workers.filter((worker) =>
      data.tasks.some(
        (task) => task.assigned_worker_id === worker.id && (task.status === "ASSIGNED" || task.status === "RUNNING"),
      ),
    ).length;
    const completed = data.tasks.filter((task) => task.status === "COMPLETED").length;
    return {
      total: present.length,
      online,
      active,
      completed,
      mode: activeMode,
      ai: predictionSource(advice, aiState),
    };
  }, [data.workers, data.tasks, present.length, activeMode, advice, aiState]);

  const rankedAdvice = useMemo(() => {
    if (!advice) return [];
    return [...advice.workers].sort((a, b) => b.suitability - a.suitability);
  }, [advice]);

  const recommended = advice?.recommended_worker_id
    ? data.workers.find((worker) => worker.id === advice.recommended_worker_id)
    : null;
  const recommendedRow = rankedAdvice.find((row) => row.worker_id === advice?.recommended_worker_id) ?? null;
  const runnerUp = rankedAdvice.find((row) => row.worker_id !== advice?.recommended_worker_id && row.eligible) ?? null;
  const savedMs =
    recommendedRow?.predicted_ms != null && runnerUp?.predicted_ms != null
      ? Math.max(0, runnerUp.predicted_ms - recommendedRow.predicted_ms)
      : null;

  const measuredSamples = useMemo(() => {
    let count = 0;
    for (const task of data.tasks) {
      for (const attempt of task.attempts) {
        if (attempt.elapsed_ms != null && attempt.result_valid === true) count += 1;
      }
    }
    return count;
  }, [data.tasks]);

  async function switchMode(next: string) {
    setBusyMode(next);
    try {
      const view = await api.setScheduleMode(data.session.id, masterToken, next);
      setMode(view);
      await reload();
    } catch (error) {
      reportError(error instanceof Error ? error.message : "Could not change scheduler mode.");
    } finally {
      setBusyMode("");
    }
  }

  const comparisonModes = ["ai", "round_robin"] as const;
  const comparison = comparisonModes.map((item) => {
    const rows = trials.filter((trial) => trial.mode === item);
    if (rows.length === 0) return { mode: item, trials: 0, wall: null as number | null, avg: null as number | null, completed: 0, failed: 0 };
    const wall = rows.reduce((sum, row) => sum + (row.wall_ms ?? 0), 0) / rows.length;
    const avg =
      rows.reduce((sum, row) => sum + (row.average_task_ms ?? row.median_task_ms ?? 0), 0) /
      Math.max(1, rows.filter((row) => row.average_task_ms != null || row.median_task_ms != null).length || 1);
    return {
      mode: item,
      trials: rows.length,
      wall: Number.isFinite(wall) && wall > 0 ? wall : null,
      avg: Number.isFinite(avg) && avg > 0 ? avg : null,
      completed: rows.reduce((sum, row) => sum + row.completed_tasks, 0),
      failed: rows.reduce((sum, row) => sum + row.failed_tasks, 0),
    };
  });
  const hasRealComparison = comparison.some((row) => row.trials > 0);

  return (
    <div className="space-y-5">
      {/* 1. Network Overview */}
      <section>
        <SectionLabel>Network Overview</SectionLabel>
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          <OverviewCard label="Total Contributors" value={String(overview.total)} />
          <OverviewCard label="Online" value={String(overview.online)} tone="ok" />
          <OverviewCard label="Active Workers" value={String(overview.active)} tone="accent" />
          <OverviewCard label="Tasks Completed" value={String(overview.completed)} tone="ok" />
          <OverviewCard label="Scheduling Mode" value={overview.mode} />
          <OverviewCard label="AI Model Status" value={overview.ai} tone={aiState === "down" ? "warn" : "accent"} />
        </div>
      </section>

      {/* 2. Scheduling Strategy */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionLabel>Scheduling Strategy</SectionLabel>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-line px-2.5 py-1 text-[11px] text-muted" title="Python AI may recommend. Java makes the final assignment.">
              Assignment Authority: Java Coordinator
            </span>
            <button type="button" className="text-[11px] text-accent hover:underline" onClick={() => setShowStrategyHelp((value) => !value)}>
              {showStrategyHelp ? "Hide help" : "View details"}
            </button>
          </div>
        </div>
        {showStrategyHelp ? (
          <p className="mt-2 text-xs text-muted">
            Python AI recommends contributors. The Java coordinator remains the only authority that assigns tasks at claim time. Mode changes use the existing schedule/mode API.
          </p>
        ) : null}
        <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {MODES.map((item) => {
            const selected = activeMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                disabled={busyMode !== ""}
                onClick={() => void switchMode(item.id)}
                className={`rounded-2xl border p-3 text-left transition ${
                  selected ? "border-accent/60 bg-accent/10 shadow-[0_0_0_1px_rgba(66,205,176,0.25)]" : "border-line bg-card/80 hover:border-accent/30"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold">{item.title}</p>
                  {selected ? <span className="rounded-full bg-accent/20 px-2 py-0.5 text-[10px] text-accent">Active</span> : null}
                </div>
                <p className="mt-2 text-xs leading-5 text-muted">{item.blurb}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* 3. AI Prediction Intelligence */}
      <section className="rounded-2xl border border-indigo-400/30 bg-gradient-to-br from-[#12182b] via-[#151c33] to-[#101826] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-indigo-200/80">AI Scheduling Intelligence</p>
            <h2 className="mt-1 text-lg font-semibold text-text">Predicting the most suitable contributor for each workload.</h2>
          </div>
          <span className="rounded-full border border-indigo-300/30 bg-indigo-400/10 px-2.5 py-1 text-[11px] text-indigo-100">
            {predictionSource(advice, aiState)}
          </span>
        </div>

        <div className="mt-4 grid gap-3 lg:grid-cols-[0.9fr_1.4fr_1fr]">
          <div className="rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-muted">Model Status</p>
            <dl className="mt-3 space-y-2 text-sm">
              <Mini label="Model type" value={advice?.models.duration_model ?? (aiState === "down" ? "Unavailable" : "Pending")} />
              <Mini
                label="Training status"
                value={
                  aiState === "down"
                    ? "Service down"
                    : advice?.models.duration_trained
                      ? advice.models.data_source === "synthetic"
                        ? "Demonstration trained"
                        : "Trained"
                      : "Untrained"
                }
              />
              <Mini label="Measured samples" value={`${measuredSamples} / 24 required`} />
              <Mini label="Holdout MAE" value={advice?.models.duration_holdout_mae_ms != null ? `${advice.models.duration_holdout_mae_ms} ms` : "—"} />
              <Mini label="Source" value={predictionSource(advice, aiState)} />
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button
                disabled={training || demoTraining}
                onClick={() => {
                  setTraining(true);
                  setTrainNote("");
                  void api
                    .trainSchedule(data.session.id, masterToken)
                    .then((result) => {
                      setTrainNote(
                        typeof result.note === "string"
                          ? result.note
                          : "Training request accepted. Holdout metrics come from the prediction service.",
                      );
                      setAdviceKey((value) => value + 1);
                    })
                    .catch((error: unknown) => {
                      const message = error instanceof Error ? error.message : "Training failed.";
                      setTrainNote(message);
                      reportError(message);
                    })
                    .finally(() => setTraining(false));
                }}
              >
                {training ? "Training…" : "Train Model"}
              </Button>
              <Button
                tone="ghost"
                disabled={training || demoTraining || aiState === "down"}
                onClick={() => {
                  setDemoTraining(true);
                  setTrainNote("");
                  void fetch(`${aiOrigin()}/v1/train`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ rows: demonstrationTrainRows(), source: "synthetic" }),
                  })
                    .then(async (response) => {
                      if (!response.ok) throw new Error("Demonstration training failed.");
                      setTrainNote(
                        "Demonstration Dataset trained on synthetic rows only. Not written to session history or MySQL. Labels show Demonstration Model.",
                      );
                      setAdviceKey((value) => value + 1);
                    })
                    .catch((error: unknown) => {
                      const message = error instanceof Error ? error.message : "Demonstration training failed.";
                      setTrainNote(message);
                      reportError(message);
                    })
                    .finally(() => setDemoTraining(false));
                }}
              >
                {demoTraining ? "Demo training…" : "Demonstration Dataset"}
              </Button>
            </div>
            {trainNote ? <p className="mt-2 text-xs text-muted">{trainNote}</p> : null}
            <p className="mt-2 text-[11px] text-muted">
              Train Model needs ≥24 successful measured durations in this session. Demonstration Dataset trains the Python model on isolated synthetic rows and never mixes them into coordinator history.
            </p>
          </div>

          <div className="rounded-xl border border-white/10 bg-black/20 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-muted">Contributor Suitability</p>
            {aiState === "down" ? (
              <p className="mt-3 text-sm text-warn">Deterministic Fallback · prediction service unreachable at {aiOrigin()}.</p>
            ) : aiState === "loading" || advice == null ? (
              <p className="mt-3 text-sm text-muted">Requesting recommendation…</p>
            ) : (
              <div className="mt-3 space-y-3">
                {!advice.models.duration_trained ? (
                  <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-2 py-1.5 text-[11px] text-amber-100">
                    Demonstration Prediction · model is not trained on measured rows yet.
                  </p>
                ) : null}
                {rankedAdvice.map((row) => {
                  const worker = data.workers.find((item) => item.id === row.worker_id);
                  const maxSuit = Math.max(0.01, ...rankedAdvice.map((item) => item.suitability));
                  return (
                    <div key={row.worker_id}>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-text">
                          {worker?.display_name ?? shortId(row.worker_id)}
                          {row.worker_id === advice.recommended_worker_id ? " · recommended" : ""}
                          {!row.eligible ? " · unavailable" : ""}
                        </span>
                        <span className="tabular-nums text-muted">{Math.round(row.suitability * 100)}%</span>
                      </div>
                      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-indigo-300"
                          style={{ width: `${Math.max(4, (row.suitability / maxSuit) * 100)}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-muted">
                        CPU {formatMs(worker?.benchmark_ms)} · cores {worker?.hardware_concurrency ?? "—"} · GPU{" "}
                        {worker?.gpu_available ? "yes" : "no"} · mem {worker?.device_memory_gb == null ? "—" : `${worker.device_memory_gb} GB hint`} ·
                        pred {row.predicted_ms == null ? "—" : formatMs(row.predicted_ms)} · {row.eligible ? "available" : "busy/offline"}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-accent/30 bg-accent/10 p-3">
            <p className="text-[11px] uppercase tracking-[0.12em] text-accent">AI Recommendation</p>
            {aiState === "down" ? (
              <p className="mt-3 text-sm text-muted">No ML recommendation. Java uses {activeMode}.</p>
            ) : (
              <>
                <p className="mt-3 text-xl font-semibold">
                  {recommended?.display_name ?? (advice?.recommended_worker_id ? shortId(advice.recommended_worker_id) : "None")}
                </p>
                <p className="mt-2 text-xs leading-5 text-muted">
                  {(advice?.reasons[0] ?? "Waiting for model output.").slice(0, 180)}
                </p>
                <dl className="mt-3 space-y-2 text-sm">
                  <Mini label="Predicted duration" value={recommendedRow?.predicted_ms == null ? "—" : formatMs(recommendedRow.predicted_ms)} />
                  <Mini label="Est. time saved vs next" value={savedMs == null ? "—" : formatMs(savedMs)} />
                  <Mini label="Java assignment status" value={javaAppliedLabel(advice, decisions)} />
                  <Mini label="Prediction label" value={predictionSource(advice, aiState)} />
                </dl>
              </>
            )}
          </div>
        </div>
      </section>

      {/* 4. Contributor Performance */}
      <section>
        <SectionLabel>Contributor Performance</SectionLabel>
        {present.length === 0 ? (
          <Empty title="No contributors yet." body="Join a device. Measured benchmarks and task times appear after real work." />
        ) : (
          <div className="mt-2 grid gap-3 lg:grid-cols-2">
            {present.map((worker) => {
              const stats = contributorWorkStats(worker.id, data.tasks);
              const reliability = workerReliability(worker.id, data.tasks);
              const estimate = ruleEstimateMs(worker, data.tasks, data.jobs, benchmarkIters);
              let expired = 0;
              for (const task of data.tasks) {
                for (const attempt of task.attempts) {
                  if (attempt.worker_id === worker.id && attempt.status === "expired") expired += 1;
                }
              }
              return (
                <article key={worker.id} className="rounded-2xl border border-line bg-card/90 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{worker.display_name}</p>
                      <p className="font-mono text-[11px] text-muted">{shortId(worker.id)}</p>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] ${
                        worker.status === "online" ? "bg-ok/15 text-ok" : "bg-bad/15 text-bad"
                      }`}
                    >
                      {worker.status === "online" ? "Online" : "Offline"}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                    <Metric label="CPU bench" value={formatMs(worker.benchmark_ms)} />
                    <Metric label="Last task" value={formatMs(worker.last_task_ms)} />
                    <Metric label="Rule estimate" value={estimate == null ? "—" : formatMs(estimate)} />
                    <Metric label="Verified" value={String(stats.completed)} />
                    <Metric label="Failed" value={String(stats.failed)} />
                    <Metric label="Expired" value={String(expired)} />
                  </div>
                  <p className="mt-2 text-[11px] text-muted">
                    Reliability {reliability.label}
                    {reliability.note ? ` · ${reliability.note}` : ""} · cores {worker.hardware_concurrency ?? "—"}
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* AI vs Round Robin */}
      <section>
        <SectionLabel>AI vs Round Robin Comparison</SectionLabel>
        {!hasRealComparison ? (
          <p className="mt-2 rounded-xl border border-line bg-card/70 px-3 py-3 text-xs text-muted">
            No comparable measured trials yet. Record AI and round_robin trials in Benchmark Lab with the same workload and devices. Demonstration speedups are not shown here.
          </p>
        ) : (
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {comparison.map((row) => (
              <div key={row.mode} className="rounded-2xl border border-line bg-card/90 p-3">
                <p className="text-sm font-semibold">{row.mode}</p>
                <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  <Metric label="Trials" value={String(row.trials)} />
                  <Metric label="Avg wall" value={row.wall == null ? "—" : formatMs(row.wall)} />
                  <Metric label="Avg task" value={row.avg == null ? "—" : formatMs(row.avg)} />
                  <Metric label="Completed / failed" value={`${row.completed} / ${row.failed}`} />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 5. Allocation Decision History */}
      <section>
        <SectionLabel>Allocation Decision History</SectionLabel>
        {decisions.length === 0 ? (
          <Empty title="No allocation decisions yet." body="Decisions appear after workers claim tasks through the Java coordinator." />
        ) : (
          <div className="mt-2 overflow-x-auto rounded-2xl border border-line bg-card/80">
            <table className="w-full text-left text-sm">
              <thead className="text-[11px] uppercase tracking-[0.08em] text-muted">
                <tr>
                  <th className="px-3 py-2 font-normal">Task</th>
                  <th className="px-3 py-2 font-normal">Assigned Worker</th>
                  <th className="px-3 py-2 font-normal">Strategy</th>
                  <th className="px-3 py-2 font-normal">Predicted</th>
                  <th className="px-3 py-2 font-normal">Actual</th>
                  <th className="px-3 py-2 font-normal">Status</th>
                </tr>
              </thead>
              <tbody>
                {decisions.slice(0, 20).map((row) => {
                  const actual = actualDurationForDecision(row, data.tasks);
                  const task = data.tasks.find((item) => item.id === row.task_id);
                  return (
                    <tr key={row.id} className="border-t border-line/80">
                      <td className="px-3 py-2 font-mono text-xs">{shortId(row.task_id)}</td>
                      <td className="px-3 py-2 font-mono text-xs">{shortId(row.worker_id)}</td>
                      <td className="px-3 py-2">
                        {row.mode}
                        <span className="block text-[11px] text-muted">{row.decision}</span>
                      </td>
                      <td className="px-3 py-2">{row.predicted_ms == null ? "—" : formatMs(row.predicted_ms)}</td>
                      <td className="px-3 py-2">{actual == null ? "—" : formatMs(actual)}</td>
                      <td className="px-3 py-2 text-xs text-muted">
                        {task?.status ?? "recorded"}
                        {row.decision.includes("fallback") ? " · fallback" : ""}
                        {row.decision.includes("ai") ? " · AI rec. considered" : ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function workerPayload(worker: Worker, tasks: Task[], events: { kind: string; message: string }[]) {
  let failures = 0;
  for (const task of tasks) {
    for (const attempt of task.attempts) {
      if (attempt.worker_id !== worker.id) continue;
      if (attempt.result_valid === false || attempt.status === "expired") failures += 1;
    }
  }
  const inflight = tasks.filter(
    (task) => task.assigned_worker_id === worker.id && (task.status === "ASSIGNED" || task.status === "RUNNING"),
  ).length;
  return {
    id: worker.id,
    available: worker.status === "online",
    benchmark_ms: worker.benchmark_ms,
    inflight,
    missed_heartbeats: worker.missed_heartbeats,
    heartbeat_reliability: 1 / (1 + worker.missed_heartbeats),
    recent_failures: failures,
    disconnect_count: events.filter(
      (event) =>
        (event.kind === "worker.disconnected" || event.kind === "worker.offline") &&
        event.message.includes(worker.display_name),
    ).length,
  };
}

function SectionLabel({ children }: { children: string }) {
  return <h2 className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted">{children}</h2>;
}

function OverviewCard({ label, value, tone }: { label: string; value: string; tone?: "ok" | "accent" | "warn" }) {
  const bg =
    tone === "ok"
      ? "bg-ok/10 border-ok/20"
      : tone === "warn"
        ? "bg-warn/10 border-warn/20"
        : tone === "accent"
          ? "bg-accent/10 border-accent/20"
          : "bg-card/90 border-line";
  return (
    <div className={`rounded-2xl border px-3 py-3 ${bg}`}>
      <p className="text-[10px] uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="mt-1 truncate text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="max-w-[60%] text-right text-xs text-text">{value}</dd>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-elevated/40 px-2 py-2">
      <p className="text-[10px] text-muted">{label}</p>
      <p className="mt-1 text-sm font-semibold tabular-nums">{value}</p>
    </div>
  );
}
