import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { CLOSED_PAGE, headlineLabel, type Headline } from "../contributor";
import { DeviceAssessmentPanel } from "./DeviceAssessment";
import type { DeviceInfo } from "../device";
import { formatMs, shortId } from "../format";
import { backendOrigin } from "../origin";
import type { ClaimedTask, Offer } from "../types";
import type { RecoverySnapshot, SyncStats } from "../offline";
import type { WorkerCreds } from "../storage";
import { Button, Field, inputClass } from "../ui";

export type ResultPreview = {
  taskId: string;
  value: number;
  elapsedMs: number;
  pixels?: Uint8Array;
  ackStatus: "pending" | "queued_offline" | "accepted" | "rejected";
  ackReason?: string;
};

const IMAGE_OPS = ["grayscale", "brightness", "contrast", "blur", "sharpen", "edge"] as const;

export function LiveWorkspace(props: {
  status: Headline;
  connection: string;
  online: boolean;
  current: ClaimedTask | null;
  fraction: number;
  activity: string[];
  offers: Offer[];
  device: DeviceInfo;
  benchmarkMs: number | null;
  creds: WorkerCreds;
  heartbeatAt: string;
  participation: "active" | "paused";
  recovery: RecoverySnapshot | null;
  syncStats: SyncStats | null;
  pendingOffline: number;
  error: string;
  resultPreview: ResultPreview | null;
  startedAt: number | null;
  lastCheckpointAt: string | null;
  onBrowseJobs: () => void;
  onPause: () => void;
  onResume: () => void;
  onSynchronize: () => void;
  onResumeRecovery: () => void;
  onDiscardLocal: () => void;
  onRetry: () => void;
  onHumanSubmit: (task: ClaimedTask, text: string, notes: string) => Promise<void>;
  onHumanDraft: (task: ClaimedTask, text: string) => Promise<void>;
}) {
  const activeOffer =
    props.offers.find((offer) => offer.job_id === props.current?.job_id) ??
    props.offers.find((offer) => offer.contributing) ??
    null;
  const percent = Math.max(0, Math.min(100, Math.round(props.fraction * 100)));
  const unitsDone =
    props.current == null
      ? 0
      : Math.max(0, Math.round(props.fraction * Math.max(1, props.current.end - props.current.start)));
  const unitsLeft =
    props.current == null ? 0 : Math.max(0, props.current.end - props.current.start - unitsDone);
  const elapsedMs = props.startedAt == null ? null : Math.max(0, Date.now() - props.startedAt);

  const [draft, setDraft] = useState("");
  const [notesText, setNotesText] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [assetUrl, setAssetUrl] = useState<string | null>(null);
  const [assetError, setAssetError] = useState("");
  const [localOp, setLocalOp] = useState<(typeof IMAGE_OPS)[number]>("grayscale");
  const [instruction, setInstruction] = useState("");

  useEffect(() => {
    if (props.current?.kind === "record_review" || props.current?.work_mode === "human") {
      setDraft(props.current.input_text ?? "");
      void api.loadDraft(props.current.task_id, props.creds.workerId, props.creds.workerToken).then((row) => {
        if (row.text) setDraft(row.text);
      }).catch(() => undefined);
    }
  }, [props.current?.task_id, props.current?.kind, props.current?.work_mode, props.creds.workerId, props.creds.workerToken, props.current?.input_text]);

  useEffect(() => {
    let revoked: string | null = null;
    let alive = true;
    setAssetUrl(null);
    setAssetError("");
    if (!props.current?.asset_id || (props.current.kind !== "image_processing" && props.current.kind !== "video_processing")) {
      return;
    }
    void (async () => {
      try {
        const response = await fetch(`${backendOrigin()}/api/assets/${props.current!.asset_id}`, {
          headers: {
            "X-Worker-Id": props.creds.workerId,
            "X-Worker-Token": props.creds.workerToken,
          },
        });
        if (!response.ok) throw new Error(`Asset fetch failed (${response.status})`);
        const blob = await response.blob();
        if (!alive) return;
        const url = URL.createObjectURL(blob);
        revoked = url;
        setAssetUrl(url);
      } catch (caught) {
        if (alive) setAssetError(caught instanceof Error ? caught.message : "Could not load asset preview.");
      }
    })();
    return () => {
      alive = false;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [props.current?.task_id, props.current?.asset_id, props.current?.kind, props.creds.workerId, props.creds.workerToken]);

  const pixelPreviewUrl = useMemo(() => {
    if (!props.resultPreview?.pixels || props.resultPreview.pixels.length === 0) return null;
    const task = props.current;
    if (!task || (task.kind !== "mandelbrot" && task.kind !== "render_3d" && task.kind !== "image_processing")) return null;
    // Pixel buffers are raw RGB from adapters; without width/height decode we show a status note instead.
    return null;
  }, [props.resultPreview, props.current]);

  if (!props.current) {
    return (
      <div className="space-y-4" data-testid="live-workspace-idle">
        <OfflineSyncPanel {...props} />
        <section className="rounded-2xl border border-line bg-card/90 p-4 space-y-3">
          <h2 className="text-sm font-semibold">Live Workspace</h2>
          {props.error ? (
            <div className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad" role="alert">
              <p>{props.error}</p>
              <Button className="mt-2" tone="ghost" onClick={props.onRetry}>
                Retry connection
              </Button>
            </div>
          ) : null}
          {props.participation === "paused" ? (
            <p className="text-sm text-muted">Computing is paused. Checkpoints stay on this device until you resume or discard.</p>
          ) : activeOffer == null ? (
            <>
              <p className="text-sm text-muted">No job accepted yet. Select a published job, review device capability, then Accept &amp; Start Work.</p>
              <Button onClick={props.onBrowseJobs}>Browse available jobs</Button>
            </>
          ) : !props.online ? (
            <div className="space-y-2">
              <p className="text-sm text-warn">Offline — the coordinator cannot assign tasks until the connection returns.</p>
              <Button tone="ghost" onClick={props.onRetry}>
                Retry connection
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-muted">
                Authorized for {activeOffer.job_name}. Waiting for the Java coordinator to issue a task lease…
              </p>
              <p className="text-xs text-muted">
                Connection · {props.connection} · Heartbeat {props.heartbeatAt || "pending"} · Status {headlineLabel(props.status)}
              </p>
              <p className="text-xs text-muted">{CLOSED_PAGE}</p>
            </div>
          )}
        </section>
      </div>
    );
  }

  const human = props.current.kind === "record_review" || props.current.work_mode === "human";

  return (
    <div className="space-y-4" data-testid="live-workspace">
      <OfflineSyncPanel {...props} />

      {props.error ? (
        <div className="rounded-2xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-bad" role="alert">
          <p className="font-medium">Worker error</p>
          <p className="mt-1">{props.error}</p>
          <Button className="mt-2" tone="ghost" onClick={props.onRetry}>
            Retry
          </Button>
        </div>
      ) : null}

      {/* A. Work overview */}
      <section className="rounded-2xl border border-line bg-card/90 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-[0.12em] text-muted">Work overview</p>
            <h2 className="mt-1 text-lg font-semibold">{activeOffer?.job_name ?? props.current.kind}</h2>
            <p className="mt-1 text-xs text-muted">
              {activeOffer?.category_label ?? workloadCategory(props.current.kind)} · {props.current.kind} ·{" "}
              {props.current.work_mode ?? "automatic"}
            </p>
          </div>
          <span className="rounded-full bg-accent/15 px-2.5 py-1 text-[11px] text-accent">{headlineLabel(props.status)}</span>
        </div>
        {activeOffer?.explanation ? <p className="mt-2 text-sm text-muted">{activeOffer.explanation}</p> : null}
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <Mini label="Task ID" value={shortId(props.current.task_id)} mono />
          <Mini label="Assigned units" value={taskTitle(props.current)} />
          <Mini label="Attempt" value={String(props.current.attempt_number)} />
          <Mini label="Worker" value={props.creds.displayName} />
          <Mini label="Lease expires" value={formatLease(props.current.lease_expires_at)} />
          <Mini
            label="Memory budget"
            value={
              activeOffer?.min_memory_gb == null
                ? "Not specified by job"
                : `~${activeOffer.min_memory_gb} GB device hint (not free RAM)`
            }
          />
        </dl>
      </section>

      {/* B. Real-time progress */}
      {!human ? (
        <section className="rounded-2xl border border-line bg-card/90 p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-[0.12em] text-muted">Local execution progress</p>
              <p className="mt-1 text-4xl font-semibold tabular-nums" data-testid="live-progress-percent">
                {percent}%
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-muted">Completed units</dt>
                <dd className="font-semibold tabular-nums">{unitsDone.toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-muted">Remaining</dt>
                <dd className="font-semibold tabular-nums">{unitsLeft.toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-muted">Duration</dt>
                <dd className="font-semibold tabular-nums">{elapsedMs == null ? "—" : formatMs(elapsedMs)}</dd>
              </div>
              <div>
                <dt className="text-muted">Last checkpoint</dt>
                <dd className="font-semibold">
                  {props.lastCheckpointAt
                    ? new Date(props.lastCheckpointAt).toLocaleTimeString()
                    : props.current.checkpoint_step != null
                      ? `Unit ${props.current.checkpoint_step.toLocaleString()}`
                      : "—"}
                </dd>
              </div>
            </dl>
          </div>
          <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-ink" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${percent}%` }} />
          </div>
          <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
            <Mini label="Locally saved" value={props.current.checkpoint_step != null ? `Checkpoint @ ${props.current.checkpoint_step}` : "No checkpoint yet"} />
            <Mini
              label="Result sync"
              value={
                props.resultPreview?.ackStatus === "accepted"
                  ? "Server acknowledged"
                  : props.resultPreview?.ackStatus === "queued_offline"
                    ? "Queued offline"
                    : props.resultPreview?.ackStatus === "rejected"
                      ? "Rejected by Java"
                      : props.syncStats && props.syncStats.pending > 0
                        ? `${props.syncStats.pending} pending upload(s)`
                        : "Not submitted yet"
              }
            />
            <Mini label="Owner-approved" value="Only after owner review — not this progress bar" />
          </dl>
        </section>
      ) : null}

      {/* Workload-specific */}
      <section className="rounded-2xl border border-line bg-card/90 p-4 space-y-3">
        <h2 className="text-sm font-semibold">Workload view · {workloadCategory(props.current.kind)}</h2>
        <WorkloadPanels
          task={props.current}
          fraction={props.fraction}
          assetUrl={assetUrl}
          assetError={assetError}
          resultPreview={props.resultPreview}
          pixelPreviewUrl={pixelPreviewUrl}
        />
        {props.current.kind === "image_processing" ? (
          <div className="rounded-xl border border-line bg-ink/30 p-3 space-y-2">
            <p className="text-xs text-muted">
              Permitted adapter operations (owner job still defines the assigned op:{" "}
              <span className="text-text">{props.current.operation ?? "—"}</span>). Local instruction notes are sent with human
              submissions only; automatic image tasks use the owner operation.
            </p>
            <div className="flex flex-wrap gap-2">
              {IMAGE_OPS.map((op) => (
                <button
                  key={op}
                  type="button"
                  className={`rounded-lg border px-2 py-1 text-xs ${localOp === op ? "border-accent bg-accent/15 text-accent" : "border-line text-muted"}`}
                  onClick={() => setLocalOp(op)}
                >
                  {op}
                </button>
              ))}
            </div>
            <Field label="Processing note for owner (optional)">
              <input
                className={inputClass}
                value={instruction}
                placeholder='e.g. "Increase brightness slightly."'
                onChange={(event) => setInstruction(event.target.value)}
              />
            </Field>
            <p className="text-[11px] text-muted">
              Supported deterministic ops: grayscale, brightness, contrast, blur, sharpen, edge. Unrestricted AI image editing is not available.
            </p>
          </div>
        ) : null}
      </section>

      {human ? (
        <section className="rounded-2xl border border-line bg-card/90 p-4 space-y-3">
          <h2 className="text-sm font-semibold">Human review workspace</h2>
          <p className="text-xs text-muted">Lease · {formatLease(props.current.lease_expires_at)}</p>
          <div>
            <p className="text-xs text-muted">Assigned input</p>
            <pre className="mt-1 max-h-40 overflow-auto rounded-xl border border-line bg-ink/40 p-3 text-sm whitespace-pre-wrap">
              {props.current.input_text || "(empty)"}
            </pre>
          </div>
          <Field label="Edited output">
            <textarea className={inputClass} rows={8} value={draft} onChange={(event) => setDraft(event.target.value)} />
          </Field>
          <Field label="Notes for the owner">
            <input className={inputClass} value={notesText} onChange={(event) => setNotesText(event.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              tone="ghost"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void props.onHumanDraft(props.current!, draft).finally(() => setBusy(false));
              }}
            >
              Save draft
            </Button>
            <Button disabled={busy || !draft.trim()} onClick={() => setReviewOpen(true)}>
              Review &amp; Submit Result
            </Button>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl border border-line bg-card/90 p-4 space-y-2">
          <h2 className="text-sm font-semibold">Submission</h2>
          {props.resultPreview?.taskId === props.current.task_id ? (
            <>
              <p className="text-sm">
                {props.resultPreview.ackStatus === "accepted"
                  ? "Submitted — Java acknowledged the result. Awaiting owner review."
                  : props.resultPreview.ackStatus === "queued_offline"
                    ? "Finished locally and queued for upload. Not marked Submitted until the server confirms."
                    : props.resultPreview.ackStatus === "rejected"
                      ? `Rejected: ${props.resultPreview.ackReason ?? "validation failed"}`
                      : "Uploading…"}
              </p>
              <p className="text-xs text-muted">
                Value {props.resultPreview.value} · elapsed {formatMs(props.resultPreview.elapsedMs)}
                {instruction ? ` · note: ${instruction}` : ""}
              </p>
            </>
          ) : percent >= 100 ? (
            <p className="text-sm text-muted">Adapter finished — waiting for Java acknowledgement…</p>
          ) : (
            <p className="text-sm text-muted">
              Automatic workloads upload through the existing Java result pipeline when the adapter finishes. This page does not invent a second submit button.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {props.participation === "paused" ? (
              <Button onClick={props.onResume}>Resume</Button>
            ) : (
              <Button tone="warn" onClick={props.onPause}>
                Pause
              </Button>
            )}
            <Button tone="ghost" onClick={props.onSynchronize}>
              Synchronize
            </Button>
          </div>
        </section>
      )}

      {/* Device strip */}
      <section className="rounded-2xl border border-line bg-card/90 p-4">
        <h2 className="mb-3 text-sm font-semibold">Device &amp; resources</h2>
        <DeviceAssessmentPanel
          device={props.device}
          benchmarkMs={props.benchmarkMs}
          connection={props.connection}
          online={props.online}
          offer={activeOffer}
          compact
        />
      </section>

      {/* C. Live activity */}
      <section className="rounded-2xl border border-line bg-ink/80 p-4 font-mono text-xs">
        <h2 className="mb-2 font-sans text-sm font-semibold text-text">Live activity</h2>
        <ul className="max-h-56 space-y-1 overflow-auto text-muted" data-testid="activity-terminal">
          {props.activity.length === 0 ? <li>No worker events yet.</li> : null}
          {props.activity.map((line, index) => (
            <li key={`${line}-${index}`} className={lineTone(line)}>
              {line}
            </li>
          ))}
        </ul>
      </section>

      {reviewOpen && human ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/70 p-4 sm:items-center">
          <div className="w-full max-w-lg rounded-2xl border border-line bg-card p-5 space-y-3">
            <h3 className="text-lg font-semibold">Review &amp; Submit Result</h3>
            <dl className="grid gap-2 text-sm">
              <Mini label="Work completed" value="Human edit ready" />
              <Mini label="Output preview" value={draft.slice(0, 160) || "(empty)"} />
              <Mini label="Execution status" value={headlineLabel(props.status)} />
              <Mini label="Sync" value={props.online ? "Online" : "Offline — submit requires network"} />
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy || !draft.trim() || !props.online}
                onClick={() => {
                  setBusy(true);
                  void props
                    .onHumanSubmit(props.current!, draft, notesText)
                    .then(() => setReviewOpen(false))
                    .finally(() => setBusy(false));
                }}
              >
                Confirm submit
              </Button>
              <Button tone="ghost" onClick={() => setReviewOpen(false)}>
                Back
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function OfflineSyncPanel(props: {
  current: ClaimedTask | null;
  recovery: RecoverySnapshot | null;
  syncStats: SyncStats | null;
  pendingOffline: number;
  onSynchronize: () => void;
  onResumeRecovery: () => void;
  onDiscardLocal: () => void;
}) {
  return (
    <section className="rounded-2xl border border-line bg-card/90 p-4 space-y-3" data-testid="offline-sync-panel">
      <h2 className="text-sm font-semibold">Offline progress &amp; synchronization</h2>
      <dl className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Mini label="Pending uploads" value={String(props.syncStats?.pending ?? props.pendingOffline)} />
        <Mini label="Synced" value={String(props.syncStats?.synced ?? 0)} />
        <Mini label="Failed sync" value={String(props.syncStats?.failed ?? 0)} />
        <Mini
          label="Last sync"
          value={props.syncStats?.lastSyncAt ? new Date(props.syncStats.lastSyncAt).toLocaleString() : "Never"}
        />
      </dl>
      <p className="text-xs text-muted">
        Local progress is not server-confirmed until Java accepts the upload. Closing the browser stops computing.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button tone="ghost" onClick={props.onSynchronize}>
          Synchronize
        </Button>
        {props.recovery?.available ? (
          <>
            <Button onClick={props.onResumeRecovery}>Resume</Button>
            <Button tone="warn" onClick={props.onDiscardLocal}>
              Discard
            </Button>
          </>
        ) : null}
      </div>
    </section>
  );
}

function WorkloadPanels({
  task,
  fraction,
  assetUrl,
  assetError,
  resultPreview,
  pixelPreviewUrl,
}: {
  task: ClaimedTask;
  fraction: number;
  assetUrl: string | null;
  assetError: string;
  resultPreview: ResultPreview | null;
  pixelPreviewUrl: string | null;
}) {
  const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10;
  if (task.kind === "sum_squares" || task.kind === "hash_chain" || task.kind === "monte_carlo_pi") {
    return (
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <Mini label="Operation" value={task.kind} />
        <Mini label="Assigned range" value={`${task.start.toLocaleString()}–${task.end.toLocaleString()}`} />
        <Mini label="Completed (adapter)" value={`${percent}%`} />
        <Mini
          label="Checkpoint"
          value={
            task.checkpoint_step == null
              ? "None yet — resumes from start if missing"
              : `Step ${task.checkpoint_step.toLocaleString()} · sum ${task.checkpoint_sum ?? "—"}`
          }
        />
        <Mini
          label="Result summary"
          value={
            resultPreview?.taskId === task.task_id
              ? `${resultPreview.value} (${resultPreview.ackStatus})`
              : "Pending completion"
          }
        />
        <Mini label="Validation" value="Java validates after upload" />
      </dl>
    );
  }
  if (task.kind === "mandelbrot" || task.kind === "render_3d") {
    return (
      <div className="space-y-3">
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <Mini label="Scene / fractal" value={task.kind === "render_3d" ? task.scene ?? "default" : "Mandelbrot"} />
          <Mini label="Tile" value={String(task.tile ?? task.start)} />
          <Mini label="Region" value={`${task.x0},${task.y0} → ${task.x1},${task.y1}`} />
          <Mini label="Samples / iter" value={String(task.samples ?? task.max_iter ?? "—")} />
          <Mini label="Render progress" value={`${percent}%`} />
          <Mini label="Checkpoint" value="Tile restarts if the lease is lost (no mid-tile resume)" />
        </dl>
        {pixelPreviewUrl ? (
          <img src={pixelPreviewUrl} alt="Render preview" className="max-h-48 rounded-xl border border-line" />
        ) : (
          <p className="text-xs text-muted">
            Live pixel canvas streaming is not wired in this build. Result acknowledgement status appears after Java accepts the tile.
            {resultPreview?.taskId === task.task_id ? ` Last ack: ${resultPreview.ackStatus}.` : ""}
          </p>
        )}
      </div>
    );
  }
  if (task.kind === "image_processing") {
    return (
      <div className="space-y-3">
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <Mini label="Operation" value={task.operation ?? "—"} />
          <Mini label="Region" value={`${task.x0},${task.y0} → ${task.x1},${task.y1}`} />
          <Mini label="Overlap" value={String(task.overlap ?? 0)} />
          <Mini label="Progress" value={`${percent}%`} />
        </dl>
        {assetError ? <p className="text-xs text-bad">{assetError}</p> : null}
        {assetUrl ? (
          <div>
            <p className="text-xs text-muted mb-1">Input asset preview</p>
            <img src={assetUrl} alt="Input asset" className="max-h-48 rounded-xl border border-line object-contain" />
          </div>
        ) : (
          <p className="text-xs text-muted">Input preview loads from the coordinator asset API when available.</p>
        )}
        <p className="text-xs text-muted">Before/after tile compare requires the completed pixel buffer from the adapter; not shown until a result ack exists.</p>
      </div>
    );
  }
  if (task.kind === "video_processing") {
    return (
      <div className="space-y-3">
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <Mini label="Frame range" value={`${task.start.toLocaleString()}–${task.end.toLocaleString()}`} />
          <Mini label="Operation" value={task.operation ?? "—"} />
          <Mini label="FPS hint" value={String(task.fps ?? "—")} />
          <Mini label="Progress" value={`${percent}%`} />
        </dl>
        {assetUrl ? (
          <video src={assetUrl} controls className="max-h-48 w-full rounded-xl border border-line" />
        ) : (
          <p className="text-xs text-muted">{assetError || "Video asset preview loads when the coordinator asset is reachable."}</p>
        )}
      </div>
    );
  }
  return <p className="text-sm text-muted">{taskTitle(task)}</p>;
}

function Mini({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">{label}</dt>
      <dd className={`mt-0.5 break-words text-sm ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
    </div>
  );
}

function workloadCategory(kind: string): string {
  switch (kind) {
    case "hash_chain":
    case "sum_squares":
    case "monte_carlo_pi":
      return "Mathematical computation";
    case "mandelbrot":
    case "image_processing":
      return "Image processing";
    case "render_3d":
      return "3D rendering";
    case "video_processing":
      return "Video processing";
    case "record_review":
      return "Human review";
    default:
      return kind;
  }
}

export function taskTitle(task: ClaimedTask): string {
  if (task.kind === "mandelbrot") return `Mandelbrot tile ${task.x0 ?? 0}, ${task.y0 ?? 0}`;
  if (task.kind === "sum_squares") return `Sum of squares ${task.start.toLocaleString()}–${task.end.toLocaleString()}`;
  if (task.kind === "monte_carlo_pi") return `Monte Carlo samples ${task.start.toLocaleString()}–${task.end.toLocaleString()}`;
  if (task.kind === "hash_chain") return `Hash chain ${task.start.toLocaleString()}–${task.end.toLocaleString()}`;
  if (task.kind === "render_3d") return `3D tile ${task.tile ?? task.start} · ${task.scene ?? "scene"}`;
  if (task.kind === "image_processing") return `Image ${task.operation ?? "op"} · ${task.x0},${task.y0}→${task.x1},${task.y1}`;
  if (task.kind === "video_processing") return `Video frames ${task.start.toLocaleString()}–${task.end.toLocaleString()}`;
  if (task.kind === "record_review") return `Record review · ${(task.input_text ?? "").slice(0, 80)}`;
  return task.kind;
}

function formatLease(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso || "—";
  const left = ms - Date.now();
  if (left <= 0) return `Expired · ${new Date(ms).toLocaleTimeString()}`;
  const sec = Math.round(left / 1000);
  if (sec < 120) return `${sec}s remaining`;
  return `${Math.round(sec / 60)}m remaining · ${new Date(ms).toLocaleTimeString()}`;
}

function lineTone(line: string): string {
  if (/rejected|failed|error|could not/i.test(line)) return "text-bad";
  if (/successful|accepted|finished|validated|checkpoint|acknowledgement|submitted/i.test(line)) return "text-ok";
  if (/offline|waiting|warning|disconnected|queued/i.test(line)) return "text-warn";
  return "text-muted";
}
