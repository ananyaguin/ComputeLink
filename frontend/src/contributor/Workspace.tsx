import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { CLOSED_PAGE, headlineLabel, type Headline } from "../contributor";
import { formatMs, shortId } from "../format";
import type { DeviceInfo } from "../device";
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
import { BrandMark, Button, Field, inputClass } from "../ui";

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
  const [draft, setDraft] = useState("");
  const [notesText, setNotesText] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingOffline, setPendingOffline] = useState(0);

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
    if (props.current) setTab("workspace");
  }, [props.current?.task_id]);

  useEffect(() => {
    let alive = true;
    void api.contributorSummary(props.sessionId, props.userToken).then((row) => {
      if (alive) setSummary(row);
    }).catch(() => undefined);
    void api.mySubmissions(props.creds.workerId, props.creds.workerToken).then((rows) => {
      if (alive) setSubmissions(rows);
    }).catch(() => undefined);
    void api.notifications(props.userToken).then((rows) => {
      if (alive) setNotes(rows);
    }).catch(() => undefined);
    const timer = window.setInterval(() => {
      void api.contributorSummary(props.sessionId, props.userToken).then((row) => {
        if (alive) setSummary(row);
      }).catch(() => undefined);
      void api.mySubmissions(props.creds.workerId, props.creds.workerToken).then((rows) => {
        if (alive) setSubmissions(rows);
      }).catch(() => undefined);
      void api.notifications(props.userToken).then((rows) => {
        if (alive) setNotes(rows);
      }).catch(() => undefined);
    }, 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [props.sessionId, props.userToken, props.creds.workerId, props.creds.workerToken, props.completed, props.current?.task_id]);

  useEffect(() => {
    if (props.current?.kind === "record_review" || props.current?.work_mode === "human") {
      setTab("workspace");
      setDraft(props.current.input_text ?? "");
      void api.loadDraft(props.current.task_id, props.creds.workerId, props.creds.workerToken).then((row) => {
        if (row.text) setDraft(row.text);
      }).catch(() => undefined);
    }
  }, [props.current?.task_id, props.current?.kind, props.current?.work_mode, props.creds.workerId, props.creds.workerToken, props.current?.input_text]);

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

  async function saveDraft() {
    if (!props.current) return;
    setBusy(true);
    try {
      await api.saveDraft(props.current.task_id, props.creds.workerId, props.creds.workerToken, draft);
    } finally {
      setBusy(false);
    }
  }

  async function submitHuman() {
    if (!props.current) return;
    setBusy(true);
    try {
      await props.onHumanSubmit(props.current, draft, notesText);
      setNotesText("");
    } finally {
      setBusy(false);
    }
  }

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
              <Metric label="Verified contributions" value={String(summary?.approved_submissions ?? props.completed)} />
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
          <div className="space-y-4">
            {activeOffers.length === 0 && !props.current ? (
              <section className="rounded-2xl border border-line bg-card/90 p-4">
                <p className="text-sm font-medium">No active contributions</p>
                <p className="mt-2 text-sm text-muted">Select a job under Available Work, review your device capabilities, then Accept &amp; Start Work.</p>
                <Button className="mt-3" onClick={() => setTab("available")}>
                  Browse available jobs
                </Button>
              </section>
            ) : null}
            {activeOffers.map((offer) => (
              <section key={offer.job_id} className="rounded-2xl border border-line bg-card/90 p-4 text-sm">
                <p className="font-semibold">{offer.job_name}</p>
                <p className="text-muted">
                  {offer.category_label} · {offer.work_mode} · {offer.kind} · {offer.completed_tasks}/{offer.task_count} tasks
                </p>
                <Button className="mt-3" tone="ghost" onClick={() => setTab("workspace")}>
                  Open Active Workplace
                </Button>
              </section>
            ))}
            {props.current ? (
              <section className="rounded-2xl border border-line bg-card/90 p-4 text-sm">
                <p className="font-semibold">Assigned task {shortId(props.current.task_id)}</p>
                <p className="text-muted">
                  {props.current.kind} · {props.current.work_mode ?? "automatic"} · attempt {props.current.attempt_number}
                </p>
                <p className="mt-2">{taskTitle(props.current)}</p>
                <p className="mt-1 text-muted">Progress {percent}%</p>
                <Button className="mt-3" onClick={() => setTab("workspace")}>
                  Continue in workplace
                </Button>
              </section>
            ) : null}
          </div>
        ) : null}

        {tab === "workspace" ? (
          <div className="space-y-4">
            <section className="rounded-2xl border border-line bg-card/90 p-4 space-y-3" data-testid="offline-sync-panel">
              <h2 className="text-sm font-semibold">Offline progress &amp; synchronization</h2>
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted">Current job</dt>
                  <dd>{props.current?.kind ?? props.recovery?.jobName ?? "None"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Current task</dt>
                  <dd className="break-all">{props.current?.task_id ?? props.recovery?.task?.task_id ?? "None"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Last saved checkpoint</dt>
                  <dd>
                    {props.current?.checkpoint_step != null
                      ? `Unit ${props.current.checkpoint_step}`
                      : props.recovery?.lastCheckpointAt
                        ? new Date(props.recovery.lastCheckpointAt).toLocaleString()
                        : "None"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Locally completed chunks</dt>
                  <dd>{props.recovery?.localChunks ?? props.syncStats?.pending ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Pending result uploads</dt>
                  <dd>{props.syncStats?.pending ?? pendingOffline}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Successfully synchronized</dt>
                  <dd>{props.syncStats?.synced ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Failed synchronization</dt>
                  <dd>{props.syncStats?.failed ?? 0}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Last synchronization</dt>
                  <dd>
                    {props.syncStats?.lastSyncAt
                      ? new Date(props.syncStats.lastSyncAt).toLocaleString()
                      : "Never"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">Recovery available</dt>
                  <dd>{props.recovery?.available ? "Yes" : "No"}</dd>
                </div>
              </dl>
              <p className="text-xs text-muted">
                Local progress is not server-confirmed until Java accepts the upload. Closing the browser stops computing; only IndexedDB-persisted checkpoints and queued results survive.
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
            {!props.current ? (
              <section className="rounded-2xl border border-line bg-card/90 p-4 space-y-3">
                <h2 className="text-sm font-semibold">Active Workplace</h2>
                {props.participation === "paused" ? (
                  <p className="text-sm text-muted">Computing is paused. No new tasks will be claimed until you resume.</p>
                ) : activeOffers.length === 0 ? (
                  <>
                    <p className="text-sm text-muted">You have not accepted a job yet. Browse available work, confirm your device capabilities, then Accept &amp; Start Work.</p>
                    <Button onClick={() => setTab("available")}>Browse available jobs</Button>
                  </>
                ) : !props.online ? (
                  <p className="text-sm text-warn">You are offline. Tasks cannot be claimed until the coordinator connection returns.</p>
                ) : (
                  <>
                    <p className="text-sm text-muted">
                      Contribution is authorized for {activeOffers.length} job{activeOffers.length === 1 ? "" : "s"}. Waiting for the coordinator to assign an eligible task…
                    </p>
                    <p className="text-xs text-muted">Connection · {props.connection} · Heartbeat {props.heartbeatAt || "pending"}</p>
                    <div className="h-2 overflow-hidden rounded-full bg-ink">
                      <div className="h-full w-1/3 animate-pulse rounded-full bg-accent/70" />
                    </div>
                  </>
                )}
              </section>
            ) : props.current.kind === "record_review" || props.current.work_mode === "human" ? (
              <section className="rounded-2xl border border-line bg-card/90 p-4 space-y-3">
                <h2 className="text-sm font-semibold">Human-assisted workspace</h2>
                <p className="text-sm text-muted">Task {props.current.task_id}</p>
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
                  <Button tone="ghost" disabled={busy} onClick={() => void saveDraft()}>
                    Save draft
                  </Button>
                  <Button disabled={busy || !draft.trim()} onClick={() => void submitHuman()}>
                    Submit work
                  </Button>
                </div>
              </section>
            ) : (
              <div className="space-y-4" data-testid="live-workspace">
                <section className="rounded-2xl border border-line bg-card/90 p-4">
                  <h2 className="text-sm font-semibold">Live Workspace · Active Task</h2>
                  <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                    <div><dt className="text-xs text-muted">Job</dt><dd className="break-all">{props.current.job_id}</dd></div>
                    <div><dt className="text-xs text-muted">Workload</dt><dd>{props.current.kind}</dd></div>
                    <div><dt className="text-xs text-muted">Task</dt><dd className="break-all">{props.current.task_id}</dd></div>
                    <div><dt className="text-xs text-muted">Assigned units</dt><dd>{taskTitle(props.current)}</dd></div>
                    <div><dt className="text-xs text-muted">Execution status</dt><dd>{headlineLabel(props.status)}</dd></div>
                    <div><dt className="text-xs text-muted">Lease</dt><dd className="break-all">{props.current.lease_expires_at || "—"}</dd></div>
                  </dl>
                </section>
                <section className="rounded-2xl border border-line bg-card/90 p-4">
                  <h2 className="text-sm font-semibold">Live progress</h2>
                  <p className="mt-2 text-sm text-muted">
                    Assigned span {props.current.start.toLocaleString()}–{props.current.end.toLocaleString()} · completed fraction {percent}% from the running adapter
                    {props.current.checkpoint_step != null
                      ? ` · checkpoint at ${props.current.checkpoint_step.toLocaleString()}`
                      : ""}
                  </p>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
                  </div>
                </section>
                <section className="rounded-2xl border border-line bg-card/90 p-4">
                  <h2 className="text-sm font-semibold">Workload execution</h2>
                  <WorkloadView task={props.current} fraction={props.fraction} />
                </section>
                <section className="rounded-2xl border border-line bg-ink/80 p-4 font-mono text-xs">
                  <h2 className="mb-2 font-sans text-sm font-semibold text-text">Activity</h2>
                  <ul className="max-h-56 space-y-1 overflow-auto text-muted" data-testid="activity-terminal">
                    {props.activity.length === 0 ? <li>Waiting for worker events…</li> : null}
                    {props.activity.map((line, index) => (
                      <li key={`${line}-${index}`} className={lineTone(line)}>
                        {line}
                      </li>
                    ))}
                  </ul>
                </section>
                {percent >= 100 ? (
                  <section className="rounded-2xl border border-ok/40 bg-card/90 p-4 space-y-2">
                    <h2 className="text-sm font-semibold">Submission</h2>
                    <p className="text-sm">
                      Your work is ready to submit. The owner will verify your result before it becomes part of the official project.
                    </p>
                    <p className="text-xs text-muted">
                      Automatic workloads upload the Java-validated result and place it in the owner review queue. Local progress is not official until the owner accepts it.
                    </p>
                  </section>
                ) : null}
              </div>
            )}
          </div>
        ) : null}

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
            <h2 className="text-sm font-semibold">My Device</h2>
            <p className="mt-2 text-sm text-muted">
              Labels mark how each metric was obtained. Logical processors are a browser report, not CPU utilisation. A memory figure is a browser hint, not free RAM.
            </p>
            <details className="mt-4">
              <summary className="cursor-pointer text-base font-semibold">Advanced Device Diagnostics</summary>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <Diag label="Logical processors" value={props.device.hardware_concurrency == null ? "Unavailable" : String(props.device.hardware_concurrency)} source="Browser reported" />
                <Diag
                  label="Device memory estimate"
                  value={props.device.device_memory_gb == null ? "Unavailable" : `${props.device.device_memory_gb} GB`}
                  source={props.device.memory_source === "deviceMemory" ? "navigator.deviceMemory (coarse)" : "Unavailable"}
                />
                <Diag
                  label="JS heap"
                  value={props.device.js_heap_mb == null ? "Unavailable" : `${props.device.js_heap_mb} MB`}
                  source="performance.memory when supported"
                />
                <Diag
                  label="GPU / WebGPU"
                  value={props.device.gpu_available ? props.device.gpu_adapter ?? "Adapter available" : "Unavailable"}
                  source="navigator.gpu adapter probe"
                />
                <Diag label="Browser" value={props.device.browser || props.creds.browser || "Unavailable"} source="Browser reported" />
                <Diag label="Platform estimate" value={props.device.device_type} source="Estimated" />
                <Diag label="Worker connection" value={props.connection} source="Measured via coordinator" />
                <Diag label="Benchmark" value={props.benchmarkMs == null ? "Unavailable" : formatMs(props.benchmarkMs)} source="Measured" />
                <Diag label="Last heartbeat" value={props.heartbeatAt || "Unavailable"} source="Measured" />
                <Diag label="Pending offline results" value={String(pendingOffline)} source="IndexedDB outbox" />
              </dl>
              <p className="mt-3 text-xs text-muted">{props.device.logical_processors_note}</p>
            </details>
          </section>
        ) : null}

        {tab === "ai" ? (
          <div className="space-y-3">
            {props.offers.filter((offer) => offer.assessment).length === 0 ? (
              <p className="text-sm text-muted">AI assessments appear after the coordinator evaluates your device against published jobs.</p>
            ) : (
              props.offers
                .filter((offer) => offer.assessment)
                .map((offer) => (
                  <section key={offer.job_id} className="rounded-2xl border border-line bg-card/90 p-4 text-sm">
                    <p className="font-medium">{offer.job_name}</p>
                    <p className="mt-1">{offer.assessment?.summary}</p>
                    <p className="mt-1 text-muted">{offer.assessment?.resource_note}</p>
                    <p className="text-muted">Recommended size · {offer.assessment?.recommended_task_size}</p>
                    <p className="text-muted">Duration · {offer.assessment?.duration_note}</p>
                    {offer.assessment?.warning ? <p className="mt-1 text-warn">{offer.assessment.warning}</p> : null}
                    <p className="mt-2 text-xs text-muted">Source · {offer.assessment?.source}</p>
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
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-card p-5" onClick={(event) => event.stopPropagation()}>
            <p className="text-xs text-muted">{selectedOffer.project_name} · {selectedOffer.category_label} · {selectedOffer.work_mode}</p>
            <h2 className="mt-1 text-xl font-semibold">{selectedOffer.job_name}</h2>
            <dl className="mt-3 space-y-2 text-sm">
              <div><dt className="text-muted">Selected job</dt><dd>{selectedOffer.job_name} ({selectedOffer.kind})</dd></div>
              <div><dt className="text-muted">Purpose</dt><dd>{selectedOffer.purpose}</dd></div>
              <div><dt className="text-muted">Expected task type</dt><dd>{selectedOffer.calculates}</dd></div>
              <div><dt className="text-muted">Required resources</dt><dd>{selectedOffer.requirements_note || `${selectedOffer.min_cores} logical processors`}</dd></div>
              <div><dt className="text-muted">Device suitability</dt><dd>{selectedOffer.eligibility}</dd></div>
              {!selectedOffer.eligible ? (
                <div><dt className="text-muted">Compatibility</dt><dd className="text-warn">{selectedOffer.eligibility}</dd></div>
              ) : null}
            </dl>
            {assessOpen ? (
              <div className="mt-4 space-y-3 rounded-xl border border-line bg-ink/40 p-3 text-sm">
                <p className="font-medium">Device capability confirmation</p>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted">CPU</p>
                  <p>Logical processors · {props.device.hardware_concurrency == null ? "Unavailable" : props.device.hardware_concurrency} (browser-reported)</p>
                  <p className="text-muted">Benchmark · {props.benchmarkMs == null ? "Not measured yet" : formatMs(props.benchmarkMs)}</p>
                  <p className="text-muted">Suitability · {selectedOffer.eligible ? "Meets published CPU requirements" : selectedOffer.eligibility}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted">Memory</p>
                  <p>
                    Device memory estimate ·{" "}
                    {props.device.device_memory_gb == null ? "Unavailable" : `${props.device.device_memory_gb} GB`}
                    {props.device.memory_source === "deviceMemory" ? " (navigator.deviceMemory, coarse)" : ""}
                  </p>
                  <p className="text-muted">
                    JavaScript heap · {props.device.js_heap_mb == null ? "Unavailable" : `${props.device.js_heap_mb} MB`} (browser JS heap, not physical RAM)
                  </p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted">GPU</p>
                  <p>WebGPU API · {"gpu" in navigator ? "Present" : "Not present"}</p>
                  <p>Adapter detected · {props.device.gpu_available ? props.device.gpu_adapter ?? "Yes" : "No"}</p>
                  <p className="text-muted">GPU memory size and utilization are not exposed by this browser.</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-muted">Network</p>
                  <p>Coordinator · {props.connection}</p>
                  <p>Online · {props.online ? "Yes" : "No"} · Sync · {pendingOffline > 0 ? `${pendingOffline} pending` : "Clear"}</p>
                </div>
                {selectedOffer.assessment ? (
                  <div className="border-t border-line pt-3">
                    <p className="font-medium">AI advice (non-authoritative)</p>
                    <p className="mt-1">{selectedOffer.assessment.summary}</p>
                    <p className="mt-1 text-muted">{selectedOffer.assessment.resource_note}</p>
                    <p className="text-muted">Duration · {selectedOffer.assessment.duration_note}</p>
                    {selectedOffer.assessment.warning ? <p className="mt-1 text-warn">{selectedOffer.assessment.warning}</p> : null}
                    <p className="mt-2 text-xs text-muted">Source · {selectedOffer.assessment.source}. AI cannot authorize work.</p>
                  </div>
                ) : null}
              </div>
            ) : (
              <dl className="mt-3 space-y-2 text-sm">
                <div><dt className="text-muted">Input</dt><dd>{selectedOffer.input_note}</dd></div>
                <div><dt className="text-muted">Output</dt><dd>{selectedOffer.output_note}</dd></div>
                <div><dt className="text-muted">Privacy</dt><dd>{selectedOffer.privacy}</dd></div>
              </dl>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {assessOpen ? (
                <>
                  <Button
                    disabled={!selectedOffer.eligible || busy}
                    onClick={() => {
                      setBusy(true);
                      const jobId = selectedOffer.job_id;
                      const needsAccept = !selectedOffer.accepted;
                      void (async () => {
                        try {
                          if (needsAccept) await props.onOffer("accept", jobId);
                          await props.onOffer("start", jobId);
                          setSelectedOffer(null);
                          setAssessOpen(false);
                          setTab("workspace");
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
                    }}
                  >
                    Decline
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    onClick={() => setAssessOpen(true)}
                  >
                    Continue to device check
                  </Button>
                  <Button tone="ghost" onClick={() => { setSelectedOffer(null); setAssessOpen(false); }}>
                    Close
                  </Button>
                </>
              )}
            </div>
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

function Diag({ label, value, source }: { label: string; value: string; source: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted">{label}</dt>
      <dd className="mt-1 break-words">{value}</dd>
      <dd className="text-xs text-muted">{source}</dd>
    </div>
  );
}

function taskTitle(task: ClaimedTask): string {
  if (task.kind === "mandelbrot") return `Mandelbrot tile ${task.x0 ?? 0}, ${task.y0 ?? 0}`;
  if (task.kind === "sum_squares") return `Sum of squares ${task.start.toLocaleString()}–${task.end.toLocaleString()}`;
  if (task.kind === "monte_carlo_pi") return `Monte Carlo samples ${task.start.toLocaleString()}–${task.end.toLocaleString()}`;
  if (task.kind === "hash_chain") return `Hash chain ${task.start.toLocaleString()}–${task.end.toLocaleString()}`;
  if (task.kind === "record_review") return `Record review · ${(task.input_text ?? "").slice(0, 80)}`;
  return task.kind;
}

function checkpointNote(task: ClaimedTask): string {
  if (task.kind === "mandelbrot") return "This tile restarts if the connection drops.";
  if (task.checkpoint_step == null) return "No checkpoint on this task yet.";
  return `Checkpoint saved at step ${task.checkpoint_step.toLocaleString()}.`;
}

function lineTone(line: string): string {
  if (/rejected|failed|error|could not/i.test(line)) return "text-bad";
  if (/successful|accepted|finished|validated|checkpoint/i.test(line)) return "text-ok";
  if (/offline|waiting|warning|disconnected/i.test(line)) return "text-warn";
  return "text-muted";
}

function WorkloadView({ task, fraction }: { task: ClaimedTask; fraction: number }) {
  const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10;
  if (task.kind === "sum_squares" || task.kind === "hash_chain" || task.kind === "monte_carlo_pi") {
    return (
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-muted">Current range</dt><dd>{task.start.toLocaleString()}–{task.end.toLocaleString()}</dd></div>
        <div><dt className="text-xs text-muted">Completed units (adapter)</dt><dd>{percent}%</dd></div>
        <div><dt className="text-xs text-muted">Checkpoint</dt><dd>{checkpointNote(task)}</dd></div>
        <div><dt className="text-xs text-muted">Checksum / sum</dt><dd>{task.checkpoint_sum ?? "pending"}</dd></div>
      </dl>
    );
  }
  if (task.kind === "render_3d" || task.kind === "mandelbrot") {
    return (
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-muted">Current tile</dt><dd>{task.tile ?? task.start}</dd></div>
        <div><dt className="text-xs text-muted">Region</dt><dd>{task.x0},{task.y0} → {task.x1},{task.y1}</dd></div>
        <div><dt className="text-xs text-muted">Render progress</dt><dd>{percent}%</dd></div>
        <div><dt className="text-xs text-muted">Preview</dt><dd className="text-muted">Pixel preview appears after the tile result is accepted by Java.</dd></div>
      </dl>
    );
  }
  if (task.kind === "image_processing") {
    return (
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-muted">Operation</dt><dd>{task.operation ?? "—"}</dd></div>
        <div><dt className="text-xs text-muted">Tile region</dt><dd>{task.x0},{task.y0} → {task.x1},{task.y1}</dd></div>
        <div><dt className="text-xs text-muted">Overlap</dt><dd>{task.overlap ?? 0}</dd></div>
        <div><dt className="text-xs text-muted">Progress</dt><dd>{percent}%</dd></div>
      </dl>
    );
  }
  if (task.kind === "video_processing") {
    return (
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
        <div><dt className="text-xs text-muted">Frame / segment</dt><dd>{task.start.toLocaleString()}–{task.end.toLocaleString()}</dd></div>
        <div><dt className="text-xs text-muted">Operation</dt><dd>{task.operation ?? "—"}</dd></div>
        <div><dt className="text-xs text-muted">Progress</dt><dd>{percent}%</dd></div>
        <div><dt className="text-xs text-muted">FPS hint</dt><dd>{task.fps ?? "—"}</dd></div>
      </dl>
    );
  }
  return <p className="mt-2 text-sm text-muted">{taskTitle(task)}</p>;
}

function statusTone(status: Headline): string {
  switch (status) {
    case "online":
    case "waiting":
      return "bg-accent/15 text-accent";
    case "executing":
      return "bg-accent/15 text-accent";
    case "connecting":
    case "syncing":
    case "offline_work":
    case "paused":
      return "bg-warn/15 text-warn";
    case "disconnected":
    case "sync_failed":
      return "bg-bad/15 text-bad";
    case "left":
      return "bg-white/10 text-muted";
    default: {
      const unexpected: never = status;
      return unexpected;
    }
  }
}
