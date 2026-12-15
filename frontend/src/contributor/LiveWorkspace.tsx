import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { CLOSED_PAGE, headlineLabel, type Headline } from "../contributor";
import { DeviceAssessmentPanel } from "./DeviceAssessment";
import { MemoryPreflightPanel } from "./MemoryPreflightPanel";
import { readDevice, type DeviceInfo } from "../device";
import { formatMs, shortId } from "../format";
import { buildMemoryPreflight, formatMb } from "../memoryPreflight";
import { backendOrigin } from "../origin";
import type { ClaimedTask, Offer, Submission } from "../types";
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

type WorkspaceMode = "automatic" | "human";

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
  submissions: Submission[];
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
  const tick = useNow(1000);
  const elapsedMs = props.startedAt == null ? null : Math.max(0, tick - props.startedAt);

  const jobIsHuman = props.current?.kind === "record_review" || props.current?.work_mode === "human";
  const [uiMode, setUiMode] = useState<WorkspaceMode>(jobIsHuman ? "human" : "automatic");
  const [draft, setDraft] = useState("");
  const [originalDraft, setOriginalDraft] = useState("");
  const [notesText, setNotesText] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [verifyNote, setVerifyNote] = useState("");
  const [assetUrl, setAssetUrl] = useState<string | null>(null);
  const [assetError, setAssetError] = useState("");
  const [localOp, setLocalOp] = useState<(typeof IMAGE_OPS)[number]>("grayscale");
  const [instruction, setInstruction] = useState("");
  const loadedTaskRef = useRef<string | null>(null);
  const [liveDevice, setLiveDevice] = useState(props.device);

  useEffect(() => {
    setLiveDevice(props.device);
  }, [props.device]);

  // Refresh heap / deviceMemory hints without remounting the workspace.
  useEffect(() => {
    const tick = () => {
      const snap = readDevice();
      setLiveDevice((prev) => ({
        ...snap,
        gpu_available: prev.gpu_available,
        gpu_adapter: prev.gpu_adapter,
      }));
    };
    tick();
    const id = window.setInterval(tick, 5000);
    return () => window.clearInterval(id);
  }, []);

  // Sync mode when job type changes; do not clobber unsaved human edits mid-task.
  useEffect(() => {
    if (!props.current) return;
    const humanJob = props.current.kind === "record_review" || props.current.work_mode === "human";
    setUiMode(humanJob ? "human" : "automatic");
  }, [props.current?.task_id, props.current?.kind, props.current?.work_mode]);

  useEffect(() => {
    if (props.current?.kind === "record_review" || props.current?.work_mode === "human") {
      const taskId = props.current.task_id;
      if (loadedTaskRef.current === taskId) return;
      loadedTaskRef.current = taskId;
      const seed = props.current.input_text ?? "";
      setDraft(seed);
      setOriginalDraft(seed);
      void api
        .loadDraft(props.current.task_id, props.creds.workerId, props.creds.workerToken)
        .then((row) => {
          if (row.text) {
            setDraft(row.text);
            setOriginalDraft(seed);
          }
        })
        .catch(() => undefined);
    } else {
      loadedTaskRef.current = null;
    }
  }, [
    props.current?.task_id,
    props.current?.kind,
    props.current?.work_mode,
    props.creds.workerId,
    props.creds.workerToken,
    props.current?.input_text,
  ]);

  useEffect(() => {
    let revoked: string | null = null;
    let alive = true;
    const assetId = props.current?.asset_id;
    const kind = props.current?.kind;
    if (!assetId || (kind !== "image_processing" && kind !== "video_processing")) {
      setAssetUrl((prev) => (prev == null ? prev : null));
      setAssetError((prev) => (prev === "" ? prev : ""));
      return;
    }
    setAssetUrl(null);
    setAssetError("");
    void (async () => {
      try {
        const response = await fetch(`${backendOrigin()}/api/assets/${assetId}`, {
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
    if (!task || (task.kind !== "mandelbrot" && task.kind !== "render_3d" && task.kind !== "image_processing")) {
      return null;
    }
    // Raw RGB buffers need width/height; not decoded in this build.
    return null;
  }, [props.resultPreview, props.current]);

  const jobSubmissions = useMemo(() => {
    const jobId = props.current?.job_id ?? activeOffer?.job_id;
    if (!jobId) return props.submissions.slice(0, 12);
    return props.submissions.filter((row) => row.job_id === jobId).slice(0, 12);
  }, [props.submissions, props.current?.job_id, activeOffer?.job_id]);

  if (!props.current) {
    return (
      <div className="space-y-4" data-testid="live-workspace-idle">
        <OfflineSyncPanel {...props} />
        <section className="surface-card rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-semibold tracking-tight">Workspace</h2>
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
        <SubmissionHistory rows={jobSubmissions} />
      </div>
    );
  }

  const humanUi = uiMode === "human";
  const canEdit = jobIsHuman && humanUi;
  const previewForTask =
    props.resultPreview?.taskId === props.current.task_id ? props.resultPreview : null;
  const failedUnits = previewForTask?.ackStatus === "rejected" ? 1 : 0;
  const pendingUnits = Math.max(0, unitsLeft);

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
      <section className="surface-card rounded-2xl p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.14em] text-cyan/80">Work overview</p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight">{activeOffer?.job_name ?? props.current.kind}</h2>
            <p className="mt-1 text-xs text-muted">
              {activeOffer?.category_label ?? workloadCategory(props.current.kind)} · {props.current.kind} · job mode{" "}
              {props.current.work_mode ?? "automatic"}
            </p>
          </div>
          <span className="rounded-full bg-cyan/15 px-2.5 py-1 text-[11px] font-medium text-cyan">
            {headlineLabel(props.status)}
          </span>
        </div>
        {activeOffer?.explanation ? <p className="mt-2 text-sm text-muted">{activeOffer.explanation}</p> : null}
        <p className="mt-2 text-sm text-muted">
          Computation · {activeOffer?.calculates || taskTitle(props.current)}
        </p>
        <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Mini label="Task ID" value={shortId(props.current.task_id)} mono />
          <Mini label="Assigned units" value={taskTitle(props.current)} />
          <Mini label="Overall progress" value={`${percent}%`} />
          <Mini
            label="Units"
            value={`done ${unitsDone.toLocaleString()} · pending ${pendingUnits.toLocaleString()} · failed ${failedUnits}`}
          />
        </dl>
      </section>

      {/* B. Live execution progress */}
      {!jobIsHuman || uiMode === "automatic" ? (
        <section className="surface-card rounded-2xl p-4" data-testid="live-progress-section">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] uppercase tracking-[0.14em] text-muted">Live execution</p>
              <p className="mt-1 text-4xl font-semibold tabular-nums text-cyan" data-testid="live-progress-percent">
                {percent}%
              </p>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-muted">Completed</dt>
                <dd className="font-semibold tabular-nums">{unitsDone.toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-muted">Remaining</dt>
                <dd className="font-semibold tabular-nums">{unitsLeft.toLocaleString()}</dd>
              </div>
              <div>
                <dt className="text-muted">Elapsed</dt>
                <dd className="font-semibold tabular-nums">{elapsedMs == null ? "—" : formatMs(elapsedMs)}</dd>
              </div>
              <div>
                <dt className="text-muted">Status</dt>
                <dd className="font-semibold">{headlineLabel(props.status)}</dd>
              </div>
            </dl>
          </div>
          <div
            className="mt-4 h-3 overflow-hidden rounded-full bg-ink/90"
            role="progressbar"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan to-violet transition-[width] duration-500 ease-out"
              style={{ width: `${percent}%` }}
            />
          </div>
          <div className="mt-4">
            <WorkloadPanels
              task={props.current}
              fraction={props.fraction}
              assetUrl={assetUrl}
              assetError={assetError}
              resultPreview={props.resultPreview}
              pixelPreviewUrl={pixelPreviewUrl}
            />
          </div>
        </section>
      ) : null}

      {/* C. Human vs Automatic */}
      <section className="surface-card rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Execution mode</h2>
          <div className="inline-flex rounded-xl border border-line bg-ink/40 p-0.5" role="tablist" aria-label="Workspace mode">
            <ModeTab
              active={uiMode === "automatic"}
              disabled={jobIsHuman}
              title={jobIsHuman ? "This job requires human review" : undefined}
              onClick={() => {
                if (!jobIsHuman) setUiMode("automatic");
              }}
            >
              Automatic
            </ModeTab>
            <ModeTab
              active={uiMode === "human"}
              onClick={() => setUiMode("human")}
            >
              Human review
            </ModeTab>
          </div>
        </div>
        <p className="text-xs text-muted">
          {jobIsHuman
            ? "Job work_mode is human — automatic execution is disabled. Mode choice is local UI state (not persisted on the server)."
            : uiMode === "automatic"
              ? "The browser adapter executes assigned units. Results upload through the Java pipeline; owner review is separate."
              : "Inspect output and notes. Safe editing applies only to human-capable workloads; automatic jobs stay read-only here. Mode is local UI state."}
        </p>
        {canEdit ? (
          <div className="space-y-3">
            <div>
              <p className="text-xs text-muted">Original input</p>
              <pre className="mt-1 max-h-28 overflow-auto rounded-xl border border-line bg-ink/40 p-3 text-sm whitespace-pre-wrap">
                {originalDraft || props.current.input_text || "(empty)"}
              </pre>
            </div>
            <Field label="Editable result">
              <textarea className={inputClass} rows={8} value={draft} onChange={(event) => setDraft(event.target.value)} />
            </Field>
            <Field label="Notes for the owner">
              <input className={inputClass} value={notesText} onChange={(event) => setNotesText(event.target.value)} />
            </Field>
          </div>
        ) : humanUi && !jobIsHuman ? (
          <p className="text-sm text-muted">
            Inspect mode: automatic results are read-only. Switch back to Automatic to watch live execution, or wait for acknowledgement below.
          </p>
        ) : null}
        {props.current.kind === "image_processing" ? (
          <div className="rounded-xl border border-line bg-ink/30 p-3 space-y-2">
            <p className="text-xs text-muted">
              Owner-assigned op: <span className="text-text">{props.current.operation ?? "—"}</span>
            </p>
            <div className="flex flex-wrap gap-2">
              {IMAGE_OPS.map((op) => (
                <button
                  key={op}
                  type="button"
                  className={`rounded-lg border px-2 py-1 text-xs ${localOp === op ? "border-cyan bg-cyan/15 text-cyan" : "border-line text-muted"}`}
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
          </div>
        ) : null}
      </section>

      {/* D. Verify & permissions */}
      <section className="surface-card rounded-2xl p-4 space-y-3">
        <h2 className="text-sm font-semibold">Verify &amp; submit</h2>
        <div className="flex flex-wrap gap-2">
          <Button tone="ghost" onClick={() => setInspectOpen(true)}>
            Inspect Result
          </Button>
          <Button
            tone="ghost"
            disabled={!canEdit}
            title={canEdit ? undefined : "Editing requires a human-mode job with an active lease"}
            onClick={() => {
              if (canEdit) setUiMode("human");
            }}
          >
            Edit Result
          </Button>
          <Button
            tone="ghost"
            disabled={!previewForTask && !draft.trim()}
            onClick={() => {
              setVerifyNote(
                previewForTask
                  ? previewForTask.ackStatus === "accepted"
                    ? "Local check: Java already validated this result. Owner approval is still required."
                    : previewForTask.ackStatus === "rejected"
                      ? `Local check: Java rejected — ${previewForTask.ackReason ?? "invalid"}`
                      : `Local check: sync status is ${previewForTask.ackStatus}.`
                  : "Local check: review your edited text before submit. This is not owner approval.",
              );
            }}
          >
            Verify Result
          </Button>
          <Button disabled title="Owner approval uses the master token — contributors cannot approve their own work">
            Approve Submission
          </Button>
          <Button disabled title="Request Changes is an owner review action">
            Request Changes
          </Button>
          {canEdit ? (
            <>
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
                Submit Work
              </Button>
            </>
          ) : (
            <Button disabled title="Automatic jobs submit through the adapter result pipeline">
              Submit Work
            </Button>
          )}
          {props.participation === "paused" ? (
            <Button onClick={props.onResume}>Resume</Button>
          ) : (
            <Button tone="warn" onClick={props.onPause}>
              Pause
            </Button>
          )}
        </div>
        {verifyNote ? <p className="text-xs text-cyan">{verifyNote}</p> : null}
        <p className="text-xs text-muted">
          {previewForTask?.ackStatus === "accepted"
            ? "Submitted — Java validated. Awaiting owner review (not contributor approval)."
            : previewForTask?.ackStatus === "queued_offline"
              ? "Finished locally and queued offline until the coordinator acknowledges."
              : previewForTask?.ackStatus === "rejected"
                ? `Rejected by Java: ${previewForTask.ackReason ?? "validation failed"}`
                : jobIsHuman
                  ? "Submit Work sends your edit to Java; owner review happens separately."
                  : "Automatic results upload when the adapter finishes. No fake success states."}
        </p>
      </section>

      {/* Resources */}
      <section className="surface-card rounded-2xl p-4 space-y-3">
        <h2 className="text-sm font-semibold">Resources</h2>
        <MemoryPreflightPanel device={liveDevice} offer={activeOffer} title="Live memory status" />
        <ResourceMeters device={liveDevice} offer={activeOffer} />
        <details>
          <summary className="cursor-pointer text-xs text-muted">Full device assessment</summary>
          <div className="mt-2">
            <DeviceAssessmentPanel
              device={liveDevice}
              benchmarkMs={props.benchmarkMs}
              connection={props.connection}
              online={props.online}
              offer={activeOffer}
              compact
            />
          </div>
        </details>
      </section>

      {/* E. Submission history */}
      <SubmissionHistory rows={jobSubmissions} />

      <section className="rounded-2xl border border-line bg-ink/80 p-4 font-mono text-xs">
        <h2 className="mb-2 font-sans text-sm font-semibold text-text">Live activity</h2>
        <ul className="max-h-48 space-y-1 overflow-auto text-muted" data-testid="activity-terminal">
          {props.activity.length === 0 ? <li>No worker events yet.</li> : null}
          {props.activity.map((line, index) => (
            <li key={`${index}-${line.slice(0, 24)}`} className={lineTone(line)}>
              {line}
            </li>
          ))}
        </ul>
      </section>

      {inspectOpen ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/70 p-4 sm:items-center">
          <div className="w-full max-w-lg space-y-3 rounded-2xl border border-line bg-card p-5">
            <h3 className="text-lg font-semibold">Inspect Result</h3>
            <dl className="grid gap-2 text-sm">
              <Mini label="Task" value={shortId(props.current.task_id)} mono />
              <Mini
                label="Value / preview"
                value={
                  previewForTask
                    ? String(previewForTask.value)
                    : draft.trim()
                      ? draft.slice(0, 240)
                      : "No result yet"
                }
              />
              <Mini label="Ack" value={previewForTask?.ackStatus ?? "—"} />
              <Mini label="Lease" value={formatLease(props.current.lease_expires_at, tick)} />
            </dl>
            <Button tone="ghost" onClick={() => setInspectOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      ) : null}

      {reviewOpen && canEdit ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/70 p-4 sm:items-center">
          <div className="w-full max-w-lg space-y-3 rounded-2xl border border-line bg-card p-5">
            <h3 className="text-lg font-semibold">Submit Work</h3>
            <p className="text-sm text-muted">This submits to Java for validation. Owner approval is a separate step.</p>
            <pre className="max-h-40 overflow-auto rounded-xl border border-line bg-ink/40 p-3 text-sm whitespace-pre-wrap">
              {draft.slice(0, 800)}
            </pre>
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

function ModeTab(props: {
  active: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={props.active}
      disabled={props.disabled}
      title={props.title}
      onClick={props.onClick}
      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
        props.active ? "bg-cyan/20 text-cyan" : "text-muted hover:text-text"
      } ${props.disabled ? "opacity-40 cursor-not-allowed" : ""}`}
    >
      {props.children}
    </button>
  );
}

function ResourceMeters({ device, offer }: { device: DeviceInfo; offer: Offer | null }) {
  const cpu = device.hardware_concurrency;
  const cpuNeed = offer?.min_cores ?? null;
  const preflight = buildMemoryPreflight(device, offer);
  const ramValue =
    device.device_memory_gb != null
      ? `${device.device_memory_gb} GB approx.`
      : device.js_heap_mb != null
        ? `${formatMb(device.js_heap_mb)} heap used`
        : "Not exposed by this browser";
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Meter
        label="CPU"
        value={cpu == null ? "Not exposed by this browser" : `${cpu} logical`}
        detail={
          cpuNeed == null
            ? "Browser-reported cores · not utilization"
            : `Job asks ≥ ${cpuNeed} · measured capacity ${cpu ?? "—"}`
        }
        pct={cpu != null && cpuNeed != null ? Math.min(100, Math.round((cpuNeed / Math.max(cpu, 1)) * 100)) : null}
        note="Utilization % not available in browsers"
      />
      <Meter
        label="GPU"
        value={device.gpu_available ? device.gpu_adapter || "WebGPU ready" : "Not exposed / unsupported"}
        detail="Adapter presence only · VRAM / utilization not exposed"
        pct={null}
        note="Estimated / unavailable"
      />
      <Meter
        label="Memory"
        value={ramValue}
        detail={`Device estimate · heap ${formatMb(device.js_heap_mb)} / limit ${formatMb(device.js_heap_limit_mb)} · task budget ${formatMb(preflight.budget.estimatedMb)}`}
        pct={
          preflight.task.estimatedMb != null && preflight.budget.estimatedMb
            ? Math.min(100, Math.round((preflight.task.estimatedMb / Math.max(preflight.budget.estimatedMb, 1)) * 100))
            : null
        }
        note="Not free system RAM"
      />
    </div>
  );
}

function Meter(props: { label: string; value: string; detail: string; pct: number | null; note: string }) {
  return (
    <div className="rounded-xl border border-line bg-ink/40 px-3 py-3">
      <p className="text-[10px] uppercase tracking-[0.12em] text-muted">{props.label}</p>
      <p className="mt-1 text-sm font-semibold">{props.value}</p>
      <p className="mt-1 text-[11px] text-muted">{props.detail}</p>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink">
        <div
          className="h-full rounded-full bg-violet/70 transition-[width] duration-500"
          style={{ width: `${props.pct ?? 0}%` }}
        />
      </div>
      <p className="mt-1 text-[10px] text-muted">{props.note}</p>
    </div>
  );
}

function SubmissionHistory({ rows }: { rows: Submission[] }) {
  return (
    <section className="surface-card rounded-2xl p-4 space-y-3" data-testid="submission-history">
      <h2 className="text-sm font-semibold">Submission history</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No submissions for this job yet.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li key={row.id} className="rounded-xl border border-line bg-ink/30 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {row.job_name} · task {shortId(row.task_id)}
                </p>
                <span className="text-[11px] text-violet">{reviewLabel(row.review_status)}</span>
              </div>
              <p className="mt-1 text-xs text-muted">
                {new Date(row.created_at).toLocaleString()} · validation {row.validation_valid ? "ok" : "failed"}
                {row.reviewed_at ? ` · reviewed ${new Date(row.reviewed_at).toLocaleString()}` : ""}
              </p>
              {row.owner_notes ? <p className="mt-1 text-xs">Owner · {row.owner_notes}</p> : null}
              {row.history.some((h) => h.action === "request_revision") ? (
                <p className="mt-1 text-xs text-warn">Revision requested — resubmit requires a new human task lease (backend gap).</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function reviewLabel(status: string): string {
  switch (status) {
    case "awaiting_owner_review":
      return "Awaiting owner review";
    case "revision_requested":
      return "Revision requested";
    case "approved":
      return "Accepted";
    case "rejected":
      return "Rejected";
    default:
      return status;
  }
}

function OfflineSyncPanel(props: {
  recovery: RecoverySnapshot | null;
  syncStats: SyncStats | null;
  pendingOffline: number;
  onSynchronize: () => void;
  onResumeRecovery: () => void;
  onDiscardLocal: () => void;
}) {
  return (
    <section className="surface-card rounded-2xl p-4 space-y-3" data-testid="offline-sync-panel">
      <h2 className="text-sm font-semibold">Offline progress &amp; sync</h2>
      <dl className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <Mini label="Pending uploads" value={String(props.syncStats?.pending ?? props.pendingOffline)} />
        <Mini label="Synced" value={String(props.syncStats?.synced ?? 0)} />
        <Mini label="Failed sync" value={String(props.syncStats?.failed ?? 0)} />
        <Mini
          label="Last sync"
          value={props.syncStats?.lastSyncAt ? new Date(props.syncStats.lastSyncAt).toLocaleString() : "Never"}
        />
      </dl>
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
          <Mini label="Render progress" value={`${percent}%`} />
        </dl>
        {pixelPreviewUrl ? (
          <img src={pixelPreviewUrl} alt="Render preview" className="max-h-48 rounded-xl border border-line" />
        ) : (
          <p className="text-xs text-muted">
            Live pixel streaming is not wired. Acknowledgement appears after Java accepts the tile
            {resultPreview?.taskId === task.task_id ? ` · last ack: ${resultPreview.ackStatus}` : ""}.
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
          <Mini label="Progress" value={`${percent}%`} />
        </dl>
        {assetError ? <p className="text-xs text-bad">{assetError}</p> : null}
        {assetUrl ? (
          <img src={assetUrl} alt="Input asset" className="max-h-48 rounded-xl border border-line object-contain" />
        ) : (
          <p className="text-xs text-muted">Input preview loads from the coordinator asset API when available.</p>
        )}
      </div>
    );
  }
  if (task.kind === "video_processing") {
    return (
      <div className="space-y-3">
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <Mini label="Frame range" value={`${task.start.toLocaleString()}–${task.end.toLocaleString()}`} />
          <Mini label="Progress" value={`${percent}%`} />
        </dl>
        {assetUrl ? (
          <video src={assetUrl} controls className="max-h-48 w-full rounded-xl border border-line" />
        ) : (
          <p className="text-xs text-muted">{assetError || "Video asset preview loads when reachable."}</p>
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

function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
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

function formatLease(iso: string, now = Date.now()): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso || "—";
  const left = ms - now;
  if (left <= 0) return `Expired · ${new Date(ms).toLocaleTimeString()}`;
  const sec = Math.round(left / 1000);
  if (sec < 120) return `${sec}s remaining`;
  return `${Math.round(sec / 60)}m remaining · ${new Date(ms).toLocaleTimeString()}`;
}

function lineTone(line: string): string {
  if (/rejected|failed|error|could not/i.test(line)) return "text-bad";
  if (/successful|accepted|finished|validated|checkpoint|acknowledgement|submitted/i.test(line)) return "text-cyan";
  if (/offline|waiting|warning|disconnected|queued/i.test(line)) return "text-warn";
  return "text-muted";
}
