import { useEffect, useState } from "react";
import { api } from "../api";
import { ago, shortId } from "../format";
import { loadAccount } from "../storage";
import type { OwnerSummary, Submission } from "../types";
import { Button, Empty, Field, Pill, inputClass } from "../ui";
import type { PanelProps } from "./props";

const FILTERS = [
  ["", "All"],
  ["awaiting_owner_review", "Awaiting review"],
  ["approved", "Approved"],
  ["revision_requested", "Revision"],
  ["rejected", "Rejected"],
] as const;

export function Reviews({ data, now, masterToken, reportError }: PanelProps) {
  const [rows, setRows] = useState<Submission[]>([]);
  const [summary, setSummary] = useState<OwnerSummary | null>(null);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<Submission | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const [queue, totals] = await Promise.all([
      api.submissions(data.session.id, masterToken, filter || undefined),
      api.ownerSummary(data.session.id, masterToken),
    ]);
    setRows(queue);
    setSummary(totals);
    if (selected) {
      const next = queue.find((row) => row.id === selected.id) ?? null;
      setSelected(next);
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

  async function act(action: "approve" | "request_revision" | "reject" | "reopen") {
    if (!selected) return;
    if ((action === "request_revision" || action === "reject" || action === "reopen") && !note.trim()) {
      reportError("A note is required for this review action.");
      return;
    }
    setBusy(true);
    try {
      const updated = await api.reviewSubmission(selected.id, masterToken, action, note, loadAccount()?.token);
      setSelected(updated);
      setNote("");
      await refresh();
    } catch (caught) {
      reportError(caught instanceof Error ? caught.message : "Review failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
      <div className="space-y-4">
        <section className="rounded-2xl border border-line bg-card/90 p-4">
          <h2 className="text-sm font-semibold">Submitted Work / Review Queue</h2>
          <p className="mt-1 text-xs text-muted">
            Contributor submissions await your verification. Java-validated execution is not official project progress until you accept it.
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
              className={`rounded-full border px-3 py-1 text-xs transition ${filter === id ? "border-accent bg-accent text-ink" : "border-line text-muted hover:border-accent/40"}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        {rows.length === 0 ? (
          <Empty title="No submissions" body="Validated results appear here for owner review. Execution complete is not the same as approved." />
        ) : (
          <ul className="space-y-2">
            {rows.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className={`w-full rounded-2xl border px-4 py-3 text-left transition ${selected?.id === row.id ? "border-accent bg-elevated accent-edge" : "border-line surface-card hover:border-accent/40"}`}
                  onClick={() => setSelected(row)}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill value={row.review_status} />
                    <span className="text-xs text-muted">{row.work_mode}</span>
                    <span className="text-xs text-muted">{ago(row.created_at, now)}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium">
                    {row.job_name} · {row.worker_name}
                  </p>
                  <p className="text-xs text-muted">
                    Job {shortId(row.job_id)} · Task {shortId(row.task_id)} · {row.validation_valid ? "Validated" : "Validation failed"}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="rounded-2xl border border-line bg-card/90 p-4">
        {!selected ? (
          <p className="text-sm text-muted">Select a submission to inspect evidence and approve, request changes, or reject.</p>
        ) : (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <Pill value={selected.review_status} />
              <span className="text-muted">{selected.kind} · {selected.work_mode}</span>
            </div>
            <p>
              <span className="text-muted">Contributor</span> · {selected.worker_name}
            </p>
            <p>
              <span className="text-muted">Validation</span> · {selected.validation_valid ? "passed" : "failed"} — {selected.validation_reason || "none"}
            </p>
            {selected.result_value != null ? (
              <p>
                <span className="text-muted">Result value</span> · {selected.result_value}
              </p>
            ) : null}
            <div>
              <p className="text-muted">Payload preview</p>
              <pre className="mt-1 max-h-48 overflow-auto rounded-xl border border-line bg-ink/40 p-3 text-xs whitespace-pre-wrap">
                {selected.payload_preview || "(empty)"}
              </pre>
            </div>
            {selected.contributor_notes ? (
              <p>
                <span className="text-muted">Contributor notes</span> · {selected.contributor_notes}
              </p>
            ) : null}
            {selected.owner_notes ? (
              <p>
                <span className="text-muted">Owner notes</span> · {selected.owner_notes}
              </p>
            ) : null}
            {selected.history.length > 0 ? (
              <ul className="space-y-1 text-xs text-muted">
                {selected.history.map((item) => (
                  <li key={item.id}>
                    {item.action} · {ago(item.created_at, now)}
                    {item.note ? ` — ${item.note}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
            <Field label="Review note">
              <textarea className={inputClass} rows={3} value={note} onChange={(event) => setNote(event.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => void act("approve")}>
                Approve
              </Button>
              <Button tone="warn" disabled={busy} onClick={() => void act("request_revision")}>
                Request changes
              </Button>
              <Button tone="ghost" disabled={busy} onClick={() => void act("reject")}>
                Reject
              </Button>
              {selected.review_status === "approved" ? (
                <Button tone="ghost" disabled={busy} onClick={() => void act("reopen")}>
                  Reopen
                </Button>
              ) : null}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl border border-line bg-card/90 px-3 py-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}
