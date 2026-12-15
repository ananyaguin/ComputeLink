import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { CLOSED_PAGE, headlineLabel, type Headline } from "../contributor";
import { DeviceAssessmentPanel } from "./DeviceAssessment";
import { MemoryPreflightPanel } from "./MemoryPreflightPanel";
import { LiveWorkspace, taskTitle, type ResultPreview } from "./LiveWorkspace";
import { formatMs } from "../format";
import { shortId } from "../format";
import { assessDevice, type DeviceInfo } from "../device";
import { pendingResultCount, type RecoverySnapshot, type SyncStats } from "../offline";
import { sessionLabel } from "../status";
import type { WorkerCreds } from "../storage";
import type {
  ClaimedTask,
  ContributorSummary,
  NotificationItem,
  Offer,
  SessionStatus,
  Submission,
  WorkItem,
} from "../types";
import { BrandMark, Button, inputClass } from "../ui";

type Tab =
  | "overview"
  | "available"
  | "active"
  | "completed"
  | "device"
  | "ai"
  | "notifications"
  | "profile"
  | "workspace";

const NAV: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "available", label: "Available Work" },
  { id: "active", label: "My Active Work" },
  { id: "workspace", label: "Workspace" },
  { id: "completed", label: "Completed Work" },
  { id: "device", label: "My Device" },
  { id: "ai", label: "AI Recommendations" },
  { id: "notifications", label: "Notifications" },
  { id: "profile", label: "Profile" },
];

export function ContributorWorkspace(props: {
  contributor: string;
  email: string;
  userToken: string;
  sessionId: string;
  sessionName: string;
  sessionStatus: SessionStatus;
  status: Headline;
  connection: string;
  online: boolean;
  current: ClaimedTask | null;
  fraction: number;
  completed: number;
  activity: string[];
  prefs: { gpu: boolean; background: boolean };
  participation: "active" | "paused";
  error: string;
  heartbeatAt: string;
  benchmarkMs: number | null;
  device: DeviceInfo;
  creds: WorkerCreds;
  offers: Offer[];
  history: WorkItem[];
  recovery: RecoverySnapshot | null;
  syncStats: SyncStats | null;
  resultPreview: ResultPreview | null;
  startedAt: number | null;
  lastCheckpointAt: string | null;
  onOffer: (action: "accept" | "start" | "stop", jobId: string) => void | Promise<void>;
  onHumanSubmit: (task: ClaimedTask, text: string, notes: string) => Promise<void>;
  onLogout: () => void;
  onPrefs: (next: { gpu: boolean; background: boolean }) => void;
  onPause: () => void;
  onResume: () => void;
  onLeave: () => void;
  onResumeRecovery: () => void;
  onSynchronize: () => void;
  onDiscardLocal: () => void;
  onRetry: () => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [summary, setSummary] = useState<ContributorSummary | null>(null);
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [notes, setNotes] = useState<NotificationItem[]>([]);
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState("all");
  const [eligibleOnly, setEligibleOnly] = useState(false);
  const [selectedOffer, setSelectedOffer] = useState<Offer | null>(null);
  const [assessOpen, setAssessOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [offerError, setOfferError] = useState("");
  const [pendingOffline, setPendingOffline] = useState(0);
  const [preflightDevice, setPreflightDevice] = useState<DeviceInfo>(props.device);

  useEffect(() => {
    setPreflightDevice(props.device);
  }, [props.device]);

  useEffect(() => {
    if (!assessOpen || !selectedOffer) return;
    let alive = true;
    void assessDevice().then((next) => {
      if (alive) setPreflightDevice(next);
    });
    return () => {
      alive = false;
    };
  }, [assessOpen, selectedOffer?.job_id]);

  useEffect(() => {
    let alive = true;
    void pendingResultCount().then((count) => {
      if (alive) setPendingOffline(count);
    });
    const offlineTimer = window.setInterval(() => {
      void pendingResultCount().then((count) => {
        if (alive) setPendingOffline(count);
      });
    }, 4000);
    return () => {
      alive = false;
      window.clearInterval(offlineTimer);
    };
  }, [props.completed, props.online, props.current?.task_id]);

  useEffect(() => {
    if (props.current) {
      setTab((prev) => (prev === "available" || prev === "overview" || prev === "active" || prev === "workspace" ? "workspace" : prev));
    }
  }, [props.current?.task_id]);

  useEffect(() => {
    let alive = true;
    let inflight = false;
    const refresh = async () => {
      if (!alive || inflight) return;
      inflight = true;
      try {
        const [row, rows, noteRows] = await Promise.all([
          api.contributorSummary(props.sessionId, props.userToken).catch(() => null),
          api.mySubmissions(props.creds.workerId, props.creds.workerToken).catch(() => null),
          api.notifications(props.userToken).catch(() => null),
        ]);
        if (!alive) return;
        if (row) {
          setSummary((prev) => (prev && sameSummary(prev, row) ? prev : row));
        }
        if (rows) {
          setSubmissions((prev) => (sameSubmissions(prev, rows) ? prev : rows));
        }
        if (noteRows) {
          setNotes((prev) => (sameNotes(prev, noteRows) ? prev : noteRows));
        }
      } finally {
        inflight = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [props.sessionId, props.userToken, props.creds.workerId, props.creds.workerToken]);

  const filtered = useMemo(() => {
    return props.offers.filter((offer) => {
      if (modeFilter !== "all" && offer.work_mode !== modeFilter) return false;
      if (eligibleOnly && !offer.eligible) return false;
      if (!search.trim()) return true;
      const hay = `${offer.job_name} ${offer.project_name} ${offer.category_label} ${offer.kind}`.toLowerCase();
      return hay.includes(search.trim().toLowerCase());
    });
  }, [props.offers, search, modeFilter, eligibleOnly]);

  const activeOffers = props.offers.filter((offer) => offer.contributing);
  const percent = Math.max(0, Math.min(100, Math.round(props.fraction * 100)));
  const deviceOffer =
    selectedOffer ??
    props.offers.find((row) => row.job_id === props.current?.job_id) ??
    props.offers.find((row) => row.contributing) ??
    null;

  return (
    <div data-testid="contributor-dashboard" className="min-h-screen w-full overflow-x-hidden md:grid" style={{ gridTemplateColumns: "220px minmax(0,1fr)" }}>
      <aside className="glass-nav border-r border-line md:min-h-screen">
        <div className="px-4 py-5">
          <BrandMark subtitle="Contributor workspace" />
        </div>
        <nav className="flex gap-1 overflow-x-auto px-2 pb-3 md:flex-col md:gap-0.5">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-xl px-3 py-2.5 text-left text-sm whitespace-nowrap transition ${
                tab === item.id ? "nav-item-active" : "text-muted hover:bg-elevated/70 hover:text-text"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </aside>
      <main className="min-w-0 max-w-3xl overflow-x-hidden px-4 py-4 md:max-w-none md:px-6">
        <header className="glass-panel mb-5 flex flex-col gap-2 rounded-2xl px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-accent/80">Contributor dashboard</p>
            <h1 className="text-lg font-semibold tracking-tight">{NAV.find((item) => item.id === tab)?.label}</h1>
            <p className="text-xs text-muted">
              {props.contributor} · {props.sessionName} · {sessionLabel(props.sessionStatus)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span data-testid="contributor-status" className={`rounded-full px-2.5 py-1 font-medium ${statusTone(props.status)}`}>
              {headlineLabel(props.status)}
            </span>
            <span className="rounded-full border border-line bg-elevated/60 px-2.5 py-1 text-muted">{props.connection}</span>
            <span className="rounded-full border border-line bg-elevated/60 px-2.5 py-1 text-muted">{props.online ? "Online" : "Offline"}</span>
            {pendingOffline > 0 ? (
              <span className="rounded-full border border-warn/40 bg-elevated/60 px-2.5 py-1 text-warn">
                {pendingOffline} pending sync
              </span>
            ) : null}
          </div>
        </header>
        <div className="page-enter">

        {props.error ? (
          <p role="alert" className="mb-4 rounded-xl border border-bad/40 bg-card px-3 py-2 text-sm text-bad">
            {props.error}
          </p>
        ) : null}

        {props.recovery?.available ? (
          <section
            data-testid="recovery-banner"
            className="mb-4 rounded-2xl border border-warn/40 bg-card/90 p-4 space-y-3"
          >
            <h2 className="text-sm font-semibold">Offline recovery</h2>
            <p className="text-sm">{props.recovery.message}</p>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted">Job</dt>
                <dd>{props.recovery.jobName || "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Task</dt>
                <dd className="break-all">{props.recovery.task?.task_id ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Last saved checkpoint</dt>
                <dd>
                  {props.recovery.lastCheckpointAt
                    ? new Date(props.recovery.lastCheckpointAt).toLocaleString()
                    : props.recovery.task?.checkpoint_step != null
                      ? `Unit ${props.recovery.task.checkpoint_step}`
                      : "None yet"}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Locally completed chunks</dt>
                <dd>{props.recovery.localChunks}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Completed units</dt>
                <dd>{props.recovery.completedUnits}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted">Pending result uploads</dt>
                <dd>{props.recovery.pendingResults}</dd>
              </div>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button onClick={props.onResumeRecovery}>Resume</Button>
              <Button tone="ghost" onClick={props.onSynchronize}>
                Synchronize
              </Button>
              <Button tone="warn" onClick={props.onDiscardLocal}>
                Discard
              </Button>
            </div>
          </section>
        ) : null}

        {tab === "overview" ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              <Metric label="Available jobs" value={String(summary?.available_jobs ?? filtered.length)} />
              <Metric label="Active contributions" value={String(summary?.active_contributions ?? activeOffers.length)} />
              <Metric label="Completed tasks" value={String(summary?.completed_tasks ?? props.completed)} />
              <Metric
                label="Verified contributions"
                value={summary == null ? "—" : String(summary.approved_submissions)}
              />
              <Metric label="Pending reviews" value={String(summary?.pending_reviews ?? 0)} />
              <Metric label="Approved" value={String(summary?.approved_submissions ?? 0)} />
              <Metric label="Rejected" value={String(summary?.rejected_submissions ?? 0)} />
              <Metric label="Device" value={summary?.device_status ?? props.connection} />
              <Metric label="Work status" value={headlineLabel(props.status)} />
            </div>
            <section className="rounded-2xl border border-line bg-card/90 p-4">
              <h2 className="text-sm font-semibold">Active Workplace</h2>
              <p className="mt-2 text-base text-muted">
                {props.current
                  ? `Working on ${props.current.kind}.`
                  : activeOffers.length > 0
                    ? "Contribution is active. Waiting for an eligible task from the coordinator."
                    : props.participation === "paused"
                      ? "Computing is paused. No new tasks will be claimed."
                      : "No active contribution yet. Open available work, select a job, and accept after reviewing your device capabilities."}
              </p>
              <p className="mt-2 text-sm text-muted">{props.email}</p>
              <p className="mt-1 text-sm text-muted">{CLOSED_PAGE}</p>
              <ul className="mt-3 space-y-1 text-sm text-muted">
                {props.activity.slice(0, 6).map((line, index) => (
                  <li key={`${line}-${index}`}>{line}</li>
                ))}
              </ul>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    if (props.current || activeOffers.length > 0) setTab("workspace");
                    else setTab("available");
                  }}
                >
                  {props.current || activeOffers.length > 0 ? "Open Active Workplace" : "Start Contribution"}
                </Button>
                <Button tone="ghost" onClick={() => setTab("available")}>
                  Browse available jobs
                </Button>
                {props.participation === "paused" ? (
                  <Button onClick={props.onResume}>Resume computing</Button>
                ) : (
                  <Button tone="warn" onClick={props.onPause}>
                    Pause computing
                  </Button>
                )}
                <Button tone="ghost" onClick={props.onLeave}>
                  Leave session
                </Button>
              </div>
            </section>
          </div>
        ) : null}

        {tab === "available" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <input className={`${inputClass} max-w-xs`} placeholder="Search jobs" value={search} onChange={(event) => setSearch(event.target.value)} />
              <select className={inputClass} value={modeFilter} onChange={(event) => setModeFilter(event.target.value)}>
                <option value="all">All modes</option>
                <option value="automatic">Automatic</option>
                <option value="human">Human-assisted</option>
              </select>
              <label className="flex items-center gap-2 text-sm text-muted">
                <input type="checkbox" checked={eligibleOnly} onChange={(event) => setEligibleOnly(event.target.checked)} />
                Eligible only
              </label>
            </div>
            {filtered.length === 0 ? (
              <section className="rounded-2xl border border-line bg-card/90 p-4">
                <p className="text-sm font-medium">No available jobs right now</p>
                <p className="mt-2 text-sm text-muted">
                  The coordinator has no published jobs matching these filters. When the owner starts a job, it will appear here automatically.
                </p>
              </section>
            ) : (
              <div className="grid gap-3">
                {filtered.map((offer) => (
                  <section key={offer.job_id} className="rounded-2xl border border-line bg-card/90 p-4">
                    <p className="text-xs text-muted">
                      {offer.project_name} · {offer.category_label} · {offer.work_mode} · {shortId(offer.job_id)}
                    </p>
                    <h3 className="mt-1 text-lg font-semibold">{offer.job_name}</h3>
                    <p className="mt-2 text-sm text-muted">{offer.explanation}</p>
                    <p className="mt-2 text-sm text-muted">
                      Tasks {offer.completed_tasks}/{offer.task_count} · Required · {offer.requirements_note || `${offer.min_cores} logical processors`}
                    </p>
                    <p className="mt-2 text-sm">
                      Device suitability · {offer.eligibility}
                      {offer.assessment ? ` · AI: ${offer.assessment.summary}` : ""}
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        tone="ghost"
                        onClick={() => {
                          setSelectedOffer(offer);
                          setAssessOpen(false);
                        }}
                      >
                        View job
                      </Button>
                      {!offer.accepted || !offer.contributing ? (
                        <Button
                          disabled={offer.accepted && !offer.eligible}
                          onClick={() => {
                            setSelectedOffer(offer);
                            setAssessOpen(true);
                          }}
                        >
                          {offer.accepted ? "Review device & start" : "Select job"}
                        </Button>
                      ) : (
                        <Button tone="ghost" onClick={() => props.onOffer("stop", offer.job_id)}>
                          Stop new tasks
                        </Button>
                      )}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {tab === "active" ? (
          <div className="space-y-3" data-testid="my-active-work">
            {activeOffers.length === 0 && !props.current ? (
              <section className="surface-card rounded-2xl p-4">
                <p className="text-sm font-medium">No active contributions</p>
                <p className="mt-2 text-sm text-muted">Select a job under Available Work, review your device, then Accept &amp; Start Work.</p>
                <Button className="mt-3" onClick={() => setTab("available")}>
                  Browse available jobs
                </Button>
              </section>
            ) : null}
            {activeOffers.map((offer) => {
              const isLive = props.current?.job_id === offer.job_id;
              const jobPct =
                offer.task_count > 0
                  ? Math.round((offer.completed_tasks / offer.task_count) * 100)
                  : 0;
              const livePct = isLive ? percent : jobPct;
              const status = activeWorkStatus({
                offer,
                current: isLive ? props.current : null,
                participation: props.participation,
                headline: props.status,
                resultPreview: props.resultPreview,
              });
              return (
                <section
                  key={offer.job_id}
                  className="surface-card accent-edge rounded-2xl p-4"
                  data-testid="active-work-card"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-semibold">{offer.job_name}</h3>
                      <p className="mt-1 text-xs text-muted line-clamp-2">{offer.explanation}</p>
                    </div>
                    <StatusPill status={status} />
                  </div>
                  <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <dt className="text-muted">Assignment</dt>
                      <dd className="font-mono tabular-nums">
                        {isLive && props.current ? shortId(props.current.task_id) : shortId(offer.job_id)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Tasks</dt>
                      <dd className="tabular-nums">
                        {offer.completed_tasks}/{offer.task_count}
                        {isLive ? ` · unit progress ${percent}%` : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Resources</dt>
                      <dd>
                        CPU {props.device.hardware_concurrency ?? "—"} · GPU{" "}
                        {props.device.gpu_available ? "ready" : "n/a"} · RAM{" "}
                        {props.device.device_memory_gb != null ? `${props.device.device_memory_gb} GB hint` : "n/a"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted">Updated</dt>
                      <dd>{props.heartbeatAt || "—"} · {headlineLabel(props.status)}</dd>
                    </div>
                  </dl>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink/80" role="progressbar" aria-valuenow={livePct} aria-valuemin={0} aria-valuemax={100}>
                    <div
                      className="h-full rounded-full bg-cyan transition-[width] duration-500 ease-out"
                      style={{ width: `${livePct}%` }}
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted">
                      {isLive && props.startedAt
                        ? `Duration ${formatElapsed(Date.now() - props.startedAt)}`
                        : `${offer.work_mode ?? "automatic"} · ${offer.kind}`}
                    </p>
                    <Button onClick={() => setTab("workspace")}>Open Workspace</Button>
                  </div>
                </section>
              );
            })}
            {props.current && !activeOffers.some((o) => o.job_id === props.current!.job_id) ? (
              <section className="surface-card rounded-2xl p-4" data-testid="active-work-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold">{taskTitle(props.current)}</h3>
                    <p className="mt-1 text-xs text-muted">Task {shortId(props.current.task_id)}</p>
                  </div>
                  <StatusPill status="Running" />
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink/80">
                  <div className="h-full rounded-full bg-cyan transition-[width] duration-500 ease-out" style={{ width: `${percent}%` }} />
                </div>
                <Button className="mt-3" onClick={() => setTab("workspace")}>
                  Open Workspace
                </Button>
              </section>
            ) : null}
          </div>
        ) : null}

        {/* Keep LiveWorkspace mounted while contributing to avoid 1s remount blink on tab/poll updates. */}
        <div
          className={tab === "workspace" ? "block" : "hidden"}
          aria-hidden={tab !== "workspace"}
          data-testid="workspace-pane"
        >
          <LiveWorkspace
            status={props.status}
            connection={props.connection}
            online={props.online}
            current={props.current}
            fraction={props.fraction}
            activity={props.activity}
            offers={props.offers}
            device={props.device}
            benchmarkMs={props.benchmarkMs}
            creds={props.creds}
            heartbeatAt={props.heartbeatAt}
            participation={props.participation}
            recovery={props.recovery}
            syncStats={props.syncStats}
            pendingOffline={pendingOffline}
            error={props.error}
            resultPreview={props.resultPreview}
            startedAt={props.startedAt}
            lastCheckpointAt={props.lastCheckpointAt}
            submissions={submissions}
            onBrowseJobs={() => setTab("available")}
            onPause={props.onPause}
            onResume={props.onResume}
            onSynchronize={props.onSynchronize}
            onResumeRecovery={props.onResumeRecovery}
            onDiscardLocal={props.onDiscardLocal}
            onRetry={props.onRetry}
            onHumanSubmit={props.onHumanSubmit}
            onHumanDraft={async (task, text) => {
              await api.saveDraft(task.task_id, props.creds.workerId, props.creds.workerToken, text);
            }}
          />
        </div>

        {tab === "completed" ? (
          <div className="space-y-3">
            {props.history.length === 0 && submissions.length === 0 ? (
              <p className="text-sm text-muted">No completed work yet.</p>
            ) : null}
            {submissions.map((row) => (
              <section key={row.id} className="rounded-2xl border border-line bg-card/90 p-4 text-sm">
                <p className="font-medium">
                  {row.job_name} · {row.review_status}
                </p>
                <p className="text-muted">
                  Task {shortId(row.task_id)} · {row.work_mode} · {row.validation_valid ? "validated" : "invalid"}
                </p>
                {row.owner_notes ? <p className="mt-1">Owner · {row.owner_notes}</p> : null}
              </section>
            ))}
            {props.history.map((item) => (
              <section key={`${item.task_id}-${item.attempt_number}`} className="rounded-2xl border border-line bg-card/90 p-4 text-sm">
                <p className="font-medium">
                  {item.job_name} · {item.status}
                  {item.review_status ? ` · review ${item.review_status}` : ""}
                </p>
                <p className="text-muted">
                  {item.kind} · attempt {item.attempt_number}
                  {item.result_valid == null ? "" : item.result_valid ? " · Java verified" : " · Java rejected"}
                </p>
              </section>
            ))}
          </div>
        ) : null}

        {tab === "device" ? (
          <section className="rounded-2xl border border-line bg-card/90 p-4">
            <DeviceAssessmentPanel
              device={props.device}
              benchmarkMs={props.benchmarkMs}
              connection={props.connection}
              online={props.online}
              offer={deviceOffer}
            />
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium text-muted">Connection &amp; sync details</summary>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                <Diag label="Worker connection" value={props.connection} source="Measured via coordinator" />
                <Diag label="Last heartbeat" value={props.heartbeatAt || "Not available"} source="Measured" />
                <Diag label="Pending offline results" value={String(pendingOffline)} source="IndexedDB outbox" />
                <Diag label="Platform" value={props.device.device_type} source="Estimated from user agent" />
              </dl>
            </details>
          </section>
        ) : null}

        {tab === "ai" ? (
          <div className="space-y-3">
            {props.offers.length === 0 ? (
              <p className="text-sm text-muted">Select a published job to see device assessment for that workload.</p>
            ) : (
              props.offers.map((offer) => (
                <section key={offer.job_id} className="rounded-2xl border border-line bg-card/90 p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium">{offer.job_name}</p>
                    <span className="text-xs text-muted">{offer.category_label}</span>
                  </div>
                  <DeviceAssessmentPanel
                    device={props.device}
                    benchmarkMs={props.benchmarkMs}
                    connection={props.connection}
                    online={props.online}
                    offer={offer}
                    compact
                  />
                </section>
              ))
            )}
          </div>
        ) : null}

        {tab === "notifications" ? (
          <div className="space-y-2">
            {notes.length === 0 ? (
              <p className="text-sm text-muted">No notifications yet.</p>
            ) : (
              notes.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`w-full rounded-2xl border px-4 py-3 text-left text-sm ${item.read ? "border-line bg-card/70 text-muted" : "border-accent/40 bg-card"}`}
                  onClick={() => {
                    void api.readNotification(item.id, props.userToken).then(() =>
                      setNotes((rows) => rows.map((row) => (row.id === item.id ? { ...row, read: true } : row))),
                    );
                  }}
                >
                  <p className="font-medium">{item.title}</p>
                  <p className="mt-1">{item.body}</p>
                </button>
              ))
            )}
          </div>
        ) : null}

        {tab === "profile" ? (
          <section className="rounded-2xl border border-line bg-card/90 p-4 space-y-4">
            <div>
              <p className="text-sm font-semibold">{props.contributor}</p>
              <p className="text-sm text-muted">{props.email}</p>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                className="mt-1"
                type="checkbox"
                checked={props.prefs.gpu}
                onChange={(event) => props.onPrefs({ ...props.prefs, gpu: event.target.checked })}
              />
              <span>Allow a WebGPU attempt on small sum-of-squares tasks</span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                className="mt-1"
                type="checkbox"
                checked={props.prefs.background}
                onChange={(event) => props.onPrefs({ ...props.prefs, background: event.target.checked })}
              />
              <span>Background claiming preference for jobs you already started. Never accepts or starts a job by itself.</span>
            </label>
            <div className="flex flex-wrap gap-2">
              {props.participation === "paused" ? (
                <Button onClick={props.onResume}>Resume computing</Button>
              ) : (
                <Button tone="warn" onClick={props.onPause}>
                  Pause computing
                </Button>
              )}
              <Button tone="ghost" onClick={props.onLeave}>
                Leave session
              </Button>
              <Button tone="ghost" onClick={props.onLogout}>
                Log out
              </Button>
            </div>
          </section>
        ) : null}
        </div>
      </main>

      {selectedOffer ? (
        <div className="fixed inset-0 z-30 flex items-end justify-center bg-ink/70 p-4 sm:items-center" onClick={() => { setSelectedOffer(null); setAssessOpen(false); }}>
          <div
            className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-line bg-card p-5 ${assessOpen ? "max-w-2xl" : "max-w-lg"}`}
            onClick={(event) => event.stopPropagation()}
          >
            <p className="text-xs text-muted">{selectedOffer.project_name} · {selectedOffer.category_label} · {selectedOffer.work_mode}</p>
            <h2 className="mt-1 text-xl font-semibold">{selectedOffer.job_name}</h2>
            {!assessOpen ? (
              <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                <div><dt className="text-xs text-muted">Workload</dt><dd>{selectedOffer.kind}</dd></div>
                <div><dt className="text-xs text-muted">Required resources</dt><dd>{selectedOffer.requirements_note || `${selectedOffer.min_cores} logical processors`}</dd></div>
                <div><dt className="text-xs text-muted">Purpose</dt><dd>{selectedOffer.purpose}</dd></div>
                <div><dt className="text-xs text-muted">Suitability</dt><dd>{selectedOffer.eligibility}</dd></div>
                <div><dt className="text-xs text-muted">Input</dt><dd>{selectedOffer.input_note}</dd></div>
                <div><dt className="text-xs text-muted">Output</dt><dd>{selectedOffer.output_note}</dd></div>
              </dl>
            ) : (
              <div className="mt-4 space-y-3">
                <MemoryPreflightPanel
                  device={preflightDevice}
                  offer={selectedOffer}
                  title="Resource preflight before acceptance"
                />
                <DeviceAssessmentPanel
                  device={preflightDevice}
                  benchmarkMs={props.benchmarkMs}
                  connection={props.connection}
                  online={props.online}
                  offer={selectedOffer}
                  compact
                />
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {assessOpen ? (
                <>
                  <Button
                    disabled={!selectedOffer.eligible || busy}
                    onClick={() => {
                      setBusy(true);
                      setOfferError("");
                      const jobId = selectedOffer.job_id;
                      const needsAccept = !selectedOffer.accepted;
                      void (async () => {
                        try {
                          // Recheck browser memory immediately before accept (hints only; never blocks).
                          const fresh = await assessDevice();
                          setPreflightDevice(fresh);
                          if (needsAccept) await props.onOffer("accept", jobId);
                          await props.onOffer("start", jobId);
                          setSelectedOffer(null);
                          setAssessOpen(false);
                          setTab("workspace");
                        } catch (caught) {
                          setOfferError(caught instanceof Error ? caught.message : "Could not start contributing.");
                        } finally {
                          setBusy(false);
                        }
                      })();
                    }}
                  >
                    Accept &amp; Start Work
                  </Button>
                  <Button
                    tone="ghost"
                    onClick={() => {
                      setSelectedOffer(null);
                      setAssessOpen(false);
                      setOfferError("");
                    }}
                  >
                    Decline
                  </Button>
                </>
              ) : (
                <>
                  <Button onClick={() => setAssessOpen(true)}>Continue to device check</Button>
                  <Button tone="ghost" onClick={() => { setSelectedOffer(null); setAssessOpen(false); setOfferError(""); }}>
                    Close
                  </Button>
                </>
              )}
            </div>
            {offerError ? (
              <p role="alert" className="mt-3 text-sm text-bad">
                {offerError}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="card-lift surface-card min-w-0 rounded-2xl px-3 py-3">
      <p className="text-xs uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 truncate text-xl font-semibold tabular-nums text-text">{value}</p>
    </div>
  );
}

function sameSummary(a: ContributorSummary, b: ContributorSummary): boolean {
  return (
    a.available_jobs === b.available_jobs &&
    a.active_contributions === b.active_contributions &&
    a.completed_tasks === b.completed_tasks &&
    a.pending_reviews === b.pending_reviews &&
    a.approved_submissions === b.approved_submissions &&
    a.rejected_submissions === b.rejected_submissions &&
    a.device_status === b.device_status
  );
}

function sameSubmissions(a: Submission[], b: Submission[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id || a[i].review_status !== b[i].review_status || a[i].reviewed_at !== b[i].reviewed_at) {
      return false;
    }
  }
  return true;
}

function sameNotes(a: NotificationItem[], b: NotificationItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].id !== b[i].id || a[i].read !== b[i].read) return false;
  }
  return true;
}

type WorkStatus =
  | "Assigned"
  | "Accepted"
  | "Running"
  | "Paused"
  | "Completed"
  | "Failed"
  | "Awaiting verification";

function activeWorkStatus(input: {
  offer: Offer;
  current: ClaimedTask | null;
  participation: "active" | "paused";
  headline: Headline;
  resultPreview: ResultPreview | null;
}): WorkStatus {
  if (input.participation === "paused") return "Paused";
  if (input.resultPreview?.ackStatus === "rejected") return "Failed";
  if (
    input.resultPreview?.ackStatus === "accepted" &&
    input.current &&
    input.resultPreview.taskId === input.current.task_id
  ) {
    return "Awaiting verification";
  }
  if (input.current) return "Running";
  if (input.offer.contributing) return "Accepted";
  if (input.offer.accepted) return "Assigned";
  if (input.offer.status === "completed") return "Completed";
  return "Assigned";
}

function StatusPill({ status }: { status: WorkStatus }) {
  const tone =
    status === "Running" || status === "Accepted"
      ? "bg-cyan/15 text-cyan"
      : status === "Awaiting verification"
        ? "bg-violet/20 text-violet"
        : status === "Paused" || status === "Assigned"
          ? "bg-warn/15 text-warn"
          : status === "Failed"
            ? "bg-bad/15 text-bad"
            : status === "Completed"
              ? "bg-ok/15 text-ok"
              : "bg-white/10 text-muted";
  return <span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${tone}`}>{status}</span>;
}

function formatElapsed(ms: number): string {
  return formatMs(Math.max(0, ms));
}

function Diag({ label, value, source }: { label: string; value: string; source: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted">{label}</dt>
      <dd className="mt-1 break-words">{value}</dd>
      <dd className="text-xs text-muted">{source}</dd>
    </div>
  );
}

function statusTone(status: Headline): string {
  switch (status) {
    case "online":
    case "waiting":
    case "executing":
      return "bg-accent/15 text-accent";
    case "connecting":
    case "reconnecting":
    case "syncing":
    case "offline_work":
    case "paused":
      return "bg-warn/15 text-warn";
    case "disconnected":
    case "offline":
    case "sync_failed":
    case "session_expired":
      return "bg-bad/15 text-bad";
    case "left":
      return "bg-white/10 text-muted";
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}
