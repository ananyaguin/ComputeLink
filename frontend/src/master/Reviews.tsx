import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { ago } from "../format";
import { loadAccount } from "../storage";
import type { OwnerSummary, Submission } from "../types";
import { Button, Empty, Field, Pill, inputClass } from "../ui";
import type { PanelProps } from "./props";

const FILTERS = [
  ["", "All"],
  ["awaiting_owner_review", "Awaiting review"],
  ["approved", "Approved"],
  ["revision_requested", "Revision requested"],
  ["rejected", "Rejected"],
] as const;

type ReviewAction = "approve" | "request_revision" | "reject" | "reopen";

export function Reviews({ data, now, masterToken, reportError }: PanelProps) {
  const [rows, setRows] = useState<Submission[]>([]);
  const [summary, setSummary] = useState<OwnerSummary | null>(null);
  const [filter, setFilter] = useState("awaiting_owner_review");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Submission | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ReviewAction | null>(null);
  const [actionMessage, setActionMessage] = useState("");
  const [inspectOpen, setInspectOpen] = useState(false);
  const inflight = useRef(false);

  const selectedRow = useMemo(
    () => (selectedId == null ? null : rows.find((row) => row.id === selectedId) ?? selected),
    [rows, selectedId, selected],
  );

  async function refresh(opts?: { keepSelection?: boolean }) {
    if (inflight.current) return;
    inflight.current = true;
    try {
      const [queue, totals] = await Promise.all([
        api.submissions(data.session.id, masterToken, filter || undefined),
        api.ownerSummary(data.session.id, masterToken),
      ]);
      setRows(queue);
      setSummary(totals);
      if (opts?.keepSelection !== false && selectedId) {
        const next = queue.find((row) => row.id === selectedId) ?? null;
        setSelected(next);
        if (!next) setSelectedId(null);
      }
    } finally {
      inflight.current = false;
    }
  }

  useEffect(() => {
    let alive = true;
    void refresh()
      .catch((caught: unknown) => {
        if (alive) reportError(caught instanceof Error ? caught.message : "Could not load submissions.");
      });
    const timer = window.setInterval(() => {
      void refresh().catch(() => undefined);
    }, 5000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.session.id, masterToken, filter]);

  async function selectSubmission(row: Submission) {
    setSelectedId(row.id);
    setSelected(row);
    setActionMessage("");
    setConfirm(null);
    try {
      const detail = await api.submission(row.id, masterToken);
      setSelected(detail);
    } catch {
      // List payload is enough if detail fetch fails.
    }
  }

  async function act(action: ReviewAction) {
    if (!selectedRow) return;
    if ((action === "request_revision" || action === "reject" || action === "reopen") && !note.trim()) {
      reportError("A note is required for this review action.");
      setConfirm(null);
      return;
    }
    if (action === "approve" && selectedRow.review_status === "approved") {
      reportError("This submission is already approved.");
      setConfirm(null);
      return;
    }
    setBusy(true);
    setConfirm(null);
    try {
      const updated = await api.reviewSubmission(selectedRow.id, masterToken, action, note, loadAccount()?.token);
      setSelected(updated);
      setSelectedId(updated.id);
      setNote("");
      setActionMessage(`Review updated: ${updated.review_status.replaceAll("_", " ")}.`);
      await refresh({ keepSelection: true });
    } catch (caught) {
      reportError(caught instanceof Error ? caught.message : "Review failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="owner-reviews">
      <section className="surface-card rounded-2xl p-4">
        <h2 className="text-sm font-semibold">Submitted Work / Review Queue</h2>
        <p className="mt-1 text-xs text-muted">
          Each card is one task execution. Distinct Task IDs are separate work units — not duplicates.
        </p>
      </section>

      {summary ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Awaiting review" value={summary.awaiting_reviews} />
          <Stat label="Approved results" value={summary.approved_results} />
          <Stat label="Revision requested" value={summary.revision_requested} />
          <Stat label="Completed executions" value={summary.completed_tasks} />
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([id, label]) => (
          <button
            key={id || "all"}
            type="button"
            className={`rounded-full border px-3 py-1 text-xs transition ${
              filter === id ? "border-cyan bg-cyan/20 text-cyan" : "border-line text-muted hover:border-cyan/40"
            }`}
            onClick={() => {
              setFilter(id);
              setSelectedId(null);
              setSelected(null);
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div
        className={`grid gap-4 ${selectedRow ? "lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]" : "grid-cols-1"}`}
        data-testid="reviews-layout"
      >
        <div className="min-w-0 space-y-2">
          {rows.length === 0 ? (
            <Empty
              title="No submissions in this filter"
              body="Validated contributor results appear here. Creating a job with multiple units produces multiple Task IDs — each is reviewable separately."
            />
          ) : (
            <ul className="space-y-2" data-testid="review-queue-list">
              {rows.map((row) => (
                <li key={row.id}>
                  <button
                    type="button"
                    data-testid="review-queue-card"
                    data-task-id={row.task_id}
                    className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                      selectedId === row.id
                        ? "border-cyan bg-elevated accent-edge"
                        : "border-line surface-card hover:border-cyan/40"
                    }`}
                    onClick={() => void selectSubmission(row)}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Pill value={row.review_status} />
                      <span className="text-[11px] text-muted">{modeLabel(row.work_mode)}</span>
                      <span className="text-[11px] text-muted">{ago(row.created_at, now)}</span>
                    </div>
                    <p className="mt-1 text-sm font-medium">
                      {row.worker_name} · {row.job_name}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-muted break-all">Task {row.task_id}</p>
                    <p className="text-[11px] text-muted">
                      {row.validation_valid ? "Validated" : "Validation failed"}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {selectedRow ? (
          <SubmissionDetail
            selected={selectedRow}
            now={now}
            note={note}
            busy={busy}
            confirm={confirm}
            actionMessage={actionMessage}
            inspectOpen={inspectOpen}
            onNote={setNote}
            onConfirm={setConfirm}
            onInspect={setInspectOpen}
            onAct={(action) => void act(action)}
            onClear={() => {
              setSelectedId(null);
              setSelected(null);
              setConfirm(null);
              setActionMessage("");
            }}
          />
        ) : (
          <aside
            className="surface-card rounded-xl px-4 py-3 text-sm text-muted lg:max-w-md"
            data-testid="review-empty-state"
          >
            <p className="font-medium text-text">Select a submission</p>
            <p className="mt-1 text-xs">
              Choose a card to inspect full Task ID, contributor identity, execution evidence, and owner actions.
            </p>
          </aside>
        )}
      </div>
    </div>
  );
}

function SubmissionDetail(props: {
  selected: Submission;
  now: number;
  note: string;
  busy: boolean;
  confirm: ReviewAction | null;
  actionMessage: string;
  inspectOpen: boolean;
  onNote: (value: string) => void;
  onConfirm: (action: ReviewAction | null) => void;
  onInspect: (open: boolean) => void;
  onAct: (action: ReviewAction) => void;
  onClear: () => void;
}) {
  const { selected } = props;
  const awaiting =
    selected.review_status === "awaiting_owner_review" || selected.review_status === "revision_requested";

  return (
    <section className="surface-card min-w-0 rounded-2xl p-4 space-y-4" data-testid="submission-detail">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Pill value={selected.review_status} />
            <span className="text-xs text-muted">{modeLabel(selected.work_mode)}</span>
          </div>
          <h3 className="mt-2 text-base font-semibold">{selected.job_name}</h3>
        </div>
        <Button tone="ghost" onClick={props.onClear}>
          Close
        </Button>
      </div>

      <dl className="grid gap-3 text-sm sm:grid-cols-2" data-testid="submission-identity">
        <CopyField label="Submission ID" value={selected.id} />
        <CopyField label="Task ID" value={selected.task_id} testId="full-task-id" />
        <CopyField label="Job ID" value={selected.job_id} />
        <CopyField label="Attempt ID" value={selected.attempt_id} />
        <CopyField label="Result ID" value={selected.result_id} />
        <div>
          <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">Contributor</dt>
          <dd className="mt-0.5 font-medium" data-testid="contributor-name">
            {selected.worker_name}
          </dd>
          <dd className="text-xs text-muted" data-testid="contributor-account">
            {selected.contributor_email || "Account email unavailable"}
            {selected.contributor_user_id ? (
              <span className="mt-0.5 block font-mono break-all">User {selected.contributor_user_id}</span>
            ) : null}
            <span className="mt-0.5 block font-mono break-all">Worker {selected.worker_id}</span>
          </dd>
        </div>
        <Mini label="Submitted" value={new Date(selected.created_at).toLocaleString()} />
        <Mini
          label="Validation"
          value={
            selected.validation_valid
              ? `Passed${selected.validation_reason ? ` — ${selected.validation_reason}` : ""}`
              : `Failed — ${selected.validation_reason || "unknown"}`
          }
        />
        <Mini
          label="Units"
          value={
            selected.task_start != null && selected.task_end != null
              ? `${selected.task_start.toLocaleString()}–${selected.task_end.toLocaleString()}`
              : "—"
          }
        />
        <Mini label="Attempt #" value={selected.attempt_number == null ? "—" : String(selected.attempt_number)} />
      </dl>

      <div>
        <p className="text-[10px] uppercase tracking-[0.08em] text-muted">Execution evidence</p>
        <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
          <Mini label="Result value" value={selected.result_value == null ? "—" : String(selected.result_value)} />
          <Mini
            label="Elapsed"
            value={selected.elapsed_ms == null ? "—" : `${Math.round(selected.elapsed_ms)} ms`}
          />
          <Mini
            label="Checkpoint"
            value={
              selected.checkpoint_step == null
                ? "None recorded"
                : `Step ${selected.checkpoint_step}${selected.checkpoint_sum != null ? ` · sum ${selected.checkpoint_sum}` : ""}`
            }
          />
          <Mini label="Kind" value={selected.kind} />
        </dl>
        {selected.contributor_notes ? (
          <p className="mt-2 text-sm">
            <span className="text-muted">Contributor notes · </span>
            {selected.contributor_notes}
          </p>
        ) : null}
        <pre
          className="mt-2 max-h-56 overflow-auto rounded-xl border border-line bg-ink/40 p-3 text-xs whitespace-pre-wrap"
          data-testid="payload-preview"
        >
          {selected.payload_preview || "(empty payload)"}
        </pre>
      </div>

      {selected.owner_notes ? (
        <p className="text-sm">
          <span className="text-muted">Owner notes · </span>
          {selected.owner_notes}
        </p>
      ) : null}

      {selected.history.length > 0 ? (
        <ul className="space-y-1 text-xs text-muted" data-testid="review-history">
          {selected.history.map((item) => (
            <li key={item.id}>
              {item.action} · {ago(item.created_at, props.now)}
              {item.note ? ` — ${item.note}` : ""}
            </li>
          ))}
        </ul>
      ) : null}

      {props.actionMessage ? (
        <p className="rounded-xl border border-cyan/30 bg-cyan/10 px-3 py-2 text-xs text-cyan" role="status">
          {props.actionMessage}
        </p>
      ) : null}

      <Field label="Review note">
        <textarea
          className={inputClass}
          rows={3}
          value={props.note}
          onChange={(event) => props.onNote(event.target.value)}
          placeholder="Required for request changes / reject"
        />
      </Field>

      <div className="flex flex-wrap gap-2">
        <Button tone="ghost" onClick={() => props.onInspect(true)}>
          Inspect Evidence
        </Button>
        <Button
          disabled={props.busy || !awaiting || selected.review_status === "approved"}
          onClick={() => props.onConfirm("approve")}
        >
          Approve Submission
        </Button>
        <Button tone="warn" disabled={props.busy} onClick={() => props.onConfirm("request_revision")}>
          Request Changes
        </Button>
        <Button tone="ghost" disabled={props.busy} onClick={() => props.onConfirm("reject")}>
          Reject Submission
        </Button>
        {selected.review_status === "approved" ? (
          <Button tone="ghost" disabled={props.busy} onClick={() => props.onConfirm("reopen")}>
            Reopen
          </Button>
        ) : null}
      </div>

      {props.confirm ? (
        <div className="rounded-xl border border-line bg-ink/50 p-3 space-y-2" data-testid="review-confirm">
          <p className="text-sm font-medium">Confirm {props.confirm.replaceAll("_", " ")}?</p>
          <p className="text-xs text-muted">This calls the Java review API and updates the submission record.</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={props.busy} onClick={() => props.onAct(props.confirm!)}>
              Confirm
            </Button>
            <Button tone="ghost" disabled={props.busy} onClick={() => props.onConfirm(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}

      {props.inspectOpen ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-ink/70 p-4 sm:items-center">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto space-y-3 rounded-2xl border border-line bg-card p-5">
            <h3 className="text-lg font-semibold">Inspect Evidence</h3>
            <CopyField label="Full Task ID" value={selected.task_id} />
            <CopyField label="Submission ID" value={selected.id} />
            <pre className="max-h-80 overflow-auto rounded-xl border border-line bg-ink/40 p-3 text-xs whitespace-pre-wrap">
              {selected.payload_preview || "(empty)"}
            </pre>
            <Button tone="ghost" onClick={() => props.onInspect(false)}>
              Close
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function CopyField({ label, value, testId }: { label: string; value: string; testId?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">{label}</dt>
      <dd className="mt-0.5 flex items-start gap-2">
        <code className="break-all font-mono text-xs" data-testid={testId}>
          {value}
        </code>
        <button
          type="button"
          className="shrink-0 rounded border border-line px-1.5 py-0.5 text-[10px] text-muted hover:text-text"
          onClick={() => void navigator.clipboard?.writeText(value)}
        >
          Copy
        </button>
      </dd>
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-[0.08em] text-muted">{label}</dt>
      <dd className="mt-0.5 break-words text-sm">{value}</dd>
    </div>
  );
}

function modeLabel(mode: string): string {
  return mode === "human" ? "Human" : "Automatic";
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-line bg-card/90 px-3 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
