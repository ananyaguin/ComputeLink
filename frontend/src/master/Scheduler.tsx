import { useEffect, useState } from "react";
import { api } from "../api";
import { formatMs, shortId } from "../format";
import { aiOrigin } from "../origin";
import { Button, Card, Empty, Pill } from "../ui";
import type { Job, Task, Worker } from "../types";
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
  };
};

function complexity(task: Task, job: Job | undefined): number {
  if (job?.kind === "mandelbrot" && job.params) {
    const tile = (job.params.width / Math.max(1, job.params.cols)) * (job.params.height / Math.max(1, job.params.rows));
    return (tile * job.params.max_iter) / Math.max(1, job.params.zoom || 1);
  }
  return Math.max(0, task.end_unit - task.start_unit);
}

export function Scheduler({ data, masterToken, reportError }: PanelProps) {
  const present = data.workers.filter((worker) => worker.status !== "left");
  const benchmarkIters = data.settings.benchmark_iters;
  const [advice, setAdvice] = useState<Advice | null>(null);
  const [aiState, setAiState] = useState<"loading" | "ready" | "down">("loading");
  const [trainNote, setTrainNote] = useState("");
  const [training, setTraining] = useState(false);
  const [decisions, setDecisions] = useState<DecisionRow[]>([]);
  const signature = [
    data.settings.benchmark_iters,
    ...data.workers.map((worker) => `${worker.id}:${worker.status}:${worker.missed_heartbeats}:${worker.benchmark_ms}`),
    ...data.tasks.map((task) => `${task.id}:${task.status}:${task.attempt_number}`),
  ].join("|");

  useEffect(() => {
    void api
      .scheduleDecisions(data.session.id, masterToken)
      .then(setDecisions)
      .catch(() => setDecisions([]));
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
  }, [signature]);

  return (
    <div className="space-y-4">
      <Card title="Scheduling strategy">
        <dl className="grid gap-3 sm:grid-cols-3 text-sm">
          <div>
            <dt className="text-xs text-muted">Mode</dt>
            <dd className="mt-1">{data.config.scheduler ?? "eager"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Who assigns</dt>
            <dd className="mt-1">Java</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Duration model</dt>
            <dd className="mt-1">{durationModel(advice, aiState)}</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm leading-6 text-muted">
          Java assigns work. Eager claim gives the oldest pending task to the worker that asks. Rule mode uses a stored benchmark: above 200 ms takes the smallest range, otherwise the largest. Round-robin withholds a claim when another available worker has fewer completed tasks. AI mode calls the prediction service with measured history and falls back to the rule when that call fails or the numbers are unusable. Workers do not assign work to each other.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button
            disabled={training}
            onClick={() => {
              setTraining(true);
              setTrainNote("");
              void api
                .trainSchedule(data.session.id, masterToken)
                .then((result) => {
                  setTrainNote(
                    typeof result.note === "string"
                      ? result.note
                      : "Training request accepted. Holdout metrics come from the prediction service response.",
                  );
                })
                .catch((error: unknown) => {
                  const message = error instanceof Error ? error.message : "Training failed.";
                  setTrainNote(message);
                  reportError(message);
                })
                .finally(() => setTraining(false));
            }}
          >
            {training ? "Training…" : "Train on measured rows"}
          </Button>
          {trainNote ? <p className="text-sm text-muted">{trainNote}</p> : null}
        </div>
        <p className="mt-2 text-xs text-muted">
          Needs at least 24 successful measured durations in this session. Training does not invent speedups. AI versus round-robin comparisons require the same devices and workload with `computelink.scheduler` switched between `ai` and `round_robin`.
        </p>
      </Card>
      <Card title="Prediction service">
        {aiState === "down" ? (
          <p className="text-sm text-muted">
            The prediction service at {aiOrigin()} is not reachable. Java keeps assigning tasks with the {data.config.scheduler ?? "eager"} scheduler. No model output is shown.
          </p>
        ) : aiState === "loading" || advice == null ? (
          <p className="text-sm text-muted">Asking the prediction service for a recommendation.</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-3 text-sm">
              <div>
                <dt className="text-xs text-muted">Recommendation</dt>
                <dd className="mt-1">{advice.recommended_worker_id ? shortId(advice.recommended_worker_id) : "None"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Applied by coordinator</dt>
                <dd className="mt-1">{advice.applied ? "Yes" : "No"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Duration model</dt>
                <dd className="mt-1">
                  {advice.models.duration_trained
                    ? advice.models.data_source === "synthetic"
                      ? "Trained on synthetic rows, not production observations"
                      : "Trained on measured rows"
                    : "Not trained"}
                  {advice.models.duration_model ? ` · ${advice.models.duration_model}` : ""}
                  {advice.models.duration_holdout_mae_ms != null ? ` · holdout MAE ${advice.models.duration_holdout_mae_ms} ms` : ""}
                </dd>
              </div>
            </dl>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="py-2 pr-3 font-normal">Worker</th>
                    <th className="py-2 pr-3 font-normal">Suitability</th>
                    <th className="py-2 pr-3 font-normal">Unavailability risk</th>
                    <th className="py-2 pr-3 font-normal">Predicted duration</th>
                    <th className="py-2 font-normal">Expected time</th>
                  </tr>
                </thead>
                <tbody>
                  {advice.workers.map((row) => (
                    <tr key={row.worker_id} className="border-t border-white/10">
                      <td className="py-2 pr-3 font-mono text-xs">
                        {shortId(row.worker_id)}
                        {row.worker_id === advice.recommended_worker_id ? " recommended" : row.eligible ? "" : " unavailable"}
                      </td>
                      <td className="py-2 pr-3">{row.suitability.toFixed(2)}</td>
                      <td className="py-2 pr-3">{row.failure_risk.toFixed(2)}</td>
                      <td className="py-2 pr-3">{row.predicted_ms == null ? "—" : formatMs(row.predicted_ms)}</td>
                      <td className="py-2">{row.expected_ms == null ? "—" : formatMs(row.expected_ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="mt-3 space-y-2 text-sm leading-6 text-muted">
              {advice.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
              <li>
                Reassignment in this build happens when a lease expires or the disconnect test runs. The prediction service does not reassign tasks, and failure risk estimates unavailability to SWARM AI.
              </li>
            </ul>
          </>
        )}
      </Card>
      <Card title="Allocation decisions">
        {decisions.length === 0 ? (
          <p className="text-sm text-muted">No persisted schedule decisions yet. Decisions appear after workers claim tasks.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-muted">
                <tr>
                  <th className="py-2 pr-3 font-normal">When</th>
                  <th className="py-2 pr-3 font-normal">Mode</th>
                  <th className="py-2 pr-3 font-normal">Decision</th>
                  <th className="py-2 pr-3 font-normal">Worker</th>
                  <th className="py-2 pr-3 font-normal">Predicted</th>
                  <th className="py-2 font-normal">Reason</th>
                </tr>
              </thead>
              <tbody>
                {decisions.slice(0, 20).map((row) => (
                  <tr key={row.id} className="border-t border-white/10">
                    <td className="py-2 pr-3 text-xs text-muted">{row.created_at}</td>
                    <td className="py-2 pr-3">{row.mode}</td>
                    <td className="py-2 pr-3">{row.decision}</td>
                    <td className="py-2 pr-3 font-mono text-xs">{shortId(row.worker_id)}</td>
                    <td className="py-2 pr-3">{row.predicted_ms == null ? "—" : formatMs(row.predicted_ms)}</td>
                    <td className="py-2 text-muted">{row.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {present.length === 0 ? (
        <Empty title="No workers to explain." body="Join a device. Its benchmark and task times appear here after it runs real work." />
      ) : (
        present.map((worker) => {
          let ok = 0;
          let bad = 0;
          let sampleUnits = 0;
          for (const task of data.tasks) {
            for (const attempt of task.attempts) {
              if (attempt.worker_id !== worker.id) continue;
              const job = data.jobs.find((item) => item.id === task.job_id);
              if (attempt.result_valid === true) {
                ok += 1;
                if (job?.kind === "hash_chain") sampleUnits = Math.max(sampleUnits, task.end_unit - task.start_unit);
              } else if (attempt.result_valid === false || attempt.status === "expired") {
                bad += 1;
              }
            }
          }
          const decided = ok + bad;
          const reliability = decided === 0 ? null : ok / decided;
          const predicted =
            worker.benchmark_ms != null && sampleUnits > 0
              ? worker.benchmark_ms * (sampleUnits / benchmarkIters)
              : null;
          return (
            <Card key={worker.id} title={worker.display_name} action={<Pill value={worker.status} />}>
              <p className="font-mono text-xs text-muted">{shortId(worker.id)}</p>
              <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-sm">
                <Stat label="Benchmark" value={formatMs(worker.benchmark_ms)} note="Measured hash chain" />
                <Stat label="Rule-based estimate" value={predicted == null ? "—" : formatMs(predicted)} note="Not an ML prediction" />
                <Stat label="Actual last task" value={formatMs(worker.last_task_ms)} note="Measured" />
                <Stat label="Reliability" value={reliability == null ? "—" : `${Math.round(reliability * 100)}%`} note={decided === 0 ? "No finished attempts" : `${ok} verified, ${bad} failed or expired`} />
              </dl>
              <p className="mt-3 text-sm leading-6 text-muted">
                Measured data for this worker. Logical processors reported by the browser: {worker.hardware_concurrency ?? "not reported"}. Assignment reasons are the coordinator events that start with strategy=.
              </p>
            </Card>
          );
        })
      )}
    </div>
  );
}

function durationModel(advice: Advice | null, aiState: "loading" | "ready" | "down"): string {
  if (aiState === "down" || advice == null) return "No model output. Java is assigning.";
  const models = advice.models;
  if (!models.duration_trained) return "Not trained";
  const source = models.data_source === "synthetic" ? "synthetic rows, not production observations" : "measured rows";
  const name = models.duration_model ? ` · ${models.duration_model}` : "";
  const mae = models.duration_holdout_mae_ms != null ? ` · holdout MAE ${models.duration_holdout_mae_ms} ms` : "";
  return `Trained on ${source}${name}${mae}`;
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

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 font-medium">{value}</dd>
      <dd className="text-xs text-muted">{note}</dd>
    </div>
  );
}
