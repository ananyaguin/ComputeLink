import { formatMs, shortId } from "../format";
import { Card, Empty, Pill } from "../ui";
import type { PanelProps } from "./props";

export function Scheduler({ data }: PanelProps) {
  const present = data.workers.filter((worker) => worker.status !== "left");
  const benchmarkIters = data.settings.benchmark_iters;

  return (
    <div className="space-y-4">
      <Card title="Scheduling strategy">
        <dl className="grid gap-3 sm:grid-cols-3 text-sm">
          <div>
            <dt className="text-xs text-muted">Mode</dt>
            <dd className="mt-1">Eager claim</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Model</dt>
            <dd className="mt-1 text-violet">Rule-based fallback</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Trained model</dt>
            <dd className="mt-1">Not trained</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm leading-6 text-muted">
          The coordinator offers the oldest pending task to the first worker that is inside the heartbeat window and not paused. Workers do not assign work to each other. Benchmark times are measured. They are not used to pick a worker, and they are not a machine-learning prediction.
        </p>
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
                Why this worker: it was not selected by a model. If it holds a task, it claimed the oldest one that was still pending. Logical processors reported: {worker.hardware_concurrency ?? "not reported"}.
              </p>
            </Card>
          );
        })
      )}
    </div>
  );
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
