import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "../api";
import { ago, shortId, until } from "../format";
import { shareJoinUrl } from "../origin";
import { saveMaster } from "../storage";
import type { Participant } from "../types";
import { SessionTopology } from "../network";
import { Button, Card, Empty, Metric, Pill } from "../ui";
import type { PanelProps } from "./props";

export function Overview({ data, now, masterToken, joinUrl, reload, setJoinUrl, reportError }: PanelProps) {
  const [pending, setPending] = useState("");
  const [copyNote, setCopyNote] = useState("");
  const [copyError, setCopyError] = useState("");
  const [help, setHelp] = useState(false);
  const [people, setPeople] = useState<Participant[]>([]);
  const { session, events, config, jobs, workers, tasks } = data;
  const shared = shareJoinUrl(joinUrl, config.lan_ip);
  const activeJobs = jobs.filter((job) => job.status === "queued" || job.status === "running").length;
  const completed = session.task_counts.COMPLETED ?? 0;
  const running = session.task_counts.RUNNING ?? 0;
  const pendingTasks = (session.task_counts.PENDING ?? 0) + (session.task_counts.REQUEUED ?? 0);
  const assigned = session.task_counts.ASSIGNED ?? 0;
  const failed = session.task_counts.FAILED ?? 0;
  const totalTasks = Object.values(session.task_counts).reduce((sum, count) => sum + count, 0);
  const reassigned = tasks.filter((task) => task.attempt_number > 1).length;
  const liveWorkers = workers.filter((worker) => worker.status === "online" || worker.status === "paused");

  useEffect(() => {
    let live = true;
    void api.participants(session.id, masterToken)
      .then((rows) => {
        if (live) setPeople(rows);
      })
      .catch(() => {
        if (live) setPeople([]);
      });
    return () => {
      live = false;
    };
  }, [session.id, masterToken, workers.length, session.status]);

  async function run(name: string, action: () => Promise<void>) {
    setPending(name);
    try {
      await action();
      await reload();
    } catch (error) {
      reportError(error instanceof Error ? error.message : "The request failed.");
    } finally {
      setPending("");
    }
  }

  function inviteField(): HTMLInputElement | null {
    const node = document.getElementById("join-link");
    return node instanceof HTMLInputElement ? node : null;
  }

  async function copyLink() {
    setCopyError("");
    const url = inviteField()?.value || shared;
    try {
      await navigator.clipboard.writeText(url);
      setCopyNote("Copied the full address.");
    } catch {
      const field = inviteField();
      field?.focus();
      field?.select();
      setCopyError("Clipboard permission was denied. The address is selected so you can copy it.");
    }
  }

  async function shareLink() {
    setCopyError("");
    if (typeof navigator.share !== "function") {
      setCopyError("Sharing is not available in this browser. Copy the address instead.");
      return;
    }
    try {
      await navigator.share({ url: shared });
      setCopyNote("Share sheet opened with the full address.");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setCopyError("Could not open the share sheet. Copy the address instead.");
    }
  }

  async function rotate() {
    await run("rotate", async () => {
      const next = await api.rotateJoin(session.id, masterToken);
      setJoinUrl(next.join_url);
      saveMaster({ sessionId: session.id, masterToken, joinUrl: next.join_url });
    });
  }

  return (
    <div className="space-y-4">
      <section className="infra-hero relative overflow-hidden rounded-2xl border border-line px-5 py-6">
        <div className="relative z-10 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-accent/90">Session overview</p>
          <div className="mt-1 flex items-center gap-2">
            <h2 className="text-xl font-semibold tracking-tight">{session.name}</h2>
            <Pill value={session.status} />
          </div>
          <p className="mt-1 font-mono text-xs text-muted">{shortId(session.id)}</p>
          {session.description ? <p className="mt-1 text-sm text-muted">{session.description}</p> : null}
          <p className="mt-3 text-sm text-muted">
            {session.connected_workers} connected · {activeJobs} active jobs · {running} tasks running · {completed} verified
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            disabled={pending !== "" || session.status === "active" || session.status === "paused" || session.status === "completed"}
            onClick={() => void run("start", () => api.start(session.id, masterToken).then(() => undefined))}
          >
            Start
          </Button>
          <Button
            tone="ghost"
            disabled={pending !== "" || session.status !== "active"}
            onClick={() => void run("pause", () => api.pauseSession(session.id, masterToken).then(() => undefined))}
          >
            Pause
          </Button>
          <Button
            tone="ghost"
            disabled={pending !== "" || session.status !== "paused"}
            onClick={() => void run("resume", () => api.resumeSession(session.id, masterToken).then(() => undefined))}
          >
            Resume
          </Button>
          <Button
            tone="ghost"
            disabled={pending !== "" || (session.status !== "active" && session.status !== "paused")}
            onClick={() => void run("complete", () => api.complete(session.id, masterToken).then(() => undefined))}
          >
            Complete
          </Button>
          <Button
            tone="ghost"
            disabled={pending !== "" || session.status === "stopped" || session.status === "completed"}
            onClick={() => void run("stop", () => api.stop(session.id, masterToken).then(() => undefined))}
          >
            Stop
          </Button>
        </div>
        </div>
      </section>

      <Card title="Network topology">
        <SessionTopology workers={workers} tasks={tasks} />
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="Connected Workers" value={session.connected_workers} hint="Online or paused" />
        <Metric label="Available Workers" value={session.available_workers} hint="Ready to claim" />
        <Metric label="Active Jobs" value={activeJobs} hint={`${session.job_count} total`} />
        <Metric label="Completed Tasks" value={completed} hint="Verified by the coordinator" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Live Computing Activity">
          <dl className="grid grid-cols-3 gap-3 text-sm sm:grid-cols-4">
            <Count label="Total" value={totalTasks} />
            <Count label="Pending" value={pendingTasks} />
            <Count label="Assigned" value={assigned} />
            <Count label="Running" value={running} tone="text-cyan" />
            <Count label="Completed" value={completed} tone="text-accent" />
            <Count label="Failed" value={failed} tone="text-bad" />
            <Count label="Reassigned" value={reassigned} tone="text-warn" />
          </dl>
          {jobs.length === 0 ? (
            <p className="mt-4 text-sm text-muted">No jobs yet. Create one in Job Management.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {jobs.slice(0, 4).map((job) => {
                const pct = job.task_count === 0 ? 0 : Math.round((job.completed_tasks / job.task_count) * 100);
                return (
                  <li key={job.id}>
                    <div className="flex items-center justify-between gap-3 text-sm">
                      <span>{job.name}</span>
                      <span className="text-xs text-muted">
                        {job.completed_tasks}/{job.task_count}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Worker Network">
          {liveWorkers.length === 0 ? (
            <p className="text-sm text-muted">No devices are in the heartbeat window.</p>
          ) : (
            <ul className="space-y-2">
              {liveWorkers.map((worker) => (
                <li key={worker.id} className="flex items-center justify-between gap-3 rounded-xl bg-elevated/50 px-3 py-2">
                  <span className="flex items-center gap-2 text-sm">
                    <span className={`h-2 w-2 rounded-full ${worker.status === "online" ? "live-dot bg-ok" : "bg-warn"}`} />
                    {worker.display_name}
                  </span>
                  <Pill value={worker.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="Participants">
        {people.length === 0 ? (
          <p className="text-sm text-muted">Accounts that join with consent appear here. Anonymous workers stay in the fleet list.</p>
        ) : (
          <ul className="space-y-2">
            {people.map((person) => (
              <li key={person.user_id} className="flex items-center justify-between gap-3 text-sm">
                <span>
                  {person.display_name} · {person.role.toLowerCase()}
                  {person.removed_at ? " · removed" : ""}
                </span>
                {person.role === "CONTRIBUTOR" && !person.removed_at ? (
                  <Button
                    tone="ghost"
                    disabled={pending !== ""}
                    onClick={() => {
                      if (!window.confirm(`Remove ${person.display_name} from this session?`)) return;
                      void run("remove", () => api.removeParticipant(session.id, person.user_id, masterToken).then(() => undefined));
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Invite Computing Nodes">
        {shared ? (
          <div className="grid items-center gap-4 md:grid-cols-[auto_minmax(0,1fr)]">
            <div className="w-fit rounded-xl bg-white p-2">
              <QRCodeSVG value={shared} size={148} bgColor="#ffffff" fgColor="#0B1220" level="M" />
            </div>
            <div className="min-w-0">
              <a className="break-all font-mono text-xs text-accent underline-offset-2 hover:underline" href={shared}>
                {shared}
              </a>
              <input
                id="join-link"
                readOnly
                className="mt-2 w-full rounded-lg border border-line bg-ink px-2 py-1 font-mono text-xs"
                value={shared}
                aria-label="Invitation address"
                onFocus={(event) => event.currentTarget.select()}
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <Button onClick={() => void copyLink()}>Copy</Button>
                {typeof navigator.share === "function" ? (
                  <Button tone="ghost" onClick={() => void shareLink()}>
                    Share
                  </Button>
                ) : null}
                <Button tone="ghost" disabled={pending !== ""} onClick={() => void rotate()}>
                  Regenerate Link
                </Button>
                <Button tone="ghost" onClick={() => setHelp((open) => !open)}>
                  Network help
                </Button>
              </div>
              {copyNote ? <p className="mt-3 text-sm text-accent">{copyNote}</p> : null}
              {copyError ? (
                <p role="alert" className="mt-3 text-sm text-bad">
                  {copyError}
                </p>
              ) : null}
              <p className="mt-3 text-xs text-muted">Expires {until(session.join_token_expires_at, now)}.</p>
              <p className="mt-1 text-sm">
                {session.connected_workers === 0
                  ? "Waiting for devices to connect"
                  : session.connected_workers === 1
                    ? "1 device connected"
                    : `${session.connected_workers} devices connected`}
              </p>
              {help ? <p className="mt-2 max-w-xl text-xs leading-5 text-muted">{config.note} The full address and ports are in Settings.</p> : null}
            </div>
          </div>
        ) : (
          <div>
            <Empty title="No join link in this browser." body="Regenerate a link. The previous token stops working." />
            <Button className="mt-3" disabled={pending !== ""} onClick={() => void rotate()}>
              Regenerate Link
            </Button>
          </div>
        )}
      </Card>

      <Card title="Recent activity">
        {events.length === 0 ? (
          <p className="text-sm text-muted">Joins, jobs, and results show up here.</p>
        ) : (
          <ul className="space-y-2">
            {events.slice(0, 8).map((event) => (
              <li key={event.id} className="flex gap-3 text-sm">
                <time className="w-16 shrink-0 text-xs text-muted">{ago(event.created_at, now)}</time>
                <span className={event.level === "warn" ? "text-warn" : ""}>{event.message}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Count({ label, value, tone = "" }: { label: string; value: number; tone?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`mt-1 text-lg font-semibold tabular-nums ${tone}`}>{value}</dd>
    </div>
  );
}
